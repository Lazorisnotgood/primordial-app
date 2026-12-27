"""Turns folders of recordings into playable instruments: true pitch, start of the sound, loudness.

Usage: python instruments.py <VSCO-2-CE folder> <piano folder> <soundfont.sf2> <out.pkl>
See README.md for where the recordings come from."""
import glob, os, pickle, re, subprocess, sys, tempfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np, soundfile as sf
from scipy.signal import resample_poly

SR = 44100
LETTER = dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)
# name: (folder and files, how far the file names are off in semitones, kind).
# sus: held notes. hit: notes that ring out. drum: no pitch.
VSCO = {
    'violins': ('Strings/Violin Section/susVib/*', 12, 'sus'),
    'violas': ('Strings/Viola Section/susvib/*', 12, 'sus'),
    'cellos': ('Strings/Cello Section/susvib/*', 12, 'sus'),
    'bass': ('Strings/Solo Contrabass/SusVib/*', 12, 'sus'),
    'violin': ('Strings/Solo Violin/Arco Vib/*', 0, 'sus'),
    'horn': ('Brass/F Horn/sus/*', 12, 'sus'),
    'flute': ('Woodwinds/Flute/susvib/*', 12, 'sus'),
    'oboe': ('Woodwinds/Oboe/Vib/*', 12, 'sus'),
    'clarinet': ('Woodwinds/Clarinet/susLong/*', 12, 'sus'),
    'trem': ('Strings/Cello Section/trem/*', 12, 'sus'),
    'harp': ('Strings/Harp/*', 0, 'hit'),
    'vpizz': ('Strings/Violin Section/Pizz/*', 12, 'hit'),
    'cpizz': ('Strings/Cello Section/pizzT/*', 12, 'hit'),
    'aspic': ('Strings/Viola Section/spic/*', 12, 'hit'),
    'cspic': ('Strings/Cello Section/spic/*', 12, 'hit'),
    'marimba': ('Percussion/Marimba/*', 12, 'hit'),
    'bigdrum': ('VSCO 1 Percussion/drums/other/ethnic/giant/mallet/*', 0, 'drum'),
    'bassdrum': ('VSCO 1 Percussion/drums/bass/bdrum_[mpf]*', 0, 'drum'),
}


def measure(x, guess):
    """The pitch of a note near `guess` in any octave, by comparing the sound with itself a little later."""
    n = min(len(x), int(SR * 1.2))
    a = x[:n] * np.hanning(n)
    size = 1 << (2 * n - 1).bit_length()
    ac = np.fft.irfft(np.abs(np.fft.rfft(a, size)) ** 2)[:n]
    best = None
    for octave in (-24, -12, 0, 12, 24):
        hz = 440 * 2 ** ((guess + octave - 69) / 12)
        lo, hi = int(SR / hz * 0.955), int(SR / hz * 1.047) + 2
        if lo < 4 or hi >= n - 2:
            continue
        k = lo + int(np.argmax(ac[lo:hi]))
        d = ac[k - 1] - 2 * ac[k] + ac[k + 1]
        at = k + (0.5 * (ac[k - 1] - ac[k + 1]) / d if d else 0)
        if at <= 0:
            continue
        fit, midi = ac[k] / ac[0], 69 + 12 * np.log2(SR / at / 440)
        # the shortest repeat that fits about as well as the best one is the true pitch
        if best is None or fit > best[0] * 1.06 or (fit > best[0] * 0.93 and midi > best[1]):
            best = (fit, midi)
    return best


def load(job):
    name, f, shift, kind = job
    x, rate = sf.read(f, dtype='float32', always_2d=True)
    if rate != SR:
        x = resample_poly(x, SR, rate).astype('float32')
    if x.shape[1] == 1:
        x = np.repeat(x, 2, 1)
    loud = np.abs(x).max(1)
    peak = loud.max()
    if peak <= 0:
        return None
    x = x[max(0, int(np.argmax(loud > peak * (0.02 if kind == 'sus' else 0.05))) - 176) :]
    base = os.path.basename(f)
    midi = None
    if kind != 'drum':
        g = re.search(r'(?:^|_)([A-G])(#?)(-?\d)(?=[_v.])', base)
        named = 12 * (int(g[3]) + 1) + LETTER[g[1]] + (g[2] == '#') + shift
        found = measure(x[int(SR * (0.6 if kind == 'sus' else 0.05)) :].mean(1), named)
        off = found[1] - named if found else 0
        # Short notes fool the measurement by whole octaves. A clear reading a half step off is a wrong file name.
        midi = named + (off if abs(off) < 1.5 and found[0] > 0.8 else off - 12 * round(off / 12) if abs(off - 12 * round(off / 12)) < 0.4 else 0)
    if kind == 'hit':
        e = np.where(np.abs(x).max(1)[::256] > peak * 0.002)[0]
        x = x[: (e[-1] + 1) * 256]
    a, b = (int(SR * 0.5), int(SR * 2)) if kind == 'sus' else (0, int(SR * 0.35))
    part = x[a:b] if len(x) > a + 2000 else x
    rms = float(np.sqrt((part**2).mean()))
    g = re.search(r'_v(\d)|v(\d+)\.ogg|_(ppp|pp|p|mp|mf|f|ff|fff)(?=[_.])', base)
    layer = next((z for z in g.groups() if z), '1') if g else '1'
    layer = {'ppp': 0, 'pp': 1, 'p': 2, 'mp': 3, 'mf': 4, 'f': 5, 'ff': 6, 'fff': 7}.get(layer) if not layer.isdigit() else int(layer)
    return name, kind, dict(midi=midi, layer=layer, x=x / rms * 0.1)


def choir(sf2):
    """Single long notes of the "Choir Aahs" of a General MIDI soundfont."""
    import mido

    out = []
    for m in range(48, 82, 3):
        with tempfile.TemporaryDirectory() as d:
            mid = mido.MidiFile(ticks_per_beat=480)
            t = mido.MidiTrack()
            mid.tracks.append(t)
            t += [
                mido.Message('program_change', program=52),
                mido.Message('note_on', note=m, velocity=70),
                mido.Message('note_off', note=m, time=480 * 18),
            ]
            mid.save(d + '/a.mid')
            subprocess.run(['fluidsynth', '-ni', '-q', '-R', '0', '-C', '0', '-g', '0.8', '-r', str(SR), '-F', d + '/a.wav', sf2, d + '/a.mid'], check=True, capture_output=True)
            x, _ = sf.read(d + '/a.wav', dtype='float32', always_2d=True)
        x = x[int(np.argmax(np.abs(x).max(1) > 1e-3)) :][: int(SR * 8.8)]
        out.append(dict(midi=float(m), layer=1, x=x / np.sqrt((x[SR // 2 : SR * 2] ** 2).mean()) * 0.1))
    return out


if __name__ == '__main__':
    vsco, piano, sf2, to = sys.argv[1:5]
    jobs = [(n, f, s, k) for n, (p, s, k) in VSCO.items() for f in sorted(glob.glob(os.path.join(vsco, p))) if f.endswith('.wav')]
    jobs += [('piano', f, 0, 'hit') for f in sorted(glob.glob(piano + '/**/*.ogg', recursive=True))]
    bank = {'choir': choir(sf2)}
    with ProcessPoolExecutor(4) as pool:
        for r in pool.map(load, jobs, chunksize=8):
            if r:
                bank.setdefault(r[0], []).append(r[2])
    for n, l in bank.items():
        pitched = [z['midi'] for z in l if z['midi'] is not None]
        print(f'{n:9} {len(l):3} recordings', f'from {min(pitched):.1f} to {max(pitched):.1f}' if pitched else '', 'layers', sorted({z['layer'] for z in l}))
    with open(to, 'wb') as f:
        pickle.dump(bank, f, protocol=4)
