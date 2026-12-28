/** Structural and evaluated-pose checks for the swordless under-bed upside-down jumpscare clip. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnimationMixer, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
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
  'CC_Base_Hip_02.position',
  'CC_Base_Hip_02.quaternion',
  'CC_Base_Spine01_034.quaternion',
  'CC_Base_Spine02_035.quaternion',
  'CC_Base_NeckTwist01_036.quaternion',
  'CC_Base_Head_038.quaternion',
  'CC_Base_L_Upperarm_050.quaternion',
  'CC_Base_R_Upperarm_078.quaternion',
  'CC_Base_L_Thigh_04.quaternion',
  'CC_Base_R_Thigh_018.quaternion',
]) check(`${name} is animated`, moving(name));

const fitScale = 1.85 / 3.3496;
const root = buildRig(modelJson);
const mixer = new AnimationMixer(root);
mixer.clipAction(clip).play();
const head = root.getObjectByName('CC_Base_Head_038');
const pos = (name) => root.getObjectByName(name).getWorldPosition(new Vector3()).multiplyScalar(fitScale);
function sample(time) {
  mixer.setTime(time);
  root.updateMatrixWorld(true);
}
function headAxes() {
  const q = head.getWorldQuaternion(new Quaternion());
  return {
    upY: new Vector3(0, 1, 0).applyQuaternion(q).y,
    fwdZ: new Vector3(0, 0, 1).applyQuaternion(q).z,
  };
}

const HIP = 'CC_Base_Hip_02';
const HEAD = 'CC_Base_Head_038';
const FEET = ['CC_Base_L_Foot_06', 'CC_Base_R_Foot_021'];

sample(0);
const hipStart = pos(HIP);
const feetStart = FEET.map(pos);

// 1. Climb up onto the bed.
sample(0.25);
check('left foot lifts visibly onto mattress during climb', pos(FEET[0]).y > feetStart[0].y + 0.35,
  `${(pos(FEET[0]).y - feetStart[0].y).toFixed(3)} m up`);
sample(0.50);
const hipOnBed = pos(HIP);
const feetOnBed = FEET.map(pos);
check('pelvis moves forward onto the mattress', hipOnBed.z - hipStart.z > 0.35,
  `${(hipOnBed.z - hipStart.z).toFixed(3)} m`);
FEET.forEach((name, i) => check(`${name} lands on top of the mattress`, feetOnBed[i].y > 0.54,
  `${feetOnBed[i].y.toFixed(3)} m`));

// 2. Suspense beat: head stays upright & high above bed edge before the jumpscare drop.
sample(0.66);
check('head is still upright during suspense beat', headAxes().upY > 0.8, `upY ${headAxes().upY.toFixed(3)}`);
check('head stays hidden above mattress lip before drop', pos(HEAD).y > 1.2, `${pos(HEAD).y.toFixed(3)} m`);

// 3. Sudden upside-down drop (0.72 -> 0.82 clip = 0.20 s wall at 0.5x).
sample(0.85);
const headPeek = pos(HEAD);
const axesPeek = headAxes();
check('face snaps completely upside down', axesPeek.upY < -0.95, `upY ${axesPeek.upY.toFixed(3)}`);
check('inverted face stares directly toward the player (+Z)', axesPeek.fwdZ > 0.95, `fwdZ ${axesPeek.fwdZ.toFixed(3)}`);
check('inverted head plunges below bed-horror underside rail (0.369 m)', headPeek.y < 0.35 && headPeek.y > 0.18,
  `${headPeek.y.toFixed(3)} m`);
check('inverted head clears the bed edge toward the camera line', headPeek.z < 0.42,
  `z=${headPeek.z.toFixed(3)} m (edge at 0.48 m)`);
FEET.forEach((name, i) => check(`${name} stays planted on mattress during hang`,
  pos(name).distanceTo(feetOnBed[i]) < 0.01, `drift ${pos(name).distanceTo(feetOnBed[i]).toFixed(4)} m`));

// 4. Held creepy stare + final slight lunge toward player.
sample(1.30);
check('inverted eye contact holds cleanly below bed lip', pos(HEAD).y < 0.35 && headAxes().upY < -0.95,
  `y=${pos(HEAD).y.toFixed(3)} upY=${headAxes().upY.toFixed(3)}`);
sample(1.75);
check('final lunge pulls inverted face closer to the lens', pos(HEAD).z > headPeek.z + 0.08,
  `${headPeek.z.toFixed(3)} -> ${pos(HEAD).z.toFixed(3)} m`);

console.log(failures === 0 ? '\nUPSIDE-DOWN BEDSIDE JUMPSCARE CLIP OK' : `\n${failures} BEDSIDE CLIP CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
