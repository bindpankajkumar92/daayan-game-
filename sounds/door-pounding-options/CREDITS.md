# Credits & licenses — door pounding SFX options

Checked 2026-12-28. SFXFree marks each of these sound pages as **CC0 1.0 (Public Domain)**; its [license page](https://sfxfree.com/licenses#cc0) confirms no attribution is required (credit is optional). Raw downloaded files are kept untouched in `raw/`.

| # | Final file | Title | Author | Source | License | Raw file |
|---|---|---|---|---|---|---|
| 01 | `01_body_slam_single.mp3` | Body Slam Against Wood Door (single hit slice) | FlatHill | [SFXFree fs-211450](https://sfxfree.com/sound/fs-211450-body-slam-against-wood-door) | CC0 1.0 | `raw/01_fs-211450_body-slam-against-wood-door.mp3` |
| 02 | `02_basement_door_blow.mp3` | Frantic Wooden Door Pounding (single hit slice) | TRP | [SFXFree fs-576454](https://sfxfree.com/sound/fs-576454-frantic-wooden-door-pounding) | CC0 1.0 | `raw/02_fs-576454_frantic-basement-door-pounding.mp3` |
| 03 | `03_violent_wood_slam.mp3` | Violent Wooden Door Slam | SeanSecret | [SFXFree fs-440644](https://sfxfree.com/sound/fs-440644-violent-wooden-door-slam) | CC0 1.0 | `raw/03_fs-440644_violent-wooden-door-slam.mp3` |
| 04 | `04_concussive_door_impact.mp3` | Heavy Door Slam Impact | coolguy244e | [SFXFree fs-266915](https://sfxfree.com/sound/fs-266915-heavy-door-slam-impact) | CC0 1.0 | `raw/04_fs-266915_heavy-door-slam-impact.mp3` |
| 05 | `05_hard_door_slam_dry.mp3` | Hard Door Slam Dry | adriann | [SFXFree fs-440261](https://sfxfree.com/sound/fs-440261-hard-door-slam-dry) | CC0 1.0 | `raw/05_fs-440261_hard-door-slam-dry.mp3` |
| 06 | `06_heavy_slam_rattle.mp3` | Heavy Door Slam | NachtmahrTV | [SFXFree fs-571797](https://sfxfree.com/sound/fs-571797-heavy-door-slam) | CC0 1.0 | `raw/06_fs-571797_heavy-door-slam-rattle.mp3` |
| 07 | `07_dull_heavy_wood_thud.mp3` | Dull Heavy Wooden Thud | Reitanna | [SFXFree fs-332668](https://sfxfree.com/sound/fs-332668-dull-heavy-wooden-thud) | CC0 1.0 | `raw/07_fs-332668_dull-heavy-wooden-thud.mp3` |
| 08 | `08_basement_three_slams.mp3` | Frantic Wooden Door Pounding (3-hit burst slice) | TRP | [SFXFree fs-576454](https://sfxfree.com/sound/fs-576454-frantic-wooden-door-pounding) | CC0 1.0 | `raw/02_fs-576454_frantic-basement-door-pounding.mp3` |
| 09 | `09_aggressive_fist_banging.mp3` | Aggressive Wood Door Banging | SoundsForHim | [SFXFree fs-412857](https://sfxfree.com/sound/fs-412857-aggressive-wood-door-banging) | CC0 1.0 | `raw/08_fs-412857_aggressive-wood-door-banging.mp3` |
| 10 | `10_heavy_fists_banging_5x.mp3` | Heavy Door Fists Banging | iamadam19 | [SFXFree fs-362633](https://sfxfree.com/sound/fs-362633-heavy-door-fists-banging) | CC0 1.0 | `raw/09_fs-362633_heavy-door-fists-banging.mp3` |
| 11 | `11_rattling_door_bangs_4x.mp3` | Rattling Door Bangs | mediatheksuche | [SFXFree fs-623701](https://sfxfree.com/sound/fs-623701-rattling-door-bangs) | CC0 1.0 | `raw/10_fs-623701_rattling-door-bangs.mp3` |
| 12 | `12_horror_three_bangs.mp3` | Three Door Bangs | iamslenderman | [SFXFree fs-315935](https://sfxfree.com/sound/fs-315935-three-door-bangs) | CC0 1.0 | `raw/11_fs-315935_three-door-bangs-horror.mp3` |
| 13 | `13_breach_boot_kick.mp3` | Kicking Wooden Door Open | qubodup | [SFXFree fs-160213](https://sfxfree.com/sound/fs-160213-kicking-wooden-door-open) | CC0 1.0 | `raw/13_fs-160213_kicking-wooden-door-open.mp3` |
| 14 | `14_breach_violent_kick.mp3` | Wooden Door Kicked Open | kyles | [SFXFree fs-452596](https://sfxfree.com/sound/fs-452596-wooden-door-kicked-open) | CC0 1.0 | `raw/14_fs-452596_wooden-door-kicked-open.mp3` |
| 15 | `15_monster_door_banging_combo.mp3` | Trapped Monster Door Banging | shadowmist | [SFXFree fs-244563](https://sfxfree.com/sound/fs-244563-trapped-monster-door-banging) | CC0 1.0 | `raw/15_fs-244563_trapped-monster-door-banging.mp3` |

## Shipped in game

**#10 — Heavy Door Fists Banging** by `iamadam19` (CC0 1.0) is sliced into five individual blows from `10_heavy_fists_banging_5x.mp3` (already levelled to −14.6 LUFS, TP −1.3 dB) so every `DoorPounding.ts` blow stays synced 1:1 with the animation:

- `public/assets/audio/door-bang-1.mp3` — 0.365 s (pk −2.6 dBFS, 8.2 KB)
- `public/assets/audio/door-bang-2.mp3` — 0.355 s (pk −2.5 dBFS, 8.2 KB)
- `public/assets/audio/door-bang-3.mp3` — 0.345 s (pk −2.5 dBFS, 8.2 KB)
- `public/assets/audio/door-bang-4.mp3` — 0.370 s (pk −2.8 dBFS, 8.7 KB)
- `public/assets/audio/door-bang-5.mp3` — 0.700 s (pk −2.4 dBFS, 14.8 KB, natural hallway tail)

## Processing notes

- Trimmed tight to remove leading silence and dead tail (exact `start`/`end` timestamps per track are recorded in `manifest.json`).
- High-passed at 28 Hz, faded in 2–5 ms and faded out smoothly, encoded to 44.1 kHz stereo MP3 at 160 kbps CBR via `ffmpeg-static`.
- Loudness matched around **−14.0 LUFS** integrated using ffmpeg `ebur128=peak=true` and `alimiter` where needed for fair A/B auditioning. Once winners are picked for `DoorLockAudio.ts`, final in-game volume/rolloff can be tuned in `TUNE`.
