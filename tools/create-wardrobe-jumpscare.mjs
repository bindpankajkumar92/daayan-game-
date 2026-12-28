/**
 * Bake public/assets/models/daayan-wardrobe-kill.glb — the swordless, Pennywise-unhinge wardrobe jumpscare.
 *
 * Run from daayan - main:  node tools/create-wardrobe-jumpscare.mjs
 *
 * (1.0x playback -> clip seconds == wall-clock seconds; shared with WARDROBE_KILL_TIMING):
 *   0.00-0.50 s  Almirah opening phase: she grips both door knobs and pulls the two real hinged door
 *                leaves wide open outward (DOOR_START=0.07 -> OPEN=0.46, max swing 1.72 rad). Her
 *                wrists FOLLOW the swinging knobs along the door arc. Mouth is 100% NORMAL here.
 *   0.50-1.02 s  Approach phase (wahi approach): she releases the doors and charges from her anchor to
 *                POV, mouth unhinging progressively to full Pennywise chasm (same solved maw curve).
 *   1.02 s       Full maw arrives at lens (GRAB): pulseOnly + sting + shake, no blood, no sword.
 *   1.02-1.56 s  Trembling full-maw hold -> scene cuts to black at BLACK=1.44 s.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import {
  AnimationClip, AnimationMixer, Box3, Group, MathUtils, Matrix3, Matrix4, Object3D,
  Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const ROOT = 'D:/daayan game with optimsation/daayan - main/public/assets/models';
const OUT_NAME = 'daayan-wardrobe-kill.glb';

const HIP = 'CC_Base_Hip_02';
const SPINE_BASE = 'CC_Base_Spine01_034';
const SPINE = 'CC_Base_Spine02_035';
const HEAD = 'CC_Base_Head_038';
const JAW = 'CC_Base_JawRoot_040';
const UPJ = 'CC_Base_UpperJaw_047';
const TEETH_LOWER = 'CC_Base_Teeth02_044';
const L_UPPER = 'CC_Base_L_Upperarm_050';
const L_LOWER = 'CC_Base_L_Forearm_051';
const L_HAND = 'CC_Base_L_Hand_055';
const R_UPPER = 'CC_Base_R_Upperarm_078';
const R_LOWER = 'CC_Base_R_Forearm_079';
const R_HAND = 'CC_Base_R_Hand_083';
const PALM_L = 'CC_Base_L_Mid1_062';
const PALM_R = 'CC_Base_R_Mid1_087';
const LEGS = [
  ['CC_Base_L_Thigh_04', 'CC_Base_L_Calf_05', 'CC_Base_L_Foot_06', new Vector3(0.3, 0, 1)],
  ['CC_Base_R_Thigh_018', 'CC_Base_R_Calf_019', 'CC_Base_R_Foot_021', new Vector3(-0.3, 0, 1)],
];
const L_FINGERS = [
  ['CC_Base_L_Index1_065', 70], ['CC_Base_L_Index2_066', 90], ['CC_Base_L_Index3_067', 30],
  ['CC_Base_L_Mid1_062', 80], ['CC_Base_L_Mid2_063', 95], ['CC_Base_L_Mid3_064', 15],
  ['CC_Base_L_Ring1_059', 75], ['CC_Base_L_Ring2_060', 90], ['CC_Base_L_Ring3_061', 30],
  ['CC_Base_L_Pinky1_056', 70], ['CC_Base_L_Pinky2_057', 60], ['CC_Base_L_Pinky3_058', 50],
];

// Must match DaayanKill.ts WARDROBE_KILL_TIMING / WARDROBE_ANCHOR_DISTANCE / WARDROBE_DOOR_MAX_ANGLE:
const D_START = 0.95;
const D_CLOSE = 0.52;
const POCKET_EYE = 1.35;
const DOOR_START = 0.07;
const DOOR_OPEN_END = 0.46;
const APPROACH_START = 0.5;
const GRAB_T = 1.02;
const MAX_DOOR_ANGLE = 1.72; // rad outward swing (~98.5 deg)

// Almirah geometry relative to her root (root is D_START=0.95 m from pocket along `front`, local +Z
// points from her root toward the pocket, so outward door swing moves free edge toward local -Z).
// Rig handedness: she faces +Z, so her LEFT arm is on +X (CC_Base_L_Upperarm_050 rest x = +0.169).
// The LEFT door is therefore the +X leaf (hinge +0.53, knob +0.087); the RIGHT door is the -X leaf.
// Real closet door knobs measured on closet-old.glb: x = +-0.087 m, y = 1.29 m, d = 0.32 m from centre.
const HALF_DEPTH = 0.346;
const KNOB_DEPTH_FROM_POCKET = 0.32;
const HINGE_LAT = 0.53;
const HINGE_Z = D_START - HALF_DEPTH; // 0.604 m in front of her root toward pocket
const KNOB_Z = D_START - KNOB_DEPTH_FROM_POCKET; // 0.63 m in front of her root
const POCKET_CLOSE_M = new Vector3(0, POCKET_EYE, D_CLOSE);

const HINGE_L = new Vector3(HINGE_LAT, 1.29, HINGE_Z);
const HINGE_R = new Vector3(-HINGE_LAT, 1.29, HINGE_Z);
const CLOSED_KNOB_L = new Vector3(0.087, 1.29, KNOB_Z);
const CLOSED_KNOB_R = new Vector3(-0.087, 1.29, KNOB_Z);

/** Shared door swing angle (radians) matching wardrobeDoorAngleRad in DaayanKill.ts. */
function doorAngleRad(t) {
  const u = Math.max(0, Math.min(1, (t - DOOR_START) / (DOOR_OPEN_END - DOOR_START)));
  const e = 1 - Math.pow(1 - u, 2.6);
  return MAX_DOOR_ANGLE * e;
}

/** Knob position (metres, root-local) after swinging its door outward by theta around vertical hinge. */
function knobOnDoor(isLeft, theta) {
  const hinge = isLeft ? HINGE_L : HINGE_R;
  const closed = isLeft ? CLOSED_KNOB_L : CLOSED_KNOB_R;
  const dx0 = closed.x - hinge.x, dz0 = closed.z - hinge.z;
  const phi = isLeft ? -theta : theta; // outward swing moves free edge toward local -Z on both sides
  const c = Math.cos(phi), s = Math.sin(phi);
  return new Vector3(hinge.x + dx0 * c + dz0 * s, closed.y, hinge.z - dx0 * s + dz0 * c);
}

function parseGlb(path) {
  const buf = readFileSync(path);
  let json;
  let p = 12;
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32LE(p);
    const type = buf.readUInt32LE(p + 4);
    const body = buf.subarray(p + 8, p + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(body.toString('utf8'));
    p += 8 + len + ((4 - (len % 4)) % 4);
  }
  return json;
}

function withoutMaterials(buf) {
  let json;
  let bin = Buffer.alloc(0);
  let p = 12;
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32LE(p);
    const type = buf.readUInt32LE(p + 4);
    const body = buf.subarray(p + 8, p + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(body.toString('utf8'));
    else if (type === 0x004e4942) bin = body;
    p += 8 + len + ((4 - (len % 4)) % 4);
  }
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) delete primitive.material;
  }
  delete json.materials;
  delete json.textures;
  delete json.images;
  delete json.samplers;
  const text = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonLength = text.length + ((4 - (text.length % 4)) % 4);
  const out = Buffer.alloc(12 + 8 + jsonLength + 8 + bin.length);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(jsonLength, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  out.fill(0x20, 20, 20 + jsonLength);
  text.copy(out, 20);
  const binAt = 20 + jsonLength;
  out.writeUInt32LE(bin.length, binAt);
  out.writeUInt32LE(0x004e4942, binAt + 4);
  bin.copy(out, binAt + 8);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

function buildNodes(json) {
  const list = json.nodes.map((n, i) => {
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
  root.name = 'DaayanWardrobeRig';
  for (const s of json.scenes ?? []) for (const i of s.nodes ?? []) root.add(list[i]);
  for (const [i, n] of json.nodes.entries()) for (const c of n.children ?? []) list[i].add(list[c]);
  root.updateMatrixWorld(true);
  return { root, list };
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const snapOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);

const modelJson = parseGlb(`${ROOT}/daayan.glb`);
const model = buildNodes(modelJson);
const bone = (name) => {
  const b = model.root.getObjectByName(name);
  if (!b) throw new Error(`Missing bone ${name}`);
  return b;
};
const worldPos = (o) => o.getWorldPosition(new Vector3());
const IDENTITY = new Quaternion();
const qx = (a) => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), a);
const qy = (a) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), a);
const qz = (a) => new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), a);

function rotateWorld(b, delta, weight = 1) {
  if (!b.parent) return;
  if (weight < 1) delta = new Quaternion().slerpQuaternions(IDENTITY, delta, weight);
  const world = b.getWorldQuaternion(new Quaternion());
  const parent = b.parent.getWorldQuaternion(new Quaternion()).invert();
  b.quaternion.copy(parent.multiply(delta).multiply(world));
  b.updateWorldMatrix(false, true);
}

function aimLocalAxis(b, localAxis, dir, weight = 1) {
  b.updateWorldMatrix(true, false);
  const q = b.getWorldQuaternion(new Quaternion());
  const current = localAxis.clone().applyQuaternion(q).normalize();
  const want = dir.clone().normalize();
  if (current.lengthSq() < 1e-8 || want.lengthSq() < 1e-8) return;
  rotateWorld(b, new Quaternion().setFromUnitVectors(current, want), weight);
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const evaluated = await loader.parseAsync(withoutMaterials(readFileSync(`${ROOT}/daayan.glb`)), '');
evaluated.scene.updateMatrixWorld(true);
const evaluatedSize = new Box3().setFromObject(evaluated.scene).getSize(new Vector3());
const rawHeight = Math.max(evaluatedSize.x, evaluatedSize.y, evaluatedSize.z);
const fitScale = 1.85 / rawHeight;
const M = (v) => v.clone().multiplyScalar(1 / fitScale);
console.log(`raw height ${rawHeight.toFixed(4)}, fitScale ${fitScale.toFixed(6)}`);

function aim(b, from, to) {
  if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) return;
  const delta = new Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
  rotateWorld(b, delta);
}

function solveTwoBone(upper, lower, end, target, pole) {
  upper.updateWorldMatrix(true, true);
  const a = worldPos(upper);
  let b = worldPos(lower);
  let c = worldPos(end);
  const l1 = a.distanceTo(b);
  const l2 = b.distanceTo(c);
  const dir = target.clone().sub(a);
  const dist = Math.min(Math.max(dir.length(), Math.abs(l1 - l2) + 1e-5), (l1 + l2) * 0.9999);
  dir.normalize();
  const poleProjected = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (poleProjected.lengthSq() < 1e-8) poleProjected.set(0, 0, 1).addScaledVector(dir, -dir.z);
  poleProjected.normalize();
  const cosA = Math.min(1, Math.max(-1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const elbow = a.clone().addScaledVector(dir, l1 * cosA).addScaledVector(poleProjected, l1 * sinA);
  aim(upper, b.clone().sub(a), elbow.clone().sub(a));
  lower.updateWorldMatrix(true, true);
  b = worldPos(lower);
  c = worldPos(end);
  const reachable = a.clone().addScaledVector(dir, dist);
  aim(lower, c.clone().sub(b), reachable.clone().sub(b));
  end.updateWorldMatrix(true, true);
  return target.distanceTo(reachable) * fitScale;
}

// Base pose & measured forward axis out of the face (eye midpoint - head centre at rest).
const basePose = new Map(model.list.map((o) => [o, {
  position: o.position.clone(), quaternion: o.quaternion.clone(), scale: o.scale.clone(),
}]));
const restoreBasePose = () => {
  for (const o of model.list) {
    const pose = basePose.get(o);
    o.position.copy(pose.position);
    o.quaternion.copy(pose.quaternion);
    o.scale.copy(pose.scale);
  }
  model.root.updateMatrixWorld(true);
};
restoreBasePose();

const planted = LEGS.map(([, , foot]) => ({
  position: worldPos(bone(foot)),
  quaternion: bone(foot).getWorldQuaternion(new Quaternion()),
}));
const standingHip = worldPos(bone(HIP));

const dynamic = new Map();
const mark = (name, property) => dynamic.set(`${name}.${property}`, { name, property, times: [], values: [] });
for (const name of [SPINE_BASE, SPINE, HEAD, JAW, UPJ, L_UPPER, L_LOWER, L_HAND, R_UPPER, R_LOWER, R_HAND]) {
  mark(name, 'quaternion');
}
mark(JAW, 'scale');
mark(JAW, 'position');
mark(UPJ, 'scale');
for (const [upper, lower, foot] of LEGS) {
  mark(upper, 'quaternion');
  mark(lower, 'quaternion');
  mark(foot, 'quaternion');
}
for (const [name] of L_FINGERS) mark(name, 'quaternion');
mark(HIP, 'position');

function capture(name, property, time) {
  const track = dynamic.get(`${name}.${property}`);
  const b = bone(name);
  track.times.push(time);
  const value = b[property];
  if (property === 'quaternion') track.values.push(value.x, value.y, value.z, value.w);
  else track.values.push(value.x, value.y, value.z);
}

const POLE_L = new Vector3(1.0, -0.55, -0.25);
const POLE_R = new Vector3(-1.0, -0.5, -0.2);

const pocketCloseRig = M(POCKET_CLOSE_M);
const EYE_L = 'CC_Base_L_Eye_046';
const EYE_R = 'CC_Base_R_Eye_045';
const eyesMidM = () => worldPos(bone(EYE_L)).add(worldPos(bone(EYE_R))).multiplyScalar(0.5 * fitScale);

/** Pose one frame for given (lean, hipDown); returns measured eye midpoint in root-relative metres. */
const jawRestLocalQ = basePose.get(bone(JAW)).quaternion.clone();
const jawRestLocalP = basePose.get(bone(JAW)).position.clone();
const jawRestScale = basePose.get(bone(JAW)).scale.clone();
const upjRestLocalQ = basePose.get(bone(UPJ)).quaternion.clone();
const Z_AXIS = new Vector3(0, 0, 1);

const upjRestLocalP = basePose.get(bone(UPJ)).position.clone();
const upjRestScale = basePose.get(bone(UPJ)).scale.clone();

// Measured on SkinnedMesh.getVertexPosition (maw-solver.mjs):
//  - Pure hinge rotation swings the lower incisors BACK into the throat (z collapses toward the neck).
//  - Pure hinge + huge drop (0.135 m) without forward compensation drags the chin back and stretches
//    cheek skin into a long melted curtain down to the collarbone.
//  - Solution: solve JAW.position offset so the lower front incisors follow an EXACT straight-down +
//    slightly-forward path in head space (dropTotal, fwdPush), paired with a moderate natural hinge
//    (jz = 0.62 rad) and upper maxilla lift (upLiftM). Lower front teeth drop from z=0.095 m to z=0.117 m
//    (staying right under upper front teeth at z=0.103 m) while opening ~14 cm clear vertically and
//    widening laterally from 5.8 cm to 9.2 cm — a tall forward-facing Pennywise oval chasm, no noodle chin.
// Lateral scale (sx/sz) is kept SMALL (<=0.12): scaling jaw/maxilla laterally by 1.65 pushed her natural
// teeth (Teeth01/Teeth02-weighted Object_22) out THROUGH her upper lip and cheeks (white shards on skin),
// because lip skin blends weights with Head. Opening comes from solved jaw drop + hinge + maxilla lift.
const MAW_CURVE = { jz: 0.62, dropTotal: 0.105, fwdPush: -0.003, sx: 0.1, sz: 0.12, uz: -0.14, upLiftM: 0.032 };
const REST_LOWER_TIP_HEAD_M = new Vector3(-0.0021, -0.0202, 0.0945); // mean lower front incisor tip in head space (m)

restoreBasePose();
const lTipAnchorLocal = (() => {
  const headB = bone(HEAD), t2 = bone(TEETH_LOWER);
  const headP = worldPos(headB), headQ = headB.getWorldQuaternion(new Quaternion());
  const restWorld = headP.clone().add(REST_LOWER_TIP_HEAD_M.clone().divideScalar(fitScale).applyQuaternion(headQ));
  return t2.worldToLocal(restWorld);
})();

/** Apply the exact-solved monotonic Pennywise oval maw curve on JAW + UpperJaw bones. */
function applyMawPose(maw) {
  const t = Math.max(0, Math.min(1, maw));
  const jaw = bone(JAW), upj = bone(UPJ), headB = bone(HEAD);
  model.root.updateMatrixWorld(true);

  // 1. Upper maxilla: slight snarl rotation + upward lift along head's up axis.
  const headQW = headB.getWorldQuaternion(new Quaternion());
  const headUp = new Vector3(0, 1, 0).applyQuaternion(headQW);
  upj.quaternion.copy(upjRestLocalQ).multiply(new Quaternion().setFromAxisAngle(Z_AXIS, MAW_CURVE.uz * t));
  upj.scale.set(upjRestScale.x * (1 + MAW_CURVE.sx * t), upjRestScale.y, upjRestScale.z * (1 + MAW_CURVE.sz * t));
  const invUpParent = new Matrix3().setFromMatrix4(new Matrix4().copy(upj.parent.matrixWorld).invert());
  const upOffParent = headUp.clone().multiplyScalar((MAW_CURVE.upLiftM * t) / fitScale).applyMatrix3(invUpParent);
  upj.position.copy(upjRestLocalP).add(upOffParent);

  // 2. Jaw hinge + lateral scale at rest position first.
  jaw.position.copy(jawRestLocalP);
  jaw.quaternion.copy(jawRestLocalQ).multiply(new Quaternion().setFromAxisAngle(Z_AXIS, MAW_CURVE.jz * t));
  jaw.scale.set(jawRestScale.x * (1 + MAW_CURVE.sx * t), jawRestScale.y, jawRestScale.z * (1 + MAW_CURVE.sz * t));
  model.root.updateMatrixWorld(true);

  // 3. Solve jaw position so lower front incisor anchor lands exactly on straight-down target path.
  const curWorld = bone(TEETH_LOWER).localToWorld(lTipAnchorLocal.clone());
  const headP = worldPos(headB), headQInv = headB.getWorldQuaternion(new Quaternion()).invert();
  const curHeadM = curWorld.sub(headP).applyQuaternion(headQInv).multiplyScalar(fitScale);
  const wantHeadM = REST_LOWER_TIP_HEAD_M.clone().add(new Vector3(0, -MAW_CURVE.dropTotal * t, MAW_CURVE.fwdPush * t));
  const deltaHeadM = wantHeadM.sub(curHeadM);
  const deltaRig = deltaHeadM.applyQuaternion(headQW).divideScalar(fitScale); // root-space raw units
  const invJawParent = new Matrix3().setFromMatrix4(new Matrix4().copy(jaw.parent.matrixWorld).invert());
  jaw.position.add(deltaRig.applyMatrix3(invJawParent));
  model.root.updateMatrixWorld(true);
}

/** Pose one frame: 0..0.5s pulls real swinging doors by their knobs (mouth normal); 0.5..1.02s charges POV. */
function poseFrame(t, lean, hipDown) {
  const uApproach = clamp01((t - APPROACH_START) / (GRAB_T - APPROACH_START));
  const lunge = Math.pow(uApproach, 1.05);      // approach progress (0 during door opening, 1 at arrival)
  const maw = Math.pow(uApproach, 1.3);         // mouth stays NORMAL through door opening, opens on approach
  const hold = smooth(GRAB_T, GRAB_T + 0.1, t);
  const tremor = hold * Math.sin(t * 66) * 0.02;

  const lEff = lean + tremor;
  // Lean hips toward the closed knobs while gripping them (0 -> 0.36 s), then charge forward in approach.
  const hipFwd = 0.11 * (1 - smooth(0.06, 0.36, t)) * (1 - lunge) + 0.12 * lunge;

  const hip = bone(HIP);
  hip.parent.updateWorldMatrix(true, false);
  hip.position.copy(hip.parent.worldToLocal(standingHip.clone().add(M(new Vector3(0, -hipDown, hipFwd)))));
  model.root.updateMatrixWorld(true);
  for (const [i, [upper, lower, foot, pole]] of LEGS.entries()) {
    solveTwoBone(bone(upper), bone(lower), bone(foot), planted[i].position, pole);
    const b = bone(foot);
    const parentQ = b.parent.getWorldQuaternion(new Quaternion()).invert();
    b.quaternion.copy(parentQ.multiply(planted[i].quaternion));
    b.updateWorldMatrix(true, false);
  }
  model.root.updateMatrixWorld(true);

  rotateWorld(bone(SPINE_BASE), qx(lEff * 0.62));
  rotateWorld(bone(SPINE), qx(lEff * 0.38));
  // Slight torso twist while pulling one side harder mid-swing, easing out into the charge:
  const pullTwist = smooth(0.08, 0.2, t) * (1 - smooth(0.32, 0.5, t));
  rotateWorld(bone(SPINE), qy(0.1 * pullTwist * (1 - lunge)));

  model.root.updateMatrixWorld(true);

  // Wrists follow the ACTUAL swinging knobs during door opening (0 -> 0.44 s), then release smoothly
  // into claw hands for the charge (0.44 -> 0.54 s blend, full claw at arrival GRAB_T).
  // Knobs are recessed 2.3 cm behind the frame and sit 3.8 cm proud of the door panel; the WRIST is
  // backed off along the hand direction so the palm/fingers close around the knob from OUTSIDE the
  // closed doors (no fingers poking through the panel into the cabinet / player camera).
  const wristYM = 1.22;
  const clawLM = new Vector3(0.17, wristYM, 0.24);
  const clawRM = new Vector3(-0.17, wristYM, 0.24);
  const gripDirL = new Vector3(0.35, -0.1, 0.6).normalize();
  const gripDirR = new Vector3(-0.35, -0.1, 0.6).normalize();
  const GRIP_BACK = 0.085;
  const theta = doorAngleRad(t);
  const knobNowLM = knobOnDoor(true, theta);
  const knobNowRM = knobOnDoor(false, theta);
  const gripLM = knobNowLM.clone().addScaledVector(gripDirL, -GRIP_BACK);
  const gripRM = knobNowRM.clone().addScaledVector(gripDirR, -GRIP_BACK);
  const relMix = smooth(0.46, 0.54, t);
  const wBlend = clamp01(Math.max(relMix, lunge));
  const targetL = M(gripLM.clone().lerp(clawLM, wBlend));
  const targetR = M(gripRM.clone().lerp(clawRM, wBlend));
  const reachL = solveTwoBone(bone(L_UPPER), bone(L_LOWER), bone(L_HAND), targetL, POLE_L);
  const reachR = solveTwoBone(bone(R_UPPER), bone(R_LOWER), bone(R_HAND), targetR, POLE_R);
  const dbg = {
    reachL, reachR,
    shL: worldPos(bone(L_UPPER)).multiplyScalar(fitScale),
    shR: worldPos(bone(R_UPPER)).multiplyScalar(fitScale),
    tgtL: targetL.clone().multiplyScalar(fitScale),
    tgtR: targetR.clone().multiplyScalar(fitScale),
  };

  const lensDirL = pocketCloseRig.clone().sub(worldPos(bone(L_HAND))).normalize();
  const lensDirR = pocketCloseRig.clone().sub(worldPos(bone(R_HAND))).normalize();
  // On knobs: hands oriented naturally downward-forward on handles; during charge: aimed at lens/throat.
  aimLocalAxis(bone(L_HAND), new Vector3(0, 1, 0), gripDirL.clone().lerp(lensDirL, wBlend).normalize(), 0.9);
  aimLocalAxis(bone(R_HAND), new Vector3(0, 1, 0), gripDirR.clone().lerp(lensDirR, wBlend).normalize(), 0.9);

  // Left fingers: firm knob grip while opening doors -> release open claws -> grab at POV arrival.
  const knobGrip = smooth(0.0, 0.05, t) * (1 - smooth(0.43, 0.52, t));
  const grabCurl = smooth(GRAB_T - 0.04, GRAB_T + 0.04, t) * 0.9;
  const curl = clamp01(Math.max(knobGrip * 0.85, 0.08) + grabCurl);
  for (const [name, z] of L_FINGERS) {
    const b = bone(name);
    b.quaternion.copy(basePose.get(b).quaternion).multiply(qz(MathUtils.degToRad(curl * z)));
  }

  // Head looks at player out of the wardrobe while opening (tiny downward glance at knobs at grip),
  // then keeps level with a slight pitch as the chasm opens so the maw faces into the lens.
  const lookDownKnob = smooth(0.0, 0.06, t) * (1 - smooth(0.12, 0.24, t));
  rotateWorld(bone(HEAD), qx(-lEff * (0.86 - 0.3 * lookDownKnob) + 0.05 * maw));
  if (hold > 0) rotateWorld(bone(HEAD), qz(0.06 * hold + tremor * 1.5));

  // Pennywise unhinging: mouth NORMAL throughout door opening, opens with approach, quivers at full maw.
  const quiverZ = hold * Math.sin(t * 58) * 0.05;
  applyMawPose(maw);
  bone(JAW).quaternion.multiply(new Quaternion().setFromAxisAngle(Z_AXIS, quiverZ));
  model.root.updateMatrixWorld(true);
  return { eyeM: eyesMidM(), ...dbg };
}

const duration = 1.56;
const fps = 60;
const DIAG_TIMES = [0, 0.15, 0.25, 0.35, 0.45, 0.5, 0.65, 0.8, 0.95, 1.0167, 1.2, 1.55];

for (let frame = 0; frame <= Math.round(duration * fps); frame++) {
  const t = Math.min(duration, frame / fps);
  restoreBasePose();
  const uApproach = clamp01((t - APPROACH_START) / (GRAB_T - APPROACH_START));
  const lunge = Math.pow(uApproach, 1.05);

  // Lean in to grip the closed knobs (0.26 rad + 0.11 m hip reach) then straighten/pull back as the
  // doors swing outward, with exact continuity at APPROACH_START = 0.5 into the approach lean:
  const doorLean = 0.26 * (1 - smooth(0.05, 0.34, t)) + 0.05 * smooth(0.38, 0.5, t);
  const lean = doorLean * (1 - lunge) + 0.12 * lunge;
  const hipDown = 0.04 * (1 - smooth(0.06, 0.3, t)) * (1 - lunge) + 0.24 * lunge;
  const frameOut = poseFrame(t, lean, hipDown);
  const eyeM = frameOut.eyeM;

for (const { name, property } of dynamic.values()) capture(name, property, t);

  if (DIAG_TIMES.some((k) => Math.abs(t - k) < 1e-4)) {
    const mp = (n) => worldPos(bone(n)).multiplyScalar(fitScale).toArray().map((v) => +v.toFixed(3));
    const pl = worldPos(bone(PALM_L)).multiplyScalar(fitScale);
    const pr = worldPos(bone(PALM_R)).multiplyScalar(fitScale);
    const f3 = (v) => v.toArray().map((x) => +x.toFixed(3)).join(',');
    console.log(
      `t=${t.toFixed(3)} eyes=${eyeM.toArray().map((v) => +v.toFixed(3)).join(',')} eyeDistToPocketClose=${eyeM.distanceTo(POCKET_CLOSE_M).toFixed(3)} ` +
      `head=${mp(HEAD).join(',')} palmL=${mp(PALM_L).join(',')} palmLDist=${pl.distanceTo(POCKET_CLOSE_M).toFixed(3)} palmRDist=${pr.distanceTo(POCKET_CLOSE_M).toFixed(3)} ` +
      `reachL=${frameOut.reachL.toFixed(3)} reachR=${frameOut.reachR.toFixed(3)} shL=${f3(frameOut.shL)} tgtL=${f3(frameOut.tgtL)} wristL=${f3(worldPos(bone(L_HAND)).multiplyScalar(fitScale))} ` +
      `shR=${f3(frameOut.shR)} tgtR=${f3(frameOut.tgtR)} wristR=${f3(worldPos(bone(R_HAND)).multiplyScalar(fitScale))}`,
    );
  }
}

// Static tracks: take ONLY track names that already exist on the shipped daayan-kill.glb clip, so
// hash/UUID node names starting with digits never produce unparseable PropertyBinding track names
// (same pattern as scratch/create_wardrobe_kill.mjs).
const killSrcGlb = await new GLTFLoader().parseAsync(readFileSync(`${ROOT}/daayan-kill.glb`).buffer, '');
const sourceClip = killSrcGlb.animations[0];
const tracks = [];
for (const source of sourceClip.tracks) {
  const key = source.name;
  if (dynamic.has(key)) continue;
  const dot = key.lastIndexOf('.');
  const name = key.slice(0, dot);
  const property = key.slice(dot + 1);
  const b = model.root.getObjectByName(name);
  if (!b) continue;
  const value = basePose.get(b)[property];
  if (property === 'quaternion') {
    tracks.push(new QuaternionKeyframeTrack(key, [0], [value.x, value.y, value.z, value.w]));
  } else if (property === 'position') {
    tracks.push(new VectorKeyframeTrack(key, [0], [value.x, value.y, value.z]));
  } else if (property === 'scale') {
    tracks.push(new VectorKeyframeTrack(key, [0], [value.x, value.y, value.z]));
  }
}
for (const { name, property, times, values } of dynamic.values()) {
  const key = `${name}.${property}`;
  tracks.push(property === 'quaternion'
    ? new QuaternionKeyframeTrack(key, times, values)
    : new VectorKeyframeTrack(key, times, values));
}

const clip = new AnimationClip('DaayanWardrobeJumpscare', duration, tracks);
console.log(`clip ${clip.duration}s, ${clip.tracks.length} tracks`);

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buffer) => {
        this.result = buffer;
        this.onloadend?.({ target: this });
      });
    }
  };
}
const exported = await new GLTFExporter().parseAsync(model.root, {
  binary: true,
  animations: [clip],
  onlyVisible: true,
});
writeFileSync(`${ROOT}/${OUT_NAME}`, Buffer.from(exported));
console.log(`wrote ${ROOT}/${OUT_NAME} (${exported.byteLength} bytes)`);
