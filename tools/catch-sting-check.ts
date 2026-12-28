/**
 * Headless checks for the catch jumpscare stinger.
 *
 * The sound is option 06 of the catch-jumpscare audition ("Modulated Synth Stab"), shipped as
 * `public/assets/audio/catch-sting.mp3` and installed by `src/audio/CatchSting.ts`. Three things
 * are easy to break silently:
 *
 *  1. The asset has to sit where AudioManager serves it from (`/assets/audio/`) and be a real MP3.
 *  2. The source has to be attached to the camera (the listener) with the right file name and full
 *     volume; a typo in the filename would otherwise only show up as a red error box in play.
 *  3. `play()` before the decode lands must be a silent no-op rather than a throw, and a retrigger
 *     while the previous hit is still ringing must stop it first — three's `Audio.play()` refuses a
 *     second play otherwise.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CATCH_STING_FILE, installCatchSting } from '../src/audio/CatchSting.js';
import type { GameAudio } from '../src/audio/AudioManager.js';

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures++;
}

// --- 1. Shipped asset --------------------------------------------------------
console.log('=== 1. SHIPPED ASSET ===');
{
  // The runner bundles this file into tools/.tmp and runs it from the project root, so resolve the
  // shipped asset the same way the other checks do: from the working directory.
  const asset = join(process.cwd(), 'public', 'assets', 'audio', CATCH_STING_FILE);
  check('stinger filename is catch-sting.mp3', CATCH_STING_FILE === 'catch-sting.mp3', CATCH_STING_FILE);
  check('asset exists under public/assets/audio', existsSync(asset), asset);
  if (existsSync(asset)) {
    const bytes = statSync(asset).size;
    const head = readFileSync(asset).subarray(0, 3);
    const id3 = head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33;
    const frameSync = head[0] === 0xff && (head[1] ?? 0) % 32 >= 28;
    check('asset is a non-empty MP3', bytes > 10_000 && (id3 || frameSync), `${bytes} bytes`);
  }
}

// --- 2. Install and play -----------------------------------------------------
console.log('\n=== 2. INSTALL AND PLAY ===');
{
  interface FakeSound {
    buffer: object | null;
    isPlaying: boolean;
    plays: number;
    stops: number;
    play(): void;
    stop(): void;
  }
  const calls: { host: unknown; file: string; tune?: { volume?: number } }[] = [];
  let resolveAttach: ((snd: FakeSound) => void) | null = null;
  const fakeAudio = {
    attach: (host: unknown, file: string, tune?: { volume?: number }) => {
      calls.push({ host, file, tune });
      return new Promise<FakeSound>((res) => {
        resolveAttach = res;
      });
    },
    attachOptional: () => {
      throw new Error('catch sting must use attach(), not attachOptional()');
    },
    dispose: () => {
      /* no-op */
    },
  } as unknown as GameAudio;

  const camera = { name: 'listener-camera' };
  const sting = installCatchSting(fakeAudio, camera as never);
  check('attaches once', calls.length === 1, `${calls.length}`);
  check('attaches the stinger file', calls[0]?.file === CATCH_STING_FILE, calls[0]?.file ?? 'none');
  check('hangs the source on the camera', calls[0]?.host === camera);
  check('plays at full volume', calls[0]?.tune?.volume === 1, `${calls[0]?.tune?.volume}`);

  let threwBeforeDecode = false;
  try {
    sting.play();
  } catch {
    threwBeforeDecode = true;
  }
  check('play before decode is a silent no-op', !threwBeforeDecode && resolveAttach !== null);

  let plays = 0;
  let stops = 0;
  const snd: FakeSound = {
    buffer: {},
    isPlaying: false,
    play() {
      plays++;
      this.isPlaying = true;
    },
    stop() {
      stops++;
      this.isPlaying = false;
    },
  };
  resolveAttach?.(snd);
  await Promise.resolve();
  await Promise.resolve();

  sting.play();
  check('play after decode fires the sample once', plays === 1 && snd.isPlaying, `plays=${plays}`);

  sting.play();
  check('retrigger stops the ringing hit before replaying', stops === 1 && plays === 2 && snd.isPlaying, `stops=${stops} plays=${plays}`);

  snd.isPlaying = false;
  sting.play();
  check('finished hit replays without a stop', stops === 1 && plays === 3, `stops=${stops} plays=${plays}`);

  snd.buffer = null;
  sting.play();
  check('missing buffer stays silent', plays === 3, `plays=${plays}`);
}

console.log(`\n${failures === 0 ? 'CATCH STING OK' : `${failures} CATCH STING CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
