# Daayan's House - Game Audio & SFX Library 🎧👻

This library contains all researched, collected, and categorized sound effects (SFX) and background music/ambience for **Daayan's House** horror game.

---

## 📁 Folder Structure & Sound Catalog

### 01. Footsteps & Movement (`01_footsteps_movement/`)
Sounds for player movement, stealth crouching, running, and wooden house surface interactions:
* `wooden_footstep_single.wav` - Heavy isolated wood floor footstep.
* `creaky_wood_footstep.mp3` - Creaky wooden plank footstep (ideal for stealth tension / creaky floorboards).
* `gravel_footstep.mp3` - Outside courtyard gravel/stone step.
* `wood_steps/` (`0.ogg` to `8.ogg`) - Complete 9-step randomized wood walking pool (derived from freesound/swuing under CC-BY 3.0) to eliminate repetitive machine-gun footstep sounds while walking.

---

### 02. Doors, Drawers & Locks (`02_doors_drawers_locks/`)
Interactive props inside the haunted mansion:
* `creaky_wooden_door_open_1.wav` - Deep creaking wooden door opening (Gravity Sound, CC0).
* `creaky_wooden_door_open_2.wav` - High-pitched squeaky wood door opening (Gravity Sound, CC0).
* `close_door_creak.wav` - Slamming / slow shut door creak (Gravity Sound, CC0).
* `door_handle_turn.wav` - Foley sound of player jiggling or turning a metallic door knob/latch (Gravity Sound, CC0).
* `sliding_door_pane.wav` - Wooden/glass sliding door movement.
* `unlock_padlock.wav` - Heavy iron padlock unlocking snap (CC0).
* `tumbler_lock_turn.wav` - Key inserted into tumbler cylinder lock and turned (Gravity Sound, CC0).
* `wooden_drawer_open_1.wav` - Old wooden desk drawer opening (Gravity Sound, CC0).
* `wooden_drawer_open_2.wav` - Wooden drawer second variation (Gravity Sound, CC0).
* `wooden_drawer_foley.wav` - Rummaging / subtle drawer wood friction.
* `almirah_closet_door_open_1.wav` - Wooden almirah / closet cupboard door opening (Gravity Sound, CC0).
* `almirah_closet_door_open_2.wav` - Wooden closet cupboard door opening variation 2 (Gravity Sound, CC0).
* `almirah_locker_door_heavy.wav` - Heavy metallic/reinforced almirah locker door opening.
* `rusty_hinge_creak.wav` - Dry rusted metallic hinge groan.

---

### 03. Environmental & Hazard / Fire (`03_fire_burning/`)
Sounds for the ritual room, kerosene burning, and coffin sequence:
* `fire_burning_crackling.wav` - Rich, crackling wood fireplace and steady fire loop (CC0).
* `fire_whoosh_burst.mp3` - Sudden flame ignition / torch whoosh (ideal when lighting the coffin or candle).

---

### 04. Daayan Vocals & Entities (`04_daayan_vocals/`)
Vocalizations and supernatural entity cues for the Daayan:
* `daayan_woman_crying_sobbing.ogg` - 44-second haunting realistic female crying and sobbing (bulbastre, CC-BY 3.0). Ideal for when Daayan is mourning or crying in another room to lure the player.
* `daayan_ritual_mourning.mp3` - Eerie supernatural mourning chant / ritual incantation.
* `daayan_scream_cheekh.mp3` - Piercing, bloodcurdling terror scream / screech.
* `daayan_female_shriek.ogg` - Ghostly high-pitch female shriek (AuraVoice, CC0).
* `daayan_witch_cackle.mp3` - Malevolent witch laugh / cackle when player falls into a trap.
* `daayan_ghost_whisper_crying.mp3` - Eerie ghost breathing, weeping, and whispers.
* `daayan_haunted_whispers.mp3` - Multi-layered unintelligible demonic whispers for when player has high sanity loss or proximity.
* `daayan_entity_growl.mp3` - Low guttural demonic entity growl/breath.

---

### 05. Jump Scares & Sudden Thrill Stingers (`05_jumpscare_stingers/`)
Reactionary audio cues for immediate terror and panic:
* `jumpscare_entity_spot.mp3` - Violent dissonant scare hit (Plays the instant the Daayan spots the player!).
* `sudden_thrill_hover.mp3` - Rising tension crescendo / stinger for sudden camera shifts or unlatched doors.
* `sudden_supernatural_whoosh.mp3` - Sudden apparition whoosh / psychic shockwave.
* `tense_heartbeat.mp3` - Rapid pounding heartbeat loop (triggers when chased or hiding in closets/almirahs).
* `metallic_horror_resonance.mp3` - Cold bowed metal tension strike.

---

### 06. Horror Music & Atmospheric Ambience (`06_horror_music_ambience/`)
Full background soundtracks and room tone:
* `unseen_horrors_thriller_music.mp3` (8.0 MB) - By Kevin MacLeod (Incompetech, CC-BY 3.0 / 4.0). Suspenseful orchestral dread with low double bass, cellos, and brass.
* `the_dread_creepy_ambient_drone.mp3` (7.8 MB) - By Kevin MacLeod. Deep, suffocating synthesizer ambient drone. Perfect for background room tone during exploration.
* `ghost_story_tension_music.mp3` (12.7 MB) - By Kevin MacLeod. Sparse dissonant piano, vibraphone, and eerie waterphone textures.
* `dark_room_ambience.mp3` - Muffled low rumble interior haunted house room tone.
* `cold_night_wind.mp3` - Exterior howling cold wind outside the broken windows.

---

## 🛠️ Integration with Game Engine

The game already includes a built-in pre-processing pipeline at `tools/prep-audio.mjs`.

To convert, normalize (EBU R128), and copy any of these sounds into `public/assets/audio/` for playback in `AudioManager.ts`, run:
```bash
node tools/prep-audio.mjs
```
All audio files are clean, legal for commercial/indie use (CC0 or CC-BY), high quality, and ready for integration.
