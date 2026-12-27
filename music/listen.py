"""Listens with numbers. Usage: python listen.py <folder with .wav files> [song ...]

Prints for every song how much of the sound belongs to the chord and to the scale, how often the melody is the strongest
note in its range, how the parts grow (dB under the loudest one), the balance from low to high, clicks, and the loudness
around the point where the loop starts again. Stops with an error if something is clearly wrong."""
import os, sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np, soundfile as sf
from scipy.signal import stft

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import render as R

S, SR = R.read_score(), R.SR


def db(x):
    return 20 * np.log10(np.sqrt((x**2).mean()) + 1e-9)


def one(job):
    folder, key = job
    s = S[key]
    y, _ = sf.read(os.path.join(folder, key + '.wav'))
    slot = 60 / s['bpm'] / 4
    bar = 16 * slot
    f, t, z = stft(y.mean(1), SR, nperseg=8192, noverlap=6144)
    power = np.abs(z) ** 2
    good = (f > 60) & (f < 4000)
    midi = 69 + 12 * np.log2(f[good] / 440)
    name = np.round(midi).astype(int) % 12
    level = np.sqrt(power[good])

    chord, wrong = [], []
    scale = {(s['root'] + k) % 12 for k in s['scale']}
    for i, c in enumerate(c for row, _, _ in s['form'] for c in s['chords'][row]):
        now = level[:, (t > (i + 0.15) * bar) & (t < (i + 1) * bar)].mean(1)
        by = np.array([now[name == k].sum() for k in range(12)]) / now.sum()
        chord.append(sum(by[k] for k in {R.pitch(s['scale'], c + d, s['root']) % 12 for d in (0, 2, 4)}))
        wrong.append(sum(by[k] for k in range(12) if k not in scale))

    top = notes = 0
    for p, (row, _, who) in enumerate(s['form']):
        for player, what in who.items():
            if what not in s['tunes'] or player in ('marimba', 'pizz'):
                continue
            for n in s['notes'][row][what]:
                if n['len'] < 4:
                    continue
                m = R.pitch(s['scale'], n['step'], s['seat'][player])
                at = (p * 64 + n['at']) * slot
                now = level[:, (t > at + 0.12) & (t < at + min(n['len'] * slot, 1.5))].mean(1)
                around = (midi > m - 7) & (midi < m + 7)
                notes += 1
                top += abs(midi[around][np.argmax(now[around])] - m) < 0.6

    four = 4 * bar * SR
    parts = [db(y[int(i * four) : int((i + 1) * four)]) for i in range(len(s['form']))]
    total = power.mean(1)
    band = lambda a, b: round(10 * np.log10(total[(f >= a) & (f < b)].sum() / total.sum()))
    jump = np.abs(np.diff(y, axis=0)).max(1)
    clicks = int(((jump > 0.06) & (jump > 14 * np.convolve(jump, np.ones(441) / 441, 'same'))).sum())
    end = int(len(s['form']) * four)
    two = np.zeros((end + len(y), 2))
    two[: len(y)] += y
    two[end:] += y
    seam = [round(db(two[end + int(k * SR / 2) : end + int((k + 1) * SR / 2)])) for k in range(-4, 4)]
    line = (
        f'{key:9} chord {np.mean(chord):4.0%}  outside the scale {np.mean(wrong):4.0%}  melody on top {top}/{notes}  parts {[round(x - max(parts)) for x in parts]}  '
        f'low {band(30, 200)} mid {band(200, 2000)} harsh {band(2000, 5000)} air {band(5000, 16000)}  left and right {np.corrcoef(y.T)[0, 1]:.2f}  clicks {clicks}  loop {seam}'
    )
    # by chance, a chord has 25% of the sound, and 42% is outside the scale
    fine = np.mean(chord) > 0.45 and np.mean(wrong) < 0.28 and top > notes * 0.65 and not clicks and np.corrcoef(y.T)[0, 1] > 0.4
    return line, fine


if __name__ == '__main__':
    folder, keys = sys.argv[1], sys.argv[2:] or list(S)
    with ProcessPoolExecutor(4) as pool:
        all_ = list(pool.map(one, [(folder, k) for k in keys]))
    for line, fine in all_:
        print(line, '' if fine else '  <-- LISTEN TO THIS ONE')
    sys.exit(0 if all(fine for _, fine in all_) else 1)
