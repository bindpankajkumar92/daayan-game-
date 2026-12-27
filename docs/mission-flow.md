# Mission flow (gameplay after the intro cutscene)

| # | Step | Where | Code |
|---|------|-------|------|
| 1 | Wake in the store room (`SPAWN`). Open the bedside cabinet beside the old bed: father's note on the drawer, mother's photo in the cell behind the door (photo model not supplied yet) | Store room, `cabinet-wake` | `bedroom.father-note`, `bedroom.mother-photo` in `Clues.ts` |
| 2 | Open the big almirah, take and read the post-it on its shelf (it carries the coordinates) | Living room, `wardrobe-chateau` | `living.coords-note`, `note-coords.glb` |
| 3 | Stand at X 14 Y 2 Z -15 (HUD readout, spawn = 0 0 0) and crack the hidden door | Upper floor nook | `HIDDEN_DOOR_COORDS`, `HiddenDoor.ts` `canCrack` |
| 4 | Open the hidden-room wardrobe: diary on the shelf, Father's Key in the lower drawer that slides out (mother's skeleton already there) | Hidden room | `hidden.book`, `hidden.key` |
| 5 | Read the diary (who you are, why she wants you, mother, what to do) | | `hidden.book` |
| 6 | Enter code 2709 on the digital lock beside the basement paper screen, slide it | Basement | `SCREEN_CODE`, `basement.screen-lock`, `RitualDoors.canOpen` |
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

## Credits (CC BY 4.0)
- `key-old.glb`: "Old Key" by Autonarch, Sketchfab.
- `note-coords.glb`: "Post it notes" by sousinho, Sketchfab.
- `keypad-wall.glb`: "CC0 - Keypad Door Lock" by plaggy, Sketchfab (listed as CC BY).
