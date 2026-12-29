/**
 * Headless checks for player door locking and Daayan's 5–6 heavy-blow breach.
 *
 * Covers:
 *  1. Pure DoorPounding timing: 5 and 6 hits, heavy cadence (not polite knocking), creepy voice cues,
 *     breach only after the last blow, and clean cancel without breach.
 *  2. Shipped GLB geometry for all eight formerly-ajar room placements plus the upper flat wrapper:
 *     close/lock/open round-trips return to the exact placed pose, shut leaves lie flat in their
 *     openings, locked doors refuse `NpcDoor.open`, and `forceOpen` breaks through.
 *  3. Full DaayanAI against a locked NpcDoor: pounds 5–6 times, shakes the door, never crosses before
 *     breach, forces open, and walks through; player unlocking mid-assault cancels cleanly.
 *  4. Audio hooks: default config attaches/plays nothing; a configured filename receives its cue.
 */

import './dom-shim.js';
import { NodeIO, type Node as GltfNode } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Box3, BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, Object3D, Scene, Vector3 } from 'three';
import { DOOR_POUNDING_TUNE, DoorPounding, type DoorPoundingSignal } from '../src/ai/DoorPounding.js';
import { DaayanAI } from '../src/ai/DaayanAI.js';
import { globalBus } from '../src/core/EventBus.js';
import type { Vec3 } from '../src/core/types.js';
import { markDoorPiece, isDoorPiece, doorPieceKind, isShut, type NpcDoor } from '../src/game/DoorPieces.js';
import { moveBody } from '../src/ai/BodyCollision.js';
import type { Interactable, InteractionSystem } from '../src/game/Interaction.js';
import { MODEL_PLACEMENTS, type ModelPlacement } from '../src/world/ModelProps.js';
import { fitToHeight } from '../src/world/ModelLoader.js';
import { LOCKABLE_AJAR_SPECS, armLockableDoor, type LockableDoorHandle, type LockableDoorSpec } from '../src/world/LockableDoor.js';
import { armUpperDoor } from '../src/world/UpperDoor.js';
import { installDoorLockAudio, DOOR_LOCK_AUDIO_FILES, type DoorLockAudioFiles } from '../src/audio/DoorLockAudio.js';
import fs from 'node:fs';
import path from 'node:path';
import type { GameAudio } from '../src/audio/AudioManager.js';
import type { AABB, FPController } from '../src/player/FPController.js';

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures++;
}

// ---------------------------------------------------------------------------
console.log('=== 1. PURE DOOR-POUNDING CLOCK ===');
{
  for (const [label, rngValue, expectedHits] of [
    ['low roll picks 5 heavy blows', 0, 5],
    ['high roll picks 6 heavy blows', 0.999, 6],
  ] as const) {
    const p = new DoorPounding(() => rngValue);
    const events: { t: number; s: DoorPoundingSignal }[] = [];
    for (const s of p.start()) events.push({ t: 0, s });
    const dt = 0.05;
    for (let t = dt; t < 20 && !events.some((e) => e.s.type === 'end'); t += dt) {
      for (const s of p.update(dt)) events.push({ t: Number(t.toFixed(3)), s });
    }

    const bangs = events.filter((e) => e.s.type === 'bang');
    const voices = events.filter((e) => e.s.type === 'voice');
    const breaches = events.filter((e) => e.s.type === 'breach');
    const ends = events.filter((e) => e.s.type === 'end');
    check(`${label}: start once`, events.filter((e) => e.s.type === 'start').length === 1);
    check(
      `${label}: exact heavy blow count and sequence`,
      bangs.length === expectedHits && bangs.every((b, i) => b.s.hit === i + 1 && b.s.totalHits === expectedHits),
      `${bangs.length} hits`,
    );
    check(
      `${label}: blows escalate in force`,
      bangs.every((b) => b.s.intensity >= 0.78) && bangs.every((b, i) => i === 0 || b.s.intensity >= bangs[i - 1]!.s.intensity),
    );
    const gaps = bangs.slice(1).map((b, i) => b.t - bangs[i]!.t);
    check(
      `${label}: heavy wallops at 0.66–0.86 s gaps, not formal knocking`,
      gaps.every((g) => g >= DOOR_POUNDING_TUNE.minInterval - 0.06 && g <= DOOR_POUNDING_TUNE.maxInterval + 0.06),
      `gaps ${gaps.map((g) => g.toFixed(2)).join(', ')}`,
    );
    check(`${label}: creepy vocal cues happen during the assault`, voices.length >= 1, `${voices.length} voice cues`);
    const lastBang = bangs[bangs.length - 1];
    const breach = breaches[0];
    check(
      `${label}: breach follows final blow after strain beat`,
      breaches.length === 1 && !!lastBang && !!breach && breach.t - lastBang.t >= DOOR_POUNDING_TUNE.breachDelay - 0.06,
    );
    check(
      `${label}: end follows breach and nothing fires afterwards`,
      ends.length === 1 && !!breach && ends[0]!.t >= breach.t && p.update(5).length === 0,
    );
  }

  const cancelP = new DoorPounding(() => 0.9);
  let cancelBangs = 0;
  for (const s of cancelP.start()) if (s.type === 'bang') cancelBangs++;
  while (cancelBangs < 2) {
    for (const s of cancelP.update(0.05)) if (s.type === 'bang') cancelBangs++;
  }
  const cancelled = cancelP.cancel();
  const after = cancelP.update(10);
  check(
    'cancel mid-assault emits end once and never a late breach',
    cancelled.length === 1 && cancelled[0]!.type === 'end' && after.length === 0,
  );
}

// ---------------------------------------------------------------------------
console.log('\n=== 2. REAL LEAF GEOMETRY + PLAYER LOCK CONTROLS ===');

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

interface RawMesh {
  name: string;
  ancestorNames: string[];
  positions: Float32Array;
}
const rawCache = new Map<string, RawMesh[]>();

async function rawMeshes(file: string): Promise<RawMesh[]> {
  const hit = rawCache.get(file);
  if (hit) return hit;
  const doc = await io.read(`public/assets/models/${file}`);
  const parents = new Map<GltfNode, GltfNode | null>();
  const visit = (node: GltfNode): void => {
    for (const child of node.listChildren()) {
      parents.set(child, node);
      visit(child);
    }
  };
  for (const scene of doc.getRoot().listScenes()) {
    for (const child of scene.listChildren()) {
      parents.set(child, null);
      visit(child);
    }
  }

  const out: RawMesh[] = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const ancestorNames: string[] = [];
    let p = parents.get(node) ?? null;
    while (p) {
      ancestorNames.push(p.getName());
      p = parents.get(p) ?? null;
    }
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

async function buildPlacedRoot(row: ModelPlacement): Promise<{ root: Group; leafObjects: Object3D[] }> {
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
  const leafObjects: Object3D[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh) leafObjects.push(o);
  });
  return { root, leafObjects };
}

interface Tw {
  t: number;
  dur: number;
  apply: (k: number) => void;
}

function meshBoxOf(objects: Object3D[]): Box3 {
  const b = new Box3();
  for (const o of objects) {
    o.updateWorldMatrix(true, true);
    b.expandByObject(o);
  }
  return b;
}

function attachHarness(root: Object3D, spec: LockableDoorSpec, useUpperWrapper = false) {
  const aabbs: AABB[] = [];
  const npcLeafSolids: AABB[] = [];
  const items = new Map<string, Interactable>();
  const tweens: Tw[] = [];
  const stateEvents: string[] = [];
  const stateDetails: { state: string; pushed?: boolean; swingTime?: number }[] = [];
  const offState = globalBus.on('door:state', (e) => {
    if (e.id === spec.id) {
      stateEvents.push(e.state);
      stateDetails.push({ state: e.state, pushed: e.pushed, swingTime: e.swingTime });
    }
  });
  const fakePlayer = {
    position: new Vector3(500, 500, 500),
    velocity: new Vector3(),
    getRadius: () => 0.32,
  } as unknown as FPController;
  const deps = {
    aabbs,
    npcLeafSolids,
    player: fakePlayer,
    interact: {
      add: (i: Interactable) => {
        items.set(i.id, i);
      },
    } as unknown as InteractionSystem,
    tween: (dur: number, apply: (k: number) => void) => {
      tweens.push({ t: 0, dur, apply });
    },
    toast: (_msg: string) => {},
    onError: (err: unknown) => {
      throw err instanceof Error ? err : new Error(String(err));
    },
  };
  const door: LockableDoorHandle | null = useUpperWrapper
    ? armUpperDoor(root, deps)
    : armLockableDoor(root, spec, deps);

  const runFor = (seconds: number): void => {
    const dt = 1 / 60;
    const steps = Math.ceil(seconds / dt);
    for (let s = 0; s < steps; s++) {
      for (let i = tweens.length - 1; i >= 0; i--) {
        const tw = tweens[i];
        if (!tw) continue;
        tw.t += dt;
        const u = Math.min(1, tw.t / tw.dur);
        tw.apply(1 - Math.pow(1 - u, 3));
        if (u >= 1) tweens.splice(i, 1);
      }
    }
  };
  const dispose = (): void => {
    offState();
    door?.dispose();
    root.clear();
  };
  return { door, items, stateEvents, stateDetails, fakePlayer, npcLeafSolids, runFor, dispose };
}

for (const spec of LOCKABLE_AJAR_SPECS) {
  const row = MODEL_PLACEMENTS.find((p) => (p.id ?? p.name) === spec.placementId);
  if (!row) throw new Error(`no placement row ${spec.placementId}`);
  const { root, leafObjects } = await buildPlacedRoot(row);
  const initialOpenBox = meshBoxOf(leafObjects);
  const h = attachHarness(root, spec);
  const { door, items, stateEvents, stateDetails, runFor, dispose } = h;
  console.log(`\n--- ${spec.id} ---`);
  if (!door) {
    check('armed', false);
    dispose();
    continue;
  }

  const primary = items.get(spec.id)!;
  const latch = items.get(`${spec.id}.latch`)!;
  check('placement is marked swingDoor', row.swingDoor === true);
  check('registers door and handle-latch prompts', !!primary && !!latch);
  check(
    'starts in original ajar pose with no doorway blocker',
    door.isOpen() && !isShut(door) && door.block.minY === -60 && primary.label() === 'Close the door',
  );
  check('handle offers Close and lock while ajar', latch.label() === 'Close and lock the door');

  // One-action close & lock from the handle latch.
  latch.onUse();
  check('close-and-lock starts swinging without closing instantly', door.isBusy() && !door.isOpen());
  runFor(spec.openTime + 2 * 0.5 + 0.5);
  check(
    'close-and-lock finishes with leaf shut, bolt on, blocker restored',
    !door.isBusy() && !door.isOpen() && door.isLocked() && isShut(door) && door.block.minY === spec.opening.y0,
  );

  const shutBox = meshBoxOf(leafObjects);
  const shutSize = shutBox.getSize(new Vector3());
  const shutCentre = shutBox.getCenter(new Vector3());
  if (spec.opening.axis === 'x') {
    const span = shutSize.x;
    const flat = shutSize.z;
    check(
      'shut leaf lies flat across the east-west opening',
      span >= 0.9 && span <= spec.opening.half * 2 + 0.15 && flat < 0.4 &&
        Math.abs(shutCentre.z - spec.opening.z) < 0.15 && Math.abs(shutCentre.x - spec.opening.x) < 0.32,
      `span ${span.toFixed(3)}m depth ${flat.toFixed(3)}m centre (${shutCentre.x.toFixed(2)}, ${shutCentre.z.toFixed(2)})`,
    );
  } else {
    const span = shutSize.z;
    const flat = shutSize.x;
    check(
      'shut leaf lies flat across the north-south opening',
      span >= 0.9 && span <= spec.opening.half * 2 + 0.15 && flat < 0.4 &&
        Math.abs(shutCentre.x - spec.opening.x) < 0.15 && Math.abs(shutCentre.z - spec.opening.z) < 0.32,
      `span ${span.toFixed(3)}m depth ${flat.toFixed(3)}m centre (${shutCentre.x.toFixed(2)}, ${shutCentre.z.toFixed(2)})`,
    );
  }

  door.open();
  runFor(spec.openTime + 1.0);
  check('AI ordinary open cannot pass a player lock', door.isLocked() && isShut(door));

  check('locked shut door offers Unlock the door on E', primary.label() === 'Unlock the door');
  primary.onUse();
  check('E unlocks bolt without swinging yet', !door.isLocked() && isShut(door));
  primary.onUse();
  runFor(spec.openTime + 1.0);
  check('E after unlock swings leaf back open', door.isOpen() && !isShut(door));
  const reopenedBox = meshBoxOf(leafObjects);
  const dc = reopenedBox.getCenter(new Vector3()).distanceTo(initialOpenBox.getCenter(new Vector3()));
  const ds = reopenedBox.getSize(new Vector3()).distanceTo(initialOpenBox.getSize(new Vector3()));
  check('open pose returns to original placed geometry', dc < 0.005 && ds < 0.005, `centre drift ${dc.toFixed(4)}m size drift ${ds.toFixed(4)}m`);

  // Direct L / secondary action: close+lock from open, unlock from shut, lock from shut.
  const secLock = primary.onSecondary!;
  check('secondary is exposed for L / touch button', primary.secondaryLabel() === 'Close and lock the door');
  secLock();
  runFor(spec.openTime + 2 * 0.5 + 0.5);
  check('secondary Close & Lock locks a previously open door', door.isLocked() && isShut(door));
  check('secondary label now offers Unlock', primary.secondaryLabel() === 'Unlock the door' && primary.secondaryVerb() === 'UNLOCK');
  secLock();
  check('secondary unlocks in place', !door.isLocked() && isShut(door));
  secLock();
  check('secondary locks again when shut', door.isLocked() && isShut(door));

  // Force-open is the breach path and must clear the lock and drop the blocker.
  door.forceOpen();
  runFor(spec.openTime + 1.0);
  check('forceOpen clears lock, drops blocker and opens leaf', !door.isLocked() && door.isOpen() && !isShut(door));
  check('door state events cover lock, unlock, open and closed', stateEvents.includes('locked') && stateEvents.includes('unlocked') && stateEvents.includes('open') && stateEvents.includes('closed'));
  check(
    'door:state carries the leaf swingTime (openTime) so audio can sync the close thud',
    stateDetails.filter((d) => d.state === 'open' && !d.pushed).length > 0 &&
      stateDetails.filter((d) => d.state === 'open' && !d.pushed).every((d) => d.swingTime === spec.openTime) &&
      stateDetails.filter((d) => d.state === 'closed').every((d) => d.swingTime === spec.openTime),
  );

  dispose();
}

// Push-to-open: walking into an ajar leaf swings it wide (tryPushOpen). The leaf was already "open",
// so this emits its own `open` cue marked `pushed` with the short push swing — audio plays the open
// sound (a little softer) for the most common way the player opens a door in this house.
{
  const spec = LOCKABLE_AJAR_SPECS[0]!;
  const row = MODEL_PLACEMENTS.find((p) => (p.id ?? p.name) === spec.placementId)!;
  const { root, leafObjects } = await buildPlacedRoot(row);
  const ajarBox = meshBoxOf(leafObjects);
  const h = attachHarness(root, spec);
  const door = h.door!;
  const centre = ajarBox.getCenter(new Vector3());
  let triggered = false;
  outer: for (let dx = -1.3; dx <= 1.3; dx += 0.05) {
    for (let dz = -1.3; dz <= 1.3; dz += 0.05) {
      const px = centre.x + dx;
      const pz = centre.z + dz;
      const toX = centre.x - px;
      const toZ = centre.z - pz;
      const len = Math.hypot(toX, toZ) || 1;
      h.fakePlayer.position.set(px, 1.0, pz);
      h.fakePlayer.velocity.set((toX / len) * 2, 0, (toZ / len) * 2);
      const before = h.stateDetails.length;
      door.update(new Vector3(900, 900, 900));
      if (h.stateDetails.length > before) {
        triggered = true;
        break outer;
      }
    }
  }
  const pushedEvent = h.stateDetails.find((d) => d.state === 'open' && d.pushed === true);
  check(
    'pushing an ajar leaf emits an open cue marked pushed with the short push swing',
    triggered && !!pushedEvent && pushedEvent.swingTime === 0.45,
    `triggered=${triggered} event=${JSON.stringify(pushedEvent)}`,
  );
  h.runFor(0.45 + 1.0);
  const wideBox = meshBoxOf(leafObjects);
  const moved = wideBox.getCenter(new Vector3()).distanceTo(ajarBox.getCenter(new Vector3()));
  check(
    'pushed leaf ends wide open, idle, with no blocker',
    moved > 0.08 && !door.isBusy() && door.isOpen() && door.block.minY === -60,
    `centre moved ${moved.toFixed(3)}m`,
  );
  h.dispose();
}

// The real HouseScene wrapper for the upper flat's front door keeps its id, start state and lockability.
{
  const upperRow = MODEL_PLACEMENTS.find((p) => p.name === 'door.glb' && p.id === undefined && Math.abs(p.height - 2.56) < 0.01)!;
  const { root } = await buildPlacedRoot(upperRow);
  const h = attachHarness(root, { id: 'upper.door' } as LockableDoorSpec, true);
  check('UpperDoor wrapper keeps `upper.door` and starts shut and lockable', !!h.door && h.items.get('upper.door')?.label() === 'Open the door' && h.door.isLocked() === false);
  h.items.get('upper.door')?.onSecondary?.();
  check('UpperDoor can be player-locked', h.door?.isLocked() === true);
  h.dispose();
}

// Open-door leaf collision: placed-open door-store must block Daayan's body from crossing the wooden leaf,
// stay ignored by NavGrid (`isDoorPiece`), park below the world while shut, and return when re-opened.
{
  const storeSpec = LOCKABLE_AJAR_SPECS.find((s) => s.placementId === 'door-store')!;
  const storeRow = MODEL_PLACEMENTS.find((p) => (p.id ?? p.name) === 'door-store')!;
  const { root } = await buildPlacedRoot(storeRow);
  const h = attachHarness(root, storeSpec);
  const activeCount = () => h.npcLeafSolids.filter((b) => b.minY > -50).length;
  check('placed-open door-store activates live npc-leaf boxes',
    h.npcLeafSolids.length > 0 &&
      activeCount() === h.npcLeafSolids.length &&
      h.npcLeafSolids.every((b) => isDoorPiece(b) && doorPieceKind(b) === 'npc-leaf'),
    `active=${activeCount()}/${h.npcLeafSolids.length}`);

  // Aim Daayan straight perpendicular into the midpoint of the open wooden leaf plane (cannot slide off edge).
  const firstSeg = h.npcLeafSolids[0]!;
  const lastSeg = h.npcLeafSolids[h.npcLeafSolids.length - 1]!;
  const tx = (lastSeg.minX + lastSeg.maxX) / 2 - (firstSeg.minX + firstSeg.maxX) / 2;
  const tz = (lastSeg.minZ + lastSeg.maxZ) / 2 - (firstSeg.minZ + firstSeg.maxZ) / 2;
  const tl = Math.hypot(tx, tz) || 1;
  const nx = -tz / tl;
  const nz = tx / tl;
  const midSeg = h.npcLeafSolids[Math.floor(h.npcLeafSolids.length / 2)]!;
  const midX = (midSeg.minX + midSeg.maxX) / 2;
  const midZ = (midSeg.minZ + midSeg.maxZ) / 2;
  const body = { x: midX - nx * 0.65, y: 0, z: midZ - nz * 0.65 };
  moveBody(body, midX + nx * 0.65, midZ + nz * 0.65, [h.npcLeafSolids], 0);
  const signedAfter = (body.x - midX) * nx + (body.z - midZ) * nz;
  check('Daayan body is stopped by the open door-store wooden leaf',
    Number.isFinite(signedAfter) && signedAfter < -0.20,
    `signed=${signedAfter.toFixed(3)} m (must stay on approach side < -0.20 m)`);

  // Corner-grazing regression: start strictly outside midSeg's box face (0.12 m away, well inside
  // the 0.28 m body radius). Before the centerInside fix, overlaps() ignored midSeg and she walked
  // right through the open wooden leaf.
  const boxHalfProj = (Math.abs(nx) * (midSeg.maxX - midSeg.minX) + Math.abs(nz) * (midSeg.maxZ - midSeg.minZ)) / 2;
  const graze = { x: midX + nx * (boxHalfProj + 0.12), y: 0, z: midZ + nz * (boxHalfProj + 0.12) };
  moveBody(graze, midX - nx * 0.8, midZ - nz * 0.8, [h.npcLeafSolids], 0);
  const grazeSigned = (graze.x - midX) * nx + (graze.z - midZ) * nz;
  const grazeMinDist = Math.min(
    ...h.npcLeafSolids.map((s) =>
      Math.hypot(Math.max(s.minX - graze.x, 0, graze.x - s.maxX), Math.max(s.minZ - graze.z, 0, graze.z - s.maxZ)),
    ),
  );
  check('grazing within 0.28 m of open door leaf never ghosts through it',
    Number.isFinite(grazeSigned) && grazeSigned > 0.20 && grazeMinDist >= 0.27,
    `signed=${grazeSigned.toFixed(3)} m, minDist=${grazeMinDist.toFixed(3)} m`);

  // Close: leaf boxes park at y = -60 once shut.
  h.items.get(storeSpec.id)?.onUse();
  h.runFor(2.2);
  check('closing door-store parks npc-leaf boxes below the world',
    h.door?.isOpen() === false && activeCount() === 0, `active=${activeCount()}`);

  // Re-open: leaf boxes come right back onto the open slab.
  h.items.get(storeSpec.id)?.onUse();
  h.runFor(2.2);
  check('re-opening door-store restores active npc-leaf boxes',
    h.door?.isOpen() === true && activeCount() === h.npcLeafSolids.length,
    `active=${activeCount()}/${h.npcLeafSolids.length}`);
  h.dispose();
}

// ---------------------------------------------------------------------------
console.log('\n=== 3. DAAYAN AI AGAINST A LOCKED DOOR ===');

class SimplePlayer {
  pos = new Vector3(0, 1.62, 5.0);
  velocity = new Vector3();
  getPosition(): Vec3 {
    return this.pos;
  }
  isRunning(): boolean {
    return false;
  }
  isCrouching(): boolean {
    return false;
  }
  getRadius(): number {
    return 0.32;
  }
}

async function runAiDoorScenario(unlockAfterBangs: number | null) {
  const obstacles: AABB[] = [];
  const block = markDoorPiece({ minX: -0.8, maxX: 0.8, minY: 0, maxY: 2.2, minZ: -0.12, maxZ: 0.12 }, 'block');
  obstacles.push(block);
  let locked = true;
  let doorOpened = false;
  let normalOpens = 0;
  let forceOpens = 0;
  let shakes = 0;
  const door: NpcDoor = {
    id: 'test.lockdoor',
    block,
    isLocked: () => locked,
    open: () => {
      if (locked || doorOpened) return;
      normalOpens++;
      doorOpened = true;
      block.minY = -60;
      block.maxY = -59.8;
    },
    forceOpen: () => {
      if (doorOpened) return;
      locked = false;
      doorOpened = true;
      forceOpens++;
      block.minY = -60;
      block.maxY = -59.8;
    },
    shake: () => {
      shakes++;
    },
  };

  const player = new SimplePlayer();
  const ai = new DaayanAI({
    getRoot: () => null,
    getClips: () => [],
    player: player as unknown as FPController,
    obstacles,
    floors: [{ x0: -6, x1: 6, z0: -6, z1: 8, y: 0 }],
    hidingSpots: [],
    start: { position: new Vector3(0, 0, -0.78), yaw: 0 },
    difficulty: 'normal',
    overrides: { wakeOnTrigger: false, debug: false },
  });
  ai.registerDoor(door);

  const events: { phase: string; hit: number; totalHits: number; t: number }[] = [];
  let simT = 0;
  const off = globalBus.on('daayan:door-pounding', (e) => {
    if (e.doorId !== 'test.lockdoor') return;
    events.push({ phase: e.phase, hit: e.hit, totalHits: e.totalHits, t: simT });
  });

  globalBus.emit('noise:alert', { pos: new Vector3(0, 0, 5.0), level: 1 });

  let maxLockedZ = -Infinity;
  let maxDriftBeforeBreach = 0;
  const startX = ai.getPosition().x;
  const startZ = ai.getPosition().z;
  const dt = 1 / 60;
  let postBreachTime = 0;
  let unlockedTriggered = false;

  for (let i = 0; i < 15 * 60; i++) {
    if (unlockAfterBangs !== null && !unlockedTriggered) {
      const bangCount = events.filter((e) => e.phase === 'bang').length;
      if (bangCount >= unlockAfterBangs) {
        locked = false;
        unlockedTriggered = true;
      }
    }
    ai.update(dt);
    simT += dt;
    const p = ai.getPosition();
    if (forceOpens === 0) {
      maxLockedZ = Math.max(maxLockedZ, p.z);
      if (events.some((e) => e.phase === 'start')) {
        maxDriftBeforeBreach = Math.max(maxDriftBeforeBreach, Math.hypot(p.x - startX, p.z - startZ));
      }
    }
    if (forceOpens > 0 || (unlockAfterBangs !== null && unlockedTriggered && normalOpens > 0)) {
      postBreachTime += dt;
      if (postBreachTime >= (forceOpens > 0 ? 2.5 : 2.0)) break;
    }
  }
  const finalZ = ai.getPosition().z;

  off();
  ai.dispose();
  return { events, normalOpens, forceOpens, shakes, maxLockedZ, maxDriftBeforeBreach, finalZ };
}

{
  const r = await runAiDoorScenario(null);
  const bangs = r.events.filter((e) => e.phase === 'bang');
  const expected = bangs[0]?.totalHits ?? 0;
  check(
    'AI delivers 5–6 heavy blows on a locked door, never formal open',
    bangs.length >= 5 && bangs.length <= 6 && bangs.length === expected && r.normalOpens === 0,
    `${bangs.length} bangs, normalOpens=${r.normalOpens}`,
  );
  check(
    'AI emits start and creepy voice cues while pounding',
    r.events.some((e) => e.phase === 'start') && r.events.some((e) => e.phase === 'voice'),
  );
  check('AI shakes the door on every heavy blow', r.shakes === bangs.length, `${r.shakes} shakes`);
  check(
    'AI holds standoff and stays on her side of the door until it breaks',
    r.maxLockedZ < -0.2 && r.maxDriftBeforeBreach < 0.35,
    `maxZ ${r.maxLockedZ.toFixed(3)}, drift from pre-assault spot ${r.maxDriftBeforeBreach.toFixed(3)}m`,
  );
  check(
    'breach forces the door open and she walks through afterwards',
    r.forceOpens === 1 && r.events.some((e) => e.phase === 'breach') && r.finalZ > 0.2,
    `forceOpens=${r.forceOpens}, finalZ=${r.finalZ.toFixed(2)}`,
  );
}

{
  const r = await runAiDoorScenario(2);
  const bangs = r.events.filter((e) => e.phase === 'bang').length;
  check(
    'player unlocking mid-pounding cancels assault with no breach',
    r.forceOpens === 0 && r.events.some((e) => e.phase === 'end') && bangs <= 3,
    `bangs=${bangs}, forceOpens=${r.forceOpens}`,
  );
  check('after mid-pounding unlock she falls back to opening door normally', r.normalOpens >= 1, `normalOpens=${r.normalOpens}`);
}

// ---------------------------------------------------------------------------
console.log('\n=== 4. DOOR AUDIO HOOKS (OPEN / CLOSE / HEAVY BANG) ===');
{
  interface FakeSound {
    buffer: object | null;
    isPlaying: boolean;
    loop: boolean;
    rate: number;
    volume: number;
    plays: number;
    delays: number[];
    setLoop(v: boolean): void;
    getLoop(): boolean;
    setPlaybackRate(v: number): void;
    setVolume(v: number): void;
    play(delay?: number): void;
    stop(): void;
  }
  const hosts: { host: Object3D; file: string; snd: FakeSound }[] = [];
  let attachCalls = 0;
  const fakeAudio = {
    attachOptional: (host: Object3D, file: string) => {
      attachCalls++;
      const snd: FakeSound = {
        buffer: {},
        isPlaying: false,
        loop: false,
        rate: 1,
        volume: 1,
        plays: 0,
        delays: [],
        setLoop(v: boolean) { this.loop = v; },
        getLoop() { return this.loop; },
        setPlaybackRate(v: number) { this.rate = v; },
        setVolume(v: number) { this.volume = v; },
        play(delay = 0) { this.plays++; this.delays.push(delay); this.isPlaying = true; },
        stop() { this.isPlaying = false; },
      };
      hosts.push({ host, file, snd });
      return Promise.resolve(snd);
    },
  } as unknown as GameAudio;

  const scene = new Scene();
  const emptyFiles: DoorLockAudioFiles = {
    lock: [], unlock: [], open: [], close: [],
    creepyStart: [], creepyVoice: [], creepyLoop: [],
    heavyBang: [], breach: [],
  };
  const silentHandle = installDoorLockAudio(scene, fakeAudio, new Vector3(), emptyFiles);
  globalBus.emit('door:state', { id: 'door.x', state: 'locked', pos: new Vector3(1, 1, 1) });
  globalBus.emit('daayan:door-pounding', {
    phase: 'bang', doorId: 'door.x', pos: new Vector3(1, 1, 1), doorPos: new Vector3(2, 1, 3), hit: 1, totalHits: 5, intensity: 1,
  });
  check('empty audio config attaches zero audio and plays nothing', attachCalls === 0 && scene.children.length === 0);
  silentHandle.dispose();

  // Verify shipped default heavyBang files exist on disk and wire up cleanly.
  const audioDir = path.resolve(process.cwd(), 'public/assets/audio');
  check(
    'default heavyBang ships 5 real audio files on disk',
    DOOR_LOCK_AUDIO_FILES.heavyBang.length === 5 &&
      DOOR_LOCK_AUDIO_FILES.heavyBang.every((f) => {
        const p = path.join(audioDir, f);
        return fs.existsSync(p) && fs.statSync(p).size > 1000;
      }),
    DOOR_LOCK_AUDIO_FILES.heavyBang.join(', '),
  );
  const shipped = installDoorLockAudio(scene, fakeAudio, new Vector3());
  await Promise.resolve();
  await Promise.resolve();
  globalBus.emit('daayan:door-pounding', {
    phase: 'bang', doorId: 'door.x', pos: new Vector3(1, 1, 1), doorPos: new Vector3(4, 1, -2), hit: 1, totalHits: 5, intensity: 0.85,
  });
  globalBus.emit('daayan:door-pounding', {
    phase: 'bang', doorId: 'door.x', pos: new Vector3(1, 1, 1), doorPos: new Vector3(4, 1, -2), hit: 5, totalHits: 5, intensity: 1,
  });
  const shipped1 = hosts.filter((h) => h.file === DOOR_LOCK_AUDIO_FILES.heavyBang[0]);
  const shipped5 = hosts.filter((h) => h.file === DOOR_LOCK_AUDIO_FILES.heavyBang[4]);
  check(
    'default heavyBang plays hit #1 and hit #5 sequentially at door position',
    shipped1.some((h) => h.snd.plays === 1 && h.host.position.x === 4 && h.host.position.z === -2) &&
      shipped5.some((h) => h.snd.plays === 1 && h.host.position.x === 4 && h.host.position.z === -2),
  );
  // Player picks #08 (open) and #16 (close) from sounds/door-open-close-options/: both files ship on
  // disk, open plays at the doorway with no delay, a pushed ajar open is softer, and close is delayed
  // so its thud (0.20 s into the clip) lands when the easeOutCubic leaf visually meets the frame.
  check(
    'default open and close ship real audio files on disk',
    DOOR_LOCK_AUDIO_FILES.open.length === 1 && DOOR_LOCK_AUDIO_FILES.close.length === 1 &&
      [...DOOR_LOCK_AUDIO_FILES.open, ...DOOR_LOCK_AUDIO_FILES.close].every((f) => {
        const p = path.join(audioDir, f);
        return fs.existsSync(p) && fs.statSync(p).size > 1000;
      }),
    `${DOOR_LOCK_AUDIO_FILES.open.join(', ')} / ${DOOR_LOCK_AUDIO_FILES.close.join(', ')}`,
  );
  globalBus.emit('door:state', { id: 'door.x', state: 'open', pos: new Vector3(3, 1, -5), swingTime: 1.15 });
  globalBus.emit('door:state', { id: 'door.x', state: 'open', pos: new Vector3(3, 1, -5), swingTime: 0.45, pushed: true });
  globalBus.emit('door:state', { id: 'door.x', state: 'closed', pos: new Vector3(3, 1, -5), swingTime: 1.15 });
  globalBus.emit('door:state', { id: 'door.x', state: 'closed', pos: new Vector3(3, 1, -5), swingTime: 1.0 });
  const openHosts = hosts.filter((h) => h.file === DOOR_LOCK_AUDIO_FILES.open[0]);
  const closeHosts = hosts.filter((h) => h.file === DOOR_LOCK_AUDIO_FILES.close[0]);
  check(
    'open plays at the doorway with no delay; pushed ajar open is softer',
    openHosts.length === 3 &&
      openHosts[0]!.snd.plays === 1 && openHosts[0]!.snd.delays[0] === 0 &&
      openHosts[0]!.host.position.x === 3 && openHosts[0]!.host.position.z === -5 &&
      Math.abs(openHosts[0]!.snd.volume - 0.85) < 1e-6 &&
      openHosts[1]!.snd.plays === 1 && openHosts[1]!.snd.delays[0] === 0 &&
      Math.abs(openHosts[1]!.snd.volume - 0.85 * 0.82) < 1e-6,
    `open plays=${openHosts.map((h) => h.snd.plays)} delays=${openHosts.map((h) => h.snd.delays)} vols=${openHosts.map((h) => h.snd.volume.toFixed(3))}`,
  );
  const closeDelay15 = 0.63 * 1.15 - 0.2;
  const closeDelay10 = 0.63 * 1.0 - 0.2;
  check(
    'close plays at the doorway, delayed so its thud lands on the frame for each swing time',
    closeHosts.length === 3 &&
      closeHosts[0]!.snd.plays === 1 && Math.abs(closeHosts[0]!.snd.delays[0]! - closeDelay15) < 0.002 &&
      closeHosts[0]!.host.position.x === 3 && closeHosts[0]!.host.position.z === -5 &&
      closeHosts[1]!.snd.plays === 1 && Math.abs(closeHosts[1]!.snd.delays[0]! - closeDelay10) < 0.002,
    `delays=${closeHosts.map((h) => (h.snd.delays[0] ?? -1).toFixed(3))} expected ${closeDelay15.toFixed(3)} / ${closeDelay10.toFixed(3)}`,
  );
  shipped.dispose();
  hosts.length = 0;

  const customFiles: DoorLockAudioFiles = {
    lock: [], unlock: [], open: [], close: [],
    creepyStart: [], creepyVoice: [], creepyLoop: [],
    heavyBang: ['perfect-heavy-bang.mp3'],
    breach: ['door-breaks-open.mp3'],
  };
  const wired = installDoorLockAudio(scene, fakeAudio, new Vector3(), customFiles);
  // attachOptional is async even for cached buffers; let its promise land on slots first.
  await Promise.resolve();
  await Promise.resolve();
  globalBus.emit('daayan:door-pounding', {
    phase: 'bang', doorId: 'door.x', pos: new Vector3(1, 1, 1), doorPos: new Vector3(7, 2, -4), hit: 1, totalHits: 5, intensity: 1,
  });
  const bangHosts = hosts.filter((h) => h.file === 'perfect-heavy-bang.mp3');
  check(
    'configured heavyBang plays at door position when provided',
    bangHosts.length === 3 && bangHosts.some((h) => h.snd.plays === 1 && h.host.position.x === 7 && h.host.position.z === -4),
  );
  globalBus.emit('daayan:door-pounding', {
    phase: 'breach', doorId: 'door.x', pos: new Vector3(7, 2, -4), doorPos: new Vector3(7, 2, -4), hit: 5, totalHits: 5, intensity: 1,
  });
  check(
    'configured breach sound plays on breach only',
    hosts.some((h) => h.file === 'door-breaks-open.mp3' && h.snd.plays === 1),
  );
  wired.dispose();
  check('audio hook dispose removes its hosts and unsubscribes cleanly', scene.children.length === 0);
}

sharedMat.dispose();
console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
