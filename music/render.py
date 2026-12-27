"""Plays the score in Primordial/Web/js/music.js with recorded instruments and writes Primordial/Web/assets/music/.

Usage: python render.py <instruments.pkl> [song ...] [--wav folder] [--stems]
Every song becomes one round of music plus the ring of its last notes, so the game can start the next round
on time while the old one fades. A second file, *-tense, holds the layer that fades in as danger rises."""
import base64, itertools, json, os, pickle, subprocess, sys, tempfile
import numpy as np, soundfile as sf
from scipy.ndimage import uniform_filter1d
from scipy.signal import butter, fftconvolve, sosfilt, sosfiltfilt
import pyloudnorm

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, '../Primordial/Web')
TAIL = 4.0  # seconds after the last bar
meter = pyloudnorm.Meter(SR)

# Where everyone sits: pan from -1 to 1, how much of the hall you hear, and how loud each part should be (LUFS, while it
# plays). The melody is on top, chords and patterns stay about 6 to 9 dB under it.
SEAT = dict(piano=(0, 0.3), violins=(-0.35, 0.42), violin=(-0.15, 0.45), violas=(0.12, 0.42), cellos=(0.35, 0.4), bass=(0.3, 0.3), horn=(-0.25, 0.6),
            flute=(-0.1, 0.5), oboe=(0.1, 0.5), clarinet=(0.18, 0.5), harp=(-0.45, 0.42), marimba=(0.3, 0.38), pizz=(-0.25, 0.4),
            choir=(0, 0.7), synth=(0, 0.35), trem=(0.3, 0.45), drums=(0, 0.35))
MELODY, CHORDS, PATTERN = -21.0, -27.5, -28.5
LEVEL = dict(strings=-26.5, choir=-31, synth=-34, bass=-27.5, drums=-30, trem=-33)


def hz(m):
    return 440 * 2 ** ((m - 69) / 12)


def resample(x, ratio, n):
    """n samples of x, played `ratio` times as fast (cubic interpolation)"""
    p = np.arange(n) * ratio + 1
    i = p.astype(int)
    ok = i < len(x) - 2
    i, f = i[ok], (p[ok] - i[ok])[:, None].astype('float32')
    a, b, c, d = x[i - 1], x[i], x[i + 1], x[i + 2]
    y = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
    return y if len(y) == n else np.vstack([y, np.zeros((n - len(y), 2), 'float32')])


class Orchestra:
    def __init__(self, bank, seed):
        self.bank, self.rng = bank, np.random.default_rng(seed)
        self.lead = {}

    def choose(self, name, midi, force, skip=0):
        """the recording nearest in pitch, from the layer that fits how strongly it is played"""
        all_ = self.bank[name]
        layers = sorted({z['layer'] for z in all_})
        want = layers[min(len(layers) - 1, int(force * len(layers)))]
        near = sorted((z for z in all_ if z['layer'] == want), key=lambda z: abs(z['midi'] - midi) + self.rng.random() * 0.2)
        pitches = []
        for z in near:
            if not pitches or all(abs(z['midi'] - p) > 0.6 for p in pitches):
                pitches.append(z['midi'])
                if len(pitches) > skip:
                    return z
        return near[0]

    def held(self, name, midi, secs, force, joined=False):
        """a bowed, blown or sung note; `joined` notes come out of the one before without a new attack"""
        y = 0
        # strings are played by two recordings of neighboring notes, which doubles the size of the section
        group = name in ('violins', 'violas', 'cellos', 'choir')
        for k in range(2 if group else 1):
            z = self.choose(name, midi, force, k)
            ratio = 2 ** ((midi - z['midi']) / 12) * 2 ** (self.rng.normal(0, 2.5 if group else 1) / 1200)
            x = z['x']
            if joined:
                x = x[int(SR * 0.16) :]
            n = int(secs * SR)
            n = min(n, int((len(x) - 4) / ratio) - 1)
            part = resample(x, ratio, n)
            if len(part) < int(secs * SR):
                part = np.vstack([part, np.zeros((int(secs * SR) - len(part), 2), 'float32')])
            if k:
                late = int(SR * 0.017)
                part = np.vstack([np.zeros((late, 2), 'float32'), part[:-late, ::-1]]) * 0.8
            y = y + part
        return y

    def lead_in(self, name):
        """how long this instrument needs to speak, so its notes can start a little early and land on the beat"""
        if name not in self.lead:
            t = []
            for z in self.bank[name][:12]:
                e = uniform_filter1d(np.abs(z['x'][:SR]).mean(1), 1500)
                t.append(np.argmax(e > e[SR // 2 :].mean() * 0.55) / SR)
            self.lead[name] = float(np.clip(np.median(t), 0, 0.14))
        return self.lead[name]


class Take:
    """One player's track."""

    def __init__(self, secs):
        self.y = np.zeros((int((secs + TAIL) * SR), 2), 'float32')

    def add(self, y, at):
        i = int(at * SR)
        if i < 0:
            y, i = y[-i:], 0
        y = y[: max(0, len(self.y) - i)]
        self.y[i : i + len(y)] += y


def shape(y, rise, fall, body=None):
    n = len(y)
    a, r = min(n // 3, int(rise * SR)), min(n // 2, int(fall * SR))
    e = np.ones(n, 'float32')
    e[:a] = np.sin(np.linspace(0, np.pi / 2, a)) ** 2
    e[n - r :] = np.cos(np.linspace(0, np.pi / 2, r)) ** 2
    if body is not None:
        e *= np.interp(np.linspace(0, 1, n), np.linspace(0, 1, len(body)), body)
    return y * e[:, None]


# ---------- the parts ----------
def melody(o, take, name, notes, song, force, slot, start):
    """a line for one player: joined notes, and a phrase that grows toward its middle"""
    seat = song['seat'][name]
    notes = [(start + n['at'] * slot, n['len'] * slot, pitch(song['scale'], n['step'], seat)) for n in notes]
    phrases, cur = [], []
    for n in notes:
        if cur and n[0] - cur[-1][0] - cur[-1][1] > 0.01:
            phrases.append(cur)
            cur = []
        cur.append(n)
    phrases.append(cur)
    held = name in ('violins', 'violas', 'cellos', 'violin', 'horn', 'flute', 'oboe', 'clarinet')
    for ph in phrases:
        for i, (t, d, m) in enumerate(ph):
            arc = 0.78 + 0.3 * np.sin(np.pi * (i + 0.6) / (len(ph) + 0.2))
            if held:
                last = i == len(ph) - 1
                over = 0.45 if last else 0.16
                lead = o.lead_in(name) if i == 0 else 0.07
                y = o.held(name, m, d + over + lead, force, joined=i > 0)
                swell = [0.82, 1.0, 1.06, 0.95, 0.8] if d > 1.2 else [0.95, 1, 0.92]
                take.add(shape(y, 0.05 if i == 0 else 0.11, 0.5 if last else 0.18, swell) * arc, t - lead + o.rng.normal(0, 0.006))
            else:
                ring(o, take, name, m, t, d, force * 0.75 + 0.25 * arc, arc, 1.2 if name == 'piano' else 0.3)
            # a piano melody gets its octave above, very softly, when it is strong
            if name == 'piano' and force > 0.42 and d > 1:
                ring(o, take, name, m + 12, t + 0.012, d, 0.15, arc * 0.28, 1.2)


SOURCE = dict(pizz='vpizz')


def ring(o, take, name, m, t, d, force, gain, fall):
    """a plucked or struck note"""
    z = o.choose(SOURCE.get(name, name), m, min(0.99, force))
    ratio = 2 ** ((m - z['midi']) / 12)
    n = min(int((d + fall) * SR), int(len(z['x']) / ratio) - 4)
    y = shape(resample(z['x'], ratio, n), 0.001, fall)
    take.add(y * gain * o.rng.uniform(0.92, 1.06), t + o.rng.normal(0, 0.005))


def pitch(scale, step, home):
    n = len(scale)
    return home + scale[step % n] + 12 * (step // n)


def into(m, low):
    return low + (m - low) % 12


def voices(song, rows):
    """Four-part harmony over all chords of the song: every voice moves as little as it can."""
    out, before = [], None
    for c in rows:
        root, third, fifth = (pitch(song['scale'], c + k, song['root']) for k in (0, 2, 4))
        low = into(root, 36)
        best = None
        for v in itertools.product(*[[p + k for p in {into(q, lo) for q in (root, third, fifth)} for k in (0, 12) if p + k <= hi] for lo, hi in ((48, 60), (55, 68), (62, 75), (67, 81))]):
            if not (v[0] < v[1] < v[2] < v[3]) or v[3] - v[2] > 9 or v[2] - v[1] > 11:
                continue
            tones = {x % 12 for x in v}
            cost = (third % 12 not in tones) * 30 + (fifth % 12 not in tones) * 6 + sum(x % 12 == third % 12 for x in v[:4]) * 1.5
            if before:
                cost += sum(abs(a - b) for a, b in zip(v, before[1:]))
                # parallel octaves and fifths with the bass sound thin
                cost += 4 * sum((a - low) % 12 == (b - before[0]) % 12 and (a - low) % 12 in (0, 7) and a != b for a, b in zip(v, before[1:]))
            else:
                cost += abs(v[3] - 74)
            if best is None or cost < best[0]:
                best = (cost, v)
        before = (low, *best[1])
        out.append(before)
    return out


def tied(line, bar, most=6.0):
    """Notes that stay the same over the bar line are held, not played again."""
    out = []
    for i, m in line:
        if out and out[-1][2] == m and abs(out[-1][0] + out[-1][1] - i * bar) < 0.01 and out[-1][1] + bar <= most:
            out[-1][1] += bar
        else:
            out.append([i * bar, bar, m])
    return out


def section(o, takes, song, chords, bars, bar, name, tune=()):
    """strings or choir, holding the chords. bars: {bar number: how strong}"""
    desk = {'strings': ['bass', 'cellos', 'violas', 'violins', 'violins'], 'choir': [None, 'choir', 'choir', 'choir', 'choir']}[name]
    for k, player in enumerate(desk):
        if not player:
            continue
        # the top voice waits for the strong parts, and makes room when the violins have a tune
        line = [(i, chords[i][k]) for i in sorted(bars) if not (k == 4 and (bars[i] < 0.5 or i in tune))]
        lead = o.lead_in(player)
        for t, d, m in tied(line, bar):
            f = bars[int(round(t / bar))]
            y = o.held(player, m, d + lead + 0.4, f * 0.8)
            new = int(round(t / bar)) - 1 not in bars  # the section comes in slowly
            y = shape(y, 1.6 if new else 0.22, 0.5, [0.8, 1, 1, 0.86])
            level = {0: 0.9, 1: 0.9, 2: 0.85, 3: 0.75, 4: 0.6}[k] * (0.5 + 0.6 * f)
            takes[(name, player)].add(y * level, t - lead + o.rng.normal(0, 0.008))


def soft_synth(o, take, chords, bars, bar):
    """a warm, slow synth under the quiet parts: detuned saws through a low filter"""
    for i in sorted(bars):
        n = int((bar * 1.35) * SR)
        t = np.arange(n) / SR
        y = np.zeros((n, 2))
        for m in (chords[i][0] + 12, *chords[i][1:4]):
            # one steady tone in the middle; the detuned ones at the sides are quieter, so it never wobbles in mono
            for to, det, g in ((slice(0, 2), 0, 1), (0, -6, 0.3), (1, 6, 0.3)):
                f = hz(m + det / 100)
                ph = o.rng.random() * 6.28
                tone = g * sum(np.sin(2 * np.pi * f * h * t + ph * h) / h ** 1.7 for h in range(1, 9) if f * h < 3200)
                y[:, to] += tone[:, None] if isinstance(to, slice) else tone
        lfo = 1 + 0.12 * np.sin(2 * np.pi * 0.21 * t + i)[:, None]
        take.add(shape((y * lfo * 0.03).astype('float32'), bar * 0.35, bar * 0.4), i * bar - bar * 0.12)


DRUMS = {
    # (sixteenth, drum, how hard)
    'heart': [(0, 'bassdrum', 0.6), (3, 'bassdrum', 0.35), (8, 'bassdrum', 0.5), (11, 'bassdrum', 0.3)],
    'pulse': [(0, 'bigdrum', 0.6), (4, 'bassdrum', 0.25), (8, 'bassdrum', 0.45), (12, 'bassdrum', 0.25), (14, 'bigdrum', 0.25)],
    'march': [(0, 'bigdrum', 0.8), (3, 'bigdrum', 0.3), (6, 'bigdrum', 0.5), (8, 'bassdrum', 0.6), (10, 'bigdrum', 0.35), (12, 'bigdrum', 0.55), (14, 'bigdrum', 0.4)],
    'light': [(0, 'bassdrum', 0.4), (8, 'bassdrum', 0.25), (14, 'bigdrum', 0.15)],
}


def drums(o, take, kind, bars, bar):
    for i in sorted(bars):
        for at, drum, hard in DRUMS[kind]:
            layers = sorted({z['layer'] for z in o.bank[drum]})
            want = layers[min(len(layers) - 1, int(hard * 0.8 * len(layers)))]
            z = o.rng.choice([k for k, z in enumerate(o.bank[drum]) if z['layer'] == want])
            y = o.bank[drum][z]['x'][: int(SR * 3)]
            take.add(shape(y, 0.0005, 0.6) * hard * (0.6 + 0.5 * bars[i]) * o.rng.uniform(0.9, 1.05), i * bar + at * bar / 16 + o.rng.normal(0, 0.004))


# ---------- the hall and the mix ----------
def hall(seconds=2.7, seed=5):
    """the echo of a concert hall: a few early reflections, then noise that dies away, the high part first"""
    rng = np.random.default_rng(seed)
    n = int(seconds * 1.25 * SR)
    t = np.arange(n) / SR
    out = np.zeros((n, 2))
    for lo, hi, rt in ((60, 250, 1.05), (250, 1000, 1.0), (1000, 3000, 0.8), (3000, 7000, 0.5), (7000, 14000, 0.28)):
        band = butter(2, (lo, hi), 'band', fs=SR, output='sos')
        y = sosfilt(band, rng.normal(size=(n, 2)), axis=0)
        out += y / np.sqrt((y[:SR] ** 2).mean()) * np.sqrt(hi - lo)[None] * np.exp(-6.9 * t / (seconds * rt))[:, None]
    out *= np.minimum(1, t / 0.035)[:, None]
    out /= np.sqrt((out**2).sum(0).mean())
    pre = int(0.022 * SR)
    ir = np.vstack([np.zeros((pre, 2)), out])
    for ms, g, p in ((11, 0.2, -0.6), (17, 0.17, 0.5), (23, 0.14, -0.2), (31, 0.12, 0.7), (41, 0.1, -0.5)):
        ir[int(ms * SR / 1000)] += (g * (1 - p) / 1.4, g * (1 + p) / 1.4)
    return ir.astype('float32')


HALL = hall()


def place(y, name):
    pan, wet = SEAT[name]
    a = (pan + 1) * np.pi / 4
    y = y * np.array([np.cos(a), np.sin(a)], 'float32') * 1.414
    room = sosfilt(butter(1, 180, 'high', fs=SR, output='sos'), y, axis=0)
    w = np.stack([fftconvolve(room[:, c], HALL[:, c])[: len(y)] for c in (0, 1)], 1)
    return (y * (1 - wet * 0.45) + w * wet * 1.25).astype('float32')


def loudness(y):
    """how loud a part is while it plays"""
    try:
        v = meter.integrated_loudness(y.astype('float64'))
    except ValueError:
        return -70
    return v if np.isfinite(v) else -70


def balance(tracks):
    """tracks: {label: (player, sound, target)} -> the sum with every part at its target"""
    mix, notes = 0, {}
    for label, (player, y, target) in tracks.items():
        y = place(y, player)
        if player in ('piano', 'harp', 'marimba', 'pizz', 'violin', 'flute', 'oboe', 'clarinet'):
            y = sosfilt(butter(2, 90, 'high', fs=SR, output='sos'), y, axis=0)
        now = loudness(y)
        if now < -65:
            continue
        g = 10 ** ((target - now) / 20)
        notes[label] = (round(target, 1), target)
        mix = mix + y * g
    return mix, notes


def master(y, target):
    y = sosfiltfilt(butter(2, 32, 'high', fs=SR, output='sos'), y, axis=0)
    # not too wide, and one-sided bass is no use: most phones have a single speaker
    mid, side = (y[:, 0] + y[:, 1]) / 2, (y[:, 0] - y[:, 1]) / 2
    side = sosfiltfilt(butter(1, 160, 'high', fs=SR, output='sos'), side) * 0.6
    y = np.stack([mid + side, mid - side], 1)
    y = y * 10 ** ((target - loudness(y)) / 20)
    # a gentle limiter that looks 5 ms ahead
    peak = np.abs(y).max(1)
    over = np.maximum(1, peak / 0.8)
    from scipy.ndimage import maximum_filter1d

    g = 1 / uniform_filter1d(maximum_filter1d(over, int(SR * 0.012)), int(SR * 0.006))
    return y * g[:, None], float(20 * np.log10(g.min()))


def play(song, bank, key):
    """Both layers of a song."""
    o = Orchestra(bank, 11 + sum(map(ord, key)))
    slot = 60 / song['bpm'] / 4
    bar = slot * 16
    rows = [c for row, _, _ in song['form'] for c in song['chords'][row]]
    secs = len(rows) * bar
    chords = voices(song, rows)
    force = [f for _, f, _ in song['form'] for _ in range(4)]
    takes, target, played = {}, {}, {}

    def take(label, player, level, f=None):
        if label not in takes:
            takes[label] = Take(secs)
            target[label] = (player, level)
        if f is not None:
            played.setdefault(label, []).append(f)
        return takes[label]

    groups = {'strings': {}, 'choir': {}, 'synth': {}, 'drums': {}}
    for p, (row, f, who) in enumerate(song['form']):
        start = p * 4 * bar
        for name, what in who.items():
            if name in groups:
                # grow (or fade) toward the next part instead of jumping to it
                later = [z[1] for z in song['form'][p + 1 : p + 2] if name in z[2]]
                for b in range(4):
                    groups[name][p * 4 + b] = f + ((later[0] - f) * 0.7 * b / 4 if later else 0)
                continue
            notes = song['notes'][row][what]
            if what in song['tunes']:
                gain = 0.62 + 0.45 * f
                t = Take(secs)
                if name == 'pizz':
                    t = take('pattern ' + name, name, PATTERN, f)
                    for n in notes:
                        ring(o, t, name, pitch(song['scale'], n['step'], song['seat'][name]), start + n['at'] * slot, n['len'] * slot, f, gain, 0.4)
                    continue
                melody(o, t, name, notes, song, f, slot, start)
                busy = name == 'marimba'
                take(('pattern ' if busy else 'melody ') + name, name, PATTERN + 2 if busy else MELODY, f).y += t.y * gain
            else:
                pattern(o, take('pattern ' + name, name, LEVEL.get(name, PATTERN), f), name, what, notes, song, chords, p, start, slot, bar, f)
    for name in ('strings', 'choir'):
        if groups[name]:
            players = {'strings': ['bass', 'cellos', 'violas', 'violins'], 'choir': ['choir']}[name]
            sub = {(name, q): Take(secs) for q in players}
            tune = {p * 4 + b for p, (_, _, w) in enumerate(song['form']) if w.get('violins') in song['tunes'] for b in range(4)}
            section(o, sub, song, chords, groups[name], bar, name, tune)
            # the section keeps its own inner balance; it is placed player by player and then leveled as one
            y = sum(place(s.y, q) for (_, q), s in sub.items())
            takes[name] = Take(secs)
            takes[name].y = y
            target[name] = ('whole', LEVEL[name])
    if groups['synth']:
        soft_synth(o, take('synth', 'synth', LEVEL['synth']), chords, groups['synth'], bar)
    if groups['drums']:
        kind = next(w['drums'] for _, _, w in song['form'] if 'drums' in w)
        drums(o, take('drums', 'drums', LEVEL['drums']), kind, groups['drums'], bar)
    # a player who only has quiet parts stays quiet, and one who only joins the climax is loud
    for label, fs in played.items():
        player, level = target[label]
        target[label] = (player, level + 9 * (sum(fs) / len(fs) - 0.55))
    calm = finish(takes, target, -19)
    if not song['tense']:
        return secs, calm, None
    takes, target = {}, {}
    for name, what in song['tense'].items():
        if name == 'drums':
            drums(o, take('drums', 'drums', -21), what, {i: 0.8 for i in range(len(rows))}, bar)
        elif name == 'trem':
            t = take('trem', 'trem', -27)
            for k in (0, 1):
                for at, d, m in tied([(i, chords[i][k]) for i in range(len(rows))], bar):
                    t.add(shape(o.held('trem', m, d + 0.4, 0.4), 0.25, 0.5, [0.7, 1, 1, 0.8]), at)
        else:
            for p, (row, f, _) in enumerate(song['form']):
                pattern(o, take(name, name, -22 if name == 'cellos' else -26), name, what, song['notes'][row][what], song, chords, p, p * 4 * bar, slot, bar, 0.7, True)
    return secs, calm, finish(takes, target, -21)


def pattern(o, t, name, what, notes, song, chords, p, start, slot, bar, f, tense=False):
    for i, n in enumerate(notes):
        b = p * 4 + n['at'] // 16
        c = song['chords'][song['form'][p][0]][n['at'] // 16]
        inbar = n['at'] % 16
        at = start + n['at'] * slot
        m = pitch(song['scale'], n['step'], song['root'])
        beat = 1.0 if inbar == 0 else 0.86 if inbar % 4 == 0 else 0.72
        gain = beat * (0.6 + 0.45 * f)
        if name == 'bass':
            ring(o, t, 'cpizz', into(m, 36), at, n['len'] * slot, 0.5, gain, 0.5)
        elif name in ('cellos', 'violas'):
            root = pitch(song['scale'], c, song['root'])
            low = into(root, 36 if name == 'cellos' else 50)
            ring(o, t, 'cspic' if name == 'cellos' else 'aspic', low + m - root, at, n['len'] * slot, 0.75 if tense and inbar % 4 == 0 else 0.4, gain, 0.25)
        else:
            root = pitch(song['scale'], c, song['root'])
            low = into(root, dict(harp=43, piano=43, marimba=48).get(name, 48))
            # harp and piano ring until the chord changes, a marimba just rings
            left = (b + 1) * bar - at if name in ('harp', 'piano') else n['len'] * slot
            ring(o, t, name, low + m - root, at, left, 0.2 + 0.5 * f * beat, gain, 0.5)


def finish(takes, target, level):
    whole = 0
    tracks = {}
    report = {}
    for label, t in takes.items():
        player, want = target[label]
        if player == 'whole':
            now = loudness(t.y)
            whole = whole + t.y * 10 ** ((want - now) / 20)
            report[label] = (round(want, 1), want)
        else:
            tracks[label] = (player, t.y, want)
    mix, notes = balance(tracks)
    report.update(notes)
    y, limited = master(mix + whole, level)
    return y, report, limited


def read_score():
    code = """const M=require(process.argv[1]);const o={};for(const [k,s] of Object.entries(M.SCORE)){
      const names=[...Object.keys(s.tunes),...Object.keys(M.PATTERNS)];
      o[k]={...s,notes:Object.fromEntries(Object.keys(s.chords).map(r=>[r,Object.fromEntries(names.map(n=>[n,M.notes(s,r,n)]))]))};}
      console.log(JSON.stringify(o));"""
    return json.loads(subprocess.run(['node', '-e', code, os.path.join(WEB, 'js/music.js')], capture_output=True, text=True, check=True).stdout)


def encode(y, path, name, rate, stereo):
    """An MP3 wrapped in a script. The game loads it like its own code, which also works in the iPhone app."""
    pcm = (np.clip(y, -1, 1) * 32767).astype('<i2').tobytes()
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-', '-map_metadata', '-1', '-ar', '32000', '-ac', '2' if stereo else '1', '-c:a', 'libmp3lame', '-abr', '1', '-b:a', rate, d + '/a.mp3'], input=pcm, check=True)
        with open(d + '/a.mp3', 'rb') as f:
            mp3 = f.read()
    with open(path, 'w') as f:
        f.write(f"MUSIC.tapes['{name}'] = '{base64.b64encode(mp3).decode()}';\n")
    return len(mp3)


if __name__ == '__main__':
    args = sys.argv[1:]
    wav = args[args.index('--wav') + 1] if '--wav' in args else None
    score = read_score()
    keys = [a for a in args[1:] if a in score] or list(score)
    with open(args[0], 'rb') as f:
        bank = pickle.load(f)
    out = os.path.join(WEB, 'assets/music')
    os.makedirs(out, exist_ok=True)
    for key in keys:
        secs, calm, tense = play(score[key], bank, key)
        for part, layer in (('', calm), ('-tense', tense)):
            if not layer:
                continue
            y, report, limited = layer
            fade = int(SR * 1.5)
            y[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade))[:, None] ** 2
            size = encode(y, f'{out}/{key}{part}.js', key + part, '88k' if not part else '48k', not part)
            if wav:
                sf.write(f'{wav}/{key}{part}.wav', y.astype('float32'), SR)
            print(f'{key + part:15} {secs:5.1f} s {size / 1024:5.0f} KB  limiter {limited:.1f} dB ', ' '.join(f'{k}:{v[0]}' for k, v in report.items()))
