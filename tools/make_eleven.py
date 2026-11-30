"""Generate the game's recorded-quality audio with ElevenLabs: sound effects, voice lines and music.

  ELEVENLABS_API_KEY=... python tools/make_eleven.py            # everything that is missing
  ELEVENLABS_API_KEY=... python tools/make_eleven.py sfx voice  # only those groups
  ... --force shot-1 vo-breach                                  # regenerate named assets
  ... --rebuild                                                 # re-master everything from the cached downloads, no API calls

Raw downloads are cached in tools/.work/audio, so a re-run only pays for what is missing. Finished
files go to sounds/ as Ogg Vorbis. Voice lines also write src/voice-lines.ts, which holds each
line's text and length for the subtitles. Requires ffmpeg, numpy and scipy (for the music loops).

Generated clips arrive at very different levels, so every one is mastered here: one-shots are
trimmed to their transient and levelled by their loudest tenth of a second, loops and voice by
their average while sounding, and everything passes a soft limiter.
"""
import json
import os
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request

import numpy as np

API = 'https://api.elevenlabs.io/v1'
KEY = os.environ.get('ELEVENLABS_API_KEY', '')
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, '.work', 'audio')
OUT = 'sounds/'
SR = 44100
REBUILD = False

# name: (prompt, seconds, loop, gain dB)
SFX = {
    'shot-1': ('Single futuristic plasma pistol shot, tight punchy transient, bright energy zap over a low thump, dry, no reverb tail, close', .6, False, 0),
    'shot-2': ('One sci-fi energy handgun shot, snappy laser crack with heavy bass kick, dry and close, very short', .6, False, 0),
    'shot-3': ('Single blaster pistol shot, sharp electric snap and punchy sub thud, dry, short', .6, False, 0),
    'hit-1': ('Energy bolt hits alien flesh, short wet squelchy thud with a sizzle', .5, False, 0),
    'hit-2': ('Plasma round impact on a creature body, quick meaty splat and hiss', .5, False, 0),
    'armor-1': ('Energy bolt ricochets off thick metal armour plate, sharp metallic ping with electric sizzle', .7, False, -2),
    'armor-2': ('Laser shot deflected by a force shield, bright resonant clang and crackle', .7, False, -2),
    'crit-1': ('Critical hit: bright crystalline ping layered over a heavy wet impact, satisfying, short', .6, False, 0),
    'kill-1': ('Small alien creature death screech, short high pitched shriek cut off by a wet burst', 1.0, False, 0),
    'kill-2': ('Alien soldier dies, guttural choking squeal and body thud, short', 1.0, False, 0),
    'kill-3': ('Alien creature vaporised, short shriek dissolving into electric fizz', 1.0, False, 0),
    'hurt-1': ('Heavy blunt impact on body armour with a short pained male grunt, close', .8, False, 0),
    'hurt-2': ('Claw slash across armour and a sharp male gasp of pain, close', .8, False, 0),
    'snarl-1': ('Alien soldier aggressive hissing snarl, short and close', .8, False, -2),
    'snarl-2': ('Alien creature threatening clicking growl, short', .8, False, -2),
    'reload': ('Sci-fi pistol reload: spent energy cell ejects with a hiss, new cell slides in and locks with a click', 1.1, False, 0),
    'loaded': ('Sci-fi weapon armed and ready, short rising power-up chirp ending in a mechanical lock click', .6, False, 0),
    'explosion-1': ('Large sci-fi explosion, deep bass boom, tearing metal debris and electrical crackle', 2.2, False, 0),
    'explosion-2': ('Heavy machine blows up, concussive blast with shrapnel and sparking electricity', 2.2, False, 0),
    'impact': ('Colossal armoured creature slams a metal deck, massive low frequency boom and rattling steel', 1.8, False, 0),
    'charge': ('Ominous alien energy weapon charging, rising hum building to a peak, menacing', 2.6, False, -2),
    'interrupt': ('Energy shield shatters like glass with an electrical discharge and a monstrous pained grunt', 1.4, False, 0),
    'phase': ('Gigantic alien monster enraged roar with a power surge and electrical arcs, cinematic', 2.8, False, 0),
    'alert': ('Deep cinematic sci-fi warning horn, single braam hit with sub bass, ominous', 2.0, False, -2),
    'door': ('Heavy spaceship blast door unlocks and slides open, hydraulic hiss and metal clunk', 2.4, False, 0),
    'whoosh': ('Fast cinematic whoosh transition, airy with a low rumble', 1.4, False, -2),
    'boss-roar': ('Huge alien overlord roar, deep guttural layered growl with metallic resonance, terrifying, cinematic', 3.0, False, 0),
    'boss-death': ('Giant armoured alien dying scream fading into power failure and electrical shutdown', 3.6, False, 0),
    'generator-down': ('Large reactor generator powering down, descending whine, electrical sputter, final clunk', 2.5, False, 0),
    'barrage': ('Several plasma orbs launched in quick sequence, whooshing energy projectiles, sci-fi', 2.0, False, -2),
    'orb-pop': ('Plasma orb bursts with a bright electrical pop and sizzle, short', .7, False, 0),
    'combo-max': ('Triumphant short sci-fi power-up chime, rising and bright', 1.0, False, -3),
    'ui-hover': ('Soft short sci-fi interface hover tick', .5, False, -6),
    'click': ('Crisp sci-fi interface confirm blip, short', .5, False, -3),
    'heartbeat': ('Slow tense heartbeat, muffled low double thumps, steady', 3.0, True, 0),
    'siren': ('Spaceship red alert klaxon, repeating two-tone alarm', 4.0, True, -4),
    'amb-bay': ('Alien laboratory room tone, low machine hum, bubbling liquid tanks, faint electronic beeps', 14, True, -4),
    'amb-control': ('Spaceship control room ambience, deep reactor drone, electrical buzzing, quiet computer chatter', 14, True, -4),
    'amb-arena': ('Vast spaceship command deck ambience, deep ominous sub drone, distant metallic groans', 14, True, -4),
}

SHIP, BOSS = 'ship', 'boss'
VOICES = {
    # Alice, a clear British voice, as the ship's computer; Chuck Miller, deep and raspy, as the Overseer.
    SHIP: ('Xb7hH8MSUJpSbSDYk0k2', {'stability': .72, 'similarity_boost': .8, 'style': .1, 'use_speaker_boost': True},
           'highpass=f=190,lowpass=f=6800,acompressor=threshold=-20dB:ratio=3,aecho=0.8:0.6:42|78:0.2|0.1', -19),
    BOSS: ('HIGUfNOdjuWQwwapnTRW', {'stability': .32, 'similarity_boost': .75, 'style': .65, 'use_speaker_boost': True},
           'asetrate=44100*0.8,aresample=44100,atempo=1.16,flanger=delay=3:depth=2:speed=0.4:width=35,bass=g=6:f=110,'
           'aecho=0.8:0.75:60|120:0.3|0.16', -16.5),
}
# name: (speaker, subtitle text, text sent to the voice if it differs)
LINES = {
    'vo-breach': (SHIP, 'Warning. Specimen Seven has breached containment.'),
    'vo-security': (SHIP, 'Security teams to the capture bay.'),
    'vo-bay-clear': (SHIP, 'Capture bay lost. Sealing the control room.'),
    'vo-lockdown': (SHIP, 'Intruder in the control room. Lockdown engaged.'),
    'vo-cores': (SHIP, 'Caution. Shield cores exposed.'),
    'vo-generator': (SHIP, 'Generator offline.'),
    'vo-lifted': (SHIP, 'Lockdown lifted. Command deck access granted.'),
    'vo-low': (SHIP, 'Specimen vital signs critical.'),
    'vo-armor': (SHIP, 'Overseer armour integrity failing.'),
    'vo-win': (SHIP, 'Overseer life signs: none. Escape pod released. Goodbye, Specimen Seven.'),
    'vo-lose': (SHIP, 'Specimen recaptured. Resuming the experiment.'),
    'vo-boss-intro': (BOSS, 'You were chosen, human. You should feel honoured.'),
    'vo-boss-phase2': (BOSS, 'Enough! Burn.'),
    'vo-boss-phase3': (BOSS, 'I will tear this ship apart before I let you leave!'),
    'vo-boss-final': (BOSS, 'Then you die with me!'),
    'vo-boss-taunt': (BOSS, 'Back in your cage.'),
}

# name: (prompt, generated seconds, loop start, loop target seconds or 0 for a one-shot)
MUSIC = {
    'music-ship': ('Tense cinematic sci-fi infiltration score. Dark pulsing synth bass arpeggio, tight electronic percussion, eerie alien pads, '
                   'steady 110 bpm groove that never drops out. Instrumental, no vocals, no intro, no ending.', 110, 8, 84),
    'music-boss': ('Epic aggressive boss battle music. Hybrid orchestral and industrial electronic: pounding war drums, distorted synth bass, '
                   'staccato strings, brass stabs and choir hits, relentless 150 bpm. Instrumental, no vocals, no intro, no fade out.', 110, 8, 84),
    'music-menu': ('Ominous cinematic sci-fi title theme. Slow deep drones, distant alien choir, sparse piano notes and a low brass swell, '
                   'mysterious and foreboding. Instrumental, no vocals.', 70, 6, 50),
    'win': ('Triumphant heroic cinematic victory fanfare, full orchestra with synth, bold brass melody, short with a resolved final chord.', 10, 0, 0),
    'lose': ('Dark defeated cinematic sting, descending low brass and a fading ominous drone, ends in silence.', 10, 0, 0),
}


def post(path, body, out):
    request = urllib.request.Request(API + path, method='POST', data=json.dumps(body).encode(),
                                     headers={'xi-api-key': KEY, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(request, timeout=600) as response, open(out, 'wb') as f:
            f.write(response.read())
        return True
    except urllib.error.HTTPError as error:
        print(f'  FAILED {os.path.basename(out)}: {error.code} {error.read().decode()[:300]}', flush=True)
        return False


def ffmpeg(*args):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *args], check=True)


def seconds(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


def wanted(name, target, force):
    return REBUILD or name in force or not os.path.exists(target)


def decode(path, chain=None):
    args = ['ffmpeg', '-v', 'error', '-i', path]
    if chain:
        args += ['-af', chain]
    raw = subprocess.run(args + ['-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)


def window_rms(x, seconds):
    n = max(1, int(seconds * SR))
    total = np.concatenate([[0], np.cumsum(x * x)])
    return np.sqrt(np.maximum(0, total[n:] - total[:-n]) / n) if len(x) > n else np.array([np.sqrt(np.mean(x * x))])


def limit(x, knee=.7, ceiling=.97):
    """Soft limiter: linear below the knee, then a curve that never passes the ceiling."""
    span = ceiling - knee
    over = np.abs(x) > knee
    y = x.copy()
    y[over] = np.sign(x[over]) * (knee + span * np.tanh((np.abs(x[over]) - knee) / span))
    return y


def write(x, target, quality=4):
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
        path = tmp.name
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libvorbis', '-q:a', str(quality), target],
                   input=pcm.tobytes(), check=True)
    os.unlink(path)


def db(value):
    return 10 ** (value / 20)


def master_one_shot(x, length, gain):
    # Start on the transient, so the sound lands on the frame that asked for it.
    loud = np.nonzero(np.abs(x) > np.abs(x).max() * db(-36))[0]
    x = x[max(0, loud[0] - int(.004 * SR)):][:int(length * SR)]
    fade = min(len(x), int(.08 * SR))
    x[-fade:] *= np.linspace(1, 0, fade)
    return limit(x * db(-10 + gain) / window_rms(x, .1).max())


def master_sounding(x, target):
    """Level by the average of the parts that are actually sounding, so pauses do not count."""
    frames = window_rms(x, .05)[::int(.05 * SR)]
    active = frames[frames > frames.max() * db(-30)]
    return limit(x * db(target) / np.sqrt(np.mean(active ** 2)))


def make_sfx(force):
    for name, (prompt, length, loop, gain) in SFX.items():
        target = OUT + name + '.ogg'
        if not wanted(name, target, force):
            continue
        raw = os.path.join(RAW, name + '.mp3')
        if name in force or not os.path.exists(raw):
            body = {'text': prompt, 'duration_seconds': length, 'prompt_influence': .55}
            if loop:
                body.update({'loop': True, 'model_id': 'eleven_text_to_sound_v2'})
            if not post('/sound-generation?output_format=mp3_44100_128', body, raw):
                if not loop or not post('/sound-generation?output_format=mp3_44100_128', {'text': prompt + ', seamless loop', 'duration_seconds': length, 'prompt_influence': .55}, raw):
                    continue
        x = decode(raw)
        # A loop keeps its exact length; only the level changes.
        write(master_sounding(x, -17 + gain) if loop else master_one_shot(x, length, gain), target)
        print(f'sfx {name}: {seconds(target):.2f} s', flush=True)


def make_voice(force):
    manifest = {}
    for name, entry in LINES.items():
        speaker, text = entry[0], entry[1]
        spoken = entry[2] if len(entry) > 2 else text
        target = OUT + name + '.ogg'
        voice, settings, chain, level = VOICES[speaker]
        if wanted(name, target, force):
            raw = os.path.join(RAW, name + '.mp3')
            if name in force or not os.path.exists(raw):
                if not post(f'/text-to-speech/{voice}?output_format=mp3_44100_128', {'text': spoken, 'model_id': 'eleven_multilingual_v2', 'voice_settings': settings}, raw):
                    continue
            write(master_sounding(decode(raw, 'silenceremove=start_periods=1:start_threshold=-45dB,' + chain), level), target)
            print(f'voice {name}: {seconds(target):.2f} s', flush=True)
        if os.path.exists(target):
            manifest[name] = (speaker, text, round(seconds(target), 2))
    rows = '\n'.join(f"  '{name}': {{ speaker: '{speaker}', text: {json.dumps(text)}, seconds: {length} }}," for name, (speaker, text, length) in manifest.items())
    with open('src/voice-lines.ts', 'w', newline='\n') as f:
        f.write('// Written by tools/make_eleven.py: each recorded line, who says it, and how long it runs.\n'
                "export type Speaker = 'ship' | 'boss'\n"
                'export const VOICE_LINES = {\n' + rows + '\n} as const\n'
                'export type VoiceLine = keyof typeof VOICE_LINES\n')
    print(f'voice manifest: {len(manifest)} lines', flush=True)


def make_music(force):
    sys.path.insert(0, HERE)
    from make_audio import music_loop
    for name, (prompt, length, start, target_length) in MUSIC.items():
        target = OUT + name + '.ogg'
        if not wanted(name, target, force):
            continue
        raw = os.path.join(RAW, name + '.mp3')
        if name in force or not os.path.exists(raw):
            if not post('/music?output_format=mp3_44100_128', {'prompt': prompt, 'music_length_ms': length * 1000}, raw):
                continue
        if target_length:
            music_loop(raw, name, start, target_length)
        else:
            ffmpeg('-i', raw, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,loudnorm=I=-15:TP=-1.5', '-ac', '2', '-ar', '44100', '-c:a', 'libvorbis', '-q:a', '4', target)
        print(f'music {name}: {seconds(target):.2f} s, {os.path.getsize(target) / 1024:.0f} KB', flush=True)


if __name__ == '__main__':
    if not KEY:
        sys.exit('ELEVENLABS_API_KEY is not set')
    os.makedirs(RAW, exist_ok=True)
    args = sys.argv[1:]
    if '--rebuild' in args:
        REBUILD = True
        args.remove('--rebuild')
    force = set(args[args.index('--force') + 1:]) if '--force' in args else set()
    groups = [a for a in (args[:args.index('--force')] if '--force' in args else args)] or ['sfx', 'voice', 'music']
    if 'sfx' in groups:
        make_sfx(force)
    if 'voice' in groups:
        make_voice(force)
    if 'music' in groups:
        make_music(force)
    print('DONE audio', flush=True)
