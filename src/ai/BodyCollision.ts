/**
 * BodyCollision — Daayan's body may not pass through a collider, whatever her path says.
 *
 * Her route comes from a nav grid baked once at construction, and the world keeps changing underneath
 * it: imported models push their colliders in over the first few seconds, and doors drop their blockers
 * below the world when they open and bring them back when they close. A path is therefore a *plan*, and
 * this is the check that the plan did not walk her into something. It is the same test the player's
 * controller makes, for the same reason: the player and she must agree on what a wall is.
 *
 * Three rules, each there because the obvious version of this gets one of them wrong:
 *
 *   - **Substepped.** A far-tier AI tick integrates up to half a second, 1.7 m at chase speed, and a wall
 *     is 0.2 m thick. A single push-out at the end of such a step finds her on the far side of it and
 *     "resolves" her to the wrong face. The move is cut into steps of at most `MAX_SUBSTEP`.
 *   - **Same storey only.** A collider counts if it overlaps her body's vertical band, the same band the
 *     nav bake uses (`NavGrid.bake`: above the floor by 0.05, below 1.9 m of headroom). A door's blocker
 *     dropped to y -60 is therefore gone for her exactly as it is gone for the player.
 *   - **Already inside means free to leave.** A collider she overlaps at the start of the move is ignored
 *     for that move. A door that closes round her, or a start pose that sits in a prop's footprint, must
 *     let her walk out instead of firing her across the room along the shortest way out.
 */

import type { AABB } from '@/player/FPController';
import { doorPieceKind } from '@/game/DoorPieces';

/** Slightly under the nav grid's 0.3 m inflation, so a legal path never touches this. */
export const BODY_RADIUS = 0.28;

/** Matches NavGrid.bake's vertical band. */
const FLOOR_TOLERANCE = 0.05;
const HEADROOM = 1.9;

/** Longest slide between two push-outs, in metres. Under a wall's thickness with room to spare. */
const MAX_SUBSTEP = 0.1;

export interface BodyPos {
  x: number;
  y: number;
  z: number;
}

function inBand(b: AABB, floorY: number): boolean {
  return b.maxY > floorY + FLOOR_TOLERANCE && b.minY < floorY + HEADROOM;
}

function overlaps(b: AABB, x: number, z: number, r: number): boolean {
  const dx = Math.max(b.minX - x, 0, x - b.maxX);
  const dz = Math.max(b.minZ - z, 0, z - b.maxZ);
  return dx * dx + dz * dz < r * r;
}

function centerInside(b: AABB, x: number, z: number): boolean {
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
}

/** Push (x, z) out of one box along the shortest way, writing the result into `out`. */
function pushOut(b: AABB, x: number, z: number, r: number, out: { x: number; z: number }): void {
  const cx = Math.min(Math.max(x, b.minX), b.maxX);
  const cz = Math.min(Math.max(z, b.minZ), b.maxZ);
  const dx = x - cx;
  const dz = z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 > 1e-10) {
    // Outside the box, inside its inflation: push back along the line from the nearest point.
    const d = Math.sqrt(d2);
    const k = (r - d) / d;
    out.x = x + dx * k;
    out.z = z + dz * k;
    return;
  }
  // Centre inside the box (a step landed deep in it): leave by the nearest face.
  const toMinX = x - b.minX;
  const toMaxX = b.maxX - x;
  const toMinZ = z - b.minZ;
  const toMaxZ = b.maxZ - z;
  const m = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
  out.x = x;
  out.z = z;
  if (m === toMinX) out.x = b.minX - r;
  else if (m === toMaxX) out.x = b.maxX + r;
  else if (m === toMinZ) out.z = b.minZ - r;
  else out.z = b.maxZ + r;
}

const scratch = { x: 0, z: 0 };
const ignored = new Set<AABB>();
const near: AABB[] = [];

/**
 * Move `pos` to (toX, toZ) in small steps, pushing it out of every collider on its storey.
 *
 * `sets` is a list of arrays so a caller can hand in the live collider array and a static one without
 * concatenating them every tick. `pos.y` is the floor height under her feet.
 */
export function moveBody(
  pos: BodyPos,
  toX: number,
  toZ: number,
  sets: readonly (readonly AABB[])[],
  /**
   * The floor under the *destination*, from the nav grid. Not `pos.y`: on a stair her y is only
   * conformed when she reaches a path node, so it can be a tread out of date, and a riser a tread above
   * her would read as a wall. The grid's own height is what the bake used for the same cell.
   */
  floorY: number = pos.y,
  radius: number = BODY_RADIUS,
): void {
  const fromX = pos.x;
  const fromZ = pos.z;
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const dist = Math.hypot(dx, dz);

  // Colliders that could matter for this move: those on her storey whose box, grown by her radius,
  // meets the move's own bounding box. Collected once, because the substeps below reuse them.
  const loX = Math.min(fromX, toX) - radius;
  const hiX = Math.max(fromX, toX) + radius;
  const loZ = Math.min(fromZ, toZ) - radius;
  const hiZ = Math.max(fromZ, toZ) + radius;
  near.length = 0;
  ignored.clear();
  for (const set of sets) {
    for (const b of set) {
      if (b.maxX < loX || b.minX > hiX || b.maxZ < loZ || b.minZ > hiZ) continue;
      if (!inBand(b, floorY)) continue;
      // A swinging leaf's keep-out is for the player's eye, not a wall. See DoorPieces.
      if (doorPieceKind(b) === 'leaf') continue;
      near.push(b);
      // Only ignore when her *centre* starts truly inside the box (e.g. a door shut around her).
      // Ignoring merely on radius overlap (< 0.28 m) let corner grazing disable wall and door
      // colliders one frame at a time and walk straight through both.
      if (centerInside(b, fromX, fromZ)) ignored.add(b);
    }
  }

  const steps = Math.max(1, Math.ceil(dist / MAX_SUBSTEP));
  const sx = dx / steps;
  const sz = dz / steps;
  let x = fromX;
  let z = fromZ;
  for (let i = 0; i < steps; i++) {
    x += sx;
    z += sz;
    // Four passes so tight wall+door corners settle without leaving a frame of penetration.
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (const b of near) {
        if (ignored.has(b)) continue;
        if (!overlaps(b, x, z, radius)) continue;
        pushOut(b, x, z, radius, scratch);
        x = scratch.x;
        z = scratch.z;
        moved = true;
      }
      if (!moved) break;
    }
  }
  pos.x = x;
  pos.z = z;
}
