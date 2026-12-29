/**
 * Door-detour check — she must walk *around* an open door leaf, and she must notice the player while
 * she searches.
 *
 * The report, from play: in SEARCH she walked a straight line at a door standing open on her route,
 * wedged against the leaf and stayed there with `STUCK: YES` until the noise bar went red — and even
 * with the player waving at her from a metre away she did not react (`VISION: 0.00`).
 *
 * Two causes, both measured here on the real house and the real door models rather than on a toy map:
 *
 *   1. **The open leaf was solid to her body but invisible to her map.** Every door piece is skipped
 *      by the static nav bake so a doorway stays routable (she opens or batters the door at the
 *      door). That is right for the shut `block` and wrong for the `npc-leaf` slab of a door standing
 *      open: A* planned straight through the wood, `moveBody` stopped her at it, and re-planning on
 *      the same map produced the same straight line forever. The grid now carves the live leaf boxes
 *      on top of the bake (`NavGrid.setDynamicObstacles`), so the route bends around the leaf's free
 *      edge through whatever gap the doorway has left.
 *   2. **SEARCH aimed her gaze at the floor.** Its `lookAt` was the floor-level nav point she was
 *      walking to; at a metre or two that pitched her head 40–70° down, and the vision cone's vertical
 *      limit then rejected a standing player right in front of her face. The gaze target is lifted to
 *      her eye height and `lookAtPoint` clamps the downward pitch.
 *
 * Sections:
 *   1. Real GLB leaves, real house: the carved grid still connects both sides of all 8 ajar doorways,
 *      and the route around the leaf is walkable with her real body radius (the straight line through
 *      the leaf is shown to be the old bug).
 *   2. Full DaayanAI on the real house + real doors: she walks through the kitchen door and the
 *      living-room back door from the far side and arrives, never flagging stuck.
 *   3. A sealed `block` (ritual screen / hidden door — never registered as hers to open) is a wall on
 *      her map; the same box as a registered door is not.
 *   4. Full DaayanAI in SEARCH: a player moved in front of her while she walks to a nearby search
 *      point is seen and turns into a CHASE.
 *   5. Stuck recovery fallback: an obstacle that appears after her map was baked (not in the grid at
 *      all) still ends with a side-step and her reaching the goal.
 */

import './dom-shim.js';
import { NodeIO, type Node as GltfNode } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, Object3D, Vector3 } from 'three';
import { buildHouse } from '../src/world/HouseBuilder.js';
import { MODEL_PLACEMENTS, type ModelPlacement } from '../src/world/ModelProps.js';
import { fitToHeight } from '../src/world/ModelLoader.js';
import { LOCKABLE_AJAR_SPECS, armLockableDoor, type LockableDoorSpec } from '../src/world/LockableDoor.js';
import { markDoorPiece, doorPieceKind, isShut, type NpcDoor } from '../src/game/DoorPieces.js';
import { NavGrid, CELL, AGENT_RADIUS } from '../src/ai/NavGrid.js';
import { moveBody, BODY_RADIUS } from '../src/ai/BodyCollision.js';
import { DaayanAI } from '../src/ai/DaayanAI.js';
import { globalBus } from '../src/core/EventBus.js';
import type { Interactable, InteractionSystem } from '../src/game/Interaction.js';
import type { AABB, FPController } from '../src/player/FPController.js';
import type { Vec3 } from '../src/core/types.js';

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures++;
}

// ---------------------------------------------------------------------------
// Shared real-model loader: the same GLB → placed Group the game builds (see door-lock-check).
// ---------------------------------------------------------------------------
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

interface RawMesh { name: string; ancestorNames: string[]; positions: Float32Array }
const rawCache = new Map<string, RawMesh[]>();
async function rawMeshes(file: string): Promise<RawMesh[]> {
  const hit = rawCache.get(file);
  if (hit) return hit;
  const doc = await io.read(`public/assets/models/${file}`);
  const parents = new Map<GltfNode, GltfNode | null>();
  const visit = (node: GltfNode): void => {
    for (const child of node.listChildren()) { parents.set(child, node); visit(child); }
  };
  for (const scene of doc.getRoot().listScenes()) for (const child of scene.listChildren()) { parents.set(child, null); visit(child); }
  const out: RawMesh[] = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const ancestorNames: string[] = [];
    let p = parents.get(node) ?? null;
    while (p) { ancestorNames.push(p.getName()); p = parents.get(p) ?? null; }
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pa = prim.getAttribute('POSITION');
      if (!pa) continue;
      const pos = new Float32Array(pa.getCount() * 3);
      const el: number[] = [];
      for (let i = 0; i < pa.getCount(); i++) {
        pa.getElement(i, el);
        const x = el[0] ?? 0, y = el[1] ?? 0, z = el[2] ?? 0;
        pos[i * 3] = (m[0] ?? 1) * x + (m[4] ?? 0) * y + (m[8] ?? 0) * z + (m[12] ?? 0);
        pos[i * 3 + 1] = (m[1] ?? 0) * x + (m[5] ?? 1) * y + (m[9] ?? 0) * z + (m[13] ?? 0);
        pos[i * 3 + 2] = (m[2] ?? 0) * x + (m[6] ?? 0) * y + (m[10] ?? 1) * z + (m[14] ?? 0);
      }
      out.push({ name: node.getName(), ancestorNames, positions: pos });
    }
  }
  rawCache.set(file, out);
  return out;
}
const tag = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const sharedMat = new MeshBasicMaterial({ color: 0xffffff });
async function buildPlacedRoot(row: ModelPlacement): Promise<Group> {
  const raw = await rawMeshes(row.name);
  const root = new Group();
  const drops = (row.drop ?? []).map(tag);
  for (const r of raw) {
    const names = [r.name, ...r.ancestorNames].map(tag);
    if (drops.some((d) => names.some((n) => n.startsWith(d)))) continue;
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(r.positions, 3));
    const mesh = new Mesh(geo, sharedMat);
    mesh.name = r.name;
    const holder = new Group();
    holder.name = r.name;
    holder.add(mesh);
    root.add(holder);
  }
  if (row.yaw !== undefined) root.rotation.y = row.yaw;
  fitToHeight(root, row.height, row.x, row.y ?? 0, row.z);
  root.updateWorldMatrix(true, true);
  return root;
}

interface Tw { t: number; dur: number; apply: (k: number) => void }
const tweens: Tw[] = [];
function stepTweens(dt: number): void {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i]!;
    tw.t += dt;
    const u = Math.min(1, tw.t / tw.dur);
    tw.apply(1 - Math.pow(1 - u, 3));
    if (u >= 1) tweens.splice(i, 1);
  }
}

const house = buildHouse(1);
const baseBoxes: AABB[] = [...house.aabbs, ...house.structural];

/** Arm one real lockable door into the live lists the way HouseScene does. */
function armRealDoor(spec: LockableDoorSpec, root: Group, aabbs: AABB[], leafSolids: AABB[]) {
  const fakePlayer = { position: new Vector3(500, 500, 500), getRadius: () => 0.32 } as unknown as FPController;
  return armLockableDoor(root, spec, {
    aabbs,
    npcLeafSolids: leafSolids,
    player: fakePlayer,
    interact: { add: (_i: Interactable) => {} } as unknown as InteractionSystem,
    tween: (dur, apply) => { tweens.push({ t: 0, dur, apply }); },
    toast: () => {},
    onError: (e) => { throw e instanceof Error ? e : new Error(String(e)); },
  });
}

/** 2D distance from a segment to a box: 0 when it crosses or touches. */
function segmentBoxDistance(ax: number, az: number, bx: number, bz: number, b: AABB): number {
  // Sample the segment densely; the leaves are ~0.1 m segments and paths are a few metres, so 2 cm
  // steps are exact enough for a clearance measurement.
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(len / 0.02));
  let best = Infinity;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    const dx = Math.max(b.minX - x, 0, x - b.maxX);
    const dz = Math.max(b.minZ - z, 0, z - b.maxZ);
    best = Math.min(best, Math.hypot(dx, dz));
  }
  return best;
}
function polylineLeafClearance(path: readonly { x: number; z: number }[], leaves: readonly AABB[]): number {
  let worst = Infinity;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]!, b = path[i + 1]!;
    for (const leaf of leaves) worst = Math.min(worst, segmentBoxDistance(a.x, a.z, b.x, b.z, leaf));
  }
  return worst;
}

/** Steer a body of her radius along a path with the same push-out her Locomotion uses. */
function walkAlongPath(
  grid: NavGrid,
  path: readonly { x: number; y: number; z: number }[],
  solids: readonly (readonly AABB[])[],
): { reached: boolean; x: number; z: number; maxSpeedSeen: number } {
  const goal = path[path.length - 1]!;
  const pos = { x: path[0]!.x, y: path[0]!.y, z: path[0]!.z };
  let idx = 0;
  const dt = 1 / 60;
  for (let t = 0; t < 25; t += dt) {
    while (idx < path.length - 1) {
      const p = path[idx]!;
      if (Math.hypot(p.x - pos.x, p.z - pos.z) < 0.35) idx++;
      else break;
    }
    const target = path[Math.min(idx, path.length - 1)]!;
    const dx = target.x - pos.x, dz = target.z - pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) break;
    const step = Math.min(d, 1.6 * dt);
    const nx = pos.x + (dx / d) * step;
    const nz = pos.z + (dz / d) * step;
    const floor = grid.heightAtWorld(nx, nz);
    moveBody(pos, nx, nz, solids, Number.isFinite(floor) ? floor : pos.y, BODY_RADIUS);
  }
  return { reached: Math.hypot(goal.x - pos.x, goal.z - pos.z) < 0.6, x: pos.x, z: pos.z, maxSpeedSeen: 0 };
}

// ---------------------------------------------------------------------------
console.log('=== 1. REAL HOUSE + REAL AJAR DOORS: THE GRID ROUTES AROUND THE OPEN LEAF ===');
const doorRoots: Group[] = [];
const doorHandles: { spec: LockableDoorSpec; door: NpcDoor; leaves: AABB[]; blocks: AABB[] }[] = [];
for (const spec of LOCKABLE_AJAR_SPECS) {
  const row = MODEL_PLACEMENTS.find((p) => (p.id ?? p.name) === spec.placementId);
  if (!row) throw new Error(`no placement row ${spec.placementId}`);
  const root = await buildPlacedRoot(row);
  doorRoots.push(root);
  const aabbs: AABB[] = [];
  const leafSolids: AABB[] = [];
  const door = armRealDoor(spec, root, aabbs, leafSolids);
  if (!door) throw new Error(`could not arm ${spec.id}`);
  const leaves = leafSolids.filter((b) => doorPieceKind(b) === 'npc-leaf' && b.maxY > 0);
  doorHandles.push({ spec, door, leaves, blocks: aabbs.filter((b) => doorPieceKind(b) === 'block') });
}

for (const { spec, door, leaves, blocks } of doorHandles) {
  const op = spec.opening;
  const nx = op.axis === 'x' ? 0 : 1;
  const nz = op.axis === 'x' ? 1 : 0;
  const sideA = { x: op.x - nx * 1.9, z: op.z - nz * 1.9 };
  const sideB = { x: op.x + nx * 1.9, z: op.z + nz * 1.9 };
  const solids: AABB[][] = [baseBoxes, blocks, leaves];

  // The old grid: static bake only, every door piece skipped — what the game had before.
  const oldGrid = NavGrid.bake(house.floors, [...baseBoxes, ...blocks]);
  const a0 = oldGrid.nearestWalkable(sideA.x, sideA.z, 6, 0);
  const b0 = oldGrid.nearestWalkable(sideB.x, sideB.z, 6, 0);
  const oldPath = a0 && b0 ? oldGrid.findPath(a0, b0, 0) : null;
  const oldClear = oldPath ? polylineLeafClearance([a0!, ...oldPath], leaves) : NaN;

  // The live grid: the same bake, then the open leaf carved on top of it.
  const grid = NavGrid.bake(house.floors, [...baseBoxes, ...blocks]);
  const changed = grid.setDynamicObstacles(leaves);
  const a1 = grid.nearestWalkable(sideA.x, sideA.z, 6, 0);
  const b1 = grid.nearestWalkable(sideB.x, sideB.z, 6, 0);
  const newPath = a1 && b1 ? grid.findPath(a1, b1, 0) : null;
  const newClear = newPath ? polylineLeafClearance([a1!, ...newPath], leaves) : NaN;
  const walked = newPath ? walkAlongPath(grid, [a1!, ...newPath], solids) : null;

  console.log(`\n--- ${spec.id} (open=${door.isOpen()}, leaf boxes=${leaves.length}) ---`);
  check('live leaf boxes are carved into the grid', changed && grid.dynamicBlockedCount() > 0, `${grid.dynamicBlockedCount()} cells`);
  check(
    'old map: the planned line ran inside her body radius of the open leaf (the bug)',
    !!oldPath && oldClear < BODY_RADIUS,
    `clearance ${oldClear.toFixed(3)} m (body radius ${BODY_RADIUS} m)`,
  );
  check('live map: a route around the leaf exists', !!newPath && newPath.length > 0, newPath ? `${newPath.length} nodes` : 'no path');
  check(
    'live route stays clear of the leaf by her body radius',
    !!newPath && newClear >= BODY_RADIUS * 0.9,
    `min clearance ${newClear.toFixed(3)} m`,
  );
  check(
    'she walks the detour to the far side with her real body',
    !!walked && walked.reached,
    walked ? (walked.reached ? 'reached' : `stopped at (${walked.x.toFixed(2)}, ${walked.z.toFixed(2)})`) : 'no path',
  );
}

// ---------------------------------------------------------------------------
console.log('\n=== 2. FULL AI ON THE REAL HOUSE: SHE WALKS AROUND THE OPEN LEAF AND ARRIVES ===');

class FakePlayer {
  pos = new Vector3(0, 1.7, 0);
  velocity = new Vector3();
  getPosition(): Vec3 { return this.pos; }
  isRunning(): boolean { return false; }
  isCrouching(): boolean { return false; }
  getRadius(): number { return 0.32; }
}

async function realHouseScenario(opts: {
  label: string;
  startX: number; startZ: number;
  alertX: number; alertZ: number;
  /** The doorway plane the alert is beyond: she has to cross it. */
  cross: 'z<' | 'z>';
  crossAt: number;
  /** Seconds allowed to arrive. */
  maxTime: number;
}) {
  // Fresh door roots: the doors above were armed once already and cannot be re-armed.
  const obstacles: AABB[] = [...house.aabbs];
  const leafSolids: AABB[] = [];
  const handles: NpcDoor[] = [];
  for (const spec of LOCKABLE_AJAR_SPECS) {
    const row = MODEL_PLACEMENTS.find((p) => (p.id ?? p.name) === spec.placementId)!;
    const root = await buildPlacedRoot(row);
    const door = armRealDoor(spec, root, obstacles, leafSolids);
    if (door) handles.push(door);
  }
  const player = new FakePlayer();
  const ai = new DaayanAI({
    getRoot: () => null,
    getClips: () => [],
    player: player as unknown as FPController,
    obstacles,
    structural: house.structural,
    extraSolids: leafSolids,
    floors: house.floors,
    hidingSpots: [],
    start: { position: new Vector3(opts.startX, 0, opts.startZ), yaw: Math.PI },
    difficulty: 'normal',
    overrides: { wakeOnTrigger: false, debug: false },
  });
  for (const d of handles) ai.registerDoor(d);

  globalBus.emit('noise:alert', { pos: new Vector3(opts.alertX, 1.7, opts.alertZ), level: 1 });

  const dt = 1 / 60;
  let crossed = false;
  let crossedAt = -1;
  let stuckTime = 0;
  let maxStuckRun = 0;
  let reached = false;
  let reachedAt = -1;
  let minDist = Infinity;
  for (let i = 0; i < Math.ceil(opts.maxTime / dt); i++) {
    stepTweens(dt);
    ai.update(dt);
    const p = ai.getPosition();
    const info = ai.getDebugInfo();
    if (info.stuck) {
      stuckTime += dt;
      maxStuckRun = Math.max(maxStuckRun, stuckTime);
    } else {
      stuckTime = 0;
    }
    if (!crossed && (opts.cross === 'z<' ? p.z < opts.crossAt : p.z > opts.crossAt)) {
      crossed = true;
      crossedAt = i * dt;
    }
    const d = Math.hypot(p.x - opts.alertX, p.z - opts.alertZ);
    minDist = Math.min(minDist, d);
    if (!reached && d < 1.6) {
      reached = true;
      reachedAt = i * dt;
    }
  }
  console.log(`\n--- ${opts.label} ---`);
  check('the live leaf boxes are in her grid', ai.dynamicBlockedCells() > 0, `${ai.dynamicBlockedCells()} cells`);
  check('she crosses the doorway past the open leaf', crossed, crossed ? `at ${crossedAt.toFixed(1)} s` : 'never crossed');
  check('she reaches the target on the far side', reached, reached ? `at ${reachedAt.toFixed(1)} s (closest ${minDist.toFixed(2)} m)` : `closest ${minDist.toFixed(2)} m`);
  check('she is never wedged for a whole second', maxStuckRun < 1.0, `longest stuck run ${maxStuckRun.toFixed(2)} s`);
  ai.dispose();
  return { crossed, reached };
}

await realHouseScenario({
  label: 'kitchen -> back corridor (KITCHEN_DOOR, ajar)',
  startX: -6, startZ: 15.8, alertX: -6, alertZ: 11.2, cross: 'z<', crossAt: 12.2, maxTime: 14,
});
await realHouseScenario({
  label: 'back corridor -> living room (BACK_DOOR_E, ajar)',
  startX: 7, startZ: 11.7, alertX: 7.4, alertZ: 3.6, cross: 'z<', crossAt: 10.2, maxTime: 14,
});
await realHouseScenario({
  label: 'living room -> back corridor (BACK_DOOR_E, ajar, other way)',
  startX: 7.4, startZ: 4.2, alertX: 7, alertZ: 11.2, cross: 'z>', crossAt: 10.2, maxTime: 14,
});

// ---------------------------------------------------------------------------
console.log('\n=== 3. SEALED BLOCKS ARE WALLS ON HER MAP; REGISTERED DOORS ARE NOT ===');
{
  // Two rooms joined only by a 1.5 m doorway. `block` across the doorway.
  const floors = [
    { x0: -8, x1: -1, z0: -4, z1: 4, y: 0 },
    { x0: -1, x1: 1, z0: -0.75, z1: 0.75, y: 0 },
    { x0: 1, x1: 8, z0: -4, z1: 4, y: 0 },
  ];
  const wallN: AABB = { minX: -1.2, maxX: 1.2, minY: 0, maxY: 2.4, minZ: -4.5, maxZ: -0.75 };
  const wallS: AABB = { minX: -1.2, maxX: 1.2, minY: 0, maxY: 2.4, minZ: 0.75, maxZ: 4.5 };

  // (a) Sealed: marked 'block' but never registered — the ritual screen / hidden door case.
  {
    const obstacles: AABB[] = [wallN, wallS];
    const block = markDoorPiece({ minX: -0.15, maxX: 0.15, minY: 0, maxY: 2.1, minZ: -0.8, maxZ: 0.8 }, 'block');
    obstacles.push(block);
    const player = new FakePlayer();
    player.pos.set(4, 1.62, 0);
    const ai = new DaayanAI({
      getRoot: () => null, getClips: () => [], player: player as unknown as FPController,
      obstacles, floors, hidingSpots: [],
      start: { position: new Vector3(-4, 0, 0), yaw: Math.PI / 2 },
      overrides: { wakeOnTrigger: false, debug: false },
    });
    globalBus.emit('noise:alert', { pos: new Vector3(4, 1.7, 0), level: 1 });
    let maxX = -Infinity;
    for (let i = 0; i < 60 * 8; i++) {
      ai.update(1 / 60);
      maxX = Math.max(maxX, ai.getPosition().x);
    }
    check('sealed block is carved into her map', ai.dynamicBlockedCells() > 0, `${ai.dynamicBlockedCells()} cells`);
    check('she never walks through a sealed block', maxX < -0.4, `furthest x ${maxX.toFixed(2)} m`);
    ai.dispose();
  }

  // (b) Control: the same box is a registered door's blocker — the doorway must stay routable so she
  // can walk up to it and open it.
  {
    const obstacles: AABB[] = [wallN, wallS];
    const block = markDoorPiece({ minX: -0.15, maxX: 0.15, minY: 0, maxY: 2.1, minZ: -0.8, maxZ: 0.8 }, 'block');
    obstacles.push(block);
    let opened = false;
    const door: NpcDoor = {
      id: 'test.registered',
      block,
      isLocked: () => false,
      open: () => {
        if (opened) return;
        opened = true;
        block.minY = -60; block.maxY = -59.8;
      },
    };
    const player = new FakePlayer();
    player.pos.set(4, 1.62, 0);
    const ai = new DaayanAI({
      getRoot: () => null, getClips: () => [], player: player as unknown as FPController,
      obstacles, floors, hidingSpots: [],
      start: { position: new Vector3(-4, 0, 0), yaw: Math.PI / 2 },
      overrides: { wakeOnTrigger: false, debug: false },
    });
    ai.registerDoor(door);
    globalBus.emit('noise:alert', { pos: new Vector3(4, 1.7, 0), level: 1 });
    let maxX = -Infinity;
    for (let i = 0; i < 60 * 10; i++) {
      ai.update(1 / 60);
      maxX = Math.max(maxX, ai.getPosition().x);
    }
    check('a registered door keeps its doorway routable', ai.dynamicBlockedCells() === 0, `${ai.dynamicBlockedCells()} cells`);
    check('she opens the registered door and walks through', opened && maxX > 0.5, `opened=${opened}, furthest x ${maxX.toFixed(2)} m`);
    ai.dispose();
  }
}

// ---------------------------------------------------------------------------
console.log('\n=== 4. SEARCH: A PLAYER IN FRONT OF HER IS SEEN, NOT STARED THROUGH ===');
{
  const floors = [{ x0: -25, x1: 25, z0: -25, z1: 25, y: 0 }];
  const player = new FakePlayer();
  // Park the player far outside her vision range while she investigates the noise.
  player.pos.set(22, 1.62, 22);
  const ai = new DaayanAI({
    getRoot: () => null, getClips: () => [], player: player as unknown as FPController,
    obstacles: [], floors, hidingSpots: [],
    start: { position: new Vector3(0, 0, 8), yaw: Math.PI },
    overrides: { wakeOnTrigger: false, debug: false },
  });
  globalBus.emit('noise:alert', { pos: new Vector3(0, 1.7, 4), level: 1 });

  const dt = 1 / 60;
  let searchStarted = -1;
  let placedAt = -1;
  let sawPlayerAt = -1;
  let maxVisibility = 0;
  let sawChase = false;
  let lookPitchAtPlacement: number | null = null;
  for (let i = 0; i < 60 * 40; i++) {
    ai.update(dt);
    const t = i * dt;
    const info = ai.getDebugInfo();
    if (searchStarted < 0 && info.state === 'SEARCH') searchStarted = t;
    // The first moment she is walking to a nearby search point (not paused): put the player 2.4 m
    // in front of her face, at eye level, and see whether she notices.
    if (searchStarted >= 0 && placedAt < 0 && info.target !== null && info.speed > 0.4) {
      placedAt = t;
      const her = ai.getPosition();
      const yaw = info.lookYaw;
      player.pos.set(her.x + Math.sin(yaw) * 2.4, 1.62, her.z + Math.cos(yaw) * 2.4);
      lookPitchAtPlacement = ai.getLookPitch();
    }
    if (placedAt >= 0) {
      maxVisibility = Math.max(maxVisibility, info.visibility);
      if (info.state === 'CHASE') {
        sawChase = true;
        if (sawPlayerAt < 0) sawPlayerAt = t;
        break;
      }
    }
    if (placedAt >= 0 && t > placedAt + 4) break;
  }
  check('she reaches SEARCH after investigating the noise', searchStarted >= 0, searchStarted >= 0 ? `at ${searchStarted.toFixed(1)} s` : 'never');
  check(
    'while walking to a nearby search point her gaze is not on the floor',
    lookPitchAtPlacement !== null && lookPitchAtPlacement > -0.62,
    lookPitchAtPlacement === null ? 'never placed' : `lookPitch ${lookPitchAtPlacement.toFixed(2)} rad`,
  );
  check('she sees the standing player in front of her', maxVisibility >= 0.85, `max visibility ${maxVisibility.toFixed(2)}`);
  check(
    'SEARCH turns into CHASE',
    sawChase,
    sawPlayerAt >= 0 ? `${(sawPlayerAt - placedAt).toFixed(2)} s after he stepped in front` : 'never chased',
  );
  ai.dispose();
}

// ---------------------------------------------------------------------------
console.log('\n=== 5. STUCK FALLBACK: AN OBSTACLE HER MAP NEVER SAW STILL ENDS IN A DETOUR ===');
{
  // The obstacle is pushed into the live collider list AFTER the AI baked its grid, so the map does
  // not know it exists — the one case the dynamic carve cannot help with. The escalating recovery
  // must notice the wedge and side-step her around it.
  const floors = [{ x0: -12, x1: 12, z0: -12, z1: 12, y: 0 }];
  const obstacles: AABB[] = [];
  const player = new FakePlayer();
  player.pos.set(20, 1.62, 20);
  const ai = new DaayanAI({
    getRoot: () => null, getClips: () => [], player: player as unknown as FPController,
    obstacles, floors, hidingSpots: [],
    start: { position: new Vector3(0, 0, 0), yaw: 0 },
    overrides: { wakeOnTrigger: false, debug: false },
  });
  globalBus.emit('noise:alert', { pos: new Vector3(0, 1.7, 6), level: 1 });
  const dt = 1 / 60;
  let reached = false;
  let reachedAt = -1;
  let sawStuck = false;
  let maxX = 0;
  for (let i = 0; i < 60 * 16; i++) {
    // One second in, drop a crate on her line that the map has never heard of.
    if (i === 60) obstacles.push({ minX: -0.45, maxX: 0.45, minY: 0, maxY: 2, minZ: 2.6, maxZ: 3.3 });
    ai.update(dt);
    const p = ai.getPosition();
    const info = ai.getDebugInfo();
    if (info.stuck) sawStuck = true;
    maxX = Math.max(maxX, Math.abs(p.x));
    if (Math.hypot(p.x - 0, p.z - 6) < 1.6) {
      reached = true;
      reachedAt = i * dt;
      break;
    }
  }
  check('the unseen obstacle wedges her at first', sawStuck);
  check('the side-step detour gets her around it to the goal', reached, reached ? `at ${reachedAt.toFixed(1)} s` : 'never arrived');
  console.log(`      widest sidestep ${maxX.toFixed(2)} m off the line`);
  ai.dispose();
}

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
void CELL; void AGENT_RADIUS; void isShut; void Object3D;
