/**
 * DoorPieces — which colliders belong to a door, so Daayan can treat them differently from walls.
 *
 * A door's blocker is a box across its opening that is dropped below the world when the door opens, and
 * a swinging leaf carries a few more that follow it. To the *navigation* those boxes are not walls: the
 * nav grid is baked once, and if it counted a shut door as solid then every room behind one would be
 * unreachable for good, even after the door opened. To her *body* the blocker is a wall: she may not
 * walk through a shut door.
 *
 * So the grid skips every marked box when it bakes (NavGrid.bake), her body collides with the blockers
 * (BodyCollision), and a door she is allowed to open is registered with her as an `NpcDoor` and opened
 * as she walks up to it. A blocker that is *not* registered (the ritual screen, the hidden door) stays
 * shut to her: the screen can be closed on her, and the hidden door waits for the player's coordinates.
 *
 * Three kinds, because they are different things:
 *   - `block`: the box across the opening. Solid to her while the door is shut.
 *   - `leaf`: a swinging leaf's keep-out. It exists so the *player's eye* stays out of the slab and the
 *     player's capsule has a channel to walk round it. Her body ignores these.
 *   - `npc-leaf`: live swung-door slab boxes for Daayan's body alone (never added to player `aabbs`).
 *     NavGrid still skips them so doorways stay routable, while BodyCollision blocks her from walking
 *     through an open door leaf.
 *
 * Kept in `game/` rather than next to either user: the world's door modules mark, the AI reads, and
 * neither should import the other.
 */

import type { AABB } from '@/player/FPController';

export type DoorPieceKind = 'block' | 'leaf' | 'npc-leaf';

const pieces = new WeakMap<AABB, DoorPieceKind>();

/** Mark a collider as a door piece. Returns the box so it can wrap the line that makes it. */
export function markDoorPiece<T extends AABB>(box: T, kind: DoorPieceKind): T {
  pieces.set(box, kind);
  return box;
}

export function isDoorPiece(box: AABB): boolean {
  return pieces.has(box);
}

export function doorPieceKind(box: AABB): DoorPieceKind | undefined {
  return pieces.get(box);
}

/** A door she may open for herself. */
export interface NpcDoor {
  /** Stable door/interaction id, used for audio cues and debug readouts. */
  id?: string;
  /** The blocker across the opening. While the door is shut it stands at the door's own height. */
  block: AABB;
  /**
   * Swing the door open, with no toast: the player did not do this. A no-op while it moves, is open,
   * or is player-locked (`isLocked` true). Use `forceOpen` when a lock has been forced.
   */
  open: () => void;
  /** True while the player's bolt is engaged. Unlocked doors omit this and behave as before. */
  isLocked?: () => boolean;
  /** True while a player-initiated or forced swing is still in flight. */
  isBusy?: () => boolean;
  /** Break through a player-locked door: clears the lock and swings the leaf open. */
  forceOpen?: () => void;
  /** Physical jolt on a locked leaf when she lands a heavy blow against it. */
  shake?: (intensity?: number) => void;
}

/** True while a door's blocker is standing, i.e. the door is shut. Open ones are dropped to y -60. */
export function isShut(door: NpcDoor): boolean {
  return door.block.minY > -50;
}
