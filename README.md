# Abducted! — Containment Breach

A Decentraland SDK7 on-rails light-gun shooter: fight out of an alien capture bay, cut the power in the control room, and bring down the Overseer on the command deck. Solo or two-player online co-op.

## Play

Run `npm ci` once, then `npm run start` (or open the folder in Decentraland Creator Hub and choose Preview).

Every screen has one main action and one way back, each with a button and a key.

| Keyboard and mouse | Phone | Action |
| --- | --- | --- |
| E | The large button on each screen | The main action: start, skip the intro, close a panel, resume, return to the main screen from the results |
| F | BACK, LEAVE, or the pause button | Back one screen. In a fight it pauses; on the pause menu it returns to the main screen; on the main screen it leaves the game |
| Mouse | Touch the scene | Aim. On a computer the scene captures the cursor when a fight starts |
| Hold left click | Touch and hold | Fire. On a phone a tap is one shot, and shots pull towards a target near the touch |
| E during a fight | RELOAD | Reload. Press again inside the marked window to finish the reload at once. Each reload allows one attempt; a mistimed press leaves it to run its normal length |
| Escape | | Releases the cursor, which pauses the fight |
| 1 / 2 | | Solo / online co-op on the main screen |
| 3 | | Sound on or off |

A solo pause stops the fight. In co-op the menu opens over a fight that carries on. The first solo run of a visit opens on a short briefing.

Settings (on the main screen and the pause menu): sound, music, effects full or reduced, lighting cinematic or standard. Reduced effects removes particles and screen flashes and cuts camera shake to 30%. Standard lighting turns off the scene's sky, fog and sun overrides.

## Phones

The scene is built to the mobile client's limits and input:

- While the game has the screen it hides the client's joystick, action buttons and crosshair (`TouchScreenControls`) and gives them back on leaving.
- Aiming and firing go through an aim pad: a 16 x 8 grid of invisible HUD cells that each hold the fire action while touched (`uiInputBinding`). A touch aims at its cell at once, and follows the finger exactly when the client reports the touch position.
- The HUD is drawn edge to edge (`screenInset: 'none'`) and takes its own margins from the areas the client reports (`UiCanvasInformation.interactableArea` and `screenInsetArea`), so nothing sits under the notch or the client's own controls.
- Buttons are at least 68 units tall on the phone's 720-unit canvas, nothing depends on hover or a key, and panels are drawn from plain rectangles, since the mobile client tiles nine-slices.
- Eight particle emitters and eight lights, two of them casting shadows.

`npm run start -- --mobile` shows a QR code that opens the preview on a phone on the same network.

`node tools/ui_preview.cjs` draws every screen from the real HUD code at phone and desktop sizes into `tools/.work/preview/`, using headless Chrome. Pass words to pick screens or sizes (`menu`, `hud`, `phone`, ...). It shows layout only; fonts, textures and touch still have to be checked on a device.

## Route

1. Capture bay: six guards.
2. Control room: eight guards, some faster, then two shield generators.
3. Command deck: the Overseer, in three acts and a final charge, in front of the reactor ring, with two saucers in the rear window behind it.

Health and score carry through the route. Magazines refill between rooms.

## The Overseer

Every attack is answered by shooting something. He fights from three spots across the platform and moves each time he recovers from being staggered. Each act is a third of his health and keeps what came before.

1. Security Protocol. He strikes with one hand; four hits on the glowing hand break the swing, stagger him and refill the magazine. He wears three armor plates that crack only while he is staggered, and his health stops at the end of the act until the last plate is off.
2. Plasma Barrage. He opens behind a shield fed by two pylons and throws plasma until both are shot out, and raises it once more at half health. Between shields he strikes, throws plasma and charges a beam from his eyes, which five hits on his head break. A saucer comes to the window every 15 seconds; shot down in time it gives 10 vitals back, otherwise it beams a guard onto the deck.
3. Overdrive. No shield and an open core in his chest that takes the most damage, but a blow that lands runs straight into his next attack with no opening, the saucers come every 11 seconds and fire two bolts of plasma as well, and at his last 140 health he charges: finish him in 6.5 seconds.

A new act gives 30 vitals back. Each blow that lands makes his next attack one hit easier to break, down to two; breaking one resets that.

`tests/boss-bots.cjs` plays the fight through the rules as a perfect, a good, an ordinary and a poor player; `node tests/boss-bots.cjs` prints how each one does. The numbers in `src/boss-game.ts` are tuned so that perfect play takes about 80 seconds and an ordinary player (two shots in three on target, half a second behind every change) wins in about three minutes.

Until the fight's art is made, the plates, pylons, shield, beam, core and the saucer's charge are plain glowing shapes built in `src/bellkeeper.ts` (`createFightProps`).

## Scoring

- Guards: a head shot does double damage, and a kill by head shot scores 150 instead of 100.
- Every six hits without a miss raise the multiplier by half a step, up to x4. The streak ends on a miss, on taking damage, or after 3.2 seconds without a hit.
- A perfect reload scores 50, times the multiplier.
- The Overseer: body shots deal 4 damage, headshots 9 and, in the last act, core shots 12. Staggered, those are 11, 18 and 24. Each hit that helps break an attack deals 10, each hit on a plate 12, and a plate coming off 150. A pylon scores 150 and a saucer 200.
- The results screen ranks the run (S to C) on remaining health and accuracy, and leads back to the main screen.
- Player avatars are hidden across the whole scene, so nobody stands in the game camera's shot. The captives in the capture-bay tanks are scenery and stay.

## Best times

- The run's clock shows beside the score. It counts only while the game is running, so pauses and the intro are not in it.
- Winning a full run sends its time to the scene's server, which keeps each player's fastest escape in the world's storage and sends everyone the ten fastest. BEST TIMES on the main screen shows them; co-op runs are marked. Boss practice is never timed.
- The game runs on the player's machine, so the server cannot watch a run. It refuses a time under 90 seconds, a time for a run it was never told had started, and a time shorter than the real time since that run started. A player's wallet address comes from the server, not from the message, so nobody can post under another player's name.
- This needs the `auth-server` build of the SDK, which `package.json` pins, and `authoritativeMultiplayer` in `scene.json`. `npm run start` runs the server alongside the preview; `npm run server-logs` shows the deployed server's log to the wallets in `logsPermissions`.

## Code

- `src/boss-game.ts`: rules. Waves, boss attacks, damage, reload, combo, score. No engine calls, so the tests run it directly.
- `src/coop-session.ts`: host-authoritative two-player session over the scene message bus.
- `src/index.ts`: the entry point. The same bundle runs in each player's client, where it is the game, and on the scene's server, where it only keeps the leaderboard.
- `src/escape-board.ts`, `src/leaderboard.ts`, `src/leaderboard-server.ts`: the leaderboard's rules, the player's side of it, and the server's side.
- `src/bellkeeper.ts`: the runtime. Camera, aiming, input, animation, and what each game event looks and sounds like.
- `src/boss-ui.tsx`: HUD and menus. Laid out on a 1920 x 1080 virtual canvas on a computer and 1600 x 720 on a phone, inside the margins the client reports.
- `src/fx.ts`: eight pooled particle emitters (884 of the 1,000 live particles a scene may show). The fireball is a 4x4 flip-book played by the particle system's sprite-sheet animation.
- `src/audio.ts`: one-shot cue pool with alternate takes, a queued voice channel that feeds the subtitles and ducks the score, three crossfading music beds, room tone per deck, the low-vitals heartbeat and the final-charge siren. It also reads the score's loudness back from the Explorer (`AudioAnalysis`) so the arena lights swell with the music.
- `src/voice-lines.ts`: every recorded line with its speaker, subtitle and length. Written by `tools/make_eleven.py`.
- `src/boss-sockets.ts`: the Overseer's head, hands and chest for every animation frame, which is what gunfire is tested against. Written by `tools/build_character.py`.
- `src/atmosphere.ts`: sky, fog, sun and the boss key light, per room and boss state. The `MOODS` table holds every value.
- `src/capture-bay.ts`, `src/control-room.ts`, `src/observation.ts`, `src/intro.ts`, `src/weapon.ts`: the three sets, the intro video, the gun.
- `assets/scene/main.composite`: the boss, target markers and camera rig. Editable in Creator Hub.

## Tools

These need Python 3 with Pillow, numpy and scipy, plus ffmpeg. The character tools also need Blender, run headless; they were written against 5.1.

- `python3 tools/make_textures.py`: regenerates the particle sprites, the explosion flip-book, the reticle and HUD icons, and the skybox. Name one or more (`explosion`, `glow`, ...) to make only those.
- `python3 tools/make_ui_kit.py`: cuts the painted HUD art in `tools/ui-kit/` (buttons, bar housing, panel, wordmark, emblems) out of its black background and slices it into the stretchable pieces in `images/ui-*.png`, and writes their proportions to `src/ui-kit.ts`. Needs Pillow, NumPy and SciPy. Add `--sheet` to also write a contact sheet of the pieces over a bright and a dark card.
- `python3 tools/make_audio.py`: regenerates the synthesized combo, perfect-reload and jam cues.
- `python3 tools/make_eleven.py`: generates the sound effects, voice lines and music with ElevenLabs (`ELEVENLABS_API_KEY`), masters them to a common level and writes `src/voice-lines.ts`. Downloads are cached in `tools/.work/audio`, so only missing files cost anything; `--rebuild` re-masters from the cache without calling the API. The prompts, voices and scripts are tables at the top of the file.
- `python3 tools/make_intro.py`: builds the 30-second intro, `videos/abducted-intro.mp4`, and the five stills shown if it cannot play. It cuts four generated shots and a title card together over a score from ElevenLabs (`ELEVENLABS_API_KEY`, only if it is not already downloaded) and the game's own sounds. The game's intro has no words; `--narrated out.mp4` writes a trailer cut with a narrator and captions timed to his words. The shots are not in the repository; it expects them in `tools/.work/intro`.
- `python3 tools/meshy_character.py <name> <concept image> --actions <ids>`: builds a rigged, animated character with Meshy (`MESHY_API_KEY`): concept image to low-poly model, to rig, to a set of library animations. Task ids are cached in `tools/.work/<name>.json`, so a re-run resumes.
- `blender --background --python tools/build_character.py -- guard` (or `overseer`): turns the Meshy downloads into the GLBs the scene loads. It picks and retimes clips to the lengths and contact moments in `src/alien-animation.ts`, blends clip ends into the idle pose, thins the guards to 3,200 triangles, shrinks textures to 1024, paints the emissive trim, exports the colour variants and bakes `src/boss-sockets.ts`. The clip table is at the top of the file; `--probe <clip>` prints a source clip's motion to find contact frames.
- `python3 tools/glb_lift.py <0-1> <file.glb ...>`: adds a share of a character's colour map to its glow map, so it reads against a dark room. The shipped guards are lifted by 0.5 and the Overseer by 0.45; run it again after `build_character.py` rebuilds them. Needs Pillow.
- `node tools/glb_edit.cjs prune <file.glb> <regex>` removes named nodes and their geometry from a GLB in place; `glow <file.glb> <0-1>` makes its textured materials self-lit. Used to light the saucer.
- `blender --background --python tools/clip_sheet.py -- model.glb out_dir` and `tools/blender_preview.py`: contact sheets and stills of a GLB, to check models and clips without the Explorer.
- `node tools/fight_dump.cjs <moment> out.json`, then `blender --background --python tools/fight_view.py -- out.json out.png`: stages a moment of the Overseer fight in the compiled scene (`--list` names them), writes down every model and shape the scene asks to have drawn, and renders that from the game camera. It shows where things are and what colour they are, with flat lighting and no particles or HUD; it is not how the Explorer will look.

`tools/.work/` holds the raw downloads and is not committed, so the character tools start from a fresh Meshy run on a new checkout.

## Checks

`npm test` and `npm run build`.

The tests cover the combat rules, the leaderboard's rules and run tracking, a complete route to victory, co-op messaging, aiming and HUD placement, pause and the briefing, touch aim and fire, phone margins and budgets, the particle and audio pools, the voice queue, the character models (clips, lengths, socket table) and the scene limits. The entity count is measured by starting the real scene code against a stand-in engine: 143 of 800.

`npm test` then builds the scene and plays the whole route on the compiled bundle, with the real SDK engine inside it, once as a computer and once as a phone (`tests/runtime.test.cjs`). The other tests replace the engine with stubs, so only this one catches what the real engine rejects: a component it cannot serialize throws on every frame, and the Explorer then shows an empty parcel.

The same test works out where the Explorer will draw every model and fails if one lands outside the parcel. The Explorer mirrors a model's X axis (scene x = entity x - model x; z is unchanged), so a model built in room coordinates cannot simply be placed at the origin: the command deck dressing sits at x = 16, and the control room shell, its cable harness and the capture bay's wall dressing are turned half a turn.

Nothing in the tests renders a frame, plays a sound or touches a screen. Nor do they run the scene's server, so the messages between the game and the server, and the stored board, have to be checked in the preview. How the scene looks, sounds and handles has to be judged in the Explorer and on a phone.

## Scene size

The scene is a 2x2 (four parcels, base `0,0`), which allows 60 MB, 800 entities and 40,000 triangles. The game itself occupies the base parcel, the south-west 16 m square; the other three are empty ground. The upload is about 33 MB of assets plus the compiled script, against a 60 MB limit for four parcels. `.dclignore` keeps prototype assets that no code loads out of the upload.

Triangles, counted as one room's dressing plus four guards and the gun, against the 40,000 guideline:

| Room | Triangles |
| --- | --- |
| Capture bay | about 68,000 |
| Control room | about 39,000 |
| Command deck | about 38,000 |

The capture bay is over. Its lab dressing alone is 42,000 (the four life tanks are 16,000 of that), and it was about 59,000 before the characters were replaced. Each guard is 3,200 triangles and the Overseer 16,800. If the bay runs badly, thin the tanks and cabinets first.

## Credits

- Characters: the Overseer and the guards were modelled, rigged and animated with Meshy from concept images generated for this project, then retimed and textured in Blender.
- Sound effects, room tone, the ship computer and Overseer voices, and all music were generated with ElevenLabs. The combo, perfect-reload and jam cues are synthesized by `tools/make_audio.py`.
- The intro's four shots were generated with Grok Imagine in Cursor from stills made for this project, using the guard and Overseer concept images as references. Its score, and the narration of the trailer cut, were generated with ElevenLabs.
- The saucers in the command deck window are `ufo.glb` from Abducted Dome (`models/observation/ufo.glb`).
- The capture-bay hum and lab loops are from the Decentraland Creator Hub asset catalog.
- Fonts: Russo One and Rajdhani, SIL Open Font License 1.1. The licences are in `fonts/`.
- Menu and results key art, the skybox, particle sprites and the HUD art (buttons, bars, panels, wordmark, emblems) were generated for this project.
