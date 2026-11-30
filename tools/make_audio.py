"""Build the audio added in the game-feel pass.

  python3 tools/make_audio.py            # short feedback cues, synthesized
  python3 tools/make_audio.py --catalog  # also fetch and cut the Decentraland catalog clips

Feedback cues (headshot ping, kill thump, combo chime, perfect reload, jam, transition whoosh) are
synthesized: they are interface sounds and never pretend to be a recording.

Music and the heavier effects come from the official Decentraland Creator Hub asset packs, which
are free to use in Decentraland scenes. The two music tracks are five minutes long; this script
cuts a loop from each one, choosing the loop length at which the music best repeats itself, and
crossfades the seam so the loop has no click.

Requires numpy, scipy and ffmpeg.
"""
import os
import subprocess
import sys
import tempfile

import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 44100
OUT = 'sounds/'
CATALOG = 'https://builder-items.decentraland.org/contents/'
rng = np.random.default_rng(11)


def t_axis(seconds):
    return np.arange(int(seconds * SR)) / SR


def decay(seconds, tau):
    return np.exp(-t_axis(seconds) / tau)


def noise(seconds):
    return rng.uniform(-1, 1, int(seconds * SR))


def band(x, low, high):
    sos = signal.butter(2, [low, high], btype='band', fs=SR, output='sos')
    return signal.sosfilt(sos, x)


def sweep(seconds, start, end, curve=1.0):
    t = t_axis(seconds) / seconds
    freq = start + (end - start) * t ** curve
    return np.sin(2 * np.pi * np.cumsum(freq) / SR)


def place(mix, part, at):
    start = int(at * SR)
    end = min(len(mix), start + len(part))
    mix[start:end] += part[:end - start]


def bell(freq, seconds, tau, partials=((1, 1), (2, .3), (3, .1))):
    t = t_axis(seconds)
    return sum(a * np.sin(2 * np.pi * freq * k * t) for k, a in partials) * np.exp(-t / tau)


def finish(name, x, peak=.8, fade=.01):
    x = x / (np.abs(x).max() + 1e-9) * peak
    n = int(fade * SR)
    x[-n:] *= np.linspace(1, 0, n)
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f:
        wavfile.write(f.name, SR, (x * 32767).astype(np.int16))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f.name, '-c:a', 'libvorbis', '-q:a', '4', OUT + name + '.ogg'], check=True)
    os.unlink(f.name)


def crit():
    """Headshot: a bright metallic ping over a short, low body."""
    mix = np.zeros(int(.38 * SR))
    for ratio, tau, amp in ((1, .09, 1), (2.76, .06, .55), (5.4, .04, .3), (8.93, .025, .16)):
        place(mix, amp * np.sin(2 * np.pi * 1320 * ratio * t_axis(.36)) * decay(.36, tau), 0)
    place(mix, band(noise(.03), 3000, 12000) * decay(.03, .006) * .9, 0)
    place(mix, sweep(.09, 150, 60) * decay(.09, .03) * .8, 0)
    finish('crit', mix)


def kill():
    """Guard down: a low thump with a wet burst and a falling tone."""
    mix = np.zeros(int(.55 * SR))
    place(mix, sweep(.4, 190, 42, .6) * decay(.4, .11) * 1.1, 0)
    place(mix, band(noise(.22), 280, 2600) * decay(.22, .05) * .7, 0)
    place(mix, band(noise(.2), 500, 4200) * decay(.2, .06) * .45, .045)
    place(mix, sweep(.3, 720, 180, .5) * decay(.3, .08) * .3, .01)
    finish('kill', np.tanh(mix * 1.6))


def combo():
    """Multiplier up: two rising notes with a short echo."""
    mix = np.zeros(int(.55 * SR))
    for freq, at in ((880, 0), (1318.5, .085)):
        note = bell(freq, .3, .11)
        place(mix, note, at)
        place(mix, note * .28, at + .13)
    finish('combo', mix, .7)


def perfect():
    """Perfect reload: the slide locks, then three rising notes with air on top."""
    mix = np.zeros(int(.7 * SR))
    place(mix, band(noise(.05), 800, 3200) * decay(.05, .012) * .9, 0)
    place(mix, sweep(.06, 240, 120) * decay(.06, .02) * .6, 0)
    for i, freq in enumerate((1174.7, 1480, 1760)):
        place(mix, bell(freq, .45, .16) * .8, .03 + i * .055)
    place(mix, band(noise(.5), 6000, 11000) * decay(.5, .14) * .12, .05)
    finish('perfect', mix, .75)


def jam():
    """Mistimed reload: a dull clank and a short buzz."""
    mix = np.zeros(int(.32 * SR))
    for ratio, amp in ((1, 1), (1.47, .7), (2.09, .5), (2.56, .35)):
        place(mix, amp * np.sin(2 * np.pi * 215 * ratio * t_axis(.2)) * decay(.2, .035), 0)
    place(mix, band(noise(.1), 400, 1600) * decay(.1, .025) * .8, 0)
    buzz = signal.square(2 * np.pi * 92 * t_axis(.13)) * np.hanning(int(.13 * SR)) * .22
    place(mix, band(buzz, 80, 900), .05)
    finish('jam', mix, .7)


def whoosh():
    """Room transition: filtered noise that sweeps up and falls away."""
    seconds = 1.7
    n = int(seconds * SR)
    src = noise(seconds)
    t = np.arange(n) / n
    cutoff = 220 + 2600 * np.sin(np.pi * t) ** 2
    low = band_state = 0.0
    out = np.zeros(n)
    q = .35
    for i in range(n):
        f = 2 * np.sin(np.pi * cutoff[i] / SR)
        low += f * band_state
        high = src[i] - low - q * band_state
        band_state += f * high
        out[i] = band_state
    out *= np.sin(np.pi * t) ** 1.5
    place(out, sweep(1.2, 55, 38) * np.hanning(int(1.2 * SR)) * .5, .2)
    finish('whoosh', out, .7, .05)


def fetch(cid, path):
    subprocess.run(['curl', '-sfL', '-m', '120', '-o', path, CATALOG + cid], check=True)


def decode(path):
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', path, '-ar', str(SR), '-ac', '2', f.name], check=True)
    rate, data = wavfile.read(f.name)
    os.unlink(f.name)
    return data.astype(np.float64) / 32768


def best_loop(x, start, target, search=6.0, window=8.0):
    """Loop length near `target` seconds at which the music lines up with its own start."""
    mono = x.mean(axis=1)
    hop = 441
    frames = np.abs(signal.stft(mono, SR, nperseg=1764, noverlap=1764 - hop)[2])
    flux = np.maximum(0, np.diff(frames, axis=1)).sum(axis=0)
    flux = (flux - flux.mean()) / (flux.std() + 1e-9)
    per = SR / hop
    a = int(start * per)
    w = int(window * per)
    head = flux[a:a + w]
    best, best_score = target, -1e9
    for lag in range(int((target - search) * per), int((target + search) * per)):
        tail = flux[a + lag:a + lag + w]
        if len(tail) < w:
            break
        score = float(np.dot(head, tail)) / w
        if score > best_score:
            best, best_score = lag / per, score
    return best, best_score


def music_loop(source, name, start, target, fade=3.0):
    x = decode(source)
    length, score = best_loop(x, start, target)
    a, n, f = int(start * SR), int(length * SR), int(fade * SR)
    seg = x[a:a + n + f].copy()
    ramp = np.linspace(0, 1, f)[:, None]
    # Equal-power crossfade: the loop's first seconds blend out of the audio that follows its end.
    seg[:f] = seg[:f] * np.sqrt(ramp) + seg[n:n + f] * np.sqrt(1 - ramp)
    out = seg[:n]
    out = out / (np.abs(out).max() + 1e-9) * .89
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        wavfile.write(tmp.name, SR, (out * 32767).astype(np.int16))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp.name, '-c:a', 'libvorbis', '-q:a', '2', OUT + name + '.ogg'], check=True)
    os.unlink(tmp.name)
    print(f'{name}: {length:.2f} s loop from {start:.0f} s (self-similarity {score:.2f})')


def one_shot(source, name, gain_db=0.0, trim=None):
    args = ['ffmpeg', '-v', 'error', '-y', '-i', source]
    if trim:
        args += ['-t', str(trim)]
    args += ['-af', f'volume={gain_db}dB', '-ac', '1', '-c:a', 'libvorbis', '-q:a', '4', OUT + name + '.ogg']
    subprocess.run(args, check=True)


def catalog():
    with tempfile.TemporaryDirectory() as tmp:
        def get(cid, file):
            path = os.path.join(tmp, file)
            fetch(cid, path)
            return path
        # "Sci-Fi Adventure 2": the steadier track, for the approach rooms and the menu.
        music_loop(get('bafybeiekvrs6hgau63k4bwcnyqgw7wqettpnrlqeoz6e2mjlwxlw6u4fee', 'adventure2.mp3'), 'music-ship', 70, 96)
        # "Sci-Fi Adventure 1": faster and heavier, for the Overseer.
        music_loop(get('bafybeic4vat46w5it6ehddxjfsrs24nudw5lhqrufmsamqafsul4xbrtre', 'adventure1.mp3'), 'music-boss', 62, 72)
        one_shot(get('bafkreigc4xzu3bo3zyqq3tc6t3ciosgevpgq54oza26aukphjvbqozwbn4', 'explosion.mp3'), 'explosion')
        one_shot(get('bafkreigsbmn4irzhgeeodmisbab4plhqkez6sau4vvgjcriej27yurnpxu', 'door.mp3'), 'door')
        one_shot(get('bafkreiddpbqdki2qkenqe4dfxk7gnx7tumuklyj5g2iar3nghkjyypobuq', 'gameover.mp3'), 'lose')
        one_shot(get('bafkreifzmhe2n6lslneawyejfdurlk43oiuqygt523fva7k46irgahlwza', 'button.mp3'), 'click')
        one_shot(get('bafkreiat5ij5buolim3hcsgknmiq4a4zguahlcsy7axobq4e3mx7dicot4', 'siren.mp3'), 'siren', trim=6.5)


if __name__ == '__main__':
    crit(); kill(); combo(); perfect(); jam(); whoosh()
    if '--catalog' in sys.argv:
        catalog()
    print('audio written to', OUT)
