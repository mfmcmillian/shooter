"""Synthesize the three interface cues that are not recordings: combo chime, perfect reload, jam.

  python3 tools/make_audio.py

Everything else in sounds/ (effects, voices, music) is made by tools/make_eleven.py.

Requires numpy, scipy and ffmpeg.
"""
import os
import subprocess
import tempfile

import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 44100
OUT = 'sounds/'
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


if __name__ == '__main__':
    combo(); perfect(); jam()
    print('audio written to', OUT)
