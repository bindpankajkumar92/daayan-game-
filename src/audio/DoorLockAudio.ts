/**
 * DoorLockAudio — positional audio for door locking and Daayan's locked-door pounding.
 *
 * `heavyBang` ships five sequential closed-fist blows (`door-bang-1..5.mp3`), sliced from the CC0
 * recording "Heavy Door Fists Banging" by iamadam19 (SFXFree fs-362633; see
 * `sounds/door-pounding-options/CREDITS.md`). Every other cue array stays empty until sounds are
 * chosen for it, which means zero extra requests and silence for those cues.
 *
 * To add more sounds later:
 *   1. Put the files in `public/assets/audio/` (AudioManager serves everything from `/assets/audio/`).
 *   2. Write their file names into the arrays in DOOR_LOCK_AUDIO_FILES below.
 *      `heavyBang` steps through its list by blow index so a 5-hit assault plays blows 1–5 in order;
 *      other multi-entry cues (`creepyVoice`, etc.) pick at random. One-shot pools overlap cleanly
 *      when a tail is still ringing.
 *
 * Cue map:
 *   lock         player slides a bolt home (`door:state` locked)
 *   unlock       player releases a bolt (`door:state` unlocked)
 *   open / close ordinary leaf swings (only plays if you fill these; empty = silent)
 *   creepyStart  first creepy reaction as she reaches a locked door and begins her assault
 *   creepyVoice  creepy whispers/growls/breathing cues between the heavy blows
 *   creepyLoop   optional loop while she pounds (stops on breach, cancel/unlock, and scene dispose)
 *   heavyBang    EACH heavy body-slam on the door (5–6 per attempt, NOT a polite knuckle knock)
 *   breach       final impact / wood-latch giving way as she forces the door open
 */

import { Object3D, type Scene, type PositionalAudio } from 'three';
import type { Vec3 } from '@/core/types';
import { globalBus } from '@/core/EventBus';
import type { GameAudio, SoundTune } from '@/audio/AudioManager';

export interface DoorLockAudioFiles {
  lock: string[];
  unlock: string[];
  open: string[];
  close: string[];
  creepyStart: string[];
  creepyVoice: string[];
  creepyLoop: string[];
  heavyBang: string[];
  breach: string[];
}

/** EDIT THESE ARRAYS WHEN YOU HAVE CHOSEN THE FINAL AUDIO FILES. */
export const DOOR_LOCK_AUDIO_FILES: DoorLockAudioFiles = {
  lock: [],
  unlock: [],
  open: [],
  close: [],
  creepyStart: [],
  creepyVoice: [],
  creepyLoop: [],
  // Locked pick #10 ("Heavy Door Fists Banging" by iamadam19, CC0 1.0) sliced into 5 real blows.
  heavyBang: [
    'door-bang-1.mp3',
    'door-bang-2.mp3',
    'door-bang-3.mp3',
    'door-bang-4.mp3',
    'door-bang-5.mp3',
  ],
  breach: [],
};

type CueKind = keyof DoorLockAudioFiles;

const TUNE: Record<CueKind, Partial<SoundTune>> = {
  lock: { ref: 1.0, max: 7, rolloff: 1.8, volume: 0.9 },
  unlock: { ref: 1.0, max: 7, rolloff: 1.8, volume: 0.85 },
  open: { ref: 1.5, max: 12, rolloff: 1.4, volume: 0.85 },
  close: { ref: 1.5, max: 12, rolloff: 1.4, volume: 0.9 },
  creepyStart: { ref: 1.6, max: 15, rolloff: 1.3, volume: 0.95 },
  creepyVoice: { ref: 1.5, max: 14, rolloff: 1.35, volume: 0.95 },
  creepyLoop: { ref: 1.6, max: 15, rolloff: 1.3, volume: 0.8 },
  // Heavy door pounding is meant to carry through several rooms — much further than footsteps.
  heavyBang: { ref: 2.8, max: 24, rolloff: 1.05, volume: 1.0 },
  breach: { ref: 2.8, max: 26, rolloff: 1.0, volume: 1.0 },
};

interface Slot {
  host: Object3D;
  sound: PositionalAudio | null;
}

export interface DoorLockAudioHandle {
  dispose: () => void;
}

export function installDoorLockAudio(
  scene: Scene,
  audio: GameAudio,
  fallbackPos: Vec3,
  files: DoorLockAudioFiles = DOOR_LOCK_AUDIO_FILES,
): DoorLockAudioHandle {
  const pools = new Map<string, Slot[]>();
  const cursors = new Map<string, number>();
  const allSlots: Slot[] = [];
  const unsubs: (() => void)[] = [];

  const keyOf = (cue: CueKind, file: string): string => `${cue}:${file}`;
  const cleanFiles = (cue: CueKind): string[] =>
    files[cue].map((f) => f.trim()).filter((f) => f.length > 0);

  for (const cue of Object.keys(files) as CueKind[]) {
    for (const file of cleanFiles(cue)) {
      const key = keyOf(cue, file);
      if (pools.has(key)) continue;
      // One loop channel per loop file; three overlapping one-shots per file for ringing impacts.
      const count = cue === 'creepyLoop' ? 1 : 3;
      const list: Slot[] = [];
      for (let i = 0; i < count; i++) {
        const host = new Object3D();
        host.name = `door-sfx:${cue}:${i}`;
        scene.add(host);
        const slot: Slot = { host, sound: null };
        allSlots.push(slot);
        // Optional on purpose: a typo in a filename stays silent instead of throwing a red error box.
        void audio.attachOptional(host, file, TUNE[cue]).then((snd) => {
          slot.sound = snd;
        });
        list.push(slot);
      }
      pools.set(key, list);
    }
  }

  const playFile = (cue: CueKind, file: string, pos: Vec3, intensity = 1): void => {
    const key = keyOf(cue, file);
    const list = pools.get(key);
    if (!list || list.length === 0) return;
    const next = (cursors.get(key) ?? 0) % list.length;
    cursors.set(key, next + 1);
    const slot = list[next];
    const snd = slot?.sound;
    if (!slot || !snd || !snd.buffer) return;
    if (snd.isPlaying) snd.stop();
    slot.host.position.copy(pos);
    slot.host.updateMatrixWorld(true);
    const isLoop = cue === 'creepyLoop';
    snd.setLoop(isLoop);
    const jitter = cue === 'heavyBang' ? 0.08 : cue === 'creepyVoice' || cue === 'creepyStart' ? 0.14 : 0.05;
    snd.setPlaybackRate(1 + (Math.random() * 2 - 1) * jitter);
    const baseVol = TUNE[cue].volume ?? 0.9;
    snd.setVolume(cue === 'heavyBang' ? baseVol * (0.85 + 0.15 * intensity) : baseVol);
    snd.play();
  };

  const playRandom = (cue: CueKind, pos: Vec3, intensity = 1): void => {
    const options = cleanFiles(cue);
    if (options.length === 0) return;
    const file = options[Math.floor(Math.random() * options.length)] ?? options[0];
    if (file) playFile(cue, file, pos, intensity);
  };

  const stopLoops = (): void => {
    for (const slot of allSlots) {
      if (slot.sound?.getLoop() && slot.sound.isPlaying) slot.sound.stop();
    }
  };

  unsubs.push(
    globalBus.on('door:state', (e) => {
      const pos = e.pos ?? fallbackPos;
      if (e.state === 'locked') playRandom('lock', pos);
      else if (e.state === 'unlocked') playRandom('unlock', pos);
      else if (e.state === 'open') playRandom('open', pos);
      else if (e.state === 'closed') playRandom('close', pos);
    }),
    globalBus.on('daayan:door-pounding', (e) => {
      switch (e.phase) {
        case 'start':
          playRandom('creepyStart', e.pos);
          if (cleanFiles('creepyLoop').length > 0) playRandom('creepyLoop', e.pos);
          break;
        case 'voice':
          playRandom('creepyVoice', e.pos);
          break;
        case 'bang': {
          const bangs = cleanFiles('heavyBang');
          const picked = bangs.length > 0 ? bangs[(Math.max(1, e.hit) - 1) % bangs.length] : undefined;
          if (picked) playFile('heavyBang', picked, e.doorPos, e.intensity);
          break;
        }
        case 'breach':
          stopLoops();
          playRandom('breach', e.doorPos, e.intensity);
          break;
        case 'end':
          stopLoops();
          break;
      }
    }),
  );

  return {
    dispose: () => {
      for (const u of unsubs) u();
      unsubs.length = 0;
      for (const slot of allSlots) {
        if (slot.sound?.isPlaying) slot.sound.stop();
        slot.host.removeFromParent();
      }
      allSlots.length = 0;
      pools.clear();
    },
  };
}
