/**
 * EndingPlayer — the video ending, played when the third lock turns.
 *
 * The game hands over to a black screen, and the anime cutscene plays on it — the house goes quiet,
 * the road is empty, and she does not follow. This exists because the story is better told in
 * hand-directed anime shots than in real-time 3D; the intro cutscene already proved the pipeline.
 *
 * Choices that are not obvious:
 *
 * - **Black first, then the shots.** The player has just turned the third lock; an instant hard cut
 *   to video is a jolt. The overlay fades in over FADE_IN_MS (the "black screen with a fade"), the
 *   clips play, and when they end the black STAYS — the end card lands on top of it. There is no
 *   fade back to the game; the run is over.
 *
 * - **Same two-<video>-element swap as the intro.** While one shot plays, the next is already
 *   decoding, so the cut between shots is a frame swap, not a stall.
 *
 * - **A shot that cannot play is skipped, never waited on.** A decode error or a stall moves to the
 *   next shot. If every clip is missing (the video package has not landed yet), the player still
 *   reaches `onFinish` — black, then the end card. The ending must never soft-lock the run.
 *
 * - **It does not enforce anything on its own.** The caller locks the player, pauses the HUD and
 *   marks the run escaped before calling this; this module only plays media and calls `onFinish`.
 */

import { localize } from '@/ui/Strings';

/** Same serving convention as the intro: straight out of public/, no bundler involvement. */
const ENDING_CLIPS: readonly string[] = Array.from(
  { length: 8 },
  (_, i) => `/assets/video/ending/${String(i + 1).padStart(2, '0')}.mp4`,
);

/** Above the kill-fx layer (8500) so it hides the HUD, below the overlay (9000) so the end card lands on top of the black. */
const Z = 8600;
/** Fade to black before the first shot. */
const FADE_IN_MS = 900;
/** A shot whose playhead has not moved for this long, while the app is foregrounded, is skipped. */
const STALL_MS = 8000;
const SHOT_FADE_MS = 450;

export interface EndingPlayerOptions {
  /** Called exactly once, when the last shot finishes, all shots are skipped, or the player skips. */
  onFinish(): void;
}

/**
 * Fade the world out to black (the "black screen with a fade"), play every clip in order, and
 * resolve on the black. The black layer is left in place behind the end card; it is removed only
 * when the page reloads (the end card's button reloads) or when `stopAndRemove` is called directly.
 */
export function playEnding({ onFinish }: EndingPlayerOptions): Promise<void> {
  return new Promise<void>((resolve) => {
    const root = document.createElement('div');
    root.id = 'ending-layer';
    root.style.cssText = `
      position: fixed; inset: 0; z-index: ${Z}; background: #000; overflow: hidden;
      opacity: 0; transition: opacity ${FADE_IN_MS}ms ease-in;
      user-select: none; -webkit-user-select: none; touch-action: none;
    `;

    const makeVideo = (): HTMLVideoElement => {
      const v = document.createElement('video');
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.setAttribute('webkit-playsinline', '');
      v.preload = 'auto';
      v.controls = false;
      v.disablePictureInPicture = true;
      v.style.cssText = `
        position: absolute; inset: 0; width: 100%; height: 100%;
        object-fit: contain; background: #000; opacity: 0; pointer-events: none;
      `;
      root.appendChild(v);
      return v;
    };

    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.textContent = `${localize('SKIP')} ›`;
    skipBtn.style.cssText = `
      position: absolute; z-index: 2;
      right: calc(14px + env(safe-area-inset-right, 0px));
      bottom: calc(12px + env(safe-area-inset-bottom, 0px));
      -webkit-appearance: none; appearance: none; -webkit-tap-highlight-color: transparent;
      min-height: 40px; padding: 0 16px; cursor: pointer;
      background: rgba(0,0,0,0.45); color: rgba(230,223,210,0.85);
      border: 1px solid rgba(255,255,255,0.22); border-radius: 2px;
      font: 600 12px/1 ui-monospace, monospace; letter-spacing: 0.16em;
    `;

    const soundHint = document.createElement('div');
    soundHint.textContent = localize('TAP FOR SOUND');
    soundHint.style.cssText = `
      position: absolute; z-index: 2; display: none; pointer-events: none;
      left: calc(14px + env(safe-area-inset-left, 0px));
      bottom: calc(22px + env(safe-area-inset-bottom, 0px));
      color: rgba(230,223,210,0.7); font: 600 11px/1 ui-monospace, monospace; letter-spacing: 0.14em;
    `;

    const a = makeVideo();
    const b = makeVideo();
    root.appendChild(skipBtn);
    root.appendChild(soundHint);
    document.body.appendChild(root);
    // Fade the black in; the first shot starts once the fade is underway.
    requestAnimationFrame(() => {
      root.style.opacity = '1';
    });

    let cur = a;
    let nxt = b;
    let index = 0;
    let muted = false;
    let finished = false;
    let lastProgressAt = performance.now();

    const load = (v: HTMLVideoElement, i: number): void => {
      const url = ENDING_CLIPS[i];
      if (url !== undefined) {
        v.src = url;
        v.load();
      } else {
        v.removeAttribute('src');
        v.load();
      }
    };

    const play = (v: HTMLVideoElement): void => {
      if (finished) return;
      if (v.error) {
        advance();
        return;
      }
      v.muted = muted;
      v.play().catch((err: unknown) => {
        if (finished || v !== cur) return;
        // Autoplay-with-sound refused; muted playback is always allowed.
        if (!muted && err instanceof DOMException && err.name === 'NotAllowedError') {
          muted = true;
          v.muted = true;
          soundHint.style.display = 'block';
          v.play().catch(() => {
            if (!finished && v === cur) advance();
          });
          return;
        }
        advance();
      });
    };

    function advance(): void {
      if (finished) return;
      index++;
      if (index >= ENDING_CLIPS.length) {
        finish();
        return;
      }
      const prev = cur;
      cur = nxt;
      nxt = prev;
      prev.pause();
      prev.style.opacity = '0';
      cur.style.opacity = '1';
      cur.style.transition = `opacity ${SHOT_FADE_MS}ms ease-out`;
      lastProgressAt = performance.now();
      play(cur);
      load(nxt, index + 1);
    }

    const onEnded = (e: Event): void => {
      if (e.target === cur) advance();
    };
    const onError = (e: Event): void => {
      if (e.target === cur) advance();
    };
    const onTime = (e: Event): void => {
      if (e.target === cur) lastProgressAt = performance.now();
    };
    for (const v of [a, b]) {
      v.addEventListener('ended', onEnded);
      v.addEventListener('error', onError);
      v.addEventListener('timeupdate', onTime);
    }

    // Skip shots whose playhead stalls; the run must always reach the end card.
    const watchdog = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (performance.now() - lastProgressAt > STALL_MS) advance();
    }, 1000);

    const onVisibility = (): void => {
      if (finished) return;
      if (document.visibilityState === 'visible') {
        lastProgressAt = performance.now();
        play(cur);
      } else {
        cur.pause();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const onTap = (): void => {
      if (!muted) return;
      muted = false;
      cur.muted = false;
      soundHint.style.display = 'none';
    };
    root.addEventListener('pointerdown', onTap);

    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        finish();
      }
    };
    // Capture phase so the key never reaches TouchControls or the pause menu.
    window.addEventListener('keydown', onKey, true);

    skipBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    skipBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      finish();
    });

    function finish(): void {
      if (finished) return;
      finished = true;
      window.clearInterval(watchdog);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('keydown', onKey, true);
      root.style.pointerEvents = 'none';
      // Release the decoders but KEEP the black — the end card lands on it.
      for (const v of [a, b]) {
        v.pause();
        v.removeAttribute('src');
        v.load();
      }
      onFinish();
      resolve();
    }

    load(cur, 0);
    load(nxt, 1);
    cur.style.opacity = '1';
    // Start the first shot once the fade to black is underway, per the spec.
    window.setTimeout(() => play(cur), Math.floor(FADE_IN_MS * 0.65));
  });
}
