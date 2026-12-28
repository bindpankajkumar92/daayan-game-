/**
 * BedClimbSfx — real single-take wooden creak played as Daayan's weight lands on the bed during the
 * under-bed catch beat (before the brief quiet pause and upside-down jumpscare).
 *
 * Mirrors CatchSting: hung directly on the camera because the player is lying flat beneath the
 * mattress during the locked cinematic, so the cue sounds the same under every bed model with no
 * wall occlusion or falloff drift.
 *
 * Shipped asset: option #13 from `sounds/bed-climb-options/` — "Creaking Wooden Floor [8]" by
 * SoundDesignForYou (Freesound #646696, CC0 1.0), copied bit-for-bit to
 * `public/assets/audio/bed-climb.mp3` (see `sounds/bed-climb/CREDITS.md`).
 */

import type { Camera, PositionalAudio } from 'three';
import type { GameAudio, SoundTune } from '@/audio/AudioManager';

/** Served from `/assets/audio/` by AudioManager. */
export const BED_CLIMB_SFX_FILE = 'bed-climb.mp3';

/**
 * Zero distance on the camera, matching CatchSting and Footsteps.
 * The trimmed #13 file measures -13.4 LUFS, so volume 0.42 (~-7.5 dB) keeps it natural and subtle
 * right above the hiding player (~-21 LUFS), leaving full headroom for the -14.1 LUFS jumpscare.
 */
const BED_CLIMB_TUNE: Partial<SoundTune> = { ref: 12, max: 12, rolloff: 1, volume: 0.42 };

export interface BedClimbSfx {
  /** Fire the bed-climb creak from its first sample. Safe no-op before decode finishes. */
  play: () => void;
}

export function installBedClimbSfx(audio: GameAudio, camera: Camera): BedClimbSfx {
  let snd: PositionalAudio | null = null;
  void audio.attachOptional(camera, BED_CLIMB_SFX_FILE, BED_CLIMB_TUNE).then((source) => {
    snd = source;
  });

  return {
    play: () => {
      if (!snd?.buffer) return;
      if (snd.isPlaying) snd.stop();
      snd.play();
    },
  };
}
