# Abducted! — Containment Breach

A Decentraland SDK7 stationary alien arcade shooter, built for a boss-battle game jam.

## Play

Open this folder in Decentraland Creator Hub and choose Preview, or run `npm run start` from this folder. The installed Alpha Explorer opens against the local preview. Run `npm ci` to install dependencies first.

- E / Enter the Cathedral: start.
- Boss Practice: skip the approach waves and test the animated boss immediately.
- Mouse: aim. Hold left click: fire.
- E during combat: reload. An empty magazine also reloads automatically.
- F / Leave: return to normal movement and camera.
- Escape or right click: release the cursor for UI buttons.
- Mute: toggle effects.

## Route

1. Capture bay: six approaching alien security guards.
2. Automatic camera movement and a corner turn into the containment corridor.
3. The containment corridor: eight revenants, including faster, tougher attackers.
4. A second automatic transition reveals the command deck.
5. The Overseer: three boss phases, attacking-hand counters, headshots, destructible incoming debris, and a final advancing charge.

Health and score carry through the route. Magazines refill during room transitions. Shooting is disabled during the cinematic moves. The two approach encounters occupy alternate sets inside the same parcel; a brief fade masks the set change. The camera remains stationary during combat.

Keep firing at the boss: body shots deal 4 damage, headshots 9. Shoot the highlighted attacking hand four times (five in phase three) to interrupt the swing. A stagger increases body damage to 11 and headshots to 18. Failed counters trigger a committed forward slam, with damage applied at impact. Shoot incoming debris twice before it reaches you. In the final charge, finish the Overseer before the countdown ends. There is no heart target; the alien boss wears a closed armored suit.

The presentation includes a forward lunge, recoil on hits, knockback on counters, violet armor fragments at phase changes, floor shockwaves, brief camera kicks, and new charge/impact/break sounds. Normal gunfire remains available during combat; only introductions, room travel, and phase transitions pause shooting.

This is a single-player local prototype. Other visitors get independent rounds. Best score lasts for this scene session only. The Overseer is a textured Meshy alien in an exosuit, reduced to 17,987 triangles and retargeted to the 10-bone boss rig. Ship textures and visual references come from the local Abducted-Dome project. Enemy guards are stylized primitive aliens; an AvatarShape/wearable conversion has been proposed but not implemented. All sound effects are synthesized originals.

## Editing

- `assets/scene/main.composite`: cathedral, alternate rooms, animated boss model, target markers, and camera rig. Editable in Creator Hub.
- `models/Overseer.glb`: textured boss with Idle, Bell_Slam, Stagger and Death clips.
- `src/boss-sockets.ts`: 30 fps head and hand attachment samples baked from the Blender rig. Re-export these when changing the rig or animations.
- `src/boss-game.ts`: combat, enemy waves, route progression, attack timing, health, reload and scoring.
- `src/bellkeeper.ts`: camera movement, aiming, animations, hits and effects.
- `src/boss-ui.tsx`: HUD, reticle, transition fades and menus.
- `tests/boss.test.cjs`: deterministic combat and complete-route tests.

The project stays in the original `frostbite-arcade` folder so existing preview paths continue to work. Its contents and title now belong to Abducted! — Containment Breach; the freeze game has been removed.

## Validation

Run `npm test` and `npm run build`.

Automated checks cover sustained body damage, headshots, hand counters, slam impact timing, ammunition/reloading, three boss phases, debris, loss, final attack, victory, replay/reset, two approach waves, both travel segments, and complete-route victory. Composite checks cover naming, tree registration, root positions and an entity budget below 200 including runtime effect pools.

The animated model is integrated and the local Alpha Explorer preview is running. The combat tests pass, including a perfect full boss fight of approximately 47 seconds. The latest dramatic-reactions pass still needs a human visual playtest; desktop automation did not have approval to capture Explorer. Nothing has been deployed.


