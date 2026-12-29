/**
 * LockableDoor — one hinged interior door with a player bolt, shared by every ordinary leaf in the house.
 *
 * Two starting states, both deliberate:
 *   - `closed`      : placed in the wall plane and starts shut (the flat's front and inner doors, as before).
 *   - `placed-open` : placed ajar and starts at that exact ajar pose with no opening blocker, so the
 *                     house plays and paths exactly as it did until the player chooses to shut a door.
 *
 * Locking is a plain bolt, not a puzzle key: any lockable interior door can be locked from either side.
 * Player actions on one door:
 *   - E / INTERACT on the leaf: close it when open; open it when shut; unlock it when locked.
 *   - L (or the touch LOCK button / aiming at the handle latch): lock a shut door, unlock a locked one,
 *     or close-and-lock an open one in one move.
 *
 * `NpcDoor.open` refuses a locked door. Daayan's pounding sequence calls `forceOpen` after her 5–6 heavy
 * blows, which clears the lock and swings the leaf open. A bolted door makes a `noise:emitted` door click
 * when the latch engages, so a nearby lady can hear that you locked something and come to investigate.
 *
 * Puzzle doors (ritual screen, coordinate hidden door, main gate) never use this class.
 */

import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Quaternion, Vector3, type Object3D } from 'three';
import { globalBus } from '@/core/EventBus';
import type { InteractionSystem, Interactable } from '@/game/Interaction';
import { markDoorPiece, type NpcDoor } from '@/game/DoorPieces';
import type { AABB, FPController } from '@/player/FPController';
import { WALL_T } from '@/world/HouseLayout';
import {
  BACK_DOOR_E,
  BACK_DOOR_W,
  BEDROOM_DOOR,
  CELLAR_DOOR,
  KITCHEN_DOOR,
  LIVING_DOOR,
  POOJA_DOOR,
  STORE_DOOR,
} from '@/world/HouseRooms';
import { aabbOf, leafBoxes, trackLeaf } from '@/world/Fixtures';

const DEFAULT_OPEN_ANGLE = (100 * Math.PI) / 180;
const SETTLE_TIME = 0.5;
const SHAKE_TIME = 0.26;
/** Tight slab segments tracing the swung door leaf for Daayan's body (matches ModelProps). */
const NPC_LEAF_SEGS = 10;
/**
 * Segments for the leaf's own solid keep-out boxes (player collision + near-plane hide test).
 *
 * 10, not the old 4: four axis-aligned boxes around a 60°-diagonal slab are a fat staircase that
 * overstates the leaf by 10–15 cm, and with the leaf now solid that bloat is passage the player loses.
 * The same trace is used for the hide test so a legal standing position beside the leaf can never be
 * inside a hide box.
 */
const LEAF_KEEP_SEGS = 10;
/** Seconds an ajar leaf takes to swing the rest of the way open when the player pushes into it. */
const PUSH_OPEN_TIME = 0.45;
/** How far from touching the leaf (metres, beyond the player's own radius) a push still registers. */
const PUSH_TOUCH = 0.08;
/** Seconds the leaf's own near-plane keep-outs stay parked below the world. */
const PARK_Y_MIN = -60;
const PARK_Y_MAX = -59.8;

export interface DoorOpeningSpec {
  /** Direction the opening width runs along: `x` for an east-west wall, `z` for a north-south wall. */
  axis: 'x' | 'z';
  x: number;
  z: number;
  half: number;
  y0: number;
  top: number;
  /** Collider depth across the wall plane. Defaults to WALL_T. */
  thickness?: number;
}

export interface LockableDoorSpec {
  /** Interaction id and `door:state` id (e.g. `upper.door`, `door.bedroom`). */
  id: string;
  pivotName: string;
  opening: DoorOpeningSpec;
  /** `all` for door-inner.glb (slab meshes only); `named` for door.glb (door_/handle nodes). */
  leafSelector: 'all' | 'named';
  start: 'closed' | 'placed-open';
  /** Which jamb along the opening span carries the hinge. */
  hinge: 'min' | 'max';
  /** World rotation about +y added to the shut pose for `start: 'closed'`. */
  openAngleRad?: number;
  openTime: number;
  /**
   * Keep the swung-leaf keep-outs while the door stands open. Defaults to true for every leaf: the
   * wood is solid to the player whether the door is shut or open, so a half-open door is walked
   * *around* (or pushed the rest of the way open — see `tryPushOpen`), never through. The old default
   * (false for ajar doors) let the player walk straight through the slab, which both clipped the
   * camera through the wood and made the whole door vanish for the step it took.
   */
  keepLeafWhenOpen?: boolean;
  openToast?: string;
  closeToast?: string;
}

export interface LockableDoorDeps {
  aabbs: AABB[];
  /** Live extra-solids list handed to Daayan's body collision (never player `aabbs`). */
  npcLeafSolids?: AABB[];
  player: FPController;
  interact: InteractionSystem;
  tween: (dur: number, apply: (k: number) => void) => void;
  toast: (msg: string) => void;
  onError: (err: unknown, where: string) => void;
}

export interface LockableDoorHandle extends NpcDoor {
  id: string;
  isLocked: () => boolean;
  isBusy: () => boolean;
  isOpen: () => boolean;
  forceOpen: () => void;
  shake: (intensity?: number) => void;
  toggleLock: () => boolean;
  /** Per-frame near-plane visibility update; also keeps prompt anchors on the moving leaf. */
  update: (eye: Vector3) => void;
  dispose: () => void;
}

/**
 * The eight room leaves that used to be fixed ajar geometry (plus two existing upper swinging doors).
 * Each keeps its exact placed ajar pose as its open target; at shut it fits the doorway width from its
 * own hinge axis so no invisible blocker sits beside an uncovered gap.
 */
export interface LockableAjarSpec extends LockableDoorSpec {
  placementId: string;
}

export const LOCKABLE_AJAR_SPECS: readonly LockableAjarSpec[] = [
  {
    placementId: 'door-bedroom',
    id: 'door.bedroom',
    pivotName: 'lockdoor-bedroom.pivot',
    opening: { axis: 'x', x: BEDROOM_DOOR.x, z: BEDROOM_DOOR.z, half: BEDROOM_DOOR.half, y0: 0, top: BEDROOM_DOOR.top },
    leafSelector: 'all',
    start: 'placed-open',
    hinge: 'min',
    openTime: 1.15,
  },
  {
    placementId: 'door-living',
    id: 'door.living',
    pivotName: 'lockdoor-living.pivot',
    opening: { axis: 'x', x: LIVING_DOOR.x, z: LIVING_DOOR.z, half: LIVING_DOOR.half, y0: 0, top: LIVING_DOOR.top },
    leafSelector: 'all',
    start: 'placed-open',
    hinge: 'min',
    openTime: 1.15,
  },
  {
    placementId: 'door-back-w',
    id: 'door.back-w',
    pivotName: 'lockdoor-back-w.pivot',
    opening: { axis: 'x', x: BACK_DOOR_W.x, z: BACK_DOOR_W.z, half: BACK_DOOR_W.half, y0: 0, top: BACK_DOOR_W.top },
    leafSelector: 'all',
    start: 'placed-open',
    hinge: 'min',
    openTime: 1.15,
  },
  {
    placementId: 'door-back-e',
    id: 'door.back-e',
    pivotName: 'lockdoor-back-e.pivot',
    opening: { axis: 'x', x: BACK_DOOR_E.x, z: BACK_DOOR_E.z, half: BACK_DOOR_E.half, y0: 0, top: BACK_DOOR_E.top },
    leafSelector: 'all',
    start: 'placed-open',
    hinge: 'min',
    openTime: 1.15,
  },
  {
    placementId: 'door-kitchen',
    id: 'door.kitchen',
    pivotName: 'lockdoor-kitchen.pivot',
    opening: { axis: 'x', x: KITCHEN_DOOR.x, z: KITCHEN_DOOR.z, half: KITCHEN_DOOR.half, y0: 0, top: KITCHEN_DOOR.top },
    leafSelector: 'all',
    start: 'placed-open',
    hinge: 'min',
    openTime: 1.15,
  },
  {
    placementId: 'door-pooja',
    id: 'door.pooja',
    pivotName: 'lockdoor-pooja.pivot',
    opening: { axis: 'x', x: POOJA_DOOR.x, z: POOJA_DOOR.z, half: POOJA_DOOR.half, y0: 0, top: POOJA_DOOR.top },
    leafSelector: 'all',
    start: 'placed-open',
    hinge: 'max',
    openTime: 1.15,
  },
  {
    placementId: 'door-store',
    id: 'door.store',
    pivotName: 'lockdoor-store.pivot',
    opening: { axis: 'x', x: STORE_DOOR.x, z: STORE_DOOR.z, half: STORE_DOOR.half, y0: 0, top: STORE_DOOR.top },
    leafSelector: 'all',
    start: 'placed-open',
    hinge: 'min',
    openTime: 1.15,
  },
  {
    placementId: 'door-cellar',
    id: 'door.cellar',
    pivotName: 'lockdoor-cellar.pivot',
    opening: { axis: 'z', x: CELLAR_DOOR.x, z: CELLAR_DOOR.z, half: CELLAR_DOOR.half, y0: 0, top: CELLAR_DOOR.top },
    leafSelector: 'named',
    start: 'placed-open',
    hinge: 'min',
    openTime: 1.2,
  },
  // NOTE: `door-basement` is deliberately NOT here. Its opening is 2.0 m wide while door.glb's slab is
  // ~1.01 m wide; stretching it 1.8× would look wrong and leaving half a hole would make an invisible
  // wall. It stays fixed ajar at the bottom of the stair as before. Eight interior leaves + the two
  // upper swinging doors are lockable.
];

const LOCKABLE_AJAR_BY_PLACEMENT = new Map<string, LockableAjarSpec>(
  LOCKABLE_AJAR_SPECS.map((s) => [s.placementId, s]),
);

export function lockableAjarSpecFor(placementId: string): LockableAjarSpec | undefined {
  return LOCKABLE_AJAR_BY_PLACEMENT.get(placementId);
}

function wrapPi(a: number): number {
  let v = a;
  while (v > Math.PI) v -= Math.PI * 2;
  while (v <= -Math.PI) v += Math.PI * 2;
  return v;
}

function isUnder(node: Object3D, ancestor: Object3D): boolean {
  let p = node.parent;
  while (p !== null) {
    if (p === ancestor) return true;
    p = p.parent;
  }
  return false;
}

function selectLeafParts(root: Object3D, selector: 'all' | 'named', pivotName: string): Object3D[] {
  const found: Object3D[] = [];
  if (selector === 'all') {
    for (const c of root.children) if (c.name !== pivotName) found.push(c);
  } else {
    root.traverse((o) => {
      if (o === root || o.name === pivotName) return;
      const n = o.name.toLowerCase();
      if (n.includes('door_') || n.includes('handle')) found.push(o);
    });
  }
  // Top-level matches only: attaching a handle group and then its own child mesh separately would
  // flatten the handle's local transform. Keeping the outer ancestor moves each assembly once.
  return found.filter((o) => !found.some((other) => other !== o && isUnder(o, other)));
}

function worldPoints(parts: Object3D[]): Vector3[] {
  const pts: Vector3[] = [];
  const v = new Vector3();
  for (const part of parts) {
    part.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.getAttribute('position');
      if (!pos) return;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        pts.push(v.clone());
      }
    });
  }
  return pts;
}

function distXZ(a: Vector3, x: number, z: number): number {
  return Math.hypot(a.x - x, a.z - z);
}

export function armLockableDoor(
  root: Object3D,
  spec: LockableDoorSpec,
  deps: LockableDoorDeps,
): LockableDoorHandle | null {
  const parts = selectLeafParts(root, spec.leafSelector, spec.pivotName);
  if (parts.length === 0) {
    // Leave the opening passable rather than putting up an invisible wall with no leaf.
    deps.onError(new Error(`${spec.id}: no leaf meshes found`), `${spec.id}:leaf`);
    return null;
  }

  root.updateWorldMatrix(true, true);
  const op = spec.opening;
  const thick = op.thickness ?? WALL_T;
  const pts = worldPoints(parts);
  if (pts.length === 0) {
    deps.onError(new Error(`${spec.id}: leaf has no vertices`), `${spec.id}:leaf`);
    return null;
  }

  // Hinge line: average the vertices clustered around the requested jamb. Averaging both skin corners
  // of the hinge stile lands on the leaf's centre plane, unlike an axis-aligned Box3 corner on a leaf
  // that was placed at 57 degrees.
  const jambAlong = op.axis === 'x' ? op.x + (spec.hinge === 'min' ? -op.half : op.half) : op.z + (spec.hinge === 'min' ? -op.half : op.half);
  const jambX = op.axis === 'x' ? jambAlong : op.x;
  const jambZ = op.axis === 'x' ? op.z : jambAlong;
  let minD = Infinity;
  for (const p of pts) minD = Math.min(minD, distXZ(p, jambX, jambZ));
  const nearR = minD + 0.13;
  let hx = 0;
  let hz = 0;
  let nearCount = 0;
  for (const p of pts) {
    if (distXZ(p, jambX, jambZ) > nearR) continue;
    hx += p.x;
    hz += p.z;
    nearCount++;
  }
  if (nearCount > 0) {
    hx /= nearCount;
    hz /= nearCount;
  }
  // Keep the pivot on the opening's wall line and inside its span.
  const spanMin = (op.axis === 'x' ? op.x : op.z) - op.half;
  const spanMax = (op.axis === 'x' ? op.x : op.z) + op.half;
  if (op.axis === 'x') {
    hx = Math.min(spanMax, Math.max(spanMin, hx));
    hz = op.z;
  } else {
    hx = op.x;
    hz = Math.min(spanMax, Math.max(spanMin, hz));
  }
  const hinge = new Vector3(hx, op.y0, hz);

  // Free-edge direction in placed space. Three's +y rotation takes planar angle φ = atan2(dz, dx) to
  // φ - δ, which is why the angle conversion below is `free - shut` rather than `shut - free`.
  let maxR = 0;
  for (const p of pts) maxR = Math.max(maxR, distXZ(p, hx, hz));
  const freeInner = Math.max(0, maxR - 0.14);
  let fx = 0;
  let fz = 0;
  let freeCount = 0;
  for (const p of pts) {
    if (distXZ(p, hx, hz) < freeInner) continue;
    fx += p.x;
    fz += p.z;
    freeCount++;
  }
  let freeAngle = freeCount > 0 ? Math.atan2(fz / freeCount - hz, fx / freeCount - hx) : 0;

  const awaySign = spec.hinge === 'min' ? 1 : -1; // from hinge toward the opposite jamb
  let shutFreeAngle = 0;
  if (op.axis === 'x') {
    shutFreeAngle = awaySign > 0 ? 0 : Math.PI;
  } else {
    shutFreeAngle = awaySign > 0 ? Math.PI / 2 : -Math.PI / 2;
  }

  const pivot = new Group();
  pivot.name = spec.pivotName;
  root.add(pivot);
  pivot.position.copy(root.worldToLocal(hinge.clone()));
  const placedPivotY = -root.rotation.y;
  pivot.rotation.y = placedPivotY;
  for (const o of parts) pivot.attach(o);

  let shutPivotY = placedPivotY;
  let openPivotY = placedPivotY;
  if (spec.start === 'closed') {
    openPivotY = shutPivotY + (spec.openAngleRad ?? DEFAULT_OPEN_ANGLE);
  } else {
    freeAngle = freeCount > 0 ? freeAngle : shutFreeAngle;
    const deltaToShut = wrapPi(freeAngle - shutFreeAngle);
    shutPivotY = placedPivotY + deltaToShut;
    openPivotY = placedPivotY;
  }

  // Fit shut width along the leaf's OWN span axis around the hinge, leaving height and thickness 1:1.
  // Several house doorways are 1.4–1.6 m clear while the imported leaf is ~1.07 m wide: closing it
  // without this would leave half a metre of visually open doorway behind an invisible collider.
  // A non-uniform Group scale on local X (never geometry mutation) keeps shared GLB geometry untouched
  // and makes the width fit rotate with the leaf. It blends 1 at open (original ajar clearance) to
  // `widthScale` at shut (full frame coverage), driven by angle in `spanScaleAt` below.
  const dirX = Math.cos(shutFreeAngle);
  const dirZ = Math.sin(shutFreeAngle);
  pivot.rotation.y = shutPivotY;
  root.updateWorldMatrix(true, true);
  const shutPts = worldPoints(parts);
  let shutSpan = 0;
  for (const p of shutPts) {
    shutSpan = Math.max(shutSpan, (p.x - hinge.x) * dirX + (p.z - hinge.z) * dirZ);
  }
  let widthScale = 1;
  let spanFitGroup: Group | null = null;
  if (spec.start === 'placed-open' && shutSpan > 0.3) {
    // Land just inside the far casing jamb (jamb width 7.5 cm + a small margin).
    const farJambAlong = (op.axis === 'x' ? op.x : op.z) + awaySign * (op.half - 0.09);
    const hAlong = op.axis === 'x' ? hinge.x : hinge.z;
    const targetSpan = Math.max(0.3, awaySign * (farJambAlong - hAlong));
    widthScale = Math.min(1.65, Math.max(0.85, targetSpan / shutSpan));
    if (Math.abs(widthScale - 1) > 1e-4) {
      const sizer = new Group();
      spanFitGroup = sizer;
      sizer.name = `${spec.id}.span-fit`;
      sizer.position.set(0, 0, 0); // pivot origin IS the hinge world point
      const worldQ = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -shutFreeAngle);
      const pivotQ = new Quaternion();
      pivot.getWorldQuaternion(pivotQ);
      sizer.quaternion.copy(pivotQ.invert().multiply(worldQ));
      sizer.scale.set(1, 1, 1);
      pivot.add(sizer);
      root.updateWorldMatrix(true, true);
      for (const part of parts) sizer.attach(part);
      sizer.scale.x = widthScale;
      root.updateWorldMatrix(true, true);
    }
  }
  // Width fit applies ONLY as the leaf closes: at open (u=1) scale is 1, so the ajar doorway keeps its
  // exact original clearance; at shut (u=0) scale is `widthScale`, covering the full frame span.
  const spanScaleAt = (angle: number): number => {
    if (!spanFitGroup || openPivotY === shutPivotY) return 1;
    const u = Math.max(0, Math.min(1, (angle - shutPivotY) / (openPivotY - shutPivotY)));
    return 1 + (widthScale - 1) * (1 - u);
  };

  const keepLeafWhenOpen = spec.keepLeafWhenOpen ?? true;

  // Doorway blocker — the only collider a shut leaf needs. Marked 'block' so NavGrid ignores it (she
  // plans through doorways and opens them at the door) while her body and the player collide with it.
  const hw = op.axis === 'x' ? op.half : thick / 2;
  const hd = op.axis === 'x' ? thick / 2 : op.half;
  const block = markDoorPiece(aabbOf(op.x, op.y0, op.z, hw, hd, op.top), 'block');
  deps.aabbs.push(block);
  const shutBlockY = { min: op.y0, max: op.top };
  const dropBlock = (): void => {
    block.minY = PARK_Y_MIN;
    block.maxY = PARK_Y_MAX;
  };
  const playerInBlock = (): boolean => {
    const r = deps.player.getRadius();
    const p = deps.player.position;
    return p.x + r > block.minX && p.x - r < block.maxX && p.z + r > block.minZ && p.z - r < block.maxZ;
  };

  // Moving-leaf keep-outs for the player. They run while the leaf travels and stay live while the door
  // stands open (keepLeafWhenOpen): the leaf is solid wood to the player as much as to Daayan.
  const leafKeepBoxes: AABB[] = [];
  const follow = trackLeaf(parts, deps.aabbs, deps.player, LEAF_KEEP_SEGS, leafKeepBoxes);
  const dropLeafKeep = (): void => {
    for (const b of leafKeepBoxes) {
      b.minY = PARK_Y_MIN;
      b.maxY = PARK_Y_MAX;
    }
  };
  const activateLeafKeep = (): void => {
    for (const b of leafKeepBoxes) {
      b.minY = op.y0;
      b.maxY = op.top;
    }
    follow();
  };
  dropLeafKeep();

  let open = spec.start === 'placed-open';
  let busy = false;
  let locked = false;
  let lockWhenShut = false;
  /** True once the player has pushed an ajar leaf the rest of the way open (see `tryPushOpen`). */
  let pushedWide = false;
  // Restore starting pose after shut-pose width measurement above.
  pivot.rotation.y = open ? openPivotY : shutPivotY;
  root.updateWorldMatrix(true, true);
  let baseAngle = open ? openPivotY : shutPivotY;
  let shakeOffset = 0;

  /**
   * Fully-open angle: the same 100°-from-shut swing a closed door opens by, in the direction the door
   * opens. For a `closed` door that is its `openPivotY`; for an ajar door it is the extra swing past
   * the placed rest pose that a push gives it.
   */
  const openSign = Math.sign(openPivotY - shutPivotY) || 1;
  const widePivotY = shutPivotY + openSign * Math.max(Math.abs(openPivotY - shutPivotY), spec.openAngleRad ?? DEFAULT_OPEN_ANGLE);

  let eyeBoxes = leafBoxes(parts, LEAF_KEEP_SEGS);
  const leafCenter = new Vector3(op.x, (op.y0 + op.top) / 2, op.z);

  // Small two-sided sliding bolt on the leaf, so locked/unlocked is readable even with the sound off.
  const housingGeo = new BoxGeometry(0.16, 0.065, 0.024);
  const barGeo = new BoxGeometry(0.13, 0.028, 0.032);
  const housingMat = new MeshBasicMaterial({ color: 0x2b2927 });
  const barMat = new MeshBasicMaterial({ color: 0x777068 });
  const boltBars: Mesh[] = [];
  const boltGroups: Group[] = [];

  pivot.rotation.y = shutPivotY;
  root.updateWorldMatrix(true, true);

  // Face coordinates in shut pose, measured relative to the hinge normal, so each bolt sits ON the
  // wood skin rather than buried inside a 0.23 m thick slab.
  const normalX = -dirZ;
  const normalZ = dirX;
  let minN = Infinity;
  let maxN = -Infinity;
  for (const p of shutPts) {
    const n = (p.x - hinge.x) * normalX + (p.z - hinge.z) * normalZ;
    minN = Math.min(minN, n);
    maxN = Math.max(maxN, n);
  }
  const boltOffsetBase = Math.min(shutSpan - 0.1, Math.max(0.38, shutSpan * 0.78));
  const boltOffsetShut = boltOffsetBase * spanScaleAt(shutPivotY);
  const wallYaw = Math.atan2(-dirZ, dirX);

  // Live solid slab segments for Daayan's body when the door is open or swinging (marked 'npc-leaf'
  // so NavGrid keeps the doorway routable while BodyCollision blocks walking through the wood).
  // Built analytically from hinge -> free edge (not raw vertices) so sparse glTF door slabs never
  // leave an empty gap bucket in the middle of the panel.
  const npcLeafBoxes: AABB[] = deps.npcLeafSolids
    ? Array.from({ length: NPC_LEAF_SEGS }, () => {
        const b = markDoorPiece(
          { minX: 0, maxX: 0, minY: PARK_Y_MIN, maxY: PARK_Y_MAX, minZ: 0, maxZ: 0 },
          'npc-leaf',
        );
        deps.npcLeafSolids!.push(b);
        return b;
      })
    : [];
  const parkNpcLeaf = (): void => {
    for (const b of npcLeafBoxes) {
      b.minY = PARK_Y_MIN;
      b.maxY = PARK_Y_MAX;
    }
  };
  const syncNpcLeaf = (): void => {
    if (npcLeafBoxes.length === 0) return;
    if (!open && !busy) {
      parkNpcLeaf();
      return;
    }
    const phiNow = shutFreeAngle - (pivot.rotation.y - shutPivotY);
    const dxNow = Math.cos(phiNow);
    const dzNow = Math.sin(phiNow);
    const nxNow = -dzNow;
    const nzNow = dxNow;
    const leafLen = shutSpan * spanScaleAt(pivot.rotation.y);
    for (let k = 0; k < npcLeafBoxes.length; k++) {
      const target = npcLeafBoxes[k]!;
      const s0 = (k / npcLeafBoxes.length) * leafLen;
      const s1 = ((k + 1) / npcLeafBoxes.length) * leafLen;
      const x00 = hinge.x + dxNow * s0 + nxNow * minN;
      const z00 = hinge.z + dzNow * s0 + nzNow * minN;
      const x01 = hinge.x + dxNow * s0 + nxNow * maxN;
      const z01 = hinge.z + dzNow * s0 + nzNow * maxN;
      const x10 = hinge.x + dxNow * s1 + nxNow * minN;
      const z10 = hinge.z + dzNow * s1 + nzNow * minN;
      const x11 = hinge.x + dxNow * s1 + nxNow * maxN;
      const z11 = hinge.z + dzNow * s1 + nzNow * maxN;
      target.minX = Math.min(x00, x01, x10, x11);
      target.maxX = Math.max(x00, x01, x10, x11);
      target.minZ = Math.min(z00, z01, z10, z11);
      target.maxZ = Math.max(z00, z01, z10, z11);
      target.minY = op.y0;
      target.maxY = op.top;
    }
  };

  for (const side of [-1, 1]) {
    const g = new Group();
    const housing = new Mesh(housingGeo, housingMat);
    const bar = new Mesh(barGeo, barMat);
    bar.position.set(0, 0, side * 0.008); // proud of the housing on its outward side
    g.add(housing, bar);
    const nCoord = side > 0 ? maxN + 0.014 : minN - 0.014;
    g.position.set(
      hinge.x + dirX * boltOffsetShut + normalX * nCoord,
      op.y0 + 1.05,
      hinge.z + dirZ * boltOffsetShut + normalZ * nCoord,
    );
    g.rotation.y = wallYaw;
    g.updateMatrixWorld(true);
    pivot.attach(g);
    boltBars.push(bar);
    boltGroups.push(g);
  }

  const updateBoltVisual = (): void => {
    barMat.color.setHex(locked ? 0xb3442c : 0x777068);
    for (const bar of boltBars) bar.position.x = locked ? -0.032 : 0.032;
  };

  const primaryItem: Interactable = {
    id: spec.id,
    pos: leafCenter.clone(),
    reach: 2.3,
    radius: Math.min(0.68, op.half * 0.85),
    label: () => {
      if (busy) return null;
      if (open) return 'Close the door';
      if (locked) return 'Unlock the door';
      return 'Open the door';
    },
    onUse: () => {
      if (busy) return;
      if (open) closeDoor(false);
      else if (locked) unlockDoor(true);
      else openDoor(false, true);
    },
    secondaryLabel: () => {
      if (busy) return null;
      if (locked) return 'Unlock the door';
      return open ? 'Close and lock the door' : 'Lock the door';
    },
    secondaryVerb: () => (locked ? 'UNLOCK' : open ? 'CLOSE & LOCK' : 'LOCK'),
    onSecondary: () => {
      toggleLock();
    },
  };

  const latchItem: Interactable = {
    id: `${spec.id}.latch`,
    pos: new Vector3(op.x, op.y0 + 1.05, op.z),
    reach: 2.3,
    radius: 0.25,
    label: () => {
      if (busy) return null;
      if (locked) return 'Unlock the door';
      return open ? 'Close and lock the door' : 'Lock the door';
    },
    onUse: () => {
      toggleLock();
    },
    // Handle latch is the most natural place for the crosshair when locking — L and the touch LOCK
    // button must work here just as they do on the wider leaf body.
    secondaryLabel: () => {
      if (busy) return null;
      if (locked) return 'Unlock the door';
      return open ? 'Close and lock the door' : 'Lock the door';
    },
    secondaryVerb: () => (locked ? 'UNLOCK' : open ? 'CLOSE & LOCK' : 'LOCK'),
    onSecondary: () => {
      toggleLock();
    },
  };

  const tmpA = new Vector3();
  const tmpB = new Vector3();
  const syncAnchors = (): void => {
    primaryItem.pos.copy(leafCenter);
    const b0 = boltGroups[0];
    const b1 = boltGroups[1];
    if (b0 && b1) {
      b0.getWorldPosition(tmpA);
      b1.getWorldPosition(tmpB);
      latchItem.pos.addVectors(tmpA, tmpB).multiplyScalar(0.5);
    }
  };

  const boltWorld = new Vector3();
  const boltPq = new Quaternion();
  const boltLocalQ = new Quaternion();
  const boltWorldQ = new Quaternion();
  const yAxis = new Vector3(0, 1, 0);

  const placeBoltGroups = (): void => {
    pivot.getWorldQuaternion(boltPq);
    boltLocalQ.copy(boltPq).invert();
    const phiNow = shutFreeAngle - (pivot.rotation.y - shutPivotY);
    const dxNow = Math.cos(phiNow);
    const dzNow = Math.sin(phiNow);
    const nxNow = -dzNow;
    const nzNow = dxNow;
    boltWorldQ.setFromAxisAngle(yAxis, -phiNow);
    const spanDist = boltOffsetBase * spanScaleAt(baseAngle);
    for (let i = 0; i < boltGroups.length; i++) {
      const g = boltGroups[i];
      if (!g) continue;
      const nCoord = i === 1 ? maxN + 0.014 : minN - 0.014; // groups pushed side -1 then +1
      boltWorld.set(
        hinge.x + dxNow * spanDist + nxNow * nCoord,
        op.y0 + 1.05,
        hinge.z + dzNow * spanDist + nzNow * nCoord,
      );
      g.position.copy(pivot.worldToLocal(boltWorld));
      // Local rotation relative pivot is constant under a pure y turn of pivot; compute from world
      // orientation without touching the compensated local scale that keeps bolt size in metres.
      g.quaternion.copy(boltWorldQ).premultiply(boltLocalQ);
    }
  };

  const applyPose = (): void => {
    pivot.rotation.y = baseAngle + shakeOffset;
    if (spanFitGroup) spanFitGroup.scale.x = spanScaleAt(baseAngle);
    root.updateWorldMatrix(true, true);
    placeBoltGroups();
    eyeBoxes = leafBoxes(parts, LEAF_KEEP_SEGS);
    syncNpcLeaf();
    if (eyeBoxes.length > 0) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const b of eyeBoxes) {
        minX = Math.min(minX, b.minX); maxX = Math.max(maxX, b.maxX);
        minY = Math.min(minY, b.minY); maxY = Math.max(maxY, b.maxY);
        minZ = Math.min(minZ, b.minZ); maxZ = Math.max(maxZ, b.maxZ);
      }
      leafCenter.set((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
    }
    syncAnchors();
  };

  /**
   * True when the player's body is outside the arc the leaf would sweep swinging from its current
   * angle to `targetAngle`. The leaf is a radius from the hinge: a body is in the way when it is
   * within the leaf's reach and its bearing from the hinge falls inside the swept sector, widened by
   * the angle a body of its radius subtends at that distance.
   */
  const sweepClearOfPlayer = (targetAngle: number): boolean => {
    const p = deps.player.position;
    const r = deps.player.getRadius() + 0.06;
    const px = p.x - hinge.x;
    const pz = p.z - hinge.z;
    const dist = Math.hypot(px, pz);
    if (dist > shutSpan + r) return true;
    if (dist < 0.05) return false;
    const phiNow = shutFreeAngle - (pivot.rotation.y - shutPivotY);
    const phiTo = shutFreeAngle - (targetAngle - shutPivotY);
    const slack = Math.asin(Math.min(1, r / dist));
    const lo = Math.min(phiNow, phiTo) - slack;
    const hi = Math.max(phiNow, phiTo) + slack;
    let a = Math.atan2(pz, px);
    while (a < lo - Math.PI) a += Math.PI * 2;
    while (a > lo + Math.PI) a -= Math.PI * 2;
    return !(a >= lo && a <= hi);
  };

  /**
   * Push-to-open: an ajar leaf the player walks into swings the rest of the way open.
   *
   * The leaf is solid to the player now, and an ajar door stands diagonally across its doorway — the
   * gap beside it is narrower than a 0.70 m body on the 1.4 m kitchen/store/pooja openings. Walking at
   * it would just stop the player, so the first contact while the player is moving *into* the leaf
   * starts a short swing to `widePivotY` (100° from shut, the same fully-open angle a shut door opens
   * to). The leaf moves away from the doorway centre, the player keeps walking, and the camera never
   * enters the wood — which is what used to hide the whole door from the player's view.
   *
   * Brushing past the leaf sideways is not a push (velocity has to point into it), and if the player
   * stands inside the arc the leaf would sweep, the push is refused and the leaf stays ajar.
   */
  const tryPushOpen = (): void => {
    if (!open || busy || locked || pushedWide || baseAngle === widePivotY) return;
    const player = deps.player;
    const pos = player.position;
    const reach = player.getRadius() + PUSH_TOUCH;
    let touchX = 0;
    let touchZ = 0;
    let touching = false;
    for (const b of leafKeepBoxes) {
      if (b.maxY < -50) continue; // parked
      if (pos.x + reach <= b.minX || pos.x - reach >= b.maxX) continue;
      if (pos.z + reach <= b.minZ || pos.z - reach >= b.maxZ) continue;
      touchX = Math.min(b.maxX, Math.max(b.minX, pos.x));
      touchZ = Math.min(b.maxZ, Math.max(b.minZ, pos.z));
      touching = true;
      break;
    }
    if (!touching) return;
    const vel = player.velocity as { x: number; z: number } | undefined;
    if (!vel) return;
    if ((touchX - pos.x) * vel.x + (touchZ - pos.z) * vel.z <= 0.05) return;
    if (!sweepClearOfPlayer(widePivotY)) return;

    busy = true;
    pushedWide = true;
    activateLeafKeep();
    // The leaf was already "open" (ajar); this is the swing itself, so audio gets its own open cue
    // marked as a push and timed to the short PUSH_OPEN_TIME swing rather than the full openTime.
    emitState('open', { pushed: true, swingTime: PUSH_OPEN_TIME });
    const startAngle = baseAngle;
    const settle = (): void => {
      deps.tween(SETTLE_TIME, (k) => {
        const done = follow();
        if (!done && k >= 1) {
          settle();
          return;
        }
        if (done) {
          busy = false;
          if (!keepLeafWhenOpen) dropLeafKeep();
        }
      });
    };
    deps.tween(PUSH_OPEN_TIME, (k) => {
      baseAngle = startAngle + (widePivotY - startAngle) * k;
      applyPose();
      if (k >= 1) {
        if (follow()) {
          busy = false;
          if (!keepLeafWhenOpen) dropLeafKeep();
        } else {
          settle();
        }
      } else {
        follow();
      }
    });
  };

  const emitState = (
    state: 'locked' | 'unlocked' | 'open' | 'closed',
    extra?: { pushed?: boolean; swingTime?: number },
  ): void => {
    globalBus.emit('door:state', {
      id: spec.id,
      state,
      pos: new Vector3(op.x, op.y0 + 1.1, op.z),
      swingTime: extra?.swingTime ?? spec.openTime,
      ...(extra?.pushed ? { pushed: true } : {}),
    });
  };

  const engageLock = (announce: boolean): void => {
    locked = true;
    lockWhenShut = false;
    updateBoltVisual();
    emitState('locked');
    // A bolt snapping home is a real door noise: she can hear it if close enough and come to the door.
    globalBus.emit('noise:emitted', { pos: latchItem.pos.clone(), radius: 7, kind: 'door' });
    if (announce) deps.toast('You slide the bolt home.');
  };

  const unlockDoor = (announce: boolean): boolean => {
    if (!locked) return false;
    locked = false;
    lockWhenShut = false;
    updateBoltVisual();
    emitState('unlocked');
    if (announce) deps.toast('You slide the bolt back.');
    return true;
  };

  const restoreBlockWhenClear = (lockAfter: boolean): void => {
    deps.tween(SETTLE_TIME, (k) => {
      if (playerInBlock()) {
        if (k >= 1) restoreBlockWhenClear(lockAfter);
        return;
      }
      block.minY = shutBlockY.min;
      block.maxY = shutBlockY.max;
      dropLeafKeep();
      busy = false;
      parkNpcLeaf();
      if (lockAfter || lockWhenShut) engageLock(false);
      lockWhenShut = false;
    });
  };

  const settleClosed = (lockAfter: boolean): void => {
    deps.tween(SETTLE_TIME, (k) => {
      const done = follow();
      if (!done && k >= 1) {
        settleClosed(lockAfter);
        return;
      }
      if (done) restoreBlockWhenClear(lockAfter);
    });
  };

  function closeDoor(lockAfter: boolean): void {
    if (busy || !open) return;
    busy = true;
    open = false;
    locked = false;
    pushedWide = false;
    lockWhenShut = lockAfter;
    updateBoltVisual();
    activateLeafKeep();
    const startAngle = baseAngle;
    emitState('closed');
    deps.toast(lockAfter ? 'You pull the door shut and slide the bolt.' : (spec.closeToast ?? 'You pull the door shut.'));
    deps.tween(spec.openTime, (k) => {
      baseAngle = startAngle + (shutPivotY - startAngle) * k;
      applyPose();
      if (k >= 1) {
        if (follow()) restoreBlockWhenClear(lockAfter);
        else settleClosed(lockAfter);
      } else {
        follow();
      }
    });
  }

  const settleOpen = (): void => {
    deps.tween(SETTLE_TIME, (k) => {
      const done = follow();
      if (!done && k >= 1) {
        settleOpen();
        return;
      }
      if (done) {
        busy = false;
        if (!keepLeafWhenOpen) dropLeafKeep();
      }
    });
  };

  function openDoor(force: boolean, announce: boolean): void {
    if (busy || open) return;
    if (locked && !force) return;
    if (locked && force) {
      locked = false;
      updateBoltVisual();
    }
    busy = true;
    open = true;
    pushedWide = false;
    lockWhenShut = false;
    dropBlock();
    activateLeafKeep();
    const startAngle = baseAngle;
    emitState('open');
    deps.tween(spec.openTime, (k) => {
      baseAngle = startAngle + (openPivotY - startAngle) * k;
      applyPose();
      if (k >= 1) {
        if (follow()) {
          busy = false;
          if (!keepLeafWhenOpen) dropLeafKeep();
        } else {
          settleOpen();
        }
      } else {
        follow();
      }
    });
    if (announce) deps.toast(spec.openToast ?? 'The door swings open.');
  }

  function toggleLock(): boolean {
    if (busy) return false;
    if (locked) return unlockDoor(true);
    if (open) {
      closeDoor(true);
      return true;
    }
    engageLock(true);
    return true;
  }

  deps.interact.add(primaryItem);
  deps.interact.add(latchItem);
  applyPose();
  updateBoltVisual();
  if (open) dropBlock();
  // A door that starts ajar starts with its leaf solid to the player too (see keepLeafWhenOpen).
  if (open && keepLeafWhenOpen) activateLeafKeep();

  return {
    id: spec.id,
    block,
    open: () => openDoor(false, false),
    forceOpen: () => {
      if (open || busy) return;
      openDoor(true, false);
    },
    isLocked: () => locked,
    isBusy: () => busy,
    isOpen: () => open,
    toggleLock,
    shake: (intensity = 1) => {
      if (open || busy) return;
      const strength = Math.max(0, Math.min(1.5, intensity));
      deps.tween(SHAKE_TIME, (k) => {
        shakeOffset = Math.sin(k * Math.PI * 6) * 0.05 * strength * (1 - k);
        if (k >= 1) shakeOffset = 0;
        applyPose();
      });
    },
    update: (eye: Vector3) => {
      let inside = false;
      for (const b of eyeBoxes) {
        if (
          eye.x > b.minX - 0.08 &&
          eye.x < b.maxX + 0.08 &&
          eye.z > b.minZ - 0.08 &&
          eye.z < b.maxZ + 0.08 &&
          eye.y > b.minY - 0.05 &&
          eye.y < b.maxY + 0.05
        ) {
          inside = true;
          break;
        }
      }
      // Hiding only the pivot leaves ModelProps' root-level storey/radius cull in charge, and avoids
      // the old static ajar leaf-keep boxes that would otherwise sit at the closed pose. With the leaf
      // solid this only fires when a swinging leaf sweeps onto the player — never at rest.
      pivot.visible = !inside;
      // Walking into an ajar leaf swings it the rest of the way open instead of stopping the player.
      tryPushOpen();
    },
    dispose: () => {
      housingGeo.dispose();
      barGeo.dispose();
      housingMat.dispose();
      barMat.dispose();
      parkNpcLeaf();
      pivot.removeFromParent();
    },
  };
}
