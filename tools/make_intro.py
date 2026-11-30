"""Build the intro video, videos/abducted-intro.mp4, and the stills shown if it cannot play.

  ELEVENLABS_API_KEY=... python tools/make_intro.py      # fetch the score if it is missing, then build
  python tools/make_intro.py                              # rebuild from what is already downloaded
  python tools/make_intro.py --narrated out.mp4           # the trailer cut: a narrator and captions, written to out.mp4

The picture is four generated shots of 6.5 seconds each and a 4-second title card: 30 seconds at
24 frames a second, which is INTRO_SECONDS in src/presentation.ts and CUTS below. The shots are not
in the repository; they are expected at tools/.work/intro/shot-1.mp4 to shot-4.mp4, with the caption
font in tools/.work/fonts. The narration and the score come from ElevenLabs and are cached beside
the shots, so a rebuild costs nothing. Everything else on the soundtrack is the game's own sounds.

The game's intro has no words: the picture tells the story, and the ship's computer speaks as the
first room opens. The narrated cut is for use outside the game. Each of its lines is requested with
character timings, so a caption appears as its phrase is spoken, and captions stay inside the middle
of the frame because a narrow screen crops the sides. Requires ffmpeg.
"""
import base64
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request

API = 'https://api.elevenlabs.io/v1'
KEY = os.environ.get('ELEVENLABS_API_KEY', '')
WORK = 'tools/.work/intro/'
FONT = 'tools/.work/fonts/saira-condensed-900.ttf'
OUT = 'videos/abducted-intro.mp4'
FPS, SHOT, TITLE = 24, 6.5, 4.0
CUTS = [SHOT * i for i in range(1, 5)]
LENGTH = CUTS[-1] + TITLE

# Brian, a deep American voice, as the narrator.
VOICE = 'nPczCjzI2devNBz1zQrb'
VOICE_SETTINGS = {'stability': .42, 'similarity_boost': .8, 'style': .5, 'use_speaker_boost': True}
# When each line starts, then its phrases as (spoken, caption). A phrase with no caption is only heard.
LINES = [
    (.7, [('You were taken in the night.', 'YOU WERE TAKEN IN THE NIGHT.'),
          ('Pulled from Earth by something not of this world.', 'PULLED FROM EARTH BY SOMETHING NOT OF THIS WORLD.')]),
    (7.0, [('You woke aboard their ship.', 'YOU WOKE ABOARD THEIR SHIP.'),
           ('A specimen. Subject zero seven.', 'A SPECIMEN. SUBJECT 07.')]),
    (13.5, [('Their Overseer has seen enough.', 'THEIR OVERSEER HAS SEEN ENOUGH.'),
            ('The invasion of Earth begins.', 'THE INVASION OF EARTH BEGINS.')]),
    (19.9, [('But containment has failed.', 'BUT CONTAINMENT HAS FAILED.'),
            ('Fight your way out. Cut the power.', 'FIGHT YOUR WAY OUT. CUT THE POWER.'),
            ('Bring him down.', 'BRING HIM DOWN.')]),
    (26.6, [('Abducted. Containment Breach.', None)]),
]
MUSIC = ('Epic cinematic sci-fi movie trailer score, dark and ominous. Opens on a deep sub drone and an eerie alien synth tone, '
         'then builds steadily with pounding taiko drums, low brass braams and rising strings to one massive climactic hit '
         'near the end, followed by a ringing tail. Instrumental, no vocals.')
# The score's two opening hits and its climax land on the cuts when it starts this late.
MUSIC_AT = .5
# (file, start, length or None for the whole sound, volume). Sounds shorter than their length are looped.
SOUNDS = [
    ('abducted-beam-hum.mp3', 0, 6.5, .55), ('whoosh.ogg', 6.2, None, .6),
    ('lab-bubbling.wav', 6.5, 6.5, 1.0), ('charge.ogg', 10.5, None, .5), ('impact.ogg', 13.0, None, .7),
    ('amb-arena.ogg', 13.0, 6.5, .6), ('explosion-1.ogg', 19.5, None, .6),
    ('siren.ogg', 19.5, 6.5, .2),
    ('shot-1.ogg', 20.4, None, .32), ('shot-2.ogg', 21.3, None, .32), ('shot-3.ogg', 22.2, None, .32),
    ('shot-1.ogg', 23.1, None, .32), ('shot-2.ogg', 24.0, None, .32), ('shot-3.ogg', 24.9, None, .32),
    ('alert.ogg', 26.0, None, 1.0), ('impact.ogg', 26.0, None, .8), ('music-menu.ogg', 25.8, 4.2, .9),
]


def post(path, body):
    request = urllib.request.Request(API + path, method='POST', data=json.dumps(body).encode(),
                                     headers={'xi-api-key': KEY, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(request, timeout=600) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        sys.exit(f'ElevenLabs refused {path.split("?")[0]}: {error.code} {error.read().decode()[:300]}')


def fetch(narrated):
    """Download whatever narration and music is not cached yet."""
    missing = [i for i in range(len(LINES)) if not os.path.exists(f'{WORK}vo-{i}.json')] if narrated else []
    if not os.path.exists(WORK + 'music.mp3'):
        missing.append('music')
    if missing and not KEY:
        sys.exit(f'ELEVENLABS_API_KEY is not set, and these are not downloaded yet: {missing}')
    for i in missing:
        if i == 'music':
            data = post('/music?output_format=mp3_44100_128', {'prompt': MUSIC, 'music_length_ms': int(LENGTH * 1000)})
            with open(WORK + 'music.mp3', 'wb') as f:
                f.write(data)
        else:
            text = ' '.join(spoken for spoken, _ in LINES[i][1])
            reply = json.loads(post(f'/text-to-speech/{VOICE}/with-timestamps?output_format=mp3_44100_128',
                                    {'text': text, 'model_id': 'eleven_multilingual_v2', 'voice_settings': VOICE_SETTINGS}))
            with open(f'{WORK}vo-{i}.mp3', 'wb') as f:
                f.write(base64.b64decode(reply['audio_base64']))
            with open(f'{WORK}vo-{i}.json', 'w') as f:
                json.dump(reply['alignment'], f)
        print(f'downloaded {i}', flush=True)


def narration():
    """Each line's start, how much it is sped up to fit its slot, and its captions as (text, from, to)."""
    lines, captions = [], []
    for i, (start, phrases) in enumerate(LINES):
        with open(f'{WORK}vo-{i}.json') as f:
            timing = json.load(f)
        begins, ends = timing['character_start_times_seconds'], timing['character_end_times_seconds']
        slot = (LINES[i + 1][0] if i + 1 < len(LINES) else LENGTH) - start - .25
        tempo = max(1, ends[-1] / slot)
        lines.append((start, tempo))
        at = 0
        for n, (spoken, caption) in enumerate(phrases):
            last = n == len(phrases) - 1
            until = ends[-1] + .35 if last else begins[at + len(spoken) + 1]
            if caption:
                captions.append((caption, start + begins[at] / tempo, start + until / tempo))
            at += len(spoken) + 1
        print(f'line {i}: {start:.1f} to {start + ends[-1] / tempo:.1f} s' + (f', sped up {tempo:.2f}x' if tempo > 1 else ''), flush=True)
    return lines, captions


def build(narrated, out):
    lines, captions = narration() if narrated else ([], [])
    # With nobody speaking over them, the game's sounds carry more of the story.
    lift = 1 if narrated else 1.3
    frames = round(SHOT * FPS)
    inputs, graph = [], []

    def add(*args):
        inputs.extend(args)
        return sum(1 for a in inputs if a == '-i') - 1

    # Picture: the four shots, then the logo fading up over a slow push into the star field.
    for i in range(4):
        n = add('-i', f'{WORK}shot-{i + 1}.mp4')
        graph.append(f'[{n}:v:0]trim=end_frame={frames},setpts=PTS-STARTPTS,fps={FPS},scale=1280:720,setsar=1,'
                     f'eq=contrast=1.05:saturation=1.06,format=yuv420p[v{i}]')
    sky = add('-loop', '1', '-framerate', str(FPS), '-t', str(TITLE), '-i', 'images/sky-deep-space.jpg')
    logo = add('-loop', '1', '-framerate', str(FPS), '-t', str(TITLE), '-i', 'images/ui-logo.png')
    with open(WORK + 'title.txt', 'w') as f:
        f.write('CONTAINMENT BREACH')
    graph.append(f"[{sky}:v]scale=1600:900:force_original_aspect_ratio=increase,crop=1600:900,"
                 f"zoompan=z='1+0.0009*on':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1280x720:fps={FPS},"
                 f"eq=brightness=-0.1:saturation=0.8,setsar=1[sky]")
    graph.append(f'[{logo}:v]scale=820:-1,format=rgba,fade=t=in:st=0.1:d=0.45:alpha=1[logo]')
    graph.append(f"[sky][logo]overlay=(W-w)/2:170:shortest=1,"
                 f"drawtext=fontfile={FONT}:textfile={WORK}title.txt:fontsize=66:fontcolor=white:borderw=3:bordercolor=black@0.9:"
                 f"x=(w-text_w)/2:y=462:alpha='min(1,max(0,(t-0.5)/0.4))',"
                 f"fade=t=in:st=0:d=0.25,format=yuv420p[v4]")
    chain = f'[v0][v1][v2][v3][v4]concat=n=5:v=1:a=0,fade=t=in:st=0:d=0.5,fade=t=out:st={LENGTH - .5}:d=0.5'
    for k, (text, a, b) in enumerate(captions):
        with open(f'{WORK}cap-{k}.txt', 'w') as f:
            f.write(text)
        chain += (f",drawtext=fontfile={FONT}:textfile={WORK}cap-{k}.txt:fontsize=44:fontcolor=white:borderw=3:bordercolor=black@0.9:"
                  f"shadowx=0:shadowy=3:shadowcolor=black@0.6:x=(w-text_w)/2:y=h*0.8:"
                  f"alpha='min(1,(t-{a:.3f})/0.12)*min(1,({b:.3f}-t)/0.12)':enable='between(t,{a:.3f},{b:.3f})'")
    graph.append(chain + '[picture]')

    # Sound: the score and the game's own sounds duck under the narrator.
    music = add('-i', WORK + 'music.mp3')
    graph.append(f'[{music}:a]aresample=44100,aformat=channel_layouts=stereo,volume=0.85,adelay={round(MUSIC_AT * 1000)}:all=1[bed0]')
    beds = ['[bed0]']
    for k, (name, start, length, volume) in enumerate(SOUNDS):
        n = add('-stream_loop', '-1', '-i', 'sounds/' + name) if length else add('-i', 'sounds/' + name)
        shape = f'atrim=0:{length},afade=t=in:d=0.3,afade=t=out:st={length - .5}:d=0.5,' if length else ''
        graph.append(f'[{n}:a]aresample=44100,aformat=channel_layouts=stereo,{shape}volume={volume * lift:.2f},adelay={round(start * 1000)}:all=1[s{k}]')
        beds.append(f'[s{k}]')
    graph.append(''.join(beds) + f'amix=inputs={len(beds)}:normalize=0:duration=longest[bed]')
    voices = []
    for i, (start, tempo) in enumerate(lines):
        n = add('-i', f'{WORK}vo-{i}.mp3')
        graph.append(f'[{n}:a]aresample=44100,aformat=channel_layouts=stereo,atempo={tempo:.4f},highpass=f=60,bass=g=3:f=110,'
                     f'acompressor=threshold=-18dB:ratio=3:attack=5:release=120,aecho=0.8:0.5:45:0.1,volume=1.5,'
                     f'adelay={round(start * 1000)}:all=1[n{i}]')
        voices.append(f'[n{i}]')
    if voices:
        graph.append(''.join(voices) + f'amix=inputs={len(voices)}:normalize=0:duration=longest,asplit[voice][key]')
        graph.append('[bed][key]sidechaincompress=threshold=0.05:ratio=4:attack=15:release=450[ducked]')
        graph.append('[ducked][voice]amix=inputs=2:normalize=0:duration=longest[mix]')
    graph.append(f'[{"mix" if voices else "bed"}]loudnorm=I=-16:TP=-1.5:LRA=11,'
                 f'apad,atrim=0:{LENGTH},afade=t=out:st={LENGTH - .6}:d=0.6,aresample=44100[sound]')

    with open(WORK + 'graph.txt', 'w') as f:
        f.write(';\n'.join(graph))
    run('ffmpeg', '-v', 'error', '-y', *inputs, '-/filter_complex', WORK + 'graph.txt', '-map', '[picture]', '-map', '[sound]',
        '-frames:v', str(round(LENGTH * FPS)), '-t', str(LENGTH), '-r', str(FPS),
        '-c:v', 'libx264', '-profile:v', 'high', '-level', '3.1', '-pix_fmt', 'yuv420p', '-preset', 'slow', '-crf', '22',
        '-maxrate', '1900k', '-bufsize', '3800k', '-g', str(FPS * 2),
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2', '-movflags', '+faststart', out)
    print(f'{out}: {LENGTH:.0f} s, {os.path.getsize(out) / 1024 / 1024:.1f} MB', flush=True)
    if out != OUT:
        return
    # The stills for when the video cannot play carry no captions: the game writes its own over them.
    for i in range(4):
        run('ffmpeg', '-v', 'error', '-y', '-ss', '2.5', '-i', f'{WORK}shot-{i + 1}.mp4', '-frames:v', '1', '-vf', 'scale=1280:720',
            '-q:v', '4', f'images/intro-breakout-{i}.jpg')
    run('ffmpeg', '-v', 'error', '-y', '-ss', str(LENGTH - 1.5), '-i', OUT, '-frames:v', '1', '-q:v', '4', 'images/intro-breakout-4.jpg')


def run(*args):
    result = subprocess.run(args, capture_output=True, text=True)
    if result.returncode:
        sys.exit(result.stderr[-2000:])


if __name__ == '__main__':
    narrated = '--narrated' in sys.argv
    if narrated and sys.argv[-1] == '--narrated':
        sys.exit('--narrated needs somewhere to write the video, since the game ships the cut without words')
    fetch(narrated)
    build(narrated, sys.argv[-1] if narrated else OUT)
