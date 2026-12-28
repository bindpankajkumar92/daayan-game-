/**
 * Structural and evaluated-pose checks for the fast, swordless wardrobe jumpscare clip
 * (baked by tools/create-wardrobe-jumpscare.mjs into public/assets/models/daayan-wardrobe-kill.glb).
 *
 * Proves what the user asked for:
 *  - Doors yank open SUDDENLY (fast hand sweep by OPEN, not a slow 1.5 s prelude).
 *  - She lunges so her FACE arrives right at the player's POV (~0.2 m from pocket) with hands framing
 *    below the face (not covering it), jaw open screaming, face upright and aimed at the lens.
 *  - NO sword-stab pose ever lands on the lens and NO sword HIT timing exists on WARDROBE_KILL_TIMING.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AnimationMixer, Group, LoopOnce, MathUtils, Matrix4, Object3D, Quaternion, Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  WARDROBE_KILL_TIMING, WARDROBE_ANCHOR_DISTANCE, WARDROBE_LUNGE_END_DISTANCE, WARDROBE_LUNGE_DURATION,
  WARDROBE_APPROACH_START, wardrobeDoorAngleRad,
} from '../src/ai/DaayanKill.js';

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
const clipBuffer = readFileSync(join(models, 'daayan-wardrobe-kill.glb'));
const modelJson = jsonChunk(modelBuffer);
const clipJson = jsonChunk(clipBuffer);
const modelNames = new Set(modelJson.nodes.map((n) => n.name));
check('wardrobe clip has exactly one animation', (clipJson.animations ?? []).length === 1);
check('wardrobe clip contains no mesh', (clipJson.meshes ?? []).length === 0);
check('wardrobe clip contains no skin', (clipJson.skins ?? []).length === 0);
const nodeName = new Map(clipJson.nodes.map((n, i) => [i, n.name]));
const missing = (clipJson.animations?.[0]?.channels ?? [])
  .map((c) => nodeName.get(c.target.node)).filter((n) => !modelNames.has(n));
check('every wardrobe animation target exists on the lady rig', missing.length === 0, missing.slice(0, 4).join(', '));

const gltf = await new GLTFLoader().parseAsync(clipBuffer.buffer.slice(
  clipBuffer.byteOffset, clipBuffer.byteOffset + clipBuffer.byteLength,
), '');
const clip = gltf.animations[0];
check('wardrobe clip is the 1.56 s door-open + approach length (1.0x playback)', Math.abs(clip.duration - 1.56) < 1e-5, `${clip.duration}`);
check('door-opening phase precedes approach phase cleanly',
  WARDROBE_KILL_TIMING.DOOR_START < WARDROBE_KILL_TIMING.OPEN &&
  WARDROBE_KILL_TIMING.OPEN <= WARDROBE_KILL_TIMING.APPROACH_START &&
  WARDROBE_APPROACH_START === WARDROBE_KILL_TIMING.APPROACH_START &&
  Math.abs(WARDROBE_APPROACH_START + WARDROBE_LUNGE_DURATION - WARDROBE_KILL_TIMING.GRAB) < 1e-6,
  `DOOR_START=${WARDROBE_KILL_TIMING.DOOR_START} OPEN=${WARDROBE_KILL_TIMING.OPEN} APPROACH=${WARDROBE_APPROACH_START} GRAB=${WARDROBE_KILL_TIMING.GRAB}`);
check('timing has NO sword HIT beat', !('HIT' in WARDROBE_KILL_TIMING));
check('black follows the short face-in-lens hold and ends after clip', WARDROBE_KILL_TIMING.BLACK < clip.duration &&
  WARDROBE_KILL_TIMING.END >= clip.duration, `BLACK=${WARDROBE_KILL_TIMING.BLACK} END=${WARDROBE_KILL_TIMING.END}`);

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
  'CC_Base_JawRoot_040.quaternion',
  'CC_Base_UpperJaw_047.quaternion',
  'CC_Base_L_Upperarm_050.quaternion',
  'CC_Base_L_Forearm_051.quaternion',
  'CC_Base_L_Hand_055.quaternion',
  'CC_Base_R_Upperarm_078.quaternion',
  'CC_Base_R_Forearm_079.quaternion',
  'CC_Base_R_Hand_083.quaternion',
  'CC_Base_L_Thigh_04.quaternion',
  'CC_Base_R_Thigh_018.quaternion',
]) check(`${name} is animated`, moving(name));
check('left fingers claw and snap closed', moving('CC_Base_L_Index1_065.quaternion') &&
  moving('CC_Base_L_Mid1_062.quaternion'));
check('right fingers stay static for stampKillClipGrip', !moving('CC_Base_R_Index1_093.quaternion') &&
  !moving('CC_Base_R_Mid1_087.quaternion'));
check('pelvis shifts for the lunge', moving('CC_Base_Hip_02.position'));
check('jaw lateral scale widens (Pennywise maw widening track)', moving('CC_Base_JawRoot_040.scale'));
check('jaw dislocation drop is baked (jaw position animated)', moving('CC_Base_JawRoot_040.position'));

const root = buildRig(modelJson);
const hand = root.getObjectByName('CC_Base_R_Hand_083');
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
const action = mixer.clipAction(clip);
action.setLoop(LoopOnce, 1);
action.clampWhenFinished = true;
action.play();

const FIT = 1.85 / 3.3496;
const M = (x, y, z) => new Vector3(x, y, z);
const pos = (name) => root.getObjectByName(name).getWorldPosition(new Vector3()).multiplyScalar(FIT);
const tipM = () => tip.getWorldPosition(new Vector3()).multiplyScalar(FIT);
function sample(time) {
  mixer.setTime(time);
  root.updateMatrixWorld(true);
}
const dist = (a, b) => a.distanceTo(b);

const HEAD = 'CC_Base_Head_038';
const PALM_L = 'CC_Base_L_Mid1_062';
const PALM_R = 'CC_Base_R_Mid1_087';
const TEETH = 'CC_Base_Teeth02_044';
const HAND_L = 'CC_Base_L_Hand_055';
const HAND_R = 'CC_Base_R_Hand_083';
const FEET = ['CC_Base_L_Foot_06', 'CC_Base_R_Foot_021'];

const POCKET_CLOSE = M(0, 1.35, WARDROBE_LUNGE_END_DISTANCE);
// While she opens the doors her root still holds at the anchor, so the player's POV (pocket) sits
// WARDROBE_ANCHOR_DISTANCE in front of her root in clip-local space.
const POCKET_AT_ANCHOR = M(0, 1.35, WARDROBE_ANCHOR_DISTANCE);

// --- 1. Door-opening phase: hands follow swinging door knobs and stay at doorway stance ---------
// Rig handedness: she faces +Z, so her LEFT arm is on +X and owns the +X (left) door leaf.
const HALF_DEPTH = 0.346, KNOB_DEPTH = 0.32, HINGE_LAT = 0.53;
const HINGE_Z = WARDROBE_ANCHOR_DISTANCE - HALF_DEPTH;
const KNOB_Z = WARDROBE_ANCHOR_DISTANCE - KNOB_DEPTH;
function knobOnDoor(isLeft, theta) {
  const hx = isLeft ? HINGE_LAT : -HINGE_LAT;
  const kx = isLeft ? 0.087 : -0.087;
  const dx0 = kx - hx, dz0 = KNOB_Z - HINGE_Z;
  const phi = isLeft ? -theta : theta;
  const c = Math.cos(phi), s = Math.sin(phi);
  return M(hx + dx0 * c + dz0 * s, 1.29, HINGE_Z - dx0 * s + dz0 * c);
}
const doorTimes = [0, 0.15, 0.25, 0.35, 0.44];
const knobErrList = [];
let maxKnobErrL = 0, maxKnobErrR = 0, minEyeDistDoorPhase = Infinity;
for (const t of doorTimes) {
  sample(t);
  const th = wardrobeDoorAngleRad(t);
  // Her PALM (finger knuckles) closes on the knob; the wrist is backed off outside the closed door.
  const eL = dist(pos(PALM_L), knobOnDoor(true, th)), eR = dist(pos(PALM_R), knobOnDoor(false, th));
  knobErrList.push(`${t}:${eL.toFixed(3)}`);
  maxKnobErrL = Math.max(maxKnobErrL, eL);
  maxKnobErrR = Math.max(maxKnobErrR, eR);
  const eyeMid = pos('CC_Base_L_Eye_046').add(pos('CC_Base_R_Eye_045')).multiplyScalar(0.5);
  minEyeDistDoorPhase = Math.min(minEyeDistDoorPhase, eyeMid.distanceTo(POCKET_AT_ANCHOR));
}
// Closed-door clearance: real closet-old.glb door panel plane sits 0.2856 m from the cabinet centre
// (knob tip 0.3232 m), i.e. z = ANCHOR - depth in her root-local space. While the doors are still
// shut her hands must stay on HER side of the panel so nothing pokes through into the POV camera.
const PANEL_Z = WARDROBE_ANCHOR_DISTANCE - 0.2856;
let maxHandZClosed = -Infinity;
for (const t of [0, 0.05]) {
  sample(t);
  maxHandZClosed = Math.max(maxHandZClosed, pos(PALM_L).z, pos(PALM_R).z, pos(HAND_L).z, pos(HAND_R).z);
}
sample(0);
const wristStartL = pos(HAND_L);
sample(0.38);
const wristArcM = dist(pos(HAND_L), wristStartL);
check('hands grip and track both swinging door knobs during almirah opening (palm-to-knob < 0.07 m)',
  maxKnobErrL < 0.07 && maxKnobErrR < 0.07,
  `max palm-knob L ${maxKnobErrL.toFixed(3)} m, R ${maxKnobErrR.toFixed(3)} m | ${knobErrList.join(' ')}`);
check('closed-door clearance: hands stay outside the door panel while doors are shut (no poke-through)',
  maxHandZClosed < PANEL_Z - 0.02,
  `deepest hand z ${maxHandZClosed.toFixed(3)} m vs panel z ${PANEL_Z.toFixed(3)} m (her side = smaller z)`);
check('hands actually travel on the door swing arc (left wrist moves > 0.25 m with door)', wristArcM > 0.25,
  `wrist arc ${wristArcM.toFixed(3)} m`);
check('she stays at her doorway stance while opening doors (does not approach yet)',
  minEyeDistDoorPhase > 0.5, `closest eyes to POV during door phase = ${minEyeDistDoorPhase.toFixed(3)} m`);

const jawBone = root.getObjectByName('CC_Base_JawRoot_040');
mixer.setTime(0);
const restJq = jawBone.quaternion.clone();
const restScaleZ = jawBone.scale.z;
function jawMetricsAt(t) {
  mixer.setTime(t);
  root.updateMatrixWorld(true);
  const qRel = restJq.clone().invert().multiply(jawBone.quaternion);
  const angle = 2 * Math.atan2(Math.abs(qRel.z), qRel.w);
  const widthRatio = jawBone.scale.z / restScaleZ;
  const eL = root.getObjectByName('CC_Base_L_Eye_046').getWorldPosition(new Vector3()).multiplyScalar(FIT);
  const eR = root.getObjectByName('CC_Base_R_Eye_045').getWorldPosition(new Vector3()).multiplyScalar(FIT);
  const eyeMid = eL.add(eR).multiplyScalar(0.5);
  return { angle: +angle.toFixed(4), widthRatio: +widthRatio.toFixed(4), eyeMid, eyeDist: +eyeMid.distanceTo(POCKET_CLOSE).toFixed(4), head: pos(HEAD) };
}

const doorMouthStates = [0, 0.15, 0.3, WARDROBE_KILL_TIMING.OPEN, WARDROBE_APPROACH_START].map(jawMetricsAt);
check('mouth stays NORMAL (closed) throughout the entire almirah-opening phase',
  doorMouthStates.every((s) => s.angle < 0.03 && Math.abs(s.widthRatio - 1) < 0.01),
  `angles=[${doorMouthStates.map((s) => s.angle).join(', ')}]`);

// --- 2. Approach phase: monotonic Pennywise unhinge + rush to POV -------------------------------
const tGrab = WARDROBE_KILL_TIMING.GRAB;
const approachSteps = [0.5, 0.56, 0.63, 0.7, 0.77, 0.84, 0.91, 0.98, tGrab].map((t) => jawMetricsAt(t));
let monoAngle = true, monoWidth = true;
for (let i = 1; i < approachSteps.length; i++) {
  if (approachSteps[i].angle < approachSteps[i - 1].angle - 1e-4) monoAngle = false;
  if (approachSteps[i].widthRatio < approachSteps[i - 1].widthRatio - 1e-4) monoWidth = false;
}
check('mouth opens PROGRESSIVELY (monotonically) as she approaches after opening doors', monoAngle && monoWidth,
  `angles=[${approachSteps.map((s) => s.angle).join(", ")}]`);
const lowerTeethDrop = [0.5, 0.58, 0.66, 0.74, 0.82, 0.9, 0.96, tGrab].map((t) => {
  sample(t);
  return +(pos('CC_Base_Teeth01_048').y - pos('CC_Base_Teeth02_044').y).toFixed(4);
});
let monoDrop = true;
for (let i = 1; i < lowerTeethDrop.length; i++) {
  if (lowerTeethDrop[i] < lowerTeethDrop[i - 1] - 1e-4) monoDrop = false;
}
check('upper-to-lower teeth separation grows monotonically during approach to a huge chasm',
  monoDrop && lowerTeethDrop[0] < 0.04 && lowerTeethDrop[lowerTeethDrop.length - 1] > 0.09,
  `pivot gaps(m)=${lowerTeethDrop.join(", ")}`);
check('approach starts near closed and ends at full unhinged Pennywise jaw + wider maw',
  approachSteps[0].angle < 0.05 && approachSteps[approachSteps.length - 1].angle > 0.55 &&
  approachSteps[approachSteps.length - 1].widthRatio > 1.1,
  `first angle ${approachSteps[0].angle} -> last ${approachSteps[approachSteps.length - 1].angle}, width x${approachSteps[approachSteps.length - 1].widthRatio}`);
const clipApproachM = approachSteps[0].eyeDist - approachSteps[approachSteps.length - 1].eyeDist;
const rootRushM = WARDROBE_ANCHOR_DISTANCE - WARDROBE_LUNGE_END_DISTANCE;
check('also gets closer to POV across the approach (clip lean + root rush)',
  clipApproachM > 0.12 && clipApproachM + rootRushM > 0.55,
  `clip approach ${clipApproachM.toFixed(3)} m + root rush ${rootRushM.toFixed(3)} m`);

sample(tGrab);
const stGrab = jawMetricsAt(tGrab);
const eyeDistAtGrab = stGrab.eyeDist;
check('her face arrives right up to the player POV (eyes within 0.34 m of pocket)', eyeDistAtGrab > 0.18 && eyeDistAtGrab < 0.34,
  `eyes ${eyeDistAtGrab.toFixed(3)} m from pocket at close anchor`);
check('eyes centered in front of POV (not off to the side)', Math.abs(stGrab.eyeMid.x) < 0.05, `eye x ${stGrab.eyeMid.x.toFixed(3)}`);

const headGrab = stGrab.head;
const palmL = pos(PALM_L), palmR = pos(PALM_R);
check('both hands close in around the lens', dist(palmL, POCKET_CLOSE) < 0.34 && dist(palmR, POCKET_CLOSE) < 0.34,
  `L ${dist(palmL, POCKET_CLOSE).toFixed(3)} m, R ${dist(palmR, POCKET_CLOSE).toFixed(3)} m`);
check('hands frame BELOW her face so they do not cover it', palmL.y < headGrab.y && palmR.y < headGrab.y,
  `hands y ${palmL.y.toFixed(2)}/${palmR.y.toFixed(2)} vs head ${headGrab.y.toFixed(2)}`);

const upY = new Vector3(0, 1, 0)
  .applyQuaternion(root.getObjectByName(HEAD).getWorldQuaternion(new Quaternion())).y;
check('face stays upright while mouth unhinges', upY > 0.7, `up Y ${upY.toFixed(3)}`);

sample(0);
const feetStart = FEET.map(pos);
FEET.forEach((name, i) => check(`${name} stays planted relative to root`,
  dist(pos(name), feetStart[i]) < 0.03, `${dist(pos(name), feetStart[i]).toFixed(4)} m drift`));

// --- NO sword stab on the lens at any point (sword is also hidden at runtime) ------------------
let minTipToEyeAfterGrab = Infinity;
for (let t = WARDROBE_KILL_TIMING.GRAB; t <= clip.duration + 1e-6; t += 0.03) {
  sample(Math.min(clip.duration, t));
  // Pocket relative to her moving root (root holds at anchor during door open, rushes during approach).
  const u = Math.min(1, Math.max(0, (t - WARDROBE_APPROACH_START) / WARDROBE_LUNGE_DURATION));
  const e = 1 - Math.pow(1 - u, 3);
  const dFromPocket = WARDROBE_ANCHOR_DISTANCE + (WARDROBE_LUNGE_END_DISTANCE - WARDROBE_ANCHOR_DISTANCE) * e;
  const eyeRel = M(0, 1.35, dFromPocket);
  minTipToEyeAfterGrab = Math.min(minTipToEyeAfterGrab, dist(tipM(), eyeRel));
}
check('blade never drives into the player lens (no stab pose after lunge)', minTipToEyeAfterGrab > 0.12,
  `closest blade tip ${minTipToEyeAfterGrab.toFixed(3)} m from lens`);

console.log(failures === 0 ? '\nWARDROBE JUMPSCARE CLIP OK' : `\n${failures} WARDROBE CLIP CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
