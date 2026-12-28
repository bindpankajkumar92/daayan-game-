/**
 * CatchSting — the jumpscare stab that fires the instant Daayan catches the player.
 *
 * The sound is option 06 from the `sounds/catch-jumpscare-options/` audition ("Modulated Synth
 * Stab", nomiqbomi, CC0), copied bit-for-bit to `public/assets/audio/catch-sting.mp3`. It is
 * already trimmed and levelled to −14 LUFS, so it plays at full volume here with no extra gain.
 *
 * Three choices worth keeping:
 *
 * - **Hung on the camera, not on her.** The catch is a cinematic — the camera turns to her face and
 *   stays locked there — so the listener is always at the source. A positional emitter at her root
 *   would tie the level to the room's walls and the anchor distance; on the camera it is the same
 *   hit in every bedroom and under the bed. (Footsteps use the same trick for the same reason.)
 *
 * - **Loaded when the house is built, fired synchronously.** The catch cannot wait for a decode:
 *   `play()` starts the sample on the same frame `DaayanKill.start()` does, and is a silent no-op if
 *   the buffer has not landed yet (a catch on the very first frame of a fresh load). Every normal
 *   catch happens long after `attach()` has finished, so this only covers the startup corner.
 *
 * - **Retrigger replaces rather than stacks.** `Audio.play()` warns and does nothing if the source
 *   is already playing, so a second catch inside the 3.25 s tail stops the old one first.
 */

import type { Camera, PositionalAudio } from 'three';
import type { GameAudio, SoundTune } from '@/audio/AudioManager';

/** Served from `/assets/audio/` by AudioManager. Same file as option 06 in the audition folder. */
export const CATCH_STING_FILE = 'catch-sting.mp3';

/** Zero distance on the camera, so the falloff numbers never bite; volume is the levelled file as-is. */
const CATCH_TUNE: Partial<SoundTune> = { ref: 12, max: 12, rolloff: 1, volume: 1 };

export interface CatchSting {
  /**
   * Fire the stab from its first sample. Safe to call before the file has decoded or with the scene
   * already disposed: it simply does nothing.
   */
  play: () => void;
}

/**
 * Preload the catch sting on the camera and return the trigger. Install it after `installAudio()`, so
 * there is a listener for the source to hang beside. The source itself belongs to AudioManager's
 * live list and goes out with `audio.dispose()`.
 */
export function installCatchSting(audio: GameAudio, camera: Camera): CatchSting {
  let snd: PositionalAudio | null = null;
  void audio.attach(camera, CATCH_STING_FILE, CATCH_TUNE).then((source) => {
    snd = source;
  });

  return {
    play: () => {
      // `buffer` guards a catch before the decode lands; see the header. A missing `snd` means the
      // load promise is still in flight, which is the same case.
      if (!snd?.buffer) return;
      if (snd.isPlaying) snd.stop();
      snd.play();
    },
  };
}
