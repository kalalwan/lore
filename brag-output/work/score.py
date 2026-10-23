# Score + sound design for the lore launch video, written as one piece.
# Key: A minor / C major. Grid: 16th = 0.2 s (75 BPM); every cut in the video lands on this grid.
import numpy as np, wave, sys
from scipy.signal import butter, sosfilt, fftconvolve

SR = 48000
DUR = 26.4
N = int(SR * DUR)
rng = np.random.default_rng(7)
L = np.zeros(N); R = np.zeros(N)
CUTS = [2.8, 6.8, 11.0, 15.8, 20.2, 23.6]
SECTIONS = [(0, 2.8), (2.8, 6.8), (6.8, 11.0), (11.0, 15.8), (15.8, 20.2), (20.2, 23.6), (23.6, DUR)]

def hz(m): return 440 * 2 ** ((m - 69) / 12)
def lp(x, f, o=2): return sosfilt(butter(o, f, 'low', fs=SR, output='sos'), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, 'high', fs=SR, output='sos'), x)
def bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo, hi], 'band', fs=SR, output='sos'), x)
def add(sig, t0, gain=1.0, pan=0.0, bus=None):
    i0 = int(t0 * SR)
    if i0 >= N: return
    sig = sig[: N - i0] * gain
    l = np.cos((pan + 1) * np.pi / 4); r = np.sin((pan + 1) * np.pi / 4)
    (bus or (L, R))[0][i0:i0 + len(sig)] += sig * l * 1.414
    (bus or (L, R))[1][i0:i0 + len(sig)] += sig * r * 1.414
def env(n, a, d, s=0.0, r=None):
    t = np.arange(n) / SR
    e = np.minimum(1, t / max(a, 1e-4))
    if r is None:
        e = e * np.exp(-np.maximum(0, t - a) / max(d, 1e-4))
    return e
def tt(sec): return np.arange(int(sec * SR)) / SR

# separate buses so the pad can be ducked by the kick and everything shares one reverb
padL, padR = np.zeros(N), np.zeros(N)
verbL, verbR = np.zeros(N), np.zeros(N)
PAD = (padL, padR); VERB = (verbL, verbR)

# ── chords per section (MIDI) ──
CH = [
    [45, 57, 60, 64, 67, 71],  # Am9 (S1 hook)
    [41, 53, 57, 60, 64, 67],  # Fmaj9 (reveal)
    [48, 55, 59, 62, 64, 67],  # Cmaj9 (direct it)
    [43, 55, 59, 62, 64, 69],  # G6/9 (watch it)
    [45, 57, 60, 64, 67, 71],  # Am9 (it keeps up — climax)
    [41, 53, 57, 60, 64, 69],  # Fmaj7#11-ish (everything else)
    [48, 55, 59, 62, 64, 67],  # Cmaj9 (outro, resolve)
]
ROOT = [c[0] for c in CH]

# ── pad: detuned saws through a slow filter, crossfaded at each cut ──
for k, ((a, b), chord) in enumerate(zip(SECTIONS, CH)):
    a0 = max(0, a - 0.15); b0 = min(DUR, b + 0.35)
    t = tt(b0 - a0)
    sig = np.zeros_like(t)
    for m in chord[1:]:
        for det in (-0.07, 0.0, 0.07):
            f = hz(m + det)
            ph = rng.uniform(0, 1)
            saw = 2 * ((t * f + ph) % 1) - 1
            sig += saw * 0.11
        sig += np.sin(2 * np.pi * hz(m) * t) * 0.12
    cutoff = 900 if k in (0, 6) else 1500 if k in (4,) else 1200
    sig = lp(sig, cutoff, 2)
    e = np.minimum(1, t / 0.35) * np.minimum(1, (b0 - a0 - t) / 0.45)
    if k == 0: e *= np.minimum(1, t / 1.2)
    lvl = [0.26, 0.22, 0.22, 0.20, 0.24, 0.22, 0.24][k]
    add(sig * e, a0, lvl, -0.25, PAD); add(sig * e, a0, lvl, 0.25, PAD)
    add(sig * e, a0, lvl * 0.5, 0, VERB)

# ── sub bass: root, from the reveal on ──
for k, (a, b) in enumerate(SECTIONS):
    if k == 0: continue
    t = tt(b - a + 0.1)
    f = hz(ROOT[k] - 12 if ROOT[k] > 44 else ROOT[k])
    sub = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(4 * np.pi * f * t)
    e = np.minimum(1, t / 0.08) * np.minimum(1, (b - a + 0.1 - t) / 0.12)
    if k >= 2 and k <= 5:  # pulse on 8ths for drive
        pulse = 0.55 + 0.45 * np.exp(-((t % 0.4) / 0.16))
        e = e * pulse
    add(lp(sub, 200) * e, a, 0.12 if k != 6 else 0.10)

# ── drums ──
def kick():
    t = tt(0.45)
    f = 45 + 95 * np.exp(-t / 0.035)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-t / 0.16) + 0.15 * hp(rng.standard_normal(len(t)), 3000) * np.exp(-t / 0.004)
def hat(open_=False):
    t = tt(0.18 if open_ else 0.05)
    return hp(rng.standard_normal(len(t)), 8000) * np.exp(-t / (0.05 if open_ else 0.012))
def snare():
    t = tt(0.3)
    body = np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.05)
    noise = bp(rng.standard_normal(len(t)), 1500, 7000) * np.exp(-t / 0.09)
    return body * 0.5 + noise * 0.7
K = kick(); duck = np.ones(N)
kick_times = [round(2.8 + 0.8 * i, 3) for i in range(int((23.6 - 2.8) / 0.8) + 1) if 2.8 + 0.8 * i < 23.5]
for kt in kick_times:
    lvl = 0.30 if kt < 6.8 else 0.36
    add(K, kt, lvl)
    i0 = int(kt * SR); n = int(0.32 * SR)
    duck[i0:i0 + n] = np.minimum(duck[i0:i0 + n], 1 - 0.45 * np.exp(-np.arange(min(n, N - i0)) / SR / 0.12))
for i in range(int((23.6 - 6.8) / 0.2)):
    ht = 6.8 + 0.2 * i
    acc = (i % 2 == 1)
    add(hat(open_=(i % 8 == 6)), ht, 0.05 if acc else 0.028, 0.35)
for i in range(int((23.6 - 15.8) / 1.6) + 1):
    st = 15.8 + 0.8 + 1.6 * i
    if st < 23.4:
        add(snare(), st, 0.13, -0.1); add(snare(), st, 0.06, 0, VERB)

# ── arpeggio (A minor pentatonic), watch-it and keeps-up sections ──
PENT = [57, 60, 62, 64, 67, 69, 72, 74, 76]
def pluck(m, dur=0.35, bright=1.0):
    t = tt(dur)
    f = hz(m)
    s = np.sign(np.sin(2 * np.pi * f * t)) * 0.3 + np.sin(2 * np.pi * f * t)
    s = lp(s, 2500 * bright)
    return s * np.exp(-t / 0.09) * np.minimum(1, t / 0.003)
pat = [0, 2, 4, 6, 4, 2, 5, 3]
for i in range(int((20.2 - 11.0) / 0.2)):
    at = 11.0 + 0.2 * i
    if 14.6 <= at < 15.8: continue  # make room for the riser
    m = PENT[pat[i % len(pat)]] + (5 if at >= 15.8 else 0) - (2 if 12.6 <= at < 14.2 else 0)
    add(pluck(m), at, 0.055, 0.45 if i % 2 else -0.45)
    add(pluck(m), at + 0.3, 0.02, 0, VERB)  # dotted echo into the reverb

# ── transitions ──
def whoosh(d=0.7, lo=300, hi=4500):
    t = tt(d); n = rng.standard_normal(len(t))
    out = np.zeros_like(t); seg = int(0.02 * SR)
    for j in range(0, len(t), seg):  # swept band-pass
        c = lo * (hi / lo) ** (min(1, j / len(t)) ** 0.7)
        out[j:j + seg] = bp(n[max(0, j - 2048):j + seg], c * 0.7, min(c * 1.4, SR / 2 - 100))[-len(out[j:j + seg]):]
    e = np.sin(np.pi * np.minimum(1, t / d)) ** 1.6
    return out * e
for c in [2.8, 6.8, 11.0, 20.2, 23.6]:
    w = whoosh()
    add(w, c - 0.38, 0.11, -0.3); add(w, c - 0.38, 0.06, 0, VERB)

# riser into "it keeps up", then the impact on the cut
t = tt(1.2)
noise = rng.standard_normal(len(t))
r = np.zeros_like(t); seg = int(0.02 * SR)
for j in range(0, len(t), seg):
    c = 400 * (8000 / 400) ** (j / len(t))
    r[j:j + seg] = bp(noise[max(0, j - 2048):j + seg], c * 0.8, min(c * 1.25, 23000))[-len(r[j:j + seg]):]
r *= (t / 1.2) ** 2
tone = np.sin(2 * np.pi * np.cumsum(hz(57) * 2 ** (t / 1.2)) / SR) * (t / 1.2) ** 2.5
add(r, 14.6, 0.16); add(tone, 14.6, 0.05); add(r, 14.6, 0.08, 0, VERB)
t = tt(1.6)
boom = np.sin(2 * np.pi * np.cumsum(hz(33) * (1 + 1.5 * np.exp(-t / 0.05))) / SR) * np.exp(-t / 0.5)
crash = hp(rng.standard_normal(len(t)), 4000) * np.exp(-t / 0.35)
add(boom, 15.8, 0.42); add(crash, 15.8, 0.05); add(crash, 15.8, 0.08, 0, VERB)

# ── UI sounds, tuned and quiet ──
def click(seed):
    g = np.random.default_rng(seed)
    t = tt(0.03)
    s = hp(g.standard_normal(len(t)), 2500) * np.exp(-t / 0.004) + np.sin(2 * np.pi * (1800 + g.uniform(-200, 200)) * t) * np.exp(-t / 0.006) * 0.4
    return s
def blip(m, d=0.25, lvl=1.0):
    t = tt(d); f = hz(m)
    return (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(4 * np.pi * f * t)) * np.exp(-t / (d / 4)) * np.minimum(1, t / 0.002) * lvl
def bell(m, d=2.5):
    t = tt(d); f = hz(m); s = np.zeros_like(t)
    for p, a, dec in [(1, 1, 0.9), (2.0, 0.5, 0.5), (3.01, 0.25, 0.3), (4.2, 0.12, 0.2)]:
        s += a * np.sin(2 * np.pi * f * p * t) * np.exp(-t / dec)
    return s * np.minimum(1, t / 0.003)
# the counter rolling up to 18,472: ticks that slow as it lands, then a low hit
tk = 0.2
while tk < 1.08:
    prog = (tk - 0.2) / 0.9
    add(blip(81 + int(prog * 7), 0.06), tk, 0.022, 0.15)
    tk += 0.03 + 0.09 * prog ** 2
t_ = tt(1.4)
add(np.sin(2 * np.pi * np.cumsum(hz(33) * (1 + 0.8 * np.exp(-t_ / 0.06))) / SR) * np.exp(-t_ / 0.45), 1.1, 0.28)
add(bell(69, 2.0), 1.1, 0.05); add(bell(69, 2.0), 1.1, 0.06, 0, VERB)
# typing: "lore" in the reveal
for i in range(4): add(click(10 + i), 3.35 + i * 0.08, 0.05, 0.2)
add(click(99), 3.78, 0.07, 0.2)
# typing the instruction (61 chars over 1.5 s)
for i in range(61): add(click(100 + i), 7.55 + i * (1.5 / 61), 0.032 + 0.008 * (i % 3 == 0), 0.2)
add(click(300), 9.15, 0.07, 0.2)
# eight lessons struck through: a soft descending run on the pentatonic
for i in range(8): add(blip(PENT[7 - (i % 8)] + 12, 0.2), 9.3 + i * 0.05, 0.03, 0.3)
add(blip(76, 0.6), 9.75, 0.07, -0.2); add(blip(76, 0.6), 9.75, 0.05, 0, VERB)
# the diff typed in, then `lore update`
for i in range(46): add(click(400 + i), 16.5 + i * (0.65 / 46), 0.026, 0.2)
for i in range(11): add(click(500 + i), 17.15 + i * (0.3 / 11), 0.04, 0.2)
add(click(600), 17.55, 0.06, 0.2)
for j in range(7): add(blip(69 + [0, 3, 5, 7, 10, 12, 15][j], 0.12), 17.6 + j * 0.12 + (0.25 if j >= 4 else 0), 0.018, -0.2)
# the one scene that re-renders
add(bell(81, 2.8), 18.45, 0.10, 0.1); add(bell(88, 2.4), 18.47, 0.05, -0.1); add(bell(81, 2.8), 18.45, 0.09, 0, VERB)
# web app cards + chips
for i, at in enumerate([20.3, 20.45, 20.6]): add(whoosh(0.45, 600, 6000), at - 0.1, 0.05, [-0.5, 0.5, 0][i])
for i, m in enumerate([69, 72, 74, 76, 79]): add(pluck(m + 12, 0.5, 1.4), 20.85 + i * 0.09, 0.07, -0.4 + i * 0.2); add(pluck(m + 12, 0.5), 20.85 + i * 0.09, 0.04, 0, VERB)
# logo
add(bell(72, 3.5), 23.7, 0.11); add(bell(79, 3.2), 23.72, 0.06, -0.2); add(bell(88, 3.0), 23.74, 0.04, 0.2); add(bell(72, 3.5), 23.7, 0.12, 0, VERB)
add(K, 23.6, 0.45); add(boom * 0.6, 23.6, 0.25)

# ── mix ──
padL *= duck; padR *= duck
L += padL; R += padR
ir_t = np.arange(int(2.6 * SR)) / SR
ir = rng.standard_normal((2, len(ir_t))) * np.exp(-ir_t / 0.75)
ir = np.array([lp(hp(ch, 200), 6000) for ch in ir]); ir /= np.abs(ir).sum(axis=1, keepdims=True) ** 0.5 * 30
wetL = fftconvolve(verbL + (padL * 0.25), ir[0])[:N]; wetR = fftconvolve(verbR + (padR * 0.25), ir[1])[:N]
L += wetL * 0.9; R += wetR * 0.9
mix = np.stack([L, R])
mix = hp(mix, 28)
fade = np.ones(N); nf = int(0.7 * SR); fade[-nf:] = np.linspace(1, 0, nf) ** 1.5
fi = int(0.06 * SR); fade[:fi] = np.linspace(0, 1, fi)
mix *= fade
mix = np.tanh(mix * 1.1) / np.tanh(1.1)
mix *= 0.89 / np.max(np.abs(mix))
out = (mix.T * 32767).astype(np.int16)
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(out.tobytes())
print('peak', np.max(np.abs(mix)), 'rms dB', 20 * np.log10(np.sqrt(np.mean(mix ** 2))))
