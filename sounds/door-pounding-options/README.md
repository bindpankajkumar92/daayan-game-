# Heavy door pounding SFX — shortlist for picking

**Locked: #10 — Heavy Door Fists Banging (5×)** by `iamadam19` (CC0 1.0, SFXFree `fs-362633`). Sliced cleanly into 5 individual real blows (`door-bang-1.mp3` … `door-bang-5.mp3`, 48.1 KB total) and wired into `DOOR_LOCK_AUDIO_FILES.heavyBang` in `src/audio/DoorLockAudio.ts`.

15 CC0 candidates for when the player locks a door on Daayan and she violently bangs/pounds it open (`src/ai/DoorPounding.ts` → `src/audio/DoorLockAudio.ts`).

**Audition them:** open [`audition.html`](audition.html) in a browser (audio is embedded, no server needed). Every **Single Blow** card also has a **💥 5× Assault** button that simulates the exact in-game pounding loop (5 blows, 0.66–0.86 s random interval, ±8% pitch jitter, escalating intensity).

## How the game plays them (`src/audio/DoorLockAudio.ts`)

| Cue array | When it fires | Best type |
|---|---|---|
| `heavyBang` | Each violent blow (5–6 per assault, random pool + ±8% pitch jitter) | Group 1 (**#01–#07**, single blows) — multiple picks stack cleanly so 5 hits don't sound identical |
| `breach` | Final blow when the door swings open (+0.50 s after last blow) | Group 3 (**#13–#14**, door kicks / latch break) |
| (alt) Burst refs | If you prefer rapid frantic multi-hit banging or want us to slice extra hits from one recording | Group 2 (**#08–#12**) & **#15** (monster + wood combo ref) |

## Quick picks

- **#01 — Body Slam Against Wood Door** (`heavyBang`, FlatHill) — clean single full-body slam
- **#02 — Basement Door Fist Blow** (`heavyBang`, TRP) — raw echoey basement wooden door blow
- **#03 — Violent Wooden Door Slam** (`heavyBang`, SeanSecret) — thick close-mic slam
- **#09 — Aggressive Fist Banging** (burst, SoundsForHim) — furious indoor pounding (same author as the game's barefoot footsteps)
- **#12 — Horror Film Three Door Bangs** (burst, iamslenderman) — cinematic horror door bangs
- **#14 — Violent Door Kick + Latch Break** (`breach`, kyles) — brutal final kick for the door opening

All 15 files are **CC0 1.0 (Public Domain)** from SFXFree; exact URLs, authors, and processing notes are in `CREDITS.md` and `manifest.json`. Once you pick your favourites, we copy them into `public/assets/audio/` and add the filenames to `DOOR_LOCK_AUDIO_FILES` in `src/audio/DoorLockAudio.ts`.
