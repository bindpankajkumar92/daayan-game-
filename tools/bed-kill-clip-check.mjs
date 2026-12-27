/** Structural and evaluated-pose checks for the dedicated under-bed sword clip. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AnimationMixer, Group, MathUtils, Matrix4, Object3D, Quaternion, Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = here.endsWith(join('tools', '.tmp')) ? join(here, '..', '..') : join(here, '..');
const models = join(projectRoot, 'public', 'assets', 'models');
let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures++;
}
function jsonChunk(buf) {
  const len = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
}
function buildRig(json) {
  const nodes = json.nodes.map((n, i) => {
    const o = new Object3D();
    o.name = n.name ?? `node_${i}`;
    if (n.matrix) new Matrix4().fromArray(n.matrix).decompose(o.position, o.quaternion, o.scale);
    else {
      if (n.translation) o.position.fromArray(n.translation);
      if (n.rotation) o.quaternion.fromArray(n.rotation);
      if (n.scale) o.scale.fromArray(n.scale);
    }
    return o;
  });
  const root = new Object3D();
  for (const scene of json.scenes ?? []) for (const i of scene.nodes ?? []) root.add(nodes[i]);
  for (const [i, n] of json.nodes.entries()) for (const c of n.children ?? []) nodes[i].add(nodes[c]);
  root.updateMatrixWorld(true);
  return root;
}

const modelBuffer = readFileSync(join(models, 'daayan.glb'));
const clipBuffer = readFileSync(join(models, 'daayan-bed-kill.glb'));
const modelJson = jsonChunk(modelBuffer);
const clipJson = jsonChunk(clipBuffer);
const modelNames = new Set(modelJson.nodes.map((n) => n.name));
check('bed clip has exactly one animation', (clipJson.animations ?? []).length === 1);
check('bed clip contains no mesh', (clipJson.meshes ?? []).length === 0);
check('bed clip contains no skin', (clipJson.skins ?? []).length === 0);
const nodeName = new Map(clipJson.nodes.map((n, i) => [i, n.name]));
const missing = (clipJson.animations?.[0]?.channels ?? [])
  .map((c) => nodeName.get(c.target.node)).filter((n) => !modelNames.has(n));
check('every bed animation target exists on the lady rig', missing.length === 0, missing.slice(0, 4).join(', '));

const gltf = await new GLTFLoader().parseAsync(clipBuffer.buffer.slice(
  clipBuffer.byteOffset, clipBuffer.byteOffset + clipBuffer.byteLength,
), '');
const clip = gltf.animations[0];
check('bed clip is two seconds long', Math.abs(clip.duration - 2) < 1e-5, `${clip.duration}`);
const track = (name) => clip.tracks.find((t) => t.name === name);
const moving = (name) => {
  const t = track(name);
  if (!t || t.times.length < 4) return false;
  const stride = t.getValueSize();
  for (let i = stride; i < t.values.length; i++) {
    if (Math.abs(t.values[i] - t.values[i % stride]) > 1e-5) return true;
  }
  return false;
};
for (const name of [
  'CC_Base_Spine01_034.quaternion',
  'CC_Base_Spine02_035.quaternion',
  'CC_Base_Head_038.quaternion',
  'CC_Base_R_Upperarm_078.quaternion',
  'CC_Base_R_Forearm_079.quaternion',
  'CC_Base_R_Hand_083.quaternion',
  'CC_Base_L_Thigh_04.quaternion',
  'CC_Base_R_Thigh_018.quaternion',
]) check(`${name} is animated`, moving(name));
check('pelvis changes position for the climb', moving('CC_Base_Hip_02.position'));
check('standing left-arm grab is absent', !moving('CC_Base_L_Upperarm_050.quaternion') &&
  !moving('CC_Base_L_Forearm_051.quaternion'));

const root = buildRig(modelJson);
const hand = root.getObjectByName('CC_Base_R_Hand_083');
// The same measured sword transform used by DaayanSword and the author script.
const mesh = new Group();
mesh.position.set(0, -0.25, 0);
mesh.rotation.y = MathUtils.degToRad(-90);
const blade = new Group();
blade.rotation.z = Math.PI / 2;
blade.add(mesh);
const holder = new Group();
holder.position.set(3.385, -0.012, -5.208);
holder.rotation.set(MathUtils.degToRad(-76.73), MathUtils.degToRad(-2.12), MathUtils.degToRad(77.03));
holder.scale.setScalar(42);
holder.add(blade);
hand.add(holder);
const tip = new Object3D();
tip.position.set(0, 1.954, 0);
mesh.add(tip);
const mixer = new AnimationMixer(root);
mixer.clipAction(clip).play();
const head = root.getObjectByName('CC_Base_Head_038');
const pos = (name) => root.getObjectByName(name).getWorldPosition(new Vector3());
function sample(time) {
  mixer.setTime(time);
  root.updateMatrixWorld(true);
}
function invertedness() {
  return new Vector3(0, 1, 0).applyQuaternion(head.getWorldQuaternion(new Quaternion())).y;
}

const HIP = 'CC_Base_Hip_02';
const HEAD = 'CC_Base_Head_038';
const FEET = ['CC_Base_L_Foot_06', 'CC_Base_R_Foot_021'];
sample(0);
const hipStart = pos(HIP);
const headStart = pos(HEAD);
const feetStart = FEET.map(pos);
sample(0.3);
FEET.forEach((name, i) => check(`${name} rises during the climb`, pos(name).y > feetStart[i].y + 0.4,
  `${(pos(name).y - feetStart[i].y).toFixed(3)} rig units up`));
sample(0.42);
const hipOnBed = pos(HIP);
const climbTravel = Math.hypot(hipOnBed.x - hipStart.x, hipOnBed.z - hipStart.z);
check('pelvis moves forward onto the mattress', climbTravel > 0.6, `${climbTravel.toFixed(3)} rig units`);
check('pelvis settles at mattress level', hipOnBed.y > 1.65 && hipOnBed.y < 1.9,
  `${hipOnBed.y.toFixed(3)} rig units`);
const feetOnBed = FEET.map(pos);
FEET.forEach((name, i) => check(`${name} lands above the mattress`, feetOnBed[i].y > 1.7,
  `${feetOnBed[i].y.toFixed(3)} rig units`));
sample(0.45);
check('face is still upright immediately before the jump scare', invertedness() > 0.8,
  `up Y ${invertedness().toFixed(3)}`);
sample(0.52);
check('face snaps upside down within 0.07 clip seconds', invertedness() < -0.9,
  `up Y ${invertedness().toFixed(3)}`);
sample(0.7);
const headPeek = pos(HEAD);
check('inverted head hangs below the pelvis', headPeek.y < hipOnBed.y - 0.35,
  `${(hipOnBed.y - headPeek.y).toFixed(3)} rig units below`);
check('inverted head hangs below mattress height', headPeek.y < 1.45,
  `${headPeek.y.toFixed(3)} rig units`);
check('head snaps toward the player over the bedside', headPeek.z - headStart.z > 0.7,
  `${(headPeek.z - headStart.z).toFixed(3)} rig units forward`);
check('peek is genuinely inverted', invertedness() < -0.9, `up Y ${invertedness().toFixed(3)}`);
sample(1.05);
check('creepy eye-contact pose holds before the strike', pos(HEAD).distanceTo(headPeek) < 0.01,
  `${pos(HEAD).distanceTo(headPeek).toFixed(4)} rig units drift`);
sample(1.25);
FEET.forEach((name, i) => check(`${name} stays on the mattress through impact`,
  pos(name).distanceTo(feetOnBed[i]) < 0.01, `${pos(name).distanceTo(feetOnBed[i]).toFixed(4)}`));
check('face remains inverted for the sword strike', invertedness() < -0.9,
  `up Y ${invertedness().toFixed(3)}`);
const impact = tip.getWorldPosition(new Vector3());
// Authoring coordinates: 27 cm eye height and a 1.05 m anchor, converted by the model's fit scale.
const expected = new Vector3(0, 0.489, 1.901);
check('sword tip reaches the under-bed camera at impact', impact.distanceTo(expected) < 0.03,
  `error ${impact.distanceTo(expected).toFixed(4)} rig units`);
check('impact has a real keyframe', track('CC_Base_R_Hand_083.quaternion').times.some((t) => Math.abs(t - 1.25) < 1e-5));

console.log(failures === 0 ? '\nINVERTED BEDSIDE CLIP OK' : `\n${failures} BEDSIDE CLIP CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
