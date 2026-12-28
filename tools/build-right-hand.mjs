/**
 * Build right-hand-hold.glb — the player's photogrammetry right fist, rigidly rotated for note/book holding.
 *
 * Run: node tools/build-right-hand.mjs
 *
 * Why pure rigid rotation (no mesh cutting, stretching or bmesh surgery):
 * - Source is public/assets/models/fist-left.glb — the exact scan the player's left lantern hand uses,
 *   so skin detail and knuckle curl match the player's body.
 * - Placed in HeldLantern's pivot frame (GRIP_OFFSET, FIST_ROTATION, FIST_SCALE) and mirrored across X
 *   into an anatomical right fist, its forearm points ~43 deg TOWARD +Z (toward a lantern at the eye).
 *   Rigidly rotating the whole fist about X by RX_EXTRA_DEG turns that forearm axis down (-Y) so the
 *   scan's natural wrist cut faces DOWN at the floor off the bottom of the screen — never at the camera.
 * - Origin (0,0,0) stays the rotated grip-tunnel centre (rotation is about the origin).
 *
 * Geometry is simplified & compressed with meshoptimizer (weld + simplify + meshopt), the same pipeline
 * tools/optimize-models.mjs uses, which produces clean manifold LODs with no tears.
 */

import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Group, Matrix3, Matrix4 } from 'three';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, meshopt } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder as MMDec } from 'meshoptimizer';
import { readFileSync } from 'node:fs';

const SRC = 'public/assets/models/fist-left.glb';
const DST = 'public/assets/models/right-hand-hold.glb';

const GRIP_OFFSET = { x: 205, y: -65, z: -24 };
const FIST_SCALE = 0.00092;
const FIST_ROT_DEG = { x: 5, y: 72, z: -12 };
const RX_EXTRA_DEG = 52;

await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready, MeshoptDecoder.ready, MMDec.ready]);

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const buf = readFileSync(SRC);
const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));

const pivot = new Group();
pivot.scale.setScalar(FIST_SCALE);
pivot.rotation.set(
  (FIST_ROT_DEG.x * Math.PI) / 180,
  (FIST_ROT_DEG.y * Math.PI) / 180,
  (FIST_ROT_DEG.z * Math.PI) / 180,
);
const rootShift = new Group();
rootShift.position.set(GRIP_OFFSET.x, GRIP_OFFSET.y, GRIP_OFFSET.z);
pivot.add(rootShift);
rootShift.add(gltf.scene);

const M_EXTRA = new Matrix4().makeRotationX((RX_EXTRA_DEG * Math.PI) / 180);
const M_MIRROR = new Matrix4().makeScale(-1, 1, 1);

pivot.updateMatrixWorld(true);

const positions = [];
const normals = [];
const indices = [];

gltf.scene.traverse((o) => {
  if (!o.isMesh) return;
  const M = new Matrix4().multiplyMatrices(M_EXTRA, M_MIRROR).multiply(o.matrixWorld);
  const NM = new Matrix3().getNormalMatrix(M);
  const pos = o.geometry.attributes.position;
  const nor = o.geometry.attributes.normal;
  const idx = o.geometry.index;
  const base = positions.length / 3;

  for (let i = 0; i < pos.count; i++) {
    const p = { x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) };
    const v = vec3ApplyM(p, M);
    positions.push(v.x, v.y, v.z);
    if (nor) {
      const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
      const n = applyNormal(nx, ny, nz, NM);
      normals.push(n.x, n.y, n.z);
    } else {
      normals.push(0, 1, 0);
    }
  }
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  for (let t = 0; t < triCount; t++) {
    const a = idx ? idx.getX(t * 3) : t * 3;
    const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    indices.push(base + a, base + c, base + b); // mirrored winding
  }
});

function vec3ApplyM(p, m) {
  const e = m.elements;
  const x = e[0] * p.x + e[4] * p.y + e[8] * p.z + e[12];
  const y = e[1] * p.x + e[5] * p.y + e[9] * p.z + e[13];
  const z = e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14];
  return { x, y, z };
}
function applyNormal(nx, ny, nz, m) {
  const e = m.elements;
  let x = e[0] * nx + e[3] * ny + e[6] * nz;
  let y = e[1] * nx + e[4] * ny + e[7] * nz;
  let z = e[2] * nx + e[5] * ny + e[8] * nz;
  const l = Math.hypot(x, y, z) || 1;
  return { x: x / l, y: y / l, z: z / l };
}

const pts = [];
for (let i = 0; i < positions.length; i += 3) pts.push([positions[i], positions[i + 1], positions[i + 2]]);
const ys = pts.map((p) => p[1]);
const minY = Math.min(...ys), maxY = Math.max(...ys);
// Slice profile near bottom to locate wrist cut normal & position
for (let y0 = maxY; y0 >= Math.max(minY, -0.16); y0 -= 0.03) {
  const sub = pts.filter((p) => p[1] >= y0 - 0.015 && p[1] < y0 + 0.015);
  if (!sub.length) continue;
  const cx = sub.reduce((s, p) => s + p[0], 0) / sub.length;
  const cz = sub.reduce((s, p) => s + p[2], 0) / sub.length;
  console.log(`slice y=${y0.toFixed(3)} n=${sub.length} cx=${cx.toFixed(4)} cz=${cz.toFixed(4)}`);
}
console.log('Rotated fist Y range:', minY.toFixed(4), '..', maxY.toFixed(4), 'verts:', pts.length);

const doc = new Document();
const buffer = doc.createBuffer();
const posAcc = doc.createAccessor('pos').setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buffer);
const norAcc = doc.createAccessor('nor').setType('VEC3').setArray(new Float32Array(normals)).setBuffer(buffer);
const idxAcc = doc.createAccessor('idx').setType('SCALAR').setArray(new Uint32Array(indices)).setBuffer(buffer);
const mat = doc.createMaterial('RightHandSkin').setBaseColorFactor([0.4, 0.23, 0.16, 1]).setRoughnessFactor(0.8).setMetallicFactor(0);
const prim = doc.createPrimitive().setAttribute('POSITION', posAcc).setAttribute('NORMAL', norAcc).setIndices(idxAcc).setMaterial(mat);
const mesh = doc.createMesh('RightHand').addPrimitive(prim);
const node = doc.createNode('RightHand').setMesh(mesh);
doc.createScene('Scene').addChild(node);

await doc.transform(
  dedup(),
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio: 0.3, error: 0.0005 }),
  prune(),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MMDec, 'meshopt.encoder': MeshoptEncoder });
await io.write(DST, doc);

import('node:fs').then(({ statSync }) => console.log('Wrote', DST, statSync(DST).size, 'bytes'));
