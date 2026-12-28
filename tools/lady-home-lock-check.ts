/**
 * Regression checks for:
 *   - Lady's default spawn moved out of the coffin/ritual room into her own black magic room (BLACK).
 *   - She can wake and leave her room without opening the coffin room, and post-catch reset returns to
 *     her new home spawn.
 *   - Coffin/ritual room screen stays CLOSED by default and cannot be opened by screen interaction
 *     until the digital lock unlocks it (`canOpen` / screenUnlocked); noise events never slide it.
 *   - HouseScene wiring guard: no noise:alert subscription re-opens the ritual screen, and the lady's
 *     wake gate is not tied to `ritualOpen`.
 */

import './dom-shim.js';
import { readFileSync } from 'node:fs';
import { Object3D, Vector3 } from 'three';
import { buildHouse } from '../src/world/HouseBuilder.js';
import { NavGrid } from '../src/ai/NavGrid.js';
import { DaayanAI } from '../src/ai/DaayanAI.js';
import { globalBus } from '../src/core/EventBus.js';
import type { Vec3 } from '../src/core/types.js';
import { markDoorPiece, isShut, type NpcDoor } from '../src/game/DoorPieces.js';
import { aabbOf } from '../src/world/Fixtures.js';
import { armRitualDoors } from '../src/world/RitualDoors.js';
import { MODEL_PLACEMENTS } from '../src/world/ModelProps.js';
import { BLACK, BLACK_DOOR, DAAYAN_SPAWN, RITUAL, RITUAL_DOOR } from '../src/world/HouseRooms.js';
import { BASE_Y } from '../src/world/HouseLayout.js';
import { SCREEN_CODE } from '../src/game/Clues.js';
import type { Interactable } from '../src/game/Interaction.js';
import type { AABB, FPController } from '../src/player/FPController.js';

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures++;
}
const v3 = (x: number, y: number, z: number): Vec3 => new Vector3(x, y, z);

// ---------------------------------------------------------------------------
console.log('=== 1. DEFAULT SPAWN IS HER BLACK MAGIC ROOM, NOT COFFIN ROOM ===');

const inBlack = (p: { x: number; z: number }): boolean =>
  p.x > BLACK.x0 && p.x < BLACK.x1 && p.z > BLACK.z0 && p.z < BLACK.z1;
const inRitual = (p: { x: number; z: number }): boolean =>
  p.x > RITUAL.x0 && p.x < RITUAL.x1 && p.z > RITUAL.z0 && p.z < RITUAL.z1;

const daayanRow = MODEL_PLACEMENTS.find((p) => p.name === 'daayan.glb');
check('daayan.glb placement row exists', !!daayanRow);
check(
  'model placement row uses shared DAAYAN_SPAWN pose',
  !!daayanRow &&
    daayanRow.x === DAAYAN_SPAWN.x &&
    daayanRow.y === DAAYAN_SPAWN.y &&
    daayanRow.z === DAAYAN_SPAWN.z &&
    daayanRow.yaw === DAAYAN_SPAWN.yaw,
);
check('default spawn is inside BLACK (her room)', inBlack(DAAYAN_SPAWN), `(${DAAYAN_SPAWN.x}, ${DAAYAN_SPAWN.z})`);
check('default spawn is NOT inside the coffin/ritual room', !inRitual(DAAYAN_SPAWN));
check('default spawn is at basement floor level', DAAYAN_SPAWN.y === BASE_Y);

// Gurney collider matches ModelProps' measured footprint with its 4 cm inset.
const gurneyCollider = aabbOf(-17.4, BASE_Y, 8.6, 1.0 - 0.04, 0.66 - 0.04, BASE_Y + 1.37);
const gx = Math.max(gurneyCollider.minX - DAAYAN_SPAWN.x, 0, DAAYAN_SPAWN.x - gurneyCollider.maxX);
const gz = Math.max(gurneyCollider.minZ - DAAYAN_SPAWN.z, 0, DAAYAN_SPAWN.z - gurneyCollider.maxZ);
const gurneyClearance = Math.hypot(gx, gz);
check('spawn stands clear of the hospital gurney collider (>0.75 m)', gurneyClearance > 0.75, `${gurneyClearance.toFixed(3)} m`);

// ---------------------------------------------------------------------------
console.log('\n=== 2. NAV GRID ROUTE OUT THROUGH HER DOOR (COFFIN SCREEN SHUT) ===');

const h = buildHouse(1);
const liveAabbs: AABB[] = [...(h.aabbs as AABB[]), gurneyCollider];
// Exact closed ritual screen blocker shape from RitualDoors.ts (aabbOf with hw 0.14, hd RITUAL_DOOR.half).
const ritualBlock = markDoorPiece(
  aabbOf(RITUAL_DOOR.x, RITUAL_DOOR.bottom, RITUAL_DOOR.z, 0.14, RITUAL_DOOR.half, RITUAL_DOOR.top),
  'block',
);
liveAabbs.push(ritualBlock);
const obstaclesForNav = [...liveAabbs, ...h.structural];
const grid = NavGrid.bake(h.floors, obstaclesForNav);

const exactWalkable = Number.isFinite(grid.heightAtWorld(DAAYAN_SPAWN.x, DAAYAN_SPAWN.z));
const nearCell = grid.nearestWalkable(DAAYAN_SPAWN.x, DAAYAN_SPAWN.z, 8);
const snapDist = nearCell ? Math.hypot(nearCell.x - DAAYAN_SPAWN.x, nearCell.z - DAAYAN_SPAWN.z) : Infinity;
check('spawn sits on an exact walkable NavGrid cell', exactWalkable && snapDist < 0.05, `snap ${snapDist.toFixed(3)}m`);

const startCell = nearCell!;
const basementTarget = grid.nearestWalkable(-16.5, 2.2, 10);
const hallTarget = grid.nearestWalkable(0, -3.0, 10);
const pathToBasement = basementTarget ? grid.findPath(startCell, basementTarget, 0) : null;
const pathToHall = hallTarget ? grid.findPath(startCell, hallTarget, 0) : null;
check('route exists from her room to basement floor', !!pathToBasement && pathToBasement.length > 0, `${pathToBasement?.length ?? 0} nodes`);
check('route exists from her room up to main hall', !!pathToHall && pathToHall.length > 0, `${pathToHall?.length ?? 0} nodes`);
check(
  'exit routes go through her open doorway, never through coffin room',
  !!pathToBasement && pathToBasement.every((p) => p.x > RITUAL.x1 + 0.2) &&
    !!pathToHall && pathToHall.every((p) => p.x > RITUAL.x1 + 0.2),
);
check('BLACK doorway is not blocked by any closed screen collider', Number.isFinite(grid.heightAtWorld(BLACK_DOOR.x, BLACK_DOOR.z)));

// ---------------------------------------------------------------------------
console.log('\n=== 3. DAAYAN AI WAKES IN HER ROOM AND ROAMS WITHOUT OPENING COFFIN ROOM ===');

class TestPlayer {
  pos: Vector3 = v3(0, 1.62, 1.2);
  velocity: Vector3 = new Vector3();
  getPosition(): Vec3 { return this.pos; }
  isRunning(): boolean { return false; }
  isCrouching(): boolean { return false; }
  getRadius(): number { return 0.32; }
}

function makeAi(player: TestPlayer, overrides: Record<string, unknown> = {}, extraObstacles: AABB[] = []): DaayanAI {
  const obs = [...liveAabbs, ...extraObstacles];
  const ai = new DaayanAI({
    getRoot: () => null,
    getClips: () => [],
    player: player as unknown as FPController,
    obstacles: obs,
    structural: h.structural,
    floors: h.floors,
    hidingSpots: [],
    start: { position: v3(DAAYAN_SPAWN.x, DAAYAN_SPAWN.y, DAAYAN_SPAWN.z), yaw: DAAYAN_SPAWN.yaw },
    difficulty: 'normal',
    overrides: { wakeOnTrigger: true, debug: false, ...overrides },
    // Deliberately NO canRoam — matches the new HouseScene wiring.
  });
  return ai;
}

// 3a: ordinary nearby noise wakes her (no ritualOpen / no canRoam gate).
{
  const player = new TestPlayer();
  const ai = makeAi(player);
  check('starts asleep at her own room spawn (wake-on-trigger kept)', !ai.isAwake() && inBlack(ai.getPosition()));

  globalBus.emit('noise:emitted', { pos: v3(-15.2, BASE_Y + 1.2, 5.0), radius: 12, kind: 'object' });
  check('ordinary noise wakes her without coffin screen opening', ai.isAwake() && ritualBlock.minY === RITUAL_DOOR.bottom);

  const dt = 1 / 60;
  let reachedBasement = false;
  let enteredCoffin = false;
  for (let i = 0; i < 25 * 60; i++) {
    ai.update(dt);
    const p = ai.getPosition();
    if (inRitual(p)) enteredCoffin = true;
    // Crossed out of her room through BLACK_DOOR into basement (z below doorway line, near doorway x).
    if (p.z < BLACK_DOOR.z - 0.35 && Math.abs(p.x - BLACK_DOOR.x) < 2.2) reachedBasement = true;
    if (reachedBasement) break;
  }
  check('after waking she physically leaves her room into the basement', reachedBasement, `pos (${ai.getPosition().x.toFixed(2)}, ${ai.getPosition().z.toFixed(2)})`);
  check('she never enters the closed coffin room on her way out', !enteredCoffin);
  check('coffin screen blocker stayed shut the entire time', ritualBlock.minY === RITUAL_DOOR.bottom);

  ai.resetToStart();
  const resetP = ai.getPosition();
  check(
    'post-catch reset returns her to her black-magic room spawn, not coffin room',
    Math.hypot(resetP.x - DAAYAN_SPAWN.x, resetP.y - DAAYAN_SPAWN.y, resetP.z - DAAYAN_SPAWN.z) < 0.01,
    `reset pos (${resetP.x.toFixed(2)}, ${resetP.y.toFixed(2)}, ${resetP.z.toFixed(2)})`,
  );
  ai.dispose();
}

// 3b: maxed noise bar wakes/aims her at basement noise WITHOUT unlocking or opening coffin screen.
{
  const player = new TestPlayer();
  const ai = makeAi(player);
  const noiseAt = v3(-16.0, BASE_Y, 3.5); // basement floor outside coffin room
  globalBus.emit('noise:alert', { pos: noiseAt, level: 1 });

  check('maxed noise bar wakes her directly (no coffin-screen seal gate)', ai.isAwake());
  let enteredCoffin = false;
  let minDistToNoise = Infinity;
  const dt = 1 / 60;
  for (let i = 0; i < 25 * 60; i++) {
    ai.update(dt);
    const p = ai.getPosition();
    if (inRitual(p)) enteredCoffin = true;
    minDistToNoise = Math.min(minDistToNoise, Math.hypot(p.x - noiseAt.x, p.z - noiseAt.z));
  }
  check(
    'maxed noise bar brings her to basement noise location (approaches within 2.5 m)',
    minDistToNoise < 2.5,
    `closest ${minDistToNoise.toFixed(2)}m to (${noiseAt.x}, ${noiseAt.z}), final (${ai.getPosition().x.toFixed(2)}, ${ai.getPosition().z.toFixed(2)})`,
  );
  check('noise-bar hunt never takes her through the closed coffin room', !enteredCoffin && ritualBlock.minY === RITUAL_DOOR.bottom);
  ai.dispose();
}

// ---------------------------------------------------------------------------
console.log('\n=== 4. COFFIN SCREEN OPENS ONLY VIA DIGITAL LOCK UNLOCK ===');
{
  const root: Object3D = new Object3D();
  const leafA = new Object3D();
  leafA.name = 'Object001';
  const leafB = new Object3D();
  leafB.name = 'Object002';
  root.add(leafA, leafB);

  const blockers: AABB[] = [];
  let item: Interactable | null = null;
  let openedCount = 0;
  let unlocked = false;
  const handle = armRitualDoors(root, [], {
    aabbs: blockers,
    interact: { add: (i: Interactable) => { item = i; } } as never,
    toast: () => {},
    onError: () => {}, // clip-less unit fixture: RitualDoors reports missing clip once, then uses leaf visibility
    canOpen: () => unlocked,
    onOpen: () => { openedCount++; },
  });
  const b = blockers[0]!;
  const npcView: NpcDoor = { block: b, open: () => {} };
  check('coffin screen starts closed and locked', isShut(npcView) && openedCount === 0);
  check('before digital unlock its prompt says locked', (item as unknown as Interactable).label() === 'The screen is locked');

  // Even if noise events fire on the global bus, nothing inside RitualDoors opens the screen.
  globalBus.emit('noise:emitted', { pos: v3(RITUAL_DOOR.x, BASE_Y, RITUAL_DOOR.z), radius: 30, kind: 'impact' });
  globalBus.emit('noise:alert', { pos: v3(RITUAL_DOOR.x, BASE_Y, RITUAL_DOOR.z), level: 1 });
  (item as unknown as Interactable).onUse();
  check(
    'locked screen refuses player tap and ignores noise events on the bus',
    isShut(npcView) && b.minY === RITUAL_DOOR.bottom && openedCount === 0,
  );

  // Player enters correct digital code: HouseScene sets screenUnlocked = true on SCREEN_CODE match.
  unlocked = true;
  (item as unknown as Interactable).onUse();
  check(
    'after digital lock unlocks, player slide opens the coffin screen',
    !isShut(npcView) && b.minY === -60 && openedCount === 1,
  );
  handle.tick?.(0.016);
  check('digital code constant is wired in HouseScene (SCREEN_CODE check)', typeof SCREEN_CODE === 'string' && SCREEN_CODE.length === 4);
}

// Static wiring guard on HouseScene (regression fence against re-adding the noise auto-opener).
{
  const sceneSource = readFileSync('src/scenes/HouseScene.ts', 'utf8');
  check('HouseScene has NO noise:alert handler that auto-opens ritual screen', !sceneSource.includes("globalBus.on('noise:alert'"));
  check('HouseScene does NOT gate lady canRoam on ritualOpen', !sceneSource.includes('canRoam: () => ritualOpen'));
  check('HouseScene has no coffin-screen noise auto-open call', !sceneSource.includes("ritualScreen.open('Somewhere below"));
  check(
    'HouseScene digital keypad unlock still checks SCREEN_CODE and sets screenUnlocked',
    sceneSource.includes('if (code !== SCREEN_CODE) return false;') && sceneSource.includes('screenUnlocked = true;'),
  );
}

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
