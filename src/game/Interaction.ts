/**
 * Interaction — crosshair picking for everything the player can use.
 *
 * An object offers its prompt only while the dot at the centre of the screen is on it. "On it" is
 * the view ray passing within `radius` metres of the object's grab point (plus a little slack that
 * grows with distance, so a key across the room does not need pixel aim), and the object being
 * within `reach`. Standing next to a note and looking at the wall offers nothing.
 *
 * No raycasting against meshes. A ray against the merged house geometry would need per-prop
 * meshes kept out of the merge to be hittable, and it fails exactly where players expect it to
 * work: the edge of a note lying flat on a table, a candle behind a chair leg. A distance from a
 * point to a ray costs a dot product per candidate and has no such holes.
 *
 * Where several objects are under the dot, the most specific one (smallest radius) wins, so a
 * note lying in an open drawer beats the drawer it is lying in.
 *
 * Labels are functions, not strings, because what an object offers changes with state: the same
 * lock is "Locked — needs a key", then "Use Brass Key", then nothing at all. Returning null is
 * how an object says "not now" without being unregistered and re-registered.
 */

import { Vector3 } from 'three';
import type { Engine } from '@/core/Engine';

export type InteractionVerb = 'interact' | 'hide' | 'exit';

export interface Interactable {
  id: string;
  /** World position of the thing's grab point — not necessarily its mesh origin. */
  pos: Vector3;
  /** How close the player must stand, in metres. Default 2.2. */
  reach?: number;
  /**
   * How far from the grab point the crosshair may be, in metres, and still count as pointing at
   * it. Roughly the object's own half-size: 0.15 for a key or a note, 0.5 for a drawer or a
   * bed, 0.8 for a door. Default 0.5.
   */
  radius?: number;
  /** Prompt text, or null when this object currently offers nothing. */
  label: () => string | null;
  /** Action word displayed on the touch button. Defaults to the generic interaction. */
  verb?: () => InteractionVerb;
  onUse: () => void;
  /**
   * Optional second action on the same object (doors: lock/unlock while E opens/closes). Shown as an
   * `L` hint on keyboard and a contextual button on touch. Null hides the secondary prompt.
   */
  secondaryLabel?: () => string | null;
  /** Short label key for the contextual touch button, e.g. `LOCK`. Defaults to `LOCK`. */
  secondaryVerb?: () => string;
  onSecondary?: () => void;
}

/** Aim tolerance when an item states no radius. */
const DEFAULT_RADIUS = 0.5;
/** Extra aim tolerance per metre of distance: 3 cm at 1 m, so far objects are not pixel-hunts. */
const AIM_SLACK_PER_M = 0.03;

export class InteractionSystem {
  private items = new Map<string, Interactable>();
  private readonly fwd = new Vector3();
  private readonly to = new Vector3();
  private current: Interactable | null = null;

  constructor(private engine: Engine) {}

  add(i: Interactable): void {
    this.items.set(i.id, i);
  }

  /**
   * Every registered id, and the items themselves.
   *
   * For the dev probe only — see `__daayan.interactables()` in HouseScene. Both exist because a
   * clue that publishes an anchor and a clue that does not are indistinguishable in a screenshot,
   * and the difference is entirely whether the anchor arrived here.
   */
  listIds(): string[] {
    return [...this.items.keys()];
  }

  list(): Interactable[] {
    return [...this.items.values()];
  }

  remove(id: string): void {
    this.items.delete(id);
  }

  clear(): void {
    this.items.clear();
    this.current = null;
  }

  get(id: string): Interactable | undefined {
    return this.items.get(id);
  }

  /** The object the prompt is currently offering. Recomputed by `update`. */
  getCurrent(): Interactable | null {
    return this.current;
  }

  /** The action word for the currently selected object. */
  getCurrentVerb(): InteractionVerb {
    return this.current?.verb?.() ?? 'interact';
  }

  /** Full prompt for the selected object's secondary action, or null when it has none right now. */
  getSecondaryLabel(): string | null {
    return this.current?.secondaryLabel?.() ?? null;
  }

  /** Short label key for a touch secondary button. */
  getSecondaryVerb(): string {
    return this.current?.secondaryVerb?.() ?? 'LOCK';
  }

  /** Fire the secondary action on the current candidate (keyboard `L` or the touch LOCK button). */
  secondary(): void {
    const it = this.current;
    if (!it || !it.onSecondary) return;
    if ((it.secondaryLabel?.() ?? null) === null) return;
    it.onSecondary();
  }

  /**
   * Re-pick the best candidate. Called once per frame; the HUD reads `getCurrent()` after.
   * Returns the label so the caller does not have to ask twice.
   */
  update(): string | null {
    const cam = this.engine.camera;
    cam.getWorldDirection(this.fwd);
    let best: Interactable | null = null;
    let bestLabel: string | null = null;
    let bestRadius = Infinity;
    let bestPerp = Infinity;

    for (const it of this.items.values()) {
      this.to.copy(it.pos).sub(cam.position);
      const dist = this.to.length();
      const reach = it.reach ?? 2.2;
      if (dist > reach) continue;
      // Distance from the grab point to the view ray. Behind the camera never counts, however close.
      const along = this.to.dot(this.fwd);
      if (along <= 0) continue;
      const perp = Math.sqrt(Math.max(0, dist * dist - along * along));
      const radius = it.radius ?? DEFAULT_RADIUS;
      if (perp > radius + dist * AIM_SLACK_PER_M) continue;
      const label = it.label();
      if (label === null) continue;
      // Most specific wins (a note beats the drawer it lies in); equal radii go to the better aim.
      if (radius < bestRadius || (radius === bestRadius && perp < bestPerp)) {
        bestRadius = radius;
        bestPerp = perp;
        best = it;
        bestLabel = label;
      }
    }

    this.current = best;
    return bestLabel;
  }

  /** Fire the current candidate. Safe to call with nothing in range. */
  use(): void {
    const it = this.current;
    if (!it) return;
    // Re-check: a frame can pass between the pick and the tap, and a label that went null in
    // between means the object no longer wants to be used.
    if (it.label() === null) return;
    it.onUse();
  }
}
