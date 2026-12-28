/** Under-bed discovery and catch checks, using the real AI and navigation stack. */
import './dom-shim.js';
import {
  AnimationClip, BufferGeometry, Group, MeshBasicMaterial, Object3D, SkinnedMesh, Vector3,
  VectorKeyframeTrack,
} from 'three';
import { DaayanAI, BED_CATCH_RANGE, WARDROBE_CATCH_RANGE, type HidingSpotRef } from '../src/ai/DaayanAI.js';
import { WARDROBE_ANCHOR_DISTANCE } from '../src/ai/DaayanKill.js';
import { globalBus } from '../src/core/EventBus.js';
import type { FPController, AABB } from '../src/player/FPController.js';
import type { Vec3 } from '../src/core/types.js';

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures++;
}

class FakePlayer {
  pos = new Vector3(0, 1.62, 0);
  velocity = new Vector3();
  getPosition(): Vec3 { return this.pos; }
  isRunning(): boolean { return false; }
  isCrouching(): boolean { return false; }
}

const bed: HidingSpotRef = { id: 'bed', position: new Vector3(0, 0.48, 0), kind: 'bed' };
// Shaped like the real closet-old spot from Hiding.getSpots(): doors facing -Z, standing point
// 0.8 m in front of the centre, pocket eye 1.35 m up, floor at y = 0.
const wardrobe: HidingSpotRef = {
  id: 'wardrobe',
  position: new Vector3(4, 1.06, 0),
  kind: 'wardrobe',
  floorY: 0,
  front: new Vector3(0, 0, -1),
  stand: new Vector3(4, 0, -0.8),
  eye: new Vector3(4, 1.35, 0),
};
const floors = [{ x0: -10, x1: 10, z0: -10, z1: 10, y: 0, kind: 'room' as const }];

function harness(
  yaw = Math.PI,
  obstacles: AABB[] = [],
  start = new Vector3(0, 0, 3),
  spots: HidingSpotRef[] = [bed, wardrobe],
) {
  const player = new FakePlayer();
  const ai = new DaayanAI({
    getRoot: () => null,
    getClips: () => [],
    player: player as unknown as FPController,
    obstacles,
    floors,
    hidingSpots: spots,
    start: { position: start, yaw },
    overrides: { wakeOnTrigger: true, debug: false },
  });
  let catches = 0;
  const off = globalBus.on('game:caught', () => { catches++; });
  return {
    player, ai,
    catches: () => catches,
    dispose: () => { off(); ai.dispose(); },
  };
}

function hide(player: FakePlayer, spot: HidingSpotRef = bed): void {
  if (spot.kind === 'bed') {
    player.pos.set(spot.position.x, 0.27, spot.position.z);
  } else {
    const eye = spot.eye ?? spot.position;
    player.pos.set(eye.x, eye.y, eye.z);
  }
  globalBus.emit('player:hidden', { hidden: true, spotId: spot.id });
}

// A low hidden player must still be catchable after a clearly witnessed entry.
{
  const h = harness();
  hide(h.player);
  for (let i = 0; i < 60 * 8 && h.catches() === 0; i++) h.ai.update(1 / 60);
  const her = h.ai.getPosition();
  const horizontal = Math.hypot(her.x - h.player.pos.x, her.z - h.player.pos.z);
  const eye = h.ai.getEye();
  const eyeDistance = Math.hypot(eye.x - h.player.pos.x, eye.y - h.player.pos.y, eye.z - h.player.pos.z);
  check('a witnessed bed entry produces a catch', h.catches() === 1, `${h.catches()} catch`);
  check('catch uses horizontal reach', horizontal <= BED_CATCH_RANGE, `${horizontal.toFixed(2)} m`);
  check('low player remains outside normal eye-to-eye range', eyeDistance > h.ai.cfg.attackRange,
    `${eyeDistance.toFixed(2)} m`);
  h.ai.update(1 / 60);
  check('bed catch is emitted only once', h.catches() === 1, `${h.catches()} catches`);
  h.dispose();
}

// The real house gives every bed its own collider, which removes the nav cells under the hidden
// pocket. The storey test must still recognise the bed's floor (the bug that blocked every live
// under-bed catch while the empty-floor harness above stayed green).
{
  const bedCollider: AABB = { minX: -0.75, maxX: 0.75, minY: 0, maxY: 0.68, minZ: -1.05, maxZ: 1.05 };
  const h = harness(Math.PI, [bedCollider]);
  hide(h.player);
  const navUnderPocket = h.ai.grid.heightAtWorld(0, 0);
  check('the bed collider removes the nav cell under the pocket', !Number.isFinite(navUnderPocket),
    `${navUnderPocket}`);
  for (let i = 0; i < 60 * 8 && h.catches() === 0; i++) h.ai.update(1 / 60);
  check('a bed catch still lands when the nav cell under the bed is missing', h.catches() === 1,
    `${h.catches()} catch`);
  h.dispose();
}

// Facing away is not witnessing; ordinary hidden-player immunity remains intact.
{
  const h = harness(0);
  hide(h.player);
  for (let i = 0; i < 60; i++) h.ai.update(1 / 60);
  check('a hide behind her back is not a witnessed entry', h.catches() === 0 && !h.ai.isAwake());
  h.dispose();
}

// A full-height wall blocks the witnessed-entry sightline.
{
  const wall: AABB = { minX: -2, maxX: 2, minY: 0, maxY: 3, minZ: 1.35, maxZ: 1.55 };
  const h = harness(Math.PI, [wall]);
  hide(h.player);
  for (let i = 0; i < 60; i++) h.ai.update(1 / 60);
  check('a wall prevents bed-hide discovery', h.catches() === 0 && !h.ai.isAwake());
  h.dispose();
}

// An unwitnessed hide is later discovered when she comes close and looks into the bed (6 m).
{
  const h = harness(0); // facing +z, back to the bed at the origin
  hide(h.player);
  for (let i = 0; i < 60; i++) h.ai.update(1 / 60);
  check('an unwitnessed hide draws no pursuit', h.catches() === 0 && !h.ai.isAwake() && !h.ai.bedPursuit);
  // Looking at the bed from beyond the notice range still does nothing.
  h.ai.loco.place({ x: 0, y: 0, z: 8 }, Math.PI);
  h.ai.loco.lookAt(Math.PI, 0);
  for (let i = 0; i < 60; i++) h.ai.update(1 / 60);
  check('looking into the bed from 8 m does not notice the hidden player',
    h.catches() === 0 && !h.ai.bedPursuit);
  // Inside 6 m, facing the bed: the close-range peek starts the pursuit and the catch.
  h.ai.loco.place({ x: 0, y: 0, z: 4.5 }, Math.PI);
  h.ai.loco.lookAt(Math.PI, 0);
  let noticed = false;
  for (let i = 0; i < 60 * 8 && h.catches() === 0; i++) {
    h.ai.update(1 / 60);
    if (h.ai.bedPursuit) noticed = true;
  }
  check('a close-range look into the bed notices the hidden player', noticed);
  check('and the unwitnessed hide ends in a bed catch', h.catches() === 1, `${h.catches()} catch`);
  h.dispose();
}

// --- Wardrobe: witnessed front entry, square-on anchor, door-side catch ------
const wardrobeStart = new Vector3(4, 0, -3.5); // 3.5 m in front of the doors, facing +Z
{
  const h = harness(0, [], wardrobeStart);
  check('no wardrobe anchor while the player is not hidden', h.ai.getWardrobeKillAnchor() === null);
  hide(h.player, wardrobe);
  check('a witnessed wardrobe entry starts a pursuit', h.ai.wardrobePursuit !== null);
  const pose = h.ai.getWardrobeKillAnchor();
  check(
    'wardrobe catch stages her square-on 0.95 m in front of the pocket',
    pose !== null &&
      Math.abs(pose.anchor.x - 4) < 1e-6 &&
      Math.abs(pose.anchor.y) < 1e-6 &&
      Math.abs(pose.anchor.z - (wardrobe.eye!.z - WARDROBE_ANCHOR_DISTANCE)) < 1e-6 &&
      Math.abs(pose.yaw) < 1e-6,
    pose
      ? `anchor ${pose.anchor.x.toFixed(2)},${pose.anchor.y.toFixed(2)},${pose.anchor.z.toFixed(2)} yaw ${pose.yaw.toFixed(3)}`
      : 'none',
  );
  for (let i = 0; i < 60 * 8 && h.catches() === 0; i++) h.ai.update(1 / 60);
  const her = h.ai.getPosition();
  const horizontal = Math.hypot(her.x - h.player.pos.x, her.z - h.player.pos.z);
  check('a witnessed wardrobe entry produces a catch', h.catches() === 1, `${h.catches()} catch`);
  check('wardrobe catch lands within reach of the doors', horizontal <= WARDROBE_CATCH_RANGE,
    `${horizontal.toFixed(2)} m`);
  check('wardrobe catch comes from the door side, not through the back', her.z < 0,
    `her z ${her.z.toFixed(2)}`);
  h.ai.update(1 / 60);
  check('wardrobe catch is emitted only once', h.catches() === 1, `${h.catches()} catches`);
  globalBus.emit('player:hidden', { hidden: false, spotId: wardrobe.id });
  check('leaving hiding clears the wardrobe anchor', h.ai.getWardrobeKillAnchor() === null);
  h.dispose();
}

// A wardrobe turned to face +X stages her on +X and turned back toward the doors.
{
  const turned: HidingSpotRef = {
    id: 'turned',
    position: new Vector3(10, 1.06, 10),
    kind: 'wardrobe',
    floorY: 0,
    front: new Vector3(1, 0, 0),
    stand: new Vector3(10.8, 0, 10),
    eye: new Vector3(10, 1.35, 10),
  };
  const h = harness(0, [], new Vector3(-5, 0, -5), [turned]);
  hide(h.player, turned);
  const pose = h.ai.getWardrobeKillAnchor();
  check(
    'a turned wardrobe anchor follows its front and faces the doors',
    pose !== null &&
      Math.abs(pose.anchor.x - (10 + WARDROBE_ANCHOR_DISTANCE)) < 1e-6 &&
      Math.abs(pose.anchor.z - 10) < 1e-6 &&
      Math.abs(pose.yaw + Math.PI / 2) < 1e-6,
    pose ? `anchor ${pose.anchor.x.toFixed(2)},${pose.anchor.z.toFixed(2)} yaw ${pose.yaw.toFixed(3)}` : 'none',
  );
  h.dispose();
}

// Facing away is not witnessing a wardrobe hide either.
{
  const h = harness(Math.PI, [], wardrobeStart);
  hide(h.player, wardrobe);
  for (let i = 0; i < 60; i++) h.ai.update(1 / 60);
  check('a wardrobe hide behind her back is not witnessed',
    h.catches() === 0 && !h.ai.isAwake() && !h.ai.wardrobePursuit);
  h.dispose();
}

// A full-height wall blocks the wardrobe sightline.
{
  const wall: AABB = { minX: 2.5, maxX: 5.5, minY: 0, maxY: 3, minZ: -2.0, maxZ: -1.8 };
  const h = harness(0, [wall], wardrobeStart);
  hide(h.player, wardrobe);
  for (let i = 0; i < 60; i++) h.ai.update(1 / 60);
  check('a wall prevents wardrobe discovery', h.catches() === 0 && !h.ai.isAwake() && !h.ai.wardrobePursuit);
  h.dispose();
}

// An unwitnessed wardrobe hide is later noticed when she comes close and looks at the doors (6 m).
{
  const h = harness(Math.PI, [], wardrobeStart); // facing away
  hide(h.player, wardrobe);
  for (let i = 0; i < 60; i++) h.ai.update(1 / 60);
  check('an unwitnessed wardrobe hide draws no pursuit',
    h.catches() === 0 && !h.ai.isAwake() && !h.ai.wardrobePursuit);
  // Looking at the doors from 8.5 m still does nothing.
  h.ai.loco.place({ x: 4, y: 0, z: -8.5 }, 0);
  h.ai.loco.lookAt(0, 0);
  for (let i = 0; i < 60; i++) h.ai.update(1 / 60);
  check('looking at the wardrobe from 8.5 m does not notice the hidden player',
    h.catches() === 0 && !h.ai.wardrobePursuit);
  // Inside 6 m, facing the doors: the close-range peek starts the pursuit and the catch.
  h.ai.loco.place({ x: 4, y: 0, z: -4.5 }, 0);
  h.ai.loco.lookAt(0, 0);
  let noticed = false;
  for (let i = 0; i < 60 * 8 && h.catches() === 0; i++) {
    h.ai.update(1 / 60);
    if (h.ai.wardrobePursuit) noticed = true;
  }
  check('a close-range look at the wardrobe notices the hidden player', noticed);
  check('the unwitnessed wardrobe hide ends in a catch', h.catches() === 1, `${h.catches()} catch`);
  h.dispose();
}

// Leaving before she arrives cancels the wardrobe catch.
{
  const h = harness(0, [], wardrobeStart);
  hide(h.player, wardrobe);
  check('leaving test starts with a live wardrobe pursuit', h.ai.wardrobePursuit !== null);
  globalBus.emit('player:hidden', { hidden: false, spotId: wardrobe.id });
  h.player.pos.set(4, 1.62, -9.5); // behind her, too far to reach in the run
  for (let i = 0; i < 60 * 2; i++) h.ai.update(1 / 60);
  check('leaving hiding cancels the wardrobe catch', h.catches() === 0, `${h.catches()} catch`);
  h.dispose();
}

// The catch must come from the door side. Put her behind the cabinet with the pursuit live and
// step a few frames: she is close enough and looking at it, but the front-side gate refuses.
{
  const h = harness(0, [], wardrobeStart);
  hide(h.player, wardrobe);
  h.ai.loco.place({ x: 4, y: 0, z: 0.6 }, Math.PI);
  h.ai.loco.lookAt(Math.PI, 0);
  for (let i = 0; i < 3; i++) h.ai.update(1 / 60);
  const her = h.ai.getPosition();
  check('a wardrobe catch cannot land from behind the cabinet',
    h.catches() === 0 && her.z > 0.25, `${h.catches()} catch, her z ${her.z.toFixed(2)}`);
  h.dispose();
}

// Leaving before she arrives cancels the special catch rather than retaining hidden-player knowledge.
{
  const h = harness();
  hide(h.player);
  globalBus.emit('player:hidden', { hidden: false, spotId: bed.id });
  h.player.pos.set(8, 1.62, 8);
  for (let i = 0; i < 60 * 3; i++) h.ai.update(1 / 60);
  check('leaving hiding cancels the bed catch', h.catches() === 0);
  h.dispose();
}

// The close-up owns the only exception to ordinary skinned-mesh culling, and must restore every flag.
{
  const root = new Group();
  const hip = new Object3D();
  hip.name = 'CC_Base_Hip_02';
  const head = new Object3D();
  head.name = 'CC_Base_Head_038';
  head.position.set(0, 1.5, 0);
  root.add(hip, head);
  const normallyCulled = new SkinnedMesh(new BufferGeometry(), new MeshBasicMaterial());
  normallyCulled.frustumCulled = true;
  const alreadyUnculled = new SkinnedMesh(new BufferGeometry(), new MeshBasicMaterial());
  alreadyUnculled.frustumCulled = false;
  const sword = new Object3D();
  sword.name = 'daayan.sword';
  sword.visible = true;
  root.add(normallyCulled, alreadyUnculled, sword);
  const player = new FakePlayer();
  const track = new VectorKeyframeTrack('CC_Base_Hip_02.position', [0, 1], [0, 0, 0, 0, 0, 0]);
  const walk = new AnimationClip('walk', 1, [track]);
  const ai = new DaayanAI({
    getRoot: () => root,
    getClips: () => [walk],
    player: player as unknown as FPController,
    obstacles: [],
    floors,
    hidingSpots: [bed, wardrobe],
    start: { position: new Vector3(0, 0, 3), yaw: Math.PI },
    overrides: { wakeOnTrigger: true, debug: false },
  });
  ai.setKillClip(new AnimationClip('standing-kill', 1, [track]));
  ai.setBedKillClip(new AnimationClip('bed-kill', 1, [track]));
  ai.setWardrobeKillClip(new AnimationClip('wardrobe-kill', 1, [track]));
  ai.update(1 / 60);
  check('kill clips bind to the real skinned rig',
    ai.hasKillClip() && ai.hasBedKillClip() && ai.hasWardrobeKillClip());
  check('under-bed close-up can start', ai.beginBedKill({ x: 0, y: 0, z: -1.05 }, 0));
  check('close-up disables skinned-mesh culling', !normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
  check('under-bed close-up hides the sword', !sword.visible);
  ai.endKill();
  check('end restores each original culling flag', normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
  check('end restores the sword after under-bed jumpscare', sword.visible);
  check('standing close-up still starts with the sole mixer', ai.beginKill({ x: 0, y: 0, z: -0.65 }, 0));
  check('standing close-up keeps the sword visible', sword.visible);
  check('standing close-up receives the same visibility protection',
    !normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
  ai.endKill();
  check('wardrobe close-up starts at its fixed anchor', ai.beginWardrobeKill({ x: 0, y: 0, z: -0.95 }, 0));
  check('wardrobe close-up receives the same visibility protection',
    !normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
  const look = ai.getKillLookTarget();
  check('wardrobe camera follows her animated head, not her standing eye',
    Math.abs(look.y - 1.5) < 1e-6 && Math.abs(look.z + 0.95) < 1e-6,
    `y ${look.y.toFixed(3)}, z ${look.z.toFixed(2)}`);
  ai.endKill();
  check('end restores each original culling flag after the wardrobe close-up',
    normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
  const eye = ai.getKillLookTarget();
  check('back on her feet the look target returns to her eye', Math.abs(eye.y - 1.62) < 1e-6,
    `y ${eye.y.toFixed(3)}`);
  ai.resetToStart();
  check('reset restores each original culling flag', normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
  ai.beginBedKill({ x: 0, y: 0, z: -1.05 }, 0);
  check('reset restores sword after under-bed catch', !sword.visible);
  ai.resetToStart();
  check('reset restores each original culling flag', normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
  check('reset restores sword visibility', sword.visible);
  ai.beginBedKill({ x: 0, y: 0, z: -1.05 }, 0);
  ai.dispose();
  check('dispose restores each original culling flag', normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
  check('dispose restores sword visibility', sword.visible);
}

console.log(failures === 0 ? '\nUNDER-BED AI OK' : `\n${failures} UNDER-BED CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
