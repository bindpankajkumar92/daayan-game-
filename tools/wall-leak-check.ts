/**
 * Wall-leak check — Daayan must not be able to walk through walls or shut doors.
 *
 * The report, translated: "she comes through walls and doors in some places".
 *
 * Two causes, both measured here rather than assumed:
 *
 *   1. **The nav grid is baked before the imported models land.** The hall's four walls are
 *      `modelCollision` runs: the shell draws them and a model-derived collider owns collision, which is
 *      pushed into the live `aabbs` array a few frames after the scene starts. The AI bakes its grid in
 *      its constructor, so the hall walls simply are not in it — a path can run straight through them,
 *      and her sight lines and hearing ignore them too. `House.structural` is the sealed backing those
 *      runs always had on paper; the AI is now handed it.
 *   2. **Nothing stops her body.** `Locomotion.update` integrates x/z straight at the next path node.
 *      A far-tier step is up to 0.5 s long (1.7 m at chase speed), which is wider than any wall, so one
 *      step can cross one. `moveBody` substeps the move and pushes her out of every collider.
 */

import './dom-shim.js';
import { buildHouse } from '../src/world/HouseBuilder.js';
import { ROOMS } from '../src/world/HouseRooms.js';
import { expandRun } from '../src/world/HouseLayout.js';
import { NavGrid } from '../src/ai/NavGrid.js';
import { moveBody } from '../src/ai/BodyCollision.js';
import type { AABB } from '../src/player/FPController.js';

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures++;
}

const h = buildHouse(1);

// ---------------------------------------------------------------------------
console.log('=== NAV GRID: THE HALL WALLS MUST BE SOLID TO HER ===');
{
  // Every cell along the centre line of every model-collision wall segment. A cell on the centre line is
  // 0.1 m from either face, well inside the 0.3 m inflation, so it must not be walkable.
  const samples: { x: number; y: number; z: number }[] = [];
  for (const room of ROOMS) {
    for (const run of room.walls) {
      if (run.modelCollision !== true) continue;
      for (const s of expandRun(run, room.floorY, room.floorY + room.height)) {
        // Only the part that reaches the ground: a header over a doorway does not stop a walker.
        if (s.y0 > room.floorY + 0.5) continue;
        const len = Math.hypot(s.x2 - s.x1, s.z2 - s.z1);
        const n = Math.max(1, Math.floor(len / 0.5));
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          samples.push({ x: s.x1 + (s.x2 - s.x1) * t, y: room.floorY, z: s.z1 + (s.z2 - s.z1) * t });
        }
      }
    }
  }
  const leaks = (boxes: readonly AABB[]): number => {
    const grid = NavGrid.bake(h.floors, boxes);
    return samples.filter((p) => Number.isFinite(grid.heightAtWorld(p.x, p.z))).length;
  };
  const before = leaks(h.aabbs);
  const after = leaks([...h.aabbs, ...h.structural]);
  console.log(`      ${samples.length} wall samples; walkable inside a wall: ${before} before, ${after} after`);
  check('the hall walls are the model-collision runs this test is about', samples.length > 20, `${samples.length} samples`);
  check('without the structural boxes the wall is a hole in her grid (the bug)', before > 0, `${before} leaking cells`);
  check('with the structural boxes no wall cell is walkable', after === 0, `${after} leaking cells`);
}

// ---------------------------------------------------------------------------
console.log('\n=== BODY: A STEP MUST NOT CARRY HER THROUGH A COLLIDER ===');
{
  const wall: AABB = { minX: -0.1, maxX: 0.1, minY: 0, maxY: 3, minZ: -5, maxZ: 5 };
  const R = 0.28;

  // Frame-sized steps, a chase at 60 Hz: 3.35 m/s * 1/60 s = 0.056 m.
  const a = { x: -2, y: 0, z: 0 };
  for (let i = 0; i < 200; i++) moveBody(a, a.x + 0.056, a.z, [[wall]]);
  check('walking into a wall stops at its face', a.x <= wall.minX - R + 1e-3 && a.x > wall.minX - R - 0.1, `stopped at x ${a.x.toFixed(3)}`);

  // A far-tier tick: 0.5 s at chase speed is 1.7 m in one go, wider than a wall is thick.
  const b = { x: -0.5, y: 0, z: 0 };
  moveBody(b, b.x + 1.7, b.z, [[wall]]);
  check('a 1.7 m far-tier step cannot hop a 0.2 m wall', b.x <= wall.minX - R + 1e-3, `ended at x ${b.x.toFixed(3)}`);

  // Sliding: pushing diagonally into a wall keeps the parallel component.
  const c = { x: -1, y: 0, z: 0 };
  for (let i = 0; i < 40; i++) moveBody(c, c.x + 0.04, c.z + 0.04, [[wall]]);
  check('she slides along a wall rather than sticking to it', c.z > 1.0, `z advanced to ${c.z.toFixed(2)}`);

  // A door that has opened drops below the world: it must no longer stop her.
  const door: AABB = { minX: -0.1, maxX: 0.1, minY: 0, maxY: 2.1, minZ: -0.8, maxZ: 0.8 };
  const d = { x: -1, y: 0, z: 0 };
  for (let i = 0; i < 60; i++) moveBody(d, d.x + 0.05, d.z, [[door]]);
  const stoppedAtShut = d.x < 0;
  door.minY = -60;
  door.maxY = -59.8;
  for (let i = 0; i < 60; i++) moveBody(d, d.x + 0.05, d.z, [[door]]);
  check('a shut door stops her', stoppedAtShut, `x ${(-1 + 0).toFixed(1)} -> stopped before it`);
  check('an opened door lets her through', d.x > 0.5, `x ${d.x.toFixed(2)}`);

  // Other storeys: a box entirely above her head, and one entirely below her feet, are not in her way.
  const above: AABB = { minX: -0.1, maxX: 0.1, minY: 3, maxY: 5, minZ: -5, maxZ: 5 };
  const below: AABB = { minX: 0.5, maxX: 0.7, minY: -3, maxY: -0.1, minZ: -5, maxZ: 5 };
  const e = { x: -1, y: 0, z: 0 };
  for (let i = 0; i < 80; i++) moveBody(e, e.x + 0.05, e.z, [[above, below]]);
  check('colliders on another storey do not stop her', e.x > 2.5, `x ${e.x.toFixed(2)}`);

  // Starting inside a collider must not shove her across the room: she may only walk out of it.
  const f = { x: 0, y: 0, z: 0 };
  const bigBox: AABB = { minX: -1, maxX: 1, minY: 0, maxY: 2, minZ: -1, maxZ: 1 };
  moveBody(f, 0, 0, [[bigBox]]);
  check('a start inside a collider is left where it is', f.x === 0 && f.z === 0, `at ${f.x}, ${f.z}`);
}

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
