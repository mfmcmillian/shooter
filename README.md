# Abducted! — Containment Breach

A Decentraland SDK7 on-rails light-gun shooter on a single parcel: fight out of an alien capture bay, cut the power in the control room, and bring down the Overseer on the command deck. Solo or two-player online co-op.

## Play

Run `npm ci` once, then `npm run start` (or open the folder in Decentraland Creator Hub and choose Preview).

| Input | Action |
| --- | --- |
| E | Start, skip the intro, try again |
| Mouse | Aim. The scene captures the cursor when a fight starts |
| Hold left click | Fire |
| E during a fight | Reload. Press E again inside the marked window to finish the reload at once. Each reload allows one attempt; a mistimed press leaves it to run its normal length |
| 1 / 2 | Solo / online co-op on the player select screen |
| 3 | Sound on or off |
| F | Leave and return to the normal camera |
| Escape or right click | Release the cursor to reach the settings buttons; click the scene to aim again |

On touch devices the reticle follows the touch.

Settings (shown on the menu, the results screen, and whenever the cursor is released): sound, music, effects full or reduced, lighting cinematic or standard. Reduced effects removes particles and screen flashes and cuts camera shake to 30%. Standard lighting turns off the scene's sky, fog and sun overrides.

## Route

1. Capture bay: six guards.
2. Control room: eight guards, some faster, then two shield generators.
3. Command deck: the Overseer, in three phases and a final charge.

Health and score carry through the route. Magazines refill between rooms.

## Scoring

- Guards: a head shot does double damage, and a kill by head shot scores 150 instead of 100.
- Every six hits without a miss raise the multiplier by half a step, up to x4. The streak ends on a miss, on taking damage, or after 3.2 seconds without a hit.
- A perfect reload scores 50, times the multiplier.
- The Overseer: body shots deal 4 damage, headshots 9. Shoot the highlighted attacking hand to interrupt the swing; that restores the magazine and staggers him, raising body damage to 11 and headshots to 18. Shoot incoming debris before it reaches you.
- The results screen ranks the run (S to C) on remaining health and accuracy.

## Code

- `src/boss-game.ts`: rules. Waves, boss attacks, damage, reload, combo, score. No engine calls, so the tests run it directly.
- `src/coop-session.ts`: host-authoritative two-player session over the scene message bus.
- `src/bellkeeper.ts`: the runtime. Camera, aiming, input, animation, and what each game event looks and sounds like.
- `src/boss-ui.tsx`: HUD and menus, laid out on a 1920 x 1080 virtual canvas.
- `src/fx.ts`: eight pooled particle emitters (920 of the 1,000 live particles a scene may show).
- `src/audio.ts`: one-shot cue pool, two crossfading music beds, the final-charge siren.
- `src/atmosphere.ts`: sky, fog, sun and the boss key light, per room and boss state. The `MOODS` table holds every value.
- `src/capture-bay.ts`, `src/control-room.ts`, `src/observation.ts`, `src/intro.ts`, `src/weapon.ts`: the three sets, the intro video, the gun.
- `assets/scene/main.composite`: the boss, target markers and camera rig. Editable in Creator Hub.

## Tools

These need Python 3 with Pillow, numpy and scipy, plus ffmpeg.

- `python3 tools/make_textures.py`: regenerates the particle sprites, HUD textures and the skybox.
- `python3 tools/make_audio.py`: regenerates the synthesized feedback cues. With `--catalog` it also downloads the catalog clips listed below and cuts the music loops and effects from them.
- `python3 tools/compress_models.py --write`: re-encodes opaque PNG textures inside shipped models as JPEG. Run it after adding a model. Without `--write` it only reports.

## Checks

`npm test` and `npm run build`.

The tests cover the combat rules, a complete route to victory, co-op messaging, aiming and HUD placement, the particle and audio pools, and the scene limits. The entity count is measured by starting the real scene code against a stand-in engine: 131 of 200.

Nothing in the tests renders a frame or plays a sound. How the scene looks and sounds has to be judged in the Explorer.

## Deploy size

The upload is 20.6 MB, and a single Genesis City parcel allows 15 MB. A Decentraland World has a larger allowance. The largest remaining files are the intro video (3.0 MB), the three guard models (2.3 MB together) and the two music loops (1.9 MB). `.dclignore` keeps prototype assets that no code loads out of the upload.

## Credits

- Music ("Sci-Fi Adventure 1" and "2") and the explosion, door, game-over, click and siren sounds are cut from the Decentraland Creator Hub asset catalog.
- Fonts: Orbitron and Rajdhani, SIL Open Font License 1.1. The licences are in `fonts/`.
- Menu and results key art, the skybox, particle sprites and HUD textures were generated for this project.
- The remaining sound effects are synthesized.
