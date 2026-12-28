# Mission flow (gameplay after the intro cutscene)

| # | Step | Where | Code |
|---|------|-------|------|
| 1 | Wake in the store room (`SPAWN`). Open the bedside cabinet beside the old bed: father's note on the drawer, mother's photo in the cell behind the door (photo model not supplied yet) | Store room, `cabinet-wake` | `bedroom.father-note`, `bedroom.mother-photo` in `Clues.ts` |
| 2 | Open the big almirah, take and read the post-it on its shelf (it carries the coordinates) | Living room, `wardrobe-chateau` | `living.coords-note`, `note-coords.glb` |
| 3 | Stand at X 14 Y 2 Z -15 (HUD readout, spawn = 0 0 0) and crack the hidden door | Upper floor nook | `HIDDEN_DOOR_COORDS`, `HiddenDoor.ts` `canCrack` |
| 4 | Open the hidden-room wardrobe: diary on the shelf, Father's Key in the lower drawer that slides out (mother's skeleton already there) | Hidden room | `hidden.book`, `hidden.key` |
| 5 | Read the diary (who you are, why she wants you, mother, what to do) | | `hidden.book` |
| 6 | Enter code 2709 on the digital lock beside the basement paper screen, slide it (lock sits north of the open leaf's travel so sliding never hides it — see note below) | Basement west wall, `RITUAL_KEYPAD` (`x -21.805, z 4.10`) | `SCREEN_CODE`, `RITUAL_KEYPAD`, `basement.screen-lock`, `RitualDoors.canOpen` |
| 7 | Open the coffin, take the Coffin Key | Ritual room | `coffin.lid`, `coffin.key` |
| 8 | Throw the lantern, coffin burns | | `coffin.burn`, `CoffinBurn.ts` |
| 9 | Phone flashlight (cold steady light), go to the main door, turn the 3 locks | Main hall | `finishBurn`, `gate.lock0..2` |
| 10 | All three locks turn → fade to black → anime ending cutscene (`ending-cutscene-script.md`); see PROGRESS.md | | `beginEnding`, `EndingPlayer` |

## Open items
- **Second key**: not designed yet. `SECOND_KEY_PENDING` in `HouseScene.ts` lets the middle lock be forced until then.
- **Phone flashlight animation**: currently only the light changes colour/flicker; no hand/phone model.
- **Ending cutscene** (bike escape, lady on the road): `endGame()` is the hook.
- Hinglish translations for the new notes/diary are not in `Strings.ts` yet (English shows).
- Removed: altar symbols, bedroom clock/strongbox, breaker panel, red key under the pillow.

## Interaction
A prompt appears only while the crosshair dot is on the object (`radius` on each `Interactable`, in `Interaction.ts`) and the player is within `reach`. The most specific object under the dot wins.

## Wake room
The player wakes in the store room (x 3..9, z 12.2..17.2); `SPAWN` is (6, 15). HUD coordinates count from there, so `HIDDEN_DOOR_COORDS` is the door's absolute spot (20, 0) minus `SPAWN`. Moving `SPAWN` means changing `HIDDEN_DOOR_COORDS` and redrawing the post-it texture (`scratch/props/build-props.mjs`).

## Lady default home & coffin-room lock rule (2026-12-28)

- **Lady's default spawn moved out of the coffin/ritual room into her own room** — the **black magic room (`BLACK`)**. Shared constant **`DAAYAN_SPAWN`** in `HouseRooms.ts` (`x -15.6, y BASE_Y, z 10.0, yaw 3.02`) drives both the `daayan.glb` model row (`ModelProps.ts`) and `DaayanAI` `start` (`HouseScene.ts`), so the mesh and brain start together. Open floor north-east of the hospital gurney (~1.15 m clear of its collider corner, ~1.07 m off east wall, ~3.4 m inside `BLACK_DOOR` lane), facing her doorway.
- **Post-catch `resetToStart()` also returns her to `DAAYAN_SPAWN`** (her room), not the coffin room. `NoiseSystem`'s pre-model fallback position also uses `DAAYAN_SPAWN`.
- **Wake/roam is no longer gated on `ritualOpen`:** HouseScene no longer passes `canRoam: () => ritualOpen`. She keeps `wakeOnTrigger: true` (sleeps in her room until first noise / noise-bar max, then wakes), and her room's `BLACK_DOOR` doorway is open from the start so she walks out into the basement and patrols the house.
- **Coffin/ritual room stays CLOSED until the digital lock unlocks it:** HouseScene's `noise:alert` auto-opener (`ritualScreen.open('Somewhere below…')`) was **removed**. A maxed noise bar now only wakes/aims the lady toward the noise — it never unlocks or slides the ritual screen. Locked screen prompt is `'The screen is locked'`; player tap refuses until `SCREEN_CODE` (`2709`) is entered on `basement.screen-lock` (`screenUnlocked = true`), after which `Slide the screen aside` opens it. The lady also cannot open it herself (ritual screen is not an `NpcDoor` and its blocker is solid to her body).

## Digital lock position vs sliding screen (2026-12-28)

The keypad (`keypad-wall.glb`) used to sit at `z 3.52` (`4.03` was only 0.32 m north of the jamb). When the right paper leaf (`Object002`) slides open it travels north to `z 2.877..3.863`, passing directly over `z 3.45..3.59` and hiding the lock. Shifted to **`RITUAL_KEYPAD`** (`HouseRooms.ts`, shared by `ModelProps` and `HouseScene`'s `LOCK_PANEL` prompt anchor so model and prompt never drift): `x -21.805, y BASE_Y + 1.2, z 4.10` — keypad span `z 4.03..4.17`, **16.9 cm clear of the open leaf's furthest north edge (`3.86 m`)**, flush on the `basement-wall-2-2` facing, keys still facing east (`+x`). Left leaf's open path is `z 0.63..1.67` (south side), also clear. Verified by `tools/ritual-doors-check.ts` raycasting from 3 player viewpoints × 5 face points across 81 real animation states (closed → slide open → open hold → slide shut): 0 occluded states for the new spot; old `z 3.52` confirmed ray-occluded at open.

## Door borders / casings (2026-12-28)

Plain brown procedural `makeCasing` frames were removed from ordinary doorway/arch openings (living, bedroom, store, kitchen, pooja, back-wing, cellar, basement, upper-wing three, archway, and ritual screen). Those doorways now show the house wall's own textured plaster reveal and the imported door leaf's own frame. Casings intentionally kept: main gate (its bare slab's frame), `UPPER_INNER` and `UP_HIDDEN_DOOR` (CarveBox cut-skin linings), and the two window sills/frames. Casings never owned colliders, so wall colliders and AI navigation are unchanged.

## Locking doors & Daayan door-pounding (2026-12-28)

### Which doors lock
- **8 room leaves** (`door-bedroom`, `door-living`, `door-back-w`, `door-back-e`, `door-kitchen`, `door-pooja`, `door-store`, `door-cellar`) now swing and lock. Each starts at its **exact original ajar pose with no blocker**, so free movement/navigation before the player touches a door is unchanged.
- The **2 upper swinging doors** (`upper.door` and `upper.inner-door`) also lock; they keep their original initial closed state.
- **Never lockable / never pounded:** the ritual screen (code 2709), the hidden coordinate door, the main gate, and doorless openings. `door-basement` at the bottom of the stair also stays fixed ajar: its 2.0 m opening is twice the 1.01 m leaf, so closing it would either look wrong or leave an invisible gap.

### Player controls
- **E / INTERACT** on the door: close when open, open when unlocked and shut, or unlock the bolt when locked. On a locked door E unlocks first; press E again to swing it open.
- **L** (keyboard), the contextual **LOCK / UNLOCK / CLOSE & LOCK** button next to INTERACT (touch), or aiming directly at the **bolt/handle latch** (`<id>.latch`): lock a shut door, unlock a locked one, or **close and lock an open door in one move**.
- A small two-sided bolt sits on the door leaf and slides/changes colour (`red-brown` locked, dull iron unlocked). English + Hinglish prompts/toasts included.

### What the lady does
- Engaging a bolt makes a real `noise:emitted` (`kind: 'door'`) click at the latch, so a nearby lady can hear that you locked a door and come to check it.
- She **never calls ordinary `open()` on a player-locked door**. If her current destination/route crosses that locked doorway (or she is investigating at that door) and she gets within **1.85 m** of the blocker face, she starts an assault. While battering she holds a **0.85–1.3 m** standoff from the blocker face (steps back if crowded closer, steps closer from farther, never pushes inside the leaf) and turns to face it:
  - **Sword safety (`src/ai/SwordDoorGuard.ts`)**: post-mixer every pounding frame, a geometric guard checks the sword's local bounding-box corners + fist origin against the halfspace on her side of the door. If a walk-clip swing would carry the sword toward/through the leaf (unguarded reach measured up to **1.78 m** in front of her feet), it rotates only the right forearm (or upperarm pull-back as fallback) by the smallest corrective angle to keep every sword vertex and the fist clear — without touching the hand-to-sword grip transform. Normal clip pose returns on the next mixer tick after pounding ends.
  1. `start` creepy cue + she looks at the door (extra `voice` cues every ~1.85 s while still at it).
  2. **5 or 6 heavy body-blows** (random per attempt), spaced irregularly at **0.66–0.86 s** with escalating force (`intensity` 0.78 → 1.0). These are hard slams, **not formal knocks**. Each blow shakes the leaf (`NpcDoor.shake`) and gives her a short animation lunge.
  3. After the last blow + **0.5 s** strain beat, `breach` calls `NpcDoor.forceOpen()`: the bolt gives, the leaf swings open, and she resumes her route through it. Doors can be locked again afterwards.
- Total warning time is roughly **4–5 s** plus the door swing. Locking buys time; it never perma-locks her out.
- **Unlocking mid-pounding cancels it immediately** (`end`, no `breach`), and she falls back to opening it normally. Stun, kill cutscene, respawn, losing the locked/shut state, or spotting the player reachable on her side also end the assault cleanly. Stuck-detection timers and catch-through-door checks are held off while she batters the leaf.
- Pounding emits **`daayan:door-pounding`**, deliberately separate from `noise:emitted`, so her own banging never fills the player's noise bar or makes her investigate herself.

### Audio drop-in (NO audio files added)
- Put your chosen files in `public/assets/audio/` and list their filenames in `DOOR_LOCK_AUDIO_FILES` in `src/audio/DoorLockAudio.ts`.
- Every array defaults to `[]`: **zero downloads, zero Audio nodes, complete silence** until you fill it.
- Keys: `lock`, `unlock`, `open`, `close`, `creepyStart`, `creepyVoice`, `creepyLoop` (optional loop stopped automatically on breach/cancel), `heavyBang` (put several variants here to randomise the 5–6 slams), `breach` (latch/wood giving way). Heavy bang and breach use a wider spatial range (`max` 24–26 m) than footsteps so pounding carries through rooms.
- Event shapes and phase semantics are documented in `src/core/types.ts` (`door:state` now also carries optional `pos` from lockable doors).

### DEV probes
- `__daayan.doors()` → `{ id, locked, open, shut, busy }[]` for every lockable door once models load.
- `__daayan.lockDoor('store', true)` (or full `'door.store'`) → close & lock / unlock by id for live testing.

## Credits (CC BY 4.0)
- `key-old.glb`: "Old Key" by Autonarch, Sketchfab.
- `note-coords.glb`: "Post it notes" by sousinho, Sketchfab.
- `keypad-wall.glb`: "CC0 - Keypad Door Lock" by plaggy, Sketchfab (listed as CC BY).
