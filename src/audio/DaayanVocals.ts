/**
 * DaayanVocals — positional vocals hanging on Daayan's live world position.
 *
 * Two distinct roles:
 *   1. Patrol ambiance (`daayan-cackle.mp3`, `daayan-cry.mp3`): plays occasionally and randomly
 *      while she is awake and patrolling — never back-to-back, never every patrol tick.
 *   2. Ignition scream (`daayan-scream.mp3`): fires once from wherever she currently stands the
 *      moment the player's lantern ignites the coffin, interrupting any patrol vocal so the
 *      scream cuts cleanly across the house.
 *
 * Source files live in `sounds/game-sfx-library/04_daayan_vocals/`; exported cleanly to
 * `public/assets/audio/` with pure linear gain (scream pulled down from +9.2 dBFS raw peak).
 */

import { Object3D, type PositionalAudio, type Scene } from 'three';
import type { Vec3 } from '@/core/types';
import type { GameAudio, SoundTune } from '@/audio/AudioManager';

export const DAAYAN_VOCAL_FILES = {
  patrol: ['daayan-cackle.mp3', 'daayan-cry.mp3'] as const,
  scream: 'daayan-scream.mp3',
} as const;

// Tuned for pin-point 3D HRTF localization across rooms and floors (mono source required by PannerNode).
const PATROL_TUNE: Partial<SoundTune> = { ref: 2.0, max: 45, rolloff: 1.0, volume: 0.9 };
/** Wide carry so her scream echoes directionally from wherever she is when the coffin ignites. */
const SCREAM_TUNE: Partial<SoundTune> = { ref: 4.5, max: 60, rolloff: 0.65, volume: 0.85 };

function enableSpatialHRTF(snd: PositionalAudio): void {
  try {
    snd.panner.panningModel = 'HRTF';
    snd.setDistanceModel('inverse');
  } catch {
    /* keep default equalpower panner on older WebViews */
  }
}

const rand = (min: number, max: number): number => min + Math.random() * (max - min);

export interface DaayanVocalsHandle {
  /** Advance patrol timer and keep the emitter locked to Daayan's live world position. */
  update: (dt: number, pos: Vec3, canPatrol: boolean) => void;
  /** Interrupt patrol vocals and scream immediately from Daayan's current position. */
  playScream: (pos: Vec3) => void;
  /** Stop any currently playing patrol vocal (scream is left untouched unless dispose runs). */
  stopPatrol: () => void;
  dispose: () => void;
}

export function installDaayanVocals(scene: Scene, audio: GameAudio): DaayanVocalsHandle {
  const host = new Object3D();
  host.name = 'daayan-vocals-emitter';
  scene.add(host);

  const patrolSounds: (PositionalAudio | null)[] = DAAYAN_VOCAL_FILES.patrol.map(() => null);
  let screamSound: PositionalAudio | null = null;

  DAAYAN_VOCAL_FILES.patrol.forEach((file, i) => {
    void audio.attachOptional(host, file, PATROL_TUNE).then((snd) => {
      enableSpatialHRTF(snd);
      patrolSounds[i] = snd;
    });
  });
  void audio.attachOptional(host, DAAYAN_VOCAL_FILES.scream, SCREAM_TUNE).then((snd) => {
    enableSpatialHRTF(snd);
    screamSound = snd;
  });

  // Initial delay after wake/start so she does not vocalise the exact frame she wakes up.
  let nextWait = rand(12, 24);
  let lastPatrolIdx = -1;
  let wasPatrolling = false;

  const stopPatrol = (): void => {
    for (const snd of patrolSounds) {
      if (snd?.isPlaying) snd.stop();
    }
  };

  const anyPatrolPlaying = (): boolean => patrolSounds.some((s) => s?.isPlaying === true);

  const updatePos = (pos: Vec3): void => {
    host.position.copy(pos);
    host.updateMatrixWorld(true);
  };

  return {
    update: (rawDt, pos, canPatrol) => {
      updatePos(pos);
      if (!canPatrol) {
        if (wasPatrolling) {
          stopPatrol();
          wasPatrolling = false;
          nextWait = rand(12, 24);
        }
        return;
      }
      wasPatrolling = true;
      if (screamSound?.isPlaying || anyPatrolPlaying()) return;

      const dt = Math.min(Math.max(rawDt, 0), 0.1);
      nextWait -= dt;
      if (nextWait > 0) return;

      // Not every roll speaks — quiet patrol stretches keep the cue unpredictable and eerie.
      if (Math.random() > 0.65) {
        nextWait = rand(14, 26);
        return;
      }

      const ready = patrolSounds
        .map((snd, idx) => (snd?.buffer ? idx : -1))
        .filter((idx) => idx >= 0);
      if (ready.length === 0) {
        nextWait = 4;
        return;
      }
      let idx = ready[Math.floor(Math.random() * ready.length)]!;
      if (ready.length > 1 && idx === lastPatrolIdx) {
        idx = ready[(ready.indexOf(idx) + 1) % ready.length]!;
      }
      lastPatrolIdx = idx;
      const snd = patrolSounds[idx];
      if (!snd?.buffer) return;
      snd.setPlaybackRate(1 + (Math.random() * 2 - 1) * 0.05);
      snd.play();
      nextWait = rand(20, 40);
    },
    playScream: (pos) => {
      stopPatrol();
      updatePos(pos);
      if (!screamSound?.buffer) return;
      if (screamSound.isPlaying) screamSound.stop();
      screamSound.play();
    },
    stopPatrol,
    dispose: () => {
      stopPatrol();
      if (screamSound?.isPlaying) screamSound.stop();
      host.removeFromParent();
    },
  };
}
