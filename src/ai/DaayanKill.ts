/**
 * The catch cutscene: one grab, one sword hit, black.
 *
 * The animation itself lives in `daayan-kill.glb` and is played by the AI (it owns her mixer). This
 * class owns only the things the clip cannot: where she stands relative to the player, where the
 * camera looks, the hit flash, the black frame, and the hand-off back to the game.
 *
 * Two choices are deliberate:
 *
 * - **The camera rotates, it never translates.** A dolly toward her can put the camera inside a
 *   wall in a narrow bedroom, and the anchor is chosen from her real approach line precisely so this
 *   works in any room. Shake is rotation-only for the same reason.
 * - **She is placed 0.65 m from the player's eye along the line she just walked.** The clip was
 *   authored at that distance, so the grab reaches the lens without root motion. Moving her along
 *   that line is safe: it is the space she just crossed.
 *
 * Every finish path is one-way. `active` is cleared before the callbacks run, so a callback that
 * triggers another catch cannot re-enter a finished sequence.
 */

/** Plain read-only position; three's Vector3 satisfies it, and tests can pass an object literal. */
export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/**
 * The clip is authored with the grab at 0.33 s and the blade impact at 0.95 s, then played at 0.5x
 * (see `KILL_TIME_SCALE` in DaayanAI). These are the wall-clock times after that slowdown: the grab
 * lands at 0.66 s and the sword at 1.90 s.
 *
 * The black no longer starts on the impact. It used to, and the blood had nothing to be seen against:
 * the hit layer sat inside the black layer, so it was multiplied by a black opacity that was still 0.
 * The blood now holds on screen for 0.55 s before the black closes over it.
 */
export const KILL_TIMING = {
  /** How long the forced look takes to reach her. A cut, not a pan. */
  LOOK_LOCK: 0.08,
  /** Her left hand closes on the player here; camera jolt. */
  GRAB: 0.66,
  /** Blade impact; blood lands on the lens. */
  HIT: 1.9,
  /** The black begins closing over the blood. */
  BLACK: 2.45,
  BLACK_FADE: 0.5,
  /** Warp/death card, after the black is complete. */
  END: 3.05,
  /** Black lifts over this long after a bed respawn. */
  FADE_IN: 0.6,
} as const;

/** The two-second climb / inverted bedside peek / stab clip also runs at half speed. */
export const BED_KILL_TIMING = {
  LOOK_LOCK: 0.12,
  HIT: 2.5,
  BLACK: 3.1,
  BLACK_FADE: 0.5,
  END: 3.8,
  FADE_IN: KILL_TIMING.FADE_IN,
} as const;

export type KillMode = 'standing' | 'under-bed';

/** Authored distances from the player's eye to her root. */
const ANCHOR_DISTANCE = 0.65;
const BED_ANCHOR_DISTANCE = 1.05;

const SHAKE_LIFE = 0.3;

export interface KillPlayer {
  getPosition(): Point3;
  /** The floor under the player's feet; the kill must stay on their storey, not hers. */
  getGroundY(): number;
  getFacing(): { yaw: number; pitch: number };
  look(yaw: number, pitch: number): void;
  setMovementLocked(locked: boolean): void;
}

export interface KillAI {
  getPosition(): Point3;
  getEye(): Point3;
  beginKill(anchor: Point3, yaw: number): boolean;
  beginBedKill(anchor: Point3, yaw: number): boolean;
  /** Animated head position during the bedside reveal; standing may return her ordinary eye. */
  getKillLookTarget(): Point3;
}

export interface KillHud {
  setCinematic(on: boolean): void;
}

export interface KillCamera {
  rotateX(angle: number): void;
  rotateY(angle: number): void;
  rotateZ(angle: number): void;
}

export interface KillFxLike {
  begin(): void;
  flash(): void;
  setBlack(value: number, seconds: number): void;
  update(dt: number): void;
  endCinematic(): void;
  reset(): void;
}

export interface KillDeps {
  player: KillPlayer;
  ai: KillAI;
  hud: KillHud;
  camera: KillCamera;
  fx: KillFxLike;
  /** Warp to the bed, reset her, and show the wake toast. */
  onRespawn: () => void;
  /** Show the existing "the house keeps you" card. */
  onDeath: () => void;
}

function lerpAngle(from: number, to: number, t: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * t;
}

export class DaayanKill {
  private active = false;
  private alive = true;
  private mode: KillMode = 'standing';
  private elapsed = 0;
  private startYaw = 0;
  private startPitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;
  private grabbed = false;
  private hit = false;
  private blacked = false;
  private shakeAmp = 0;
  private shakeElapsed = 0;

  constructor(private readonly deps: KillDeps) {}

  isActive(): boolean {
    return this.active;
  }

  getMode(): KillMode {
    return this.mode;
  }

  /** Wall-clock seconds since `start`, for anything that poses her in step with the beat. */
  getElapsed(): number {
    return this.elapsed;
  }

  /**
   * Begin the beat. Returns false when her kill action is not available (model still loading, clip
   * missing, or already playing), and the caller must use the old instant-catch path instead.
   */
  start(alive: boolean, mode: KillMode = 'standing'): boolean {
    if (this.active) return false;
    const { player, ai } = this.deps;
    const p = player.getPosition();
    const her = ai.getPosition();

    let dx = her.x - p.x;
    let dz = her.z - p.z;
    let dist = Math.hypot(dx, dz);
    if (dist < 0.05) {
      const f = player.getFacing();
      dx = -Math.sin(f.yaw);
      dz = -Math.cos(f.yaw);
      dist = 1;
    }
    const anchorDistance = mode === 'under-bed' ? BED_ANCHOR_DISTANCE : ANCHOR_DISTANCE;
    const anchor: Point3 = {
      x: p.x + (dx / dist) * anchorDistance,
      y: player.getGroundY(),
      z: p.z + (dz / dist) * anchorDistance,
    };
    // Her forward is +Z, and she must look at the player.
    const yaw = Math.atan2(p.x - anchor.x, p.z - anchor.z);
    const began = mode === 'under-bed' ? ai.beginBedKill(anchor, yaw) : ai.beginKill(anchor, yaw);
    if (!began) return false;
    this.mode = mode;

    const eye = mode === 'under-bed' ? ai.getKillLookTarget() : ai.getEye();
    const vx = eye.x - p.x;
    const vz = eye.z - p.z;
    const facing = player.getFacing();
    this.startYaw = facing.yaw;
    this.startPitch = facing.pitch;
    this.targetYaw = Math.atan2(-vx, -vz);
    this.targetPitch = Math.atan2(eye.y - p.y, Math.max(0.001, Math.hypot(vx, vz)));

    this.alive = alive;
    this.elapsed = 0;
    this.grabbed = false;
    this.hit = false;
    this.blacked = false;
    this.shakeAmp = 0;
    this.shakeElapsed = 0;
    this.active = true;

    player.setMovementLocked(true);
    this.deps.hud.setCinematic(true);
    this.deps.fx.begin();
    player.look(this.startYaw, this.startPitch);
    return true;
  }

  update(rawDt: number): void {
    const dt = Math.min(Math.max(rawDt, 0), 0.1);
    if (!this.active) {
      // The black outlives the beat: after a respawn the fade-in is the only thing left to drive.
      // The scene calls this every frame, so it does not need a second clock for that.
      this.deps.fx.update(dt);
      return;
    }
    this.elapsed += dt;
    const { player, fx, camera } = this.deps;

    // The look is forced for the whole beat, not just the lock-in: main drops look input while
    // cinematic, and re-writing it here means a stray sync cannot leave the camera off her. Under
    // the bed her inverted head moves over the edge, so re-read that bone after every mixer tick.
    const timing = this.mode === 'under-bed' ? BED_KILL_TIMING : KILL_TIMING;
    if (this.mode === 'under-bed') {
      const p = player.getPosition();
      const eye = this.deps.ai.getKillLookTarget();
      const vx = eye.x - p.x;
      const vz = eye.z - p.z;
      this.targetYaw = Math.atan2(-vx, -vz);
      this.targetPitch = Math.atan2(eye.y - p.y, Math.max(0.001, Math.hypot(vx, vz)));
    }
    const t = Math.min(1, this.elapsed / timing.LOOK_LOCK);
    const eased = t * t * (3 - 2 * t);
    player.look(
      lerpAngle(this.startYaw, this.targetYaw, eased),
      this.startPitch + (this.targetPitch - this.startPitch) * eased,
    );

    if (this.mode === 'standing' && !this.grabbed && this.elapsed >= KILL_TIMING.GRAB) {
      this.grabbed = true;
      this.addShake(0.006);
    }

    if (!this.hit && this.elapsed >= timing.HIT) {
      this.hit = true;
      fx.flash();
      this.addShake(0.02);
    }

    if (!this.blacked && this.elapsed >= timing.BLACK) {
      this.blacked = true;
      fx.setBlack(1, timing.BLACK_FADE);
    }

    if (this.shakeAmp > 0) {
      this.shakeElapsed += dt;
      const k = Math.max(0, 1 - this.shakeElapsed / SHAKE_LIFE);
      if (k <= 0) {
        this.shakeAmp = 0;
      } else {
        camera.rotateX(Math.sin(this.shakeElapsed * 92) * this.shakeAmp * k);
        camera.rotateY(Math.cos(this.shakeElapsed * 57) * this.shakeAmp * k * 0.7);
        camera.rotateZ(Math.sin(this.shakeElapsed * 73) * this.shakeAmp * k * 0.5);
      }
    }

    fx.update(dt);
    if (this.elapsed >= (this.mode === 'under-bed' ? BED_KILL_TIMING.END : KILL_TIMING.END)) {
      this.finish();
    }
  }

  /** Restore everything the sequence touched. Safe to call after the death card's begin-again. */
  reset(): void {
    this.active = false;
    this.deps.fx.reset();
    this.deps.hud.setCinematic(false);
    this.deps.player.setMovementLocked(false);
  }

  dispose(): void {
    this.active = false;
  }

  private addShake(amount: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
    this.shakeElapsed = 0;
  }

  private finish(): void {
    if (!this.active) return;
    this.active = false;
    const { player, hud, fx } = this.deps;
    // The overlay itself blocks movement on the death path, so the lock must come off either way.
    player.setMovementLocked(false);
    fx.endCinematic();
    if (this.alive) {
      this.deps.onRespawn();
      fx.setBlack(0, KILL_TIMING.FADE_IN);
      hud.setCinematic(false);
    } else {
      // Keep the black and the hidden HUD: they sit under the death card until begin-again resets.
      this.deps.onDeath();
    }
  }
}
