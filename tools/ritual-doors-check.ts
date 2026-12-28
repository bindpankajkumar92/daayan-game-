import './dom-shim.js';
(globalThis as unknown as { self: unknown }).self = globalThis;

import { readFileSync } from 'node:fs';
import { Box3, Group, Object3D, Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { armRitualDoors } from '@/world/RitualDoors';
import { fitToBox, fitToHeight } from '@/world/ModelLoader';
import { MODEL_PLACEMENTS } from '@/world/ModelProps';
import { BASEMENT, RITUAL_DOOR, RITUAL_KEYPAD } from '@/world/HouseRooms';
import { BASE_Y } from '@/world/HouseLayout';
import type { Interactable } from '@/game/Interaction';

// --- 1. Original unit check: screen toggles open and shut without a clip ---
{
  const root = new Object3D();
  const leafA = new Object3D();
  leafA.name = 'Object001';
  const leafB = new Object3D();
  leafB.name = 'Object002';
  root.add(leafA, leafB);

  const aabbs: Array<{ minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }> = [];
  let item: Interactable | null = null;
  let opened = 0;

  const handle = armRitualDoors(root, [], {
    aabbs: aabbs as never,
    interact: { add: (i: Interactable) => (item = i) } as never,
    toast: () => {},
    onError: () => {},
    onOpen: () => opened++,
  });

  if (!item) throw new Error('ritual screen never registered an interaction');
  if (item.label() !== 'Slide the screen aside') {
    throw new Error(`closed screen prompt is ${JSON.stringify(item.label())}`);
  }
  item.onUse();
  if (item.label() !== 'Slide the screen shut') {
    throw new Error(`open screen cannot be closed; prompt is ${JSON.stringify(item.label())}`);
  }
  if (aabbs[0]?.minY !== -60) throw new Error('opening did not drop the doorway blocker');
  item.onUse();
  if (item.label() !== 'Slide the screen aside') {
    throw new Error(`closed screen prompt did not return; got ${JSON.stringify(item.label())}`);
  }
  if (aabbs[0]?.minY !== RITUAL_DOOR.bottom) throw new Error('closing did not restore the doorway blocker');
  if (!leafA.visible || !leafB.visible) throw new Error('closing did not show the leaves');
  if (opened !== 1) throw new Error(`onOpen fired ${opened} times, expected once`);
  if (handle.tick !== null) throw new Error('clip-less screen unexpectedly returned a mixer tick');

  console.log('PASS ritual screen toggles open and shut');
}

// --- 2. Real doors-sliding.glb clip vs real keypad-wall.glb: digital lock never gets hidden ---
let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures++;
}

function cleanGlb(path: string): ArrayBuffer {
  const b = readFileSync(path);
  const jlen = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + jlen).toString('utf8')) as Record<string, unknown>;
  delete j.materials;
  delete j.textures;
  delete j.images;
  delete j.samplers;
  for (const m of (j.meshes as { primitives: Record<string, unknown>[] }[]) ?? []) {
    for (const p of m.primitives) delete p.material;
  }
  let js = Buffer.from(JSON.stringify(j), 'utf8');
  const pad = (4 - (js.length % 4)) % 4;
  if (pad) js = Buffer.concat([js, Buffer.alloc(pad, 0x20)]);
  const rest = b.subarray(20 + jlen);
  const out = Buffer.alloc(20 + js.length + rest.length);
  b.copy(out, 0, 0, 12);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(js.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  js.copy(out, 20);
  rest.copy(out, 20 + js.length);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

async function loadGlb(path: string) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return new Promise<Awaited<ReturnType<typeof loader.parseAsync>>>((res, rej) => {
    loader.parse(cleanGlb(path), '', res, rej);
  });
}

const tag = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
function pruneForRow(root: Object3D, drop: string[] | undefined): void {
  const keys = (drop ?? []).map(tag);
  const doomed: Object3D[] = [];
  root.traverse((o) => {
    if (keys.some((k) => tag(o.name).startsWith(k))) doomed.push(o);
  });
  for (const o of doomed) o.removeFromParent();
}

await MeshoptDecoder.ready;

const screenRow = MODEL_PLACEMENTS.find((p) => (p.id ?? p.name) === 'doors-ritual');
const padRow = MODEL_PLACEMENTS.find((p) => (p.id ?? p.name) === 'keypad-wall');
if (!screenRow || !padRow || !screenRow.fit) throw new Error('ritual screen / keypad placement rows missing');

const screenGltf = await loadGlb(`public/assets/models/${screenRow.name}`);
const padGltf = await loadGlb(`public/assets/models/${padRow.name}`);
const oldPadGltf = await loadGlb(`public/assets/models/${padRow.name}`);

// Replicate ModelProps placement order: prune before fit, fitToBox for exact-fit screen, fitToHeight for keypad.
const screenRoot = screenGltf.scene;
pruneForRow(screenRoot, screenRow.drop);
const floorY = screenRow.y ?? 0;
fitToBox(
  screenRoot,
  screenRow.fit.width,
  screenRow.fit.height,
  screenRow.x,
  floorY,
  screenRow.z,
  screenRow.fit.depth,
  screenRow.yaw,
);

function fitKeypad(gltfScene: Object3D, x: number, y: number, z: number): Object3D {
  const root = gltfScene;
  if (padRow.yaw !== undefined) root.rotation.y = padRow.yaw;
  fitToHeight(root, padRow.height, x, y, z);
  return root;
}

const newKeypad = fitKeypad(padGltf.scene, padRow.x, padRow.y ?? 0, padRow.z);
const OLD_POS = { x: -21.805, y: BASE_Y + 1.2, z: 3.52 };
const oldKeypad = fitKeypad(oldPadGltf.scene, OLD_POS.x, OLD_POS.y, OLD_POS.z);

const world = new Group();
world.add(screenRoot, newKeypad, oldKeypad);
world.updateMatrixWorld(true);

let screenItem: Interactable | null = null;
const handle = armRitualDoors(screenRoot, screenGltf.animations, {
  aabbs: [],
  interact: { add: (i: Interactable) => { screenItem = i; } } as never,
  toast: () => {},
  onError: (e) => { throw e instanceof Error ? e : new Error(String(e)); },
  canOpen: () => true,
  onOpen: () => {},
});
if (!handle.tick) throw new Error('real doors-sliding clip did not produce a mixer tick');

const screenChildren = [...screenRoot.children];
const rc = new Raycaster();
const dir = new Vector3();
const eye = new Vector3();

/** True if any screen mesh blocks a ray from at least one tested player eye viewpoint to the keypad. */
function keypadOccluded(pad: Object3D): { occluded: boolean; minPadToPadGap: number } {
  const box = new Box3().setFromObject(pad);
  const faceX = box.max.x - 0.002; // front (east-facing keys) surface
  const cy = (box.min.y + box.max.y) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  const targets: Vector3[] = [];
  for (const [dy, dz] of [[0, 0], [0.06, 0], [-0.06, 0], [0, 0.045], [0, -0.045]] as const) {
    targets.push(new Vector3(faceX, cy + dy, cz + dz));
  }
  const eyes: Vector3[] = [
    new Vector3(faceX + 0.9, cy, cz), // standing straight in front of the keypad
    new Vector3(faceX + 1.25, cy + 0.3, cz - 0.5), // approaching from south (doorway side)
    new Vector3(faceX + 1.25, cy + 0.2, cz + 0.5), // approaching from north
  ];
  for (const e of eyes) {
    for (const t of targets) {
      eye.copy(e);
      dir.subVectors(t, eye);
      const dist = dir.length();
      if (!Number.isFinite(dist) || dist <= 0.05) throw new Error(`invalid test ray eye=${eye.toArray()} target=${t.toArray()}`);
      dir.normalize();
      rc.set(eye, dir);
      rc.near = 0.02;
      rc.far = dist - 0.01;
      if (rc.intersectObjects(screenChildren, true).length > 0) {
        return { occluded: true, minPadToPadGap: 0 };
      }
    }
  }
  return { occluded: false, minPadToPadGap: 0 };
}

function overlapsExpandedPad(pad: Object3D): boolean {
  const padBox = new Box3().setFromObject(pad);
  // Require physical separation, not mere non-touch: expand by 4 cm in x/z so a leaf cannot sit
  // flush against the face and hide the lock in shadow.
  padBox.expandByVector(new Vector3(0.04, 0, 0.04));
  for (const leafName of ['Object001', 'Object002']) {
    const leaf = screenRoot.getObjectByName(leafName);
    if (!leaf) continue;
    const lb = new Box3().setFromObject(leaf);
    if (lb.intersectsBox(padBox)) return true;
  }
  return false;
}

// Single source of truth and wall-clearance sanity.
check(
  'keypad placement row uses shared RITUAL_KEYPAD constant',
  padRow.x === RITUAL_KEYPAD.x && padRow.y === RITUAL_KEYPAD.y && padRow.z === RITUAL_KEYPAD.z,
);
const jambNorthZ = RITUAL_DOOR.z + RITUAL_DOOR.half;
const padSpanZ0 = RITUAL_KEYPAD.z - 0.07;
const padSpanZ1 = RITUAL_KEYPAD.z + 0.07;
check(
  'new keypad sits on solid wall north of jamb and inside basement corner',
  padSpanZ0 > jambNorthZ + 0.4 && padSpanZ1 < BASEMENT.z1 - 0.5,
  `keypad z ${padSpanZ0.toFixed(2)}..${padSpanZ1.toFixed(2)}m, opening ends ${jambNorthZ}m, wall ends ${BASEMENT.z1}m`,
);

let closedOcc = 0;
let slideOcc = 0;
let openOcc = 0;
let closeOcc = 0;
let overlapSamples = 0;
let sampleCount = 0;

const sample = (phase: 'closed' | 'slide' | 'open' | 'close'): void => {
  world.updateMatrixWorld(true);
  sampleCount++;
  if (overlapsExpandedPad(newKeypad)) overlapSamples++;
  const r = keypadOccluded(newKeypad);
  if (r.occluded) {
    if (phase === 'closed') closedOcc++;
    else if (phase === 'slide') slideOcc++;
    else if (phase === 'open') openOcc++;
    else closeOcc++;
  }
};

sample('closed');
handle.open();
for (let i = 0; i < 40; i++) {
  handle.tick!(0.05);
  sample(i < 34 ? 'slide' : 'open');
}

// At full open: old z 3.52 must be reproduced as hidden; new z 4.10 must have >12 cm edge clearance.
world.updateMatrixWorld(true);
const rightLeaf = screenRoot.getObjectByName('Object002')!;
const rightOpenBox = new Box3().setFromObject(rightLeaf);
const newPadOpenBox = new Box3().setFromObject(newKeypad);
const edgeClearance = newPadOpenBox.min.z - rightOpenBox.max.z;
const oldRayOccludedAtOpen = keypadOccluded(oldKeypad).occluded;
const oldHiddenAtOpen = oldRayOccludedAtOpen;

const screenCtl = screenItem as unknown as Interactable | null;
if (!screenCtl) throw new Error('screen interaction missing');
screenCtl.onUse(); // slide shut
for (let i = 0; i < 40; i++) {
  handle.tick!(0.05);
  sample('close');
}

// Prompt anchor derivation matches fitted keypad front face and height.
const anchor = new Vector3(RITUAL_KEYPAD.x + 0.035, RITUAL_KEYPAD.y + 0.1, RITUAL_KEYPAD.z);
const anchorBox = new Box3().setFromObject(newKeypad);
const anchorOnFace =
  Math.abs(anchor.x - anchorBox.max.x) < 0.02 &&
  anchor.y > anchorBox.min.y && anchor.y < anchorBox.max.y &&
  anchor.z > anchorBox.min.z && anchor.z < anchorBox.max.z;

console.log(`  sampled ${sampleCount} animation states (closed, slide open, open hold, slide shut)`);
console.log(`  open right-leaf maxZ ${rightOpenBox.max.z.toFixed(3)}m, keypad minZ ${newPadOpenBox.min.z.toFixed(3)}m, edge clearance ${edgeClearance.toFixed(3)}m`);

check('old z 3.52 position is confirmed hidden by ray occlusion when screen opens (bug reproduced)', oldHiddenAtOpen && oldRayOccludedAtOpen);
check(
  'new digital lock is NEVER occluded by sliding doors at any phase or viewpoint',
  closedOcc + slideOcc + openOcc + closeOcc === 0,
  `occluded states closed=${closedOcc}, slide=${slideOcc}, open=${openOcc}, close=${closeOcc} out of ${sampleCount}`,
);
check('new digital lock never overlaps sliding leaves during motion', overlapSamples === 0);
check('open right leaf clears new keypad by at least 12 cm', edgeClearance >= 0.12, `${edgeClearance.toFixed(3)}m`);
check(
  'prompt anchor follows the moved keypad front face',
  anchorOnFace,
  JSON.stringify({
    anchor: [anchor.x, anchor.y, anchor.z],
    min: [anchorBox.min.x, anchorBox.min.y, anchorBox.min.z],
    max: [anchorBox.max.x, anchorBox.max.y, anchorBox.max.z],
    parts: [
      Math.abs(anchor.x - anchorBox.max.x) < 0.02,
      anchor.y > anchorBox.min.y,
      anchor.y < anchorBox.max.y,
      anchor.z > anchorBox.min.z,
      anchor.z < anchorBox.max.z,
    ],
  }),
);

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
