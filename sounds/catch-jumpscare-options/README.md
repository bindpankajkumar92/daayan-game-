# Catch jumpscare SFX — shortlist for picking

11 candidates for the moment Daayan catches the player.

**Locked: 06 — Modulated Synth Stab.** It is now wired into the catch as `public/assets/audio/catch-sting.mp3` (a byte-identical copy of `06_synth_stab.mp3`); the rest of this folder is kept as the audition record.

**Audition them:** open [`audition.html`](audition.html) in a browser. It plays every file at the same loudness, shows the cutscene timeline, and supports a "Play all" pass.

## What the sound has to cover

Standing catch cutscene (`KILL_TIMING` in `src/ai/DaayanKill.ts`):

| Time | Beat |
|---|---|
| 0.00 s | Catch starts, camera snaps to her face |
| 0.66 s | Her hand closes on the player (camera jolt) |
| 1.90 s | Blade impact (flash + blood) |
| 2.45 s | Black starts closing |
| 3.05 s | Cutscene ends, respawn / death card |

The under-bed catch runs longer (`BED_KILL_TIMING`: hit 2.50 s, black 3.10 s, end 3.80 s). Every option below is aimed at the 3.05 s standing catch; whichever wins can be cut to 3.80 s for the bed variant.

## Quick shortlist

If you only want to hear three or four:

- **01 — Scream + Stinger** — the most complete found sound: female scream and score in one produced arc.
- **05 — Dissonant Orchestral Stab** — the classic movie chord; leaves room for vocal and sword hits.
- **08 — Harsh Noise Shock** — short, ugly static-and-metal burst for a blunt shock.
- **11 — Cutscene-Synced Mix** — bespoke 3.05 s cue with the shriek on the grab and the sword impact on the blade.

## All options

All files are MP3, 44.1 kHz stereo, 160 kbps, levelled to about **−14 LUFS** (true peak ≤ −1.3 dBTP).

| # | File | Style | Source | Length | First hit | Trigger |
|---|---|---|---|---|---|---|
| 01 | `01_scream_stinger.mp3` | Female scream + aggressive stinger | TheTVBunny — SFXFree, CC0 | 2.52 s | 0.05 s | 0.00 s |
| 02 | `02_scream_sub_drop.mp3` | Scream driven into a bass-heavy wall | Omegasonic11 — SFXFree, CC0 | 2.50 s | 0.02 s | 0.00 s |
| 03 | `03_distorted_scream.mp3` | Raw, clipped analog-horror scream | Breviceps — SFXFree / Freesound, CC0 | 2.40 s | 0.03 s | 0.00 s |
| 04 | `04_daayan_own_scream.mp3` | Piercing female scream (project asset) | `sounds/game-sfx-library/04_daayan_vocals/daayan_scream_cheekh.mp3` | 3.08 s | 0.06 s | 0.00 s |
| 05 | `05_orchestral_stab.mp3` | Dissonant brass / strings / bell stab | nomiqbomi — SFXFree, CC0 | 3.25 s | 0.02 s | 0.00 s |
| 06 | `06_synth_stab.mp3` | Modulated synth + string stab — **LOCKED, in game** | nomiqbomi — SFXFree, CC0 | 3.25 s | 0.02 s | 0.00 s |
| 07 | `07_entity_spot.mp3` | Dense broadband scare wall (project asset) | `sounds/game-sfx-library/05_jumpscare_stingers/jumpscare_entity_spot.mp3` | 3.32 s | 0.13 s | 0.00 s |
| 08 | `08_harsh_noise_shock.mp3` | Harsh noise burst → metallic ring | rahulsawla_ — SFXFree, CC0 | 1.72 s | 0.08 s | 0.00 s (or 0.66 s) |
| 09 | `09_dark_synth_boom.mp3` | Deep dark synth boom / sub drop | waveplaySFX — SFXFree, CC0 | 3.05 s | 0.00 s | 0.00 s (best as a layer) |
| 10 | `10_metallic_screech.mp3` | Short, dry metallic hit with late ring | d4nhardt — SFXFree, CC0 | 1.52 s | 0.02 s | 0.66 s grab |
| 11 | `11_cutscene_synced_mix.mp3` | Bespoke score + sub + Daayan shriek + sword impact | Built here (CC0 elements + project library + synthesis) | 3.05 s | 0.00 s | 0.00 s |

Why each one might (or might not) fit, plus full source links, are in `audition.html` and `manifest.json`.

## Processing

- Levels: every candidate is brought to **−14.0 ± 0.1 LUFS** integrated, true peak **≤ −1.3 dBTP**, using linear gain and, only where needed, ffmpeg's look-ahead `alimiter`. All were measured after MP3 encoding.
- Leading silence removed and tails faded for the cutscene length. Trims, filters and limiter use are recorded per track in `manifest.json` (`prep`) and summarized in `CREDITS.md`.
- Raw downloads and original library copies are kept untouched in `raw/`.
- The loudness match is for fair A/B listening. Once you pick one, its in-game volume can be tuned separately (and the game's master/SFX levels applied on top).

## Folder

```
sounds/catch-jumpscare-options/
├─ audition.html          self-contained player (audio embedded)
├─ 01_…mp3 … 11_…mp3      levelled candidates
├─ manifest.json          timings, loudness, notes, waveform peaks
├─ CREDITS.md             authors, sources, licenses, processing
├─ README.md
└─ raw/                   untouched source files
```

## Locked choice — how 06 is wired

- **Asset:** `public/assets/audio/catch-sting.mp3` — byte-identical to `06_synth_stab.mp3` (3.25 s, −14.1 LUFS, true peak −2.1 dBTP, first hit 0.02 s).
- **Code:** `src/audio/CatchSting.ts` preloads it on the camera (zero distance, volume 1.0) when the house is built; `HouseScene.onCaught()` calls `catchSting.play()` on the same frame the catch starts — standing cutscene, under-bed cutscene, and the instant fallback (wardrobe catch or missing clip) all get the same hit.
- **Checks:** `tools/catch-sting-check.ts` (registered in `npm run check:ai`) covers the shipped asset, camera attachment, silent play before decode, and retrigger behaviour.

All eight found sounds (01, 02, 03, 05, 06, 08, 09, 10) are CC0 on SFXFree. Options 04, 07 and 11 use files from the project's own `sounds/game-sfx-library/`: the library README lists `daayan_female_shriek.ogg` as AuraVoice, CC0, but gives no author for `daayan_scream_cheekh.mp3`, `jumpscare_entity_spot.mp3` or `metallic_horror_resonance.mp3`. The locked sound (06) is CC0, so none of those library caveats apply to the shipped catch audio. Full details are in `CREDITS.md`.
