/** Under-bed discovery and catch checks, using the real AI and navigation stack. */
import './dom-shim.js';
import {
  AnimationClip, BufferGeometry, Group, MeshBasicMaterial, Object3D, SkinnedMesh, Vector3,
  VectorKeyframeTrack,
} from 'three';
import { DaayanAI, BED_CATCH_RANGE } from '../src/ai/DaayanAI.js';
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

const bed = { id: 'bed', position: new Vector3(0, 0.48, 0), kind: 'bed' as const };
const wardrobe = { id: 'wardrobe', position: new Vector3(4, 0.48, 0), kind: 'wardrobe' as const };
const floors = [{ x0: -10, x1: 10, z0: -10, z1: 10, y: 0, kind: 'room' as const }];

function harness(yaw = Math.PI, obstacles: AABB[] = []) {
  const player = new FakePlayer();
  const ai = new DaayanAI({
    getRoot: () => null,
    getClips: () => [],
    player: player as unknown as FPController,
    obstacles,
    floors,
    hidingSpots: [bed, wardrobe],
    start: { position: new Vector3(0, 0, 3), yaw },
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

function hide(player: FakePlayer, spot = bed): void {
  player.pos.set(spot.position.x, 0.27, spot.position.z);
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

// Wardrobes never enter the special under-bed pursuit.
{
  const h = harness();
  hide(h.player, wardrobe);
  for (let i = 0; i < 60; i++) h.ai.update(1 / 60);
  check('wardrobe hiding keeps its existing rules', h.catches() === 0 && !h.ai.isAwake());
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
  root.add(hip);
  const normallyCulled = new SkinnedMesh(new BufferGeometry(), new MeshBasicMaterial());
  normallyCulled.frustumCulled = true;
  const alreadyUnculled = new SkinnedMesh(new BufferGeometry(), new MeshBasicMaterial());
  alreadyUnculled.frustumCulled = false;
  root.add(normallyCulled, alreadyUnculled);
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
  ai.update(1 / 60);
  check('kill clips bind to the real skinned rig', ai.hasKillClip() && ai.hasBedKillClip());
  check('under-bed close-up can start', ai.beginBedKill({ x: 0, y: 0, z: -1.05 }, 0));
  check('close-up disables skinned-mesh culling', !normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
  ai.endKill();
  check('end restores each original culling flag', normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
  check('standing close-up still starts with the sole mixer', ai.beginKill({ x: 0, y: 0, z: -0.65 }, 0));
  check('standing close-up receives the same visibility protection',
    !normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
  ai.resetToStart();
  check('reset restores each original culling flag', normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
  ai.beginBedKill({ x: 0, y: 0, z: -1.05 }, 0);
  ai.dispose();
  check('dispose restores each original culling flag', normallyCulled.frustumCulled && !alreadyUnculled.frustumCulled);
}

console.log(failures === 0 ? '\nUNDER-BED AI OK' : `\n${failures} UNDER-BED CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
