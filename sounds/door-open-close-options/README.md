# Door open & close SFX — shortlist for picking

**24 CC0 candidates** for wooden door **opening** and **closing** sounds (plus almirah/wardrobe doors and open+close single takes).

**Audition them:** open [`audition.html`](audition.html) in a browser (audio is embedded, no server needed). Har card pe **▶ Play** hai; open/close cards pe **⟳ Open → Close** button bhi hai jo pehle open sound aur phir aapka chuna hua close partner bajata hai (dropdown se badal sakte ho) — bilkul in-game door cycle jaisa.

## How the game plays them (`src/world/LockableDoor.ts` → `HouseScene.ts`)

| Group | When it fires | Best type |
|---|---|---|
| **01 · OPEN** (#01–#08) | Player presses E on a shut door (or Daayan opens it) — leaf tweens over `openTime` 1.15–1.2 s | Creaky old wood (#01–#06), exact 1.15 s fit (#07), quiet/stealth (#08) |
| **02 · CLOSE** (#09–#16) | Player (or Daayan) shuts the door — swing + latch click + thud | Natural interior close (#09), old dry wood (#10), haunted groan + thump (#11), clean thud (#13), heavy (#14), brief dry thud (#15), quiet (#16) |
| **03 · OPEN + CLOSE** (#17–#20) | Both sounds from one take — ready-made cycle | #17 dry & short, #18 open → pause → close, #19 heavy + firm latch, #20 latch rattle + squeak |
| **04 · ALMIRAH** (#21–#24) | Hiding spots (`HouseScene.ts` `armAnimatedFurniture` callbacks) — close already uses `almirah-close.mp3`, open has no SFX yet | Open (#21), open+shut one take (#22), latch close (#23), soft wardrobe thud (#24) |

## Quick picks

- **#01 — Creaky Wooden Door Opening** (WizardOZ) — slow, uneven 3.3 s hinge squeal with empty-room echo; sabse creepy open
- **#02 — Wooden Door Opening Creak** (lennyboy) — heavy interior door: latch tick + slow creak, dry and clean
- **#04 — Creaky Door Hinge Opening** (domrodrig) — high uneven hinge squeal built for horror reveals
- **#09 — Interior Room Door Close** (JarredGibb) — swing + metallic latch click + wood dampening, most natural close
- **#10 — Old Wooden Door Close** (j1987) — short, dry, 1800s door; fits the haveli
- **#11 — Haunted Wooden Door Close** (Liz_Zabloudil) — 1.5 s hinge groan into a solid thump
- **#21 — Wooden Wardrobe Opening** (toefur) — almirah open with metal knob rattle (fills the missing open SFX)

## Notes

- All files are trimmed, high-passed at 28 Hz, faded, peak-normalised to ≤ −1 dBTP and matched on **max momentary loudness = −16 LUFS** (loudest 400 ms block) for fair A/B listening. Clean linear gain is used wherever the recording allows it; a look-ahead peak limiter only kicks in where needed and is capped (+9 dB max), so a couple of very peaky recordings land 1–3 dB below the target rather than getting squashed — `mmaxLufs`, `lufs` and `targetReached` in `manifest.json` show every number. In-game volume/rolloff will be tuned after you pick.
- Hiss check: `floorDbfs` in `manifest.json` is the noise floor (quietest 50 ms RMS frame) of each final file. The highest floors are #11 (-39.4 dBFS), #06 (-42.5 dBFS), #04 (-42.7 dBFS), #05 (-45.4 dBFS) — normal room tone for field recordings, but worth a listen on headphones before picking.
- Exact URLs, authors, trims and processing numbers are in [`CREDITS.md`](CREDITS.md) and [`manifest.json`](manifest.json).

Once you pick your favourites, we copy them into `public/assets/audio/` and wire them into `LockableDoor.ts` / `HouseScene.ts` (and the almirah open/close callbacks).
