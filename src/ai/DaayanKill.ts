/**
 * The catch cutscene. Standing: one grab, one sword hit, black. Under-bed: climb and inverted peek.
 * Wardrobe: sudden swordless door yank, violent face-in-POV lunge, then straight to black (no blood).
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

/**
 * Under-bed jumpscare (two-second clip at half speed): climbs onto the mattress, pauses out of
 * sight for a beat, then snaps upside-down below the bed lip staring at the player. No sword, no
 * blood — only the reveal jolt, dark-edge vignette pulse, and delayed stinger.
 */
export const BED_KILL_TIMING = {
  LOOK_LOCK: 0.14,
  /**
   * Clip ~0.18 s: fires real 0.76 s wood creak (#13) as her weight loads onto the bed
   * (0.36 -> 1.12 s wall), leaving ~0.44 s of dead silence before the inverted reveal at 1.56 s.
   */
  CLIMB_SFX: 0.36,
  /** Clip ~0.78 s: inverted face snaps down under the bed edge into clear view. */
  REVEAL: 1.56,
  /** Hold the inverted stare, then close to black after the mini-lunge. */
  BLACK: 2.75,
  BLACK_FADE: 0.45,
  END: 3.35,
  FADE_IN: KILL_TIMING.FADE_IN,
} as const;

/**
 * Almirah sequence (baked by tools/create-wardrobe-jumpscare.mjs, 1.56 s clip at 1.0x speed, so clip
 * time == wall-clock seconds). Swordless and bloodless:
 *  - 0.00 -> 0.50 s ALMIRAH OPENING: she grips the knobs and swings both real almirah doors wide open
 *    outward on their hinges (DOOR_START=0.07 -> OPEN=0.46), mouth NORMAL, feet planted at anchor.
 *  - 0.50 -> 1.02 s APPROACH: she releases the doors and charges from the doorway straight into POV
 *    (APPROACH_START=0.50 -> GRAB=1.02), mouth unhinging wider and wider Pennywise-style to full maw.
 *  - 1.02 s GRAB: pulseOnly vignette + stinger + shake (never fx.flash blood, no sword).
 *  - 1.02 -> 1.44 s full-maw tremble hold -> straight to black -> respawn/death at END=1.72 s.
 */
export const WARDROBE_KILL_TIMING = {
  LOOK_LOCK: 0.07,
  /** Wall 0.07 s: she starts pulling the almirah doors open (hinged door leaves begin swinging). */
  DOOR_START: 0.07,
  /** Wall 0.46 s: almirah doors fully swung open; her mouth is still NORMAL here. */
  OPEN: 0.46,
  /** Wall 0.50 s: releases the doors and begins charging toward POV (mouth starts opening). */
  APPROACH_START: 0.5,
  /** Wall 1.02 s: finishes approach at POV with the full unhinged maw -> impact. */
  GRAB: 1.02,
  /** Cut to black straight after the maw hold (no blood, no sword aftermath). */
  BLACK: 1.44,
  BLACK_FADE: 0.2,
  END: 1.72,
  FADE_IN: KILL_TIMING.FADE_IN,
} as const;

export type KillMode = 'standing' | 'under-bed' | 'wardrobe';

/** Authored distances from the player's eye to her root. */
const ANCHOR_DISTANCE = 0.65;
const BED_ANCHOR_DISTANCE = 1.05;
/**
 * The wardrobe clip was authored for her root 0.95 m in front of the pocket, square to the doors.
 * Shared with DaayanAI, which stages the fixed anchor from the active wardrobe spot.
 */
export const WARDROBE_ANCHOR_DISTANCE = 0.95;
/** Root distance from the pocket she charges to during the lunge (feet stay clear of doors). */
export const WARDROBE_LUNGE_END_DISTANCE = 0.52;
/** Seconds into the cutscene when the door-opening phase ends and the approach charge starts. */
export const WARDROBE_APPROACH_START = 0.5;
/** Duration in seconds of the approach charge itself (APPROACH_START -> GRAB = 1.02 - 0.50). */
export const WARDROBE_LUNGE_DURATION = 0.52;
/** Maximum outward swing of each almirah door leaf in radians (~98.5 deg), shared with Hiding. */
export const WARDROBE_DOOR_MAX_ANGLE = 1.72;

/**
 * Outward door swing angle (radians) as a pure function of wall-clock seconds into the wardrobe beat.
 * Shared by Hiding's hinged door leaves and DaayanMawTeeth/clip timing so hands, knobs and doors agree.
 */
export function wardrobeDoorAngleRad(elapsed: number): number {
  const start = WARDROBE_KILL_TIMING.DOOR_START;
  const end = WARDROBE_KILL_TIMING.OPEN;
  const u = Math.min(1, Math.max(0, (elapsed - start) / Math.max(1e-6, end - start)));
  const e = 1 - Math.pow(1 - u, 2.6); // snappy yank into a wide swing, settling by OPEN
  return WARDROBE_DOOR_MAX_ANGLE * e;
}

const SHAKE_LIFE = 0.3;

export interface KillPlayer {
  getPosition(): Point3;
  /** The floor under the player's feet; the kill must stay on their storey, not hers. */
  getGroundY(): number;
  getFacing(): { yaw: number; pitch: number };
  look(yaw: number, pitch: number): void;
  setMovementLocked(locked: boolean): void;
}

/** Fixed staging pose for a wardrobe catch: her root in front of the doors, facing them. */
export interface WardrobeKillPose {
  anchor: Point3;
  yaw: number;
}

export interface KillAI {
  getPosition(): Point3;
  getEye(): Point3;
  beginKill(anchor: Point3, yaw: number): boolean;
  beginBedKill(anchor: Point3, yaw: number): boolean;
  beginWardrobeKill(anchor: Point3, yaw: number): boolean;
  /** Animated head position during a close-up; standing may return her ordinary eye. */
  getKillLookTarget(): Point3;
  /** Optional eye-midpoint target for the wardrobe jumpscare so the camera looks eye-to-eye, not up her chin. */
  getWardrobeFaceTarget?(): Point3;
  /**
   * Square-on stance in front of the active wardrobe, or null when the player is not hiding in one.
   * The clip was authored against the doors, not the line she approached on, so it cannot be derived
   * from her position the way the standing and bed anchors are.
   */
  getWardrobeKillAnchor(): WardrobeKillPose | null;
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
  /** Dark-edge impact pulse with no blood splatter (under-bed jumpscare). */
  pulseOnly?: () => void;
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
  /** Optional bed-climb foley fired as she steps onto the mattress during the under-bed beat. */
  onBedClimb?: () => void;
  /** Optional jumpscare stinger fired on the under-bed inverted-face reveal beat. */
  onReveal?: () => void;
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
  private bedClimbed = false;
  private revealed = false;
  private blacked = false;
  private bedLookAnchor: Point3 = { x: 0, y: 0.34, z: 0 };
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

    let anchor: Point3;
    let yaw: number;
    if (mode === 'wardrobe') {
      // Square to the doors at the authored distance. A missing spot means there is no wardrobe to
      // stage the clip in, so the caller's instant fallback has to run instead.
      const pose = ai.getWardrobeKillAnchor();
      if (!pose) return false;
      anchor = { x: pose.anchor.x, y: pose.anchor.y, z: pose.anchor.z };
      yaw = pose.yaw;
    } else {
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
      anchor = {
        x: p.x + (dx / dist) * anchorDistance,
        y: player.getGroundY(),
        z: p.z + (dz / dist) * anchorDistance,
      };
      // Her forward is +Z, and she must look at the player.
      yaw = Math.atan2(p.x - anchor.x, p.z - anchor.z);
    }
    const began = mode === 'under-bed'
      ? ai.beginBedKill(anchor, yaw)
      : mode === 'wardrobe'
        ? ai.beginWardrobeKill(anchor, yaw)
        : ai.beginKill(anchor, yaw);
    if (!began) return false;
    this.mode = mode;

    this.bedLookAnchor = { x: anchor.x, y: anchor.y + 0.34, z: anchor.z };
    const eye = mode === 'under-bed'
      ? this.bedLookAnchor
      : mode === 'standing'
        ? ai.getEye()
        : ai.getKillLookTarget();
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
    this.bedClimbed = false;
    this.revealed = false;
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
    // the bed her inverted head moves over the edge, and in the wardrobe she leans in behind the
    // grabbing hand, so re-read that bone after every mixer tick for both close-ups.
    const timing = this.mode === 'under-bed'
      ? BED_KILL_TIMING
      : this.mode === 'wardrobe'
        ? WARDROBE_KILL_TIMING
        : KILL_TIMING;
    if (this.mode === 'under-bed') {
      // Keep the camera low and level on the bedside gap while she climbs onto the bed, then snap
      // straight to her inverted head the moment she drops down into the jumpscare.
      const p = player.getPosition();
      const target = this.elapsed >= BED_KILL_TIMING.REVEAL - 0.14
        ? this.deps.ai.getKillLookTarget()
        : this.bedLookAnchor;
      const vx = target.x - p.x;
      const vz = target.z - p.z;
      this.targetYaw = Math.atan2(-vx, -vz);
      this.targetPitch = Math.atan2(target.y - p.y, Math.max(0.001, Math.hypot(vx, vz)));
    } else if (this.mode === 'wardrobe') {
      const p = player.getPosition();
      const face = this.deps.ai.getWardrobeFaceTarget
        ? this.deps.ai.getWardrobeFaceTarget()
        : this.deps.ai.getKillLookTarget();
      const vx = face.x - p.x;
      const vz = face.z - p.z;
      this.targetYaw = Math.atan2(-vx, -vz);
      this.targetPitch = Math.atan2(face.y - p.y, Math.max(0.001, Math.hypot(vx, vz)));
    } else if (this.mode !== 'standing') {
      const p = player.getPosition();
      const eye = this.deps.ai.getKillLookTarget();
      const vx = eye.x - p.x;
      const vz = eye.z - p.z;
      this.targetYaw = Math.atan2(-vx, -vz);
      this.targetPitch = Math.atan2(eye.y - p.y, Math.max(0.001, Math.hypot(vx, vz)));
    }
    // Wardrobe: stare at the closed doors until they burst open (OPEN), then whip onto her charging
    // face in 0.07 s and keep tracking the head bone. Standing/bed keep their existing look lock.
    const lockStart = this.mode === 'wardrobe' ? WARDROBE_KILL_TIMING.OPEN : 0;
    const lockDur = this.mode === 'wardrobe' ? 0.07 : timing.LOOK_LOCK;
    const t = Math.min(1, Math.max(0, (this.elapsed - lockStart) / lockDur));
    const eased = t * t * (3 - 2 * t);
    player.look(
      lerpAngle(this.startYaw, this.targetYaw, eased),
      this.startPitch + (this.targetPitch - this.startPitch) * eased,
    );

    if (this.mode === 'under-bed') {
      if (!this.bedClimbed && this.elapsed >= BED_KILL_TIMING.CLIMB_SFX) {
        this.bedClimbed = true;
        this.deps.onBedClimb?.();
      }
      if (!this.revealed && this.elapsed >= BED_KILL_TIMING.REVEAL) {
        this.revealed = true;
        fx.pulseOnly?.();
        this.addShake(0.026);
        this.deps.onReveal?.();
      }
    } else if (this.mode === 'wardrobe') {
      // Swordless, bloodless jumpscare: impact is vignette pulse + shake + stinger on face arrival,
      // never fx.flash() (blood splatter) and never a sword HIT beat. After the short hold it cuts to black.
      if (!this.revealed && this.elapsed >= WARDROBE_KILL_TIMING.GRAB) {
        this.revealed = true;
        this.grabbed = true;
        fx.pulseOnly?.();
        this.addShake(0.055);
        this.deps.onReveal?.();
      }
    } else {
      if (!this.grabbed && this.elapsed >= KILL_TIMING.GRAB) {
        this.grabbed = true;
        this.addShake(0.006);
      }
      if (!this.hit && this.elapsed >= KILL_TIMING.HIT) {
        this.hit = true;
        fx.flash();
        this.addShake(0.02);
      }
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

    // Subtle escalating shudder while her mouth unhinges during the approach, then full struggle
    // tremor while she holds you at the lens after the maw impact.
    if (this.mode === 'wardrobe' && this.elapsed >= WARDROBE_KILL_TIMING.APPROACH_START && this.elapsed < WARDROBE_KILL_TIMING.GRAB) {
      const u = (this.elapsed - WARDROBE_KILL_TIMING.APPROACH_START) / (WARDROBE_KILL_TIMING.GRAB - WARDROBE_KILL_TIMING.APPROACH_START);
      const amp = 0.002 + 0.006 * u * u;
      camera.rotateX(Math.sin(this.elapsed * 83) * amp);
      camera.rotateY(Math.cos(this.elapsed * 69) * amp);
    } else if (this.mode === 'wardrobe' && this.elapsed >= WARDROBE_KILL_TIMING.GRAB && this.elapsed < timing.BLACK) {
      camera.rotateX(Math.sin(this.elapsed * 91) * 0.009);
      camera.rotateY(Math.cos(this.elapsed * 77) * 0.009);
    }

    fx.update(dt);
    if (this.elapsed >= timing.END) {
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
