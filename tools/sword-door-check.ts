/**
 * Sword-through-door regression check — real Daayan rig, real sword mesh, real walk animation.
 *
 * Report: while the lady is locked behind a door and pounding, her sword appears on the far side of
 * the leaf as if she is slicing through it.
 *
 * Measured cause: the walk clip swings her sword up to ~1.78 m in front of her feet, while her body
 * stops ~0.38 m from a closed door. SwordDoorGuard runs after the mixer and rotates only the forearm
 * by the smallest angle needed to keep the whole sword (convex local-box bound) and fist on her side.
 *
 * This test reproduces the penetration WITHOUT the guard, then proves that WITH the guard no sword
 * vertex ever reaches the door face on her side, from four approach directions and cramped/standoff
 * positions, and that the hand-to-holder grip transform never changes.
 */

import './dom-shim.js';
(globalThis as unknown as { self: unknown }).self = globalThis;
import { readFileSync } from 'node:fs';
import { AnimationMixer, Vector3, type Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { fitToHeight } from '../src/world/ModelLoader.js';
import { MODEL_PLACEMENTS } from '../src/world/ModelProps.js';
import { armDaayan } from '../src/world/DaayanSword.js';
import { SwordDoorGuard } from '../src/ai/SwordDoorGuard.js';
import type { AABB } from '../src/player/FPController.js';
import type { ModelLoader } from '../src/world/ModelLoader.js';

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

async function loadRigFile(path: string) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return new Promise<Awaited<ReturnType<typeof loader.parseAsync>>>((res, rej) => {
    loader.parse(cleanGlb(path), '', res, rej);
  });
}

await MeshoptDecoder.ready;
const daayanGltf = await loadRigFile('public/assets/models/daayan.glb');
const swordGltf = await loadRigFile('public/assets/models/low_poly_sword_handpainted.glb');
const row = MODEL_PLACEMENTS.find((p) => p.name === 'daayan.glb');
if (!row) throw new Error('daayan.glb placement missing');
const root = daayanGltf.scene;
root.rotation.y = 0;
fitToHeight(root, row.height, 0, 0, 0);

const clip = daayanGltf.animations[0];
if (!clip) throw new Error('daayan.glb has no walk clip');

let swordError: unknown = null;
armDaayan(
  { load: () => Promise.resolve({ root: swordGltf.scene, clips: [] }) } as unknown as ModelLoader,
  root,
  [clip],
  (err) => {
    swordError = err;
  },
);
await new Promise((r) => setTimeout(r, 0));
await new Promise((r) => setTimeout(r, 0));
if (swordError) throw swordError;

const holder = root.getObjectByName('daayan.sword');
const handBone = root.getObjectByName('CC_Base_R_Hand_083');
if (!holder || !handBone) throw new Error('sword holder or right hand bone missing');

// Exact production mixer lifecycle: constructed after closeHandOnGrip, action plays continuously.
const mixer = new AnimationMixer(root);
const action = mixer.clipAction(clip);
action.play();

const swordMeshes: Mesh[] = [];
holder.traverse((o) => {
  if ((o as Mesh).isMesh) swordMeshes.push(o as Mesh);
});
check('sword mesh vertices loaded for exact vertex sweep', swordMeshes.length > 0, `${swordMeshes.length} meshes`);

const holderLocalPos0 = holder.position.clone();
const holderLocalQuat0 = holder.quaternion.clone();
const tmpV = new Vector3();
const tmpP = new Vector3();

function minSwordOut(block: AABB, pcx: number, pcz: number, nx: number, nz: number): number {
  root.updateWorldMatrix(true, true);
  let min = Infinity;
  for (const mesh of swordMeshes) {
    const attr = mesh.geometry.getAttribute('position');
    if (!attr) continue;
    for (let i = 0; i < attr.count; i++) {
      tmpV.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld);
      const out = (tmpV.x - pcx) * nx + (tmpV.z - pcz) * nz;
      if (out < min) min = out;
    }
  }
  return min;
}

interface Scenario {
  label: string;
  block: AABB;
  nx: number;
  nz: number;
  pcx: number;
  pcz: number;
  halfThick: number;
}

const scenarios: Scenario[] = [
  {
    label: 'south side of east-west door (looking +z)',
    block: { minX: -0.8, maxX: 0.8, minY: 0, maxY: 2.2, minZ: -0.1, maxZ: 0.1 },
    nx: 0, nz: -1, pcx: 0, pcz: 0, halfThick: 0.1,
  },
  {
    label: 'north side of east-west door (looking -z)',
    block: { minX: -0.8, maxX: 0.8, minY: 0, maxY: 2.2, minZ: -0.1, maxZ: 0.1 },
    nx: 0, nz: 1, pcx: 0, pcz: 0, halfThick: 0.1,
  },
  {
    label: 'west side of north-south door (looking +x)',
    block: { minX: -0.1, maxX: 0.1, minY: 0, maxY: 2.2, minZ: -0.8, maxZ: 0.8 },
    nx: -1, nz: 0, pcx: 0, pcz: 0, halfThick: 0.1,
  },
  {
    label: 'east side of north-south door (looking -x)',
    block: { minX: -0.1, maxX: 0.1, minY: 0, maxY: 2.2, minZ: -0.8, maxZ: 0.8 },
    nx: 1, nz: 0, pcx: 0, pcz: 0, halfThick: 0.1,
  },
];

const guard = new SwordDoorGuard();
let totalPenetratingFramesWithoutGuard = 0;
let worstPenetrationWithoutGuard = 0;

for (const s of scenarios) {
  // Yaw points her local +z forward vector toward the door plane from her side.
  const yaw = Math.atan2(-s.nx, -s.nz);
  for (const standoffFromFace of [0.2, 0.35, 0.85]) {
    // Lady stands outward from door centre along her side's outward unit normal `(nx, nz)`.
    const alongNormal = s.halfThick + standoffFromFace;
    const px = s.pcx + s.nx * alongNormal;
    const pz = s.pcz + s.nz * alongNormal;
    const ladyPos = new Vector3(px, 0, pz);

    let worstBeforeClearance = Infinity;
    let worstAfterClearance = Infinity;
    let worstHandClearance = Infinity;

    const samples = 140;
    for (let k = 0; k < samples; k++) {
      root.position.set(px, 0, pz);
      root.rotation.y = yaw;
      mixer.setTime((k / samples) * clip.duration);

      // Before guard: measure on her side of the blocker's outer face (negative = inside/beyond door).
      const outBefore = minSwordOut(s.block, s.pcx, s.pcz, s.nx, s.nz);
      const clearanceBefore = outBefore - s.halfThick;
      worstBeforeClearance = Math.min(worstBeforeClearance, clearanceBefore);
      if (clearanceBefore < 0) {
        totalPenetratingFramesWithoutGuard++;
        worstPenetrationWithoutGuard = Math.max(worstPenetrationWithoutGuard, -clearanceBefore);
      }

      guard.apply(root, s.block, ladyPos);
      const outAfter = minSwordOut(s.block, s.pcx, s.pcz, s.nx, s.nz);
      worstAfterClearance = Math.min(worstAfterClearance, outAfter - s.halfThick);

      handBone.getWorldPosition(tmpP);
      const handOut = (tmpP.x - s.pcx) * s.nx + (tmpP.z - s.pcz) * s.nz;
      worstHandClearance = Math.min(worstHandClearance, handOut - s.halfThick);
    }

    console.log(
      `  ${s.label} @ ${standoffFromFace.toFixed(2)}m: before min clearance ${worstBeforeClearance.toFixed(3)}m -> after ${worstAfterClearance.toFixed(3)}m (hand ${worstHandClearance.toFixed(3)}m)`,
    );
    check(
      `${s.label} @ ${standoffFromFace}m: NO sword vertex reaches or crosses door face`,
      worstAfterClearance >= 0.08,
      `min clearance ${worstAfterClearance.toFixed(3)}m`,
    );
    check(
      `${s.label} @ ${standoffFromFace}m: fist bone stays outside door leaf`,
      worstHandClearance >= 0.02,
      `hand clearance ${worstHandClearance.toFixed(3)}m`,
    );
  }
}

check(
  'test reproduces the reported glitch without guard (many unguarded penetrating frames)',
  totalPenetratingFramesWithoutGuard > 50 && worstPenetrationWithoutGuard > 0.4,
  `${totalPenetratingFramesWithoutGuard} penetrating frames, max depth ${worstPenetrationWithoutGuard.toFixed(3)}m`,
);
check(
  'finger-grip holder transform on hand bone is completely untouched by guard',
  holder.position.distanceTo(holderLocalPos0) < 1e-9 && holder.quaternion.angleTo(holderLocalQuat0) < 1e-6,
  `pos drift ${holder.position.distanceTo(holderLocalPos0).toExponential(2)}, quat angle ${holder.quaternion.angleTo(holderLocalQuat0).toExponential(2)}`,
);
check(
  'normal walk animation pose returns on next mixer tick after pounding stops',
  (() => {
    const forearm = root.getObjectByName('CC_Base_R_Forearm_079');
    if (!forearm) return false;
    // Find a frame where the guard actually had to intervene (not a cheap-exit safe frame).
    const block = { minX: -0.8, maxX: 0.8, minY: 0, maxY: 2, minZ: -1.0, maxZ: -0.8 };
    for (let k = 5; k < 120; k++) {
      const sampleTime = (k / 120) * clip.duration;
      root.position.set(0, 0, -1.6);
      root.rotation.y = 0;
      mixer.setTime(sampleTime);
      root.updateWorldMatrix(true, true);
      const baseQ = forearm.quaternion.clone();
      guard.apply(root, block, new Vector3(0, 0, -1.6));
      const guardedQ = forearm.quaternion.clone();
      if (guardedQ.angleTo(baseQ) > 1e-3) {
        // Real next frame: positive-dt mixer.update without the guard re-applies the clip pose
        // (within normal one-frame motion of baseQ, and well away from the guard's corrective pose).
        mixer.update(1 / 60);
        const toBase = forearm.quaternion.angleTo(baseQ);
        const awayFromGuard = forearm.quaternion.angleTo(guardedQ);
        return toBase < 0.05 && awayFromGuard > 0.5;
      }
    }
    return false;
  })(),
);

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
