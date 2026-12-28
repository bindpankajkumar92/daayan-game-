# Credits & licenses — catch jumpscare options

Checked 2026-12-28. SFXFree marks each of these sound pages as **CC0 1.0 (Public Domain)**; its [license page](https://sfxfree.com/licenses#cc0) confirms no attribution is required (credit is optional). Links are to the source pages; the raw files are in `raw/`.

## Found sounds (CC0)

| # | Final file | Title | Author | Source | License | Raw file |
|---|---|---|---|---|---|---|
| 01 | `01_scream_stinger.mp3` | Scream Jumpscare Stinger | TheTVBunny | [SFXFree fs-753746](https://sfxfree.com/sound/fs-753746-scream-jumpscare-stinger) | CC0 1.0 | `raw/01_sfxfree_fs-753746_scream-jumpscare-stinger.mp3` |
| 02 | `02_scream_sub_drop.mp3` | Scream Jumpscare | Omegasonic11 | [SFXFree fs-738600](https://sfxfree.com/sound/fs-738600-scream-jumpscare) | CC0 1.0 | `raw/02_sfxfree_fs-738600_scream-jumpscare.mp3` |
| 03 | `03_distorted_scream.mp3` | Distorted Jumpscare Scream | Breviceps | [SFXFree fs-587354](https://sfxfree.com/sound/fs-587354-distorted-jumpscare-scream); original on [Freesound 587354](https://freesound.org/people/Breviceps/sounds/587354/) | CC0 1.0 | `raw/03_sfxfree_fs-587354_distorted-jumpscare-scream.mp3` |
| 05 | `05_orchestral_stab.mp3` | Dissonant Horror Orchestral Stab | nomiqbomi | [SFXFree fs-578382](https://sfxfree.com/sound/fs-578382-dissonant-horror-orchestral-stab) | CC0 1.0 | `raw/05_sfxfree_fs-578382_dissonant-horror-orchestral-stab.mp3` |
| 06 | `06_synth_stab.mp3` | Modulated Horror Synth Stab | nomiqbomi | [SFXFree fs-578373](https://sfxfree.com/sound/fs-578373-modulated-horror-synth-stab) | CC0 1.0 | `raw/06_sfxfree_fs-578373_modulated-horror-synth-stab.mp3` |
| 08 | `08_harsh_noise_shock.mp3` | Harsh Horror Jump Scare | rahulsawla_ | [SFXFree fs-748869](https://sfxfree.com/sound/fs-748869-harsh-horror-jump-scare) | CC0 1.0 | `raw/08_sfxfree_fs-748869_harsh-horror-jump-scare.mp3` |
| 09 | `09_dark_synth_boom.mp3` | Dark Ambient Synth Hit | waveplaySFX | [SFXFree fs-529139](https://sfxfree.com/sound/fs-529139-dark-ambient-synth-hit) | CC0 1.0 | `raw/09_sfxfree_fs-529139_dark-ambient-synth-hit.mp3` |
| 10 | `10_metallic_screech.mp3` | Jumpscare Hit | d4nhardt | [SFXFree fs-685847](https://sfxfree.com/sound/fs-685847-jumpscare-hit) | CC0 1.0 | `raw/10_sfxfree_fs-685847_jumpscare-hit.mp3` |

The chosen sound, **06 — Modulated Horror Synth Stab** by nomiqbomi (CC0 1.0), ships in the game as `public/assets/audio/catch-sting.mp3` — a byte-identical copy of `06_synth_stab.mp3`.

SFXFree's own suggested credit lines (optional under CC0) are:

- `"Scream Jumpscare Stinger" by TheTVBunny — sfxfree.com/sound/fs-753746-scream-jumpscare-stinger — CC0 1.0`
- `"Scream Jumpscare" by Omegasonic11 — sfxfree.com/sound/fs-738600-scream-jumpscare — CC0 1.0`
- `"Distorted Jumpscare Scream" by Breviceps — sfxfree.com/sound/fs-587354-distorted-jumpscare-scream — CC0 1.0`
- `"Dissonant Horror Orchestral Stab" by nomiqbomi — sfxfree.com/sound/fs-578382-dissonant-horror-orchestral-stab — CC0 1.0`
- `"Modulated Horror Synth Stab" by nomiqbomi — sfxfree.com/sound/fs-578373-modulated-horror-synth-stab — CC0 1.0`
- `"Harsh Horror Jump Scare" by rahulsawla_ — sfxfree.com/sound/fs-748869-harsh-horror-jump-scare — CC0 1.0`
- `"Dark Ambient Synth Hit" by waveplaySFX — sfxfree.com/sound/fs-529139-dark-ambient-synth-hit — CC0 1.0`
- `"Jumpscare Hit" by d4nhardt — sfxfree.com/sound/fs-685847-jumpscare-hit — CC0 1.0`

## Existing project-library assets

These were already in the project; copies of the originals are in `raw/` prefixed `04_`, `07_`, or `11_component_`. The project's library README (`sounds/game-sfx-library/README.md`) states the collection is CC0 or CC-BY 3.0. It credits `daayan_female_shriek.ogg` to **AuraVoice (CC0)**, but gives no author or source URL for `daayan_scream_cheekh.mp3`, `jumpscare_entity_spot.mp3` or `metallic_horror_resonance.mp3`. Keep that README with the project and confirm those three before a commercial release.

| # | Final file | Original | Prep |
|---|---|---|---|
| 04 | `04_daayan_own_scream.mp3` | `sounds/game-sfx-library/04_daayan_vocals/daayan_scream_cheekh.mp3` — "Piercing, bloodcurdling terror scream / screech" (no author listed) | trimmed 0.27–3.35 s, 4 ms in / 500 ms out, high-pass 25 Hz, attenuated ~16 dB |
| 07 | `07_entity_spot.mp3` | `sounds/game-sfx-library/05_jumpscare_stingers/jumpscare_entity_spot.mp3` — "Violent dissonant scare hit (Plays the instant the Daayan spots the player!)" (no author listed) | trimmed 0.03–3.35 s, 2 ms in / 450 ms out, high-pass 25 Hz, attenuated ~8 dB |
| 11 (part) | in `11_cutscene_synced_mix.mp3` | `sounds/game-sfx-library/04_daayan_vocals/daayan_female_shriek.ogg` — "Ghostly high-pitch female shriek (AuraVoice, CC0)" | 0.65 s of raw lead-in trimmed, high-passed 160 Hz, placed at 0.65 s so its main onset lands on the 0.66 s grab; +4 dB relative to the levelled component files |
| 11 (part) | in `11_cutscene_synced_mix.mp3` | `sounds/game-sfx-library/05_jumpscare_stingers/metallic_horror_resonance.mp3` — "Cold bowed metal tension strike" (no author listed) | first 0.035 s trimmed, first 1.17 s kept, high-passed 900 Hz, 2 ms in / 300 ms out, placed at 1.865 s so it rises with the 1.90 s blade hit; −3 dB |

## Bespoke mix (#11)

`11_cutscene_synced_mix.mp3` (3.05 s) is assembled in this project from:

- `05_orchestral_stab.mp3` (derived from nomiqbomi, CC0) as the main score bed, entering at 0.00 s
- `09_dark_synth_boom.mp3` (derived from waveplaySFX, CC0), low-passed at 300 Hz (two 2nd-order sections) and lowered 6 dB, as dark low-mid body from 0.00 s
- Original synthesized opening sub drop at 0.00 s: sine thump sweeping 70 → 33 Hz over a 1.25 s exponential decay (peak normalised), adding the sub weight the orchestral hit lacks
- `raw/11_component_daayan_female_shriek_existing.ogg` (AuraVoice, CC0 per library README), high-passed 160 Hz, 0.65 s trimmed from its head and placed at 0.65 s so its main onset lands at 0.66 s on the grab; +4 dB and 250 ms fade-out
- `raw/11_component_metallic_horror_resonance_existing.mp3` (project library), high-passed 900 Hz, trimmed 0.035 s and placed at 1.865 s so it rises into the 1.90 s blade hit; −3 dB, 1.17 s long, 300 ms fade-out
- Original synthesized blade impact at 1.885 s: sine thump (95 → 38 Hz, exponential decay), mid punch (190 → 70 Hz), band-passed noise crunch (350–5500 Hz), lowered 3 dB; plus a short high-passed noise slash (3000 Hz up) at 1.855 s, lowered 7 dB
- Global fade-out across 2.45–3.05 s

## Processing notes

- Finals 01–10: ffmpeg, high-pass at 25 Hz, 44.1 kHz stereo MP3 at 160 kbps CBR, 2–4 ms fade-in and 70–500 ms fade-out (exact trims and filters per track are in `manifest.json`). #11 was layered as described above and encoded the same way, with a 600 ms global fade-out.
- Loudness: integrated loudness measured with ffmpeg `ebur128=peak=true` after MP3 encoding; every file is at −13.9 to −14.1 LUFS with true peak between −11.8 and −1.3 dBTP. Files that were too dynamic for linear gain (#05, #06, #10) pass through `alimiter=limit=0.80:attack=1:release=60:level=disabled:latency=1`. #11 needed no limiter (linear gain, true peak −1.6 dBTP).
- Levels are matched for A/B comparison. Re-level in the game once a winner is chosen.
