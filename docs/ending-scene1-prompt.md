# SCENE 1 — "Taale Khulte Hain" (ending cutscene, shot 1 of 8)

**For the AI video generation agent.** Everything you need is in this document and the reference
images listed inside it. Do **not** invent the man's face, the lady's face, the house design, the
door, the padlocks or the camera style — the references are canonical. If a detail is missing
from this brief, copy it from the reference images; never improvise it.

**File to produce:** `public/assets/video/ending/01.mp4` (i.e. `01.mp4` — the game plays the ending
clips in order from `public/assets/video/ending/`).

---

## Context — what this game is (30 seconds)

*Daayan's House* is a 1990s-Japanese-anime-style supernatural horror. A young Indian man, fleeing
home late at night on his motorcycle, breaks down near a lonely old house. A tall gaunt woman who
lives there (the daayan) invites him in. The house is a trap. She keeps the photographs of the men
she has taken on a ritual wall — one nail is still empty. He is the twelfth.

He escaped the ritual room by burning the coffin, then made it through the house and turned the
three locks on the main gate. **The moment the third lock turns, the game fades to black and this
cutscene plays.** This is the opening shot of that cutscene: the lock falls, the door opens, and
he is frozen at the threshold — too late, almost.

## Where this shot sits

- Shot **1 of 8** in the ending cutscene.
- **Immediately before:** the in-game third-lock turn (black fade from gameplay, 1 second).
- **Immediately after (shot 2, "Sunsaan Raasta · 5s"):** a wide establishing shot — the empty rural
  road under a huge full moon, a dead motorcycle parked at the far end of the fog, a few village
  windows glowing warm. (Not yours to make in this file; listed so you know what comes next.)

---

## Style — paste this before the shot prompt

```
1990s Japanese dark-fantasy horror anime: hand-drawn 2D cel animation, clean ink linework, painted backgrounds, muted desaturated night palette of cold blue-grey, brown and blue-black; the only warm light comes from a doorway sliver of fog-coloured moonlight and, far away, village windows. Deep shadows, subtle film grain, soft drifting fog, restrained cinematic motion at 24 fps cadence. Cinematic 16:9 widescreen.
```

## Negative prompt (if the tool has one)

```
photorealistic, live action, realistic 3D render, low-poly game render, CGI, western cartoon, chibi, comic book, gore, blood, text, subtitles, watermark, logo, extra fingers, distorted face, face morph, transformation, glowing eyes, wild hair, particle effects, lens flare abuse
```

---

## Character references — canonical, do not redesign

### THE MAN (face NOT in this shot; shown for continuity)

The same young man from the intro cutscene. Approved model sheet — use it, do not re-interpret:

- Character sheet (canonical): `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\style-tests\man-model-sheet-01.png`
- 4-view scan of the same sheet: `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\miora-export-2026-10-23\02-cloud-originals\08-42_man-model-sheet-4view.jpg`
- Identity from the sheet — do not drift: late 20s, messy wavy black hair, thick eyebrows, light
  stubble, **olive-green field jacket, deep red muffler, grey t-shirt, blue jeans, brown boots,
  black backpack.**
- In this shot (shot 1) you see **only** his brown boots and the lower hem of his jacket/muffler —
  he is frozen mid-stride on the threshold. His face stays out of frame.
- Jacket in the ending is the *torn* one — the back of the jacket is ripped at the shoulder (it was
  torn free of the daayan's grip earlier in the sequence). A torn jacket back may peek into this
  shot's hem line but is not the subject; do not foreground it.

### THE LADY (not in this shot; supplied for consistency hand-off)

She does **not** appear in shot 1. If a later shot needs her or you're asked for it:

- Normal-form model sheet (canonical): `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\style-tests\lady-normal-no-weapon-01.png`
- Normal-form cloud original: `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\miora-export-2026-10-23\02-cloud-originals\09-17_lady-normal-no-weapon.jpg`
- True-form sheets (only for later shots — **never** in this shot):
  `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\style-tests\obsolete\lady-true-form-sheet-01.png`
  `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\miora-export-2026-10-23\02-cloud-originals\09-44_lady-true-form-sheet.jpg`
- Her identity from the sheets: tall, gaunt Indian woman; weathered face; dark auburn curly hair;
  **normal dark eyes (never glowing)**; cream and orange check cardigan with brown trim; dark blue
  jeans with a brown belt; barefoot; warm grandmotherly smile; holds the old rusted crossguard
  sword in the ending (a straight, broad, hand-painted blade — never curved).
- **Rules:** normal form only. Never glowing eyes, never loose wild hair, never a transformation.

### THE SWORD (not in this shot)

- Sword reference: `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\refs\22-sword-reference.png`
- Same file: `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\miora-export-2026-10-23\04-references\22-sword-reference.png`

---

## House & props references — canonical, do not redesign

### The main gate / front door (this IS the door in the shot)

The man turns three locks on the main gate; the door in the anime cutscene is the same heavy
wooden door from the intro. Match its design language exactly:

- In-game gate, wide: `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\refs\23-game-gate-door.png`
- In-game gate, close-up of the locks: `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\refs\23b-game-gate-door-closeup.png`
- Anime-style keyframe, door seen in the intro: `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\keyframes\shot03-lantern-door-01.png`
- Anime-style keyframe, the three iron padlocks on the door: `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\keyframes\shot04-three-locks-01.png`
- Door design (from those refs, hold to it): heavy old wooden planks, iron bands/hinges, three
  old iron padlocks on its centre line (formerly hung from staples at chest height; the **third
  and last** is the one that falls in this shot), cracked plaster surround, two wooden posts, a
  deep threshold stone.

### The hall behind him (thin sliver only — do not light the room)

- In-game hall, gate view: `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\refs\01-hall-gate.png`
- In-game hall interior: `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\refs\02-hall-inside.png`
- Anime-style keyframe, lantern light on the door (intro shot 3): `D:\daayan game with optimsation\daayan - main\cut scene , image , graphics works\keyframes\shot03-lantern-door-01.png`
- The hall is near-total darkness when the door opens; only a blade of cold fog light enters.
  Do not reveal furniture detail here — the player is not supposed to see the room clearly.

---

## THE SHOT — generate exactly this

> **Shot 1. Taale Khulte Hain · ~3 seconds.**
> A close, low shot inside near-total darkness. The last old iron padlock drops from its staple
> and hits the stone floor with a heavy clatter, rolls once, and lies still. Behind it, the heavy
> wooden front door groans open on its own, one inch at a time — each movement slow, deliberate,
> timed to a long exhale. A thin blade of cold fog-light, coloured pale blue by the moon, slices
> across the black hall and catches the boots of the young man standing on the threshold — brown
> boots, frozen mid-stride, toes dug into the cold stone. Nothing else moves. No one speaks.
> Somewhere in the dark behind him, very faintly, a single low note — like a struck bow on a
> cello played in another room, or a woman humming through a wall.

Camera: near floor level, inside the hall, looking toward the door. The camera does not move
until the last second, when it begins an almost imperceptible creep forward — not toward him, the
door.

Audio (if the tool generates audio): staple click; padlock impact on stone; the door's long groan;
fog-wind; his ragged breath held in; the one low humming note. NO music, NO dialogue.

End state: the door has swung open enough for a doorway of fog and edge-of-moon light. Cut.

---

## Hard rules — assumptions are not allowed here

1. **No people other than the man's boots and jacket hem.** The daayan is NOT in this shot. No
   silhouette, no eyes in the dark, no reflection. If the shot "needs" her, the shot is wrong.
2. **No text, titles, watermarks, logos or subtitles anywhere** — the game shows its own end card.
3. **No face reveal.** His face does not turn toward the camera, not even at the end.
4. **The door is the heavy wooden plank door with iron furniture** from the references — not a
   modern gate, not metal, not a sliding door, not slightly open ajar "horror wide".
5. **The padlock is old iron, closed/locked form,** matching `shot04-three-locks-01.png`. It falls
   open and empty — the staple is already free. Do not invent a different lock or chain.
6. **Brown boots, olive jacket, red muffler hem.** If the generator renders any other shoes, the
   shot is wrong.
7. **The hall stays black.** The only light sources are the fog/moon blade through the doorway and
   maybe ember-darkness elsewhere. No candles, no lantern, no phone light, no warm interior glow.
8. **No transformation, no supernatural glow, no particles, no gore.** The horror is the door
   opening itself, nothing else.
9. **Match the anime style of the intro exactly** — hand-drawn cel, ink linework, painted
   backgrounds. If the output drifts toward 3D render or live action, regenerate.
10. **3–4 seconds.** The end of the shot is the door reaching ~30 cm open — not fully open. Shot 2
    continues from there.
11. **Do not add letterbox bars in the file** — the game letterboxes. Deliver 16:9 clean.

## Technical output

- 16:9, 24 fps cadence, 3–4 seconds
- H.264, 720p minimum, ~1–2 MB
- Filename: `01.mp4` → place in `public/assets/video/ending/`
- The game plays it with letterbox (black bars) automatically

## What success looks like

A viewer who has just played the game sees this and knows instantly: he made it to the door, the
locks are gone, and the house is letting him leave — which is the scariest thing it could do.
