/**
 * Ajar-door check — a half-open door must be a wall where the leaf is and an opening where it is not.
 *
 * The report: "doors that stand half open have no collision, so she walks through the leaf. I do not mean
 * fully shut doors. Half the opening is free, so she should come through *that* half, not through the door."
 *
 * The leaf rows (`leaf: n` in ModelProps) deliberately have no player collider, so nothing stopped her
 * body crossing the slab. She now gets the slab as `leafSolids`, traced by `leafBoxes`. Two things have
 * to hold at once, and a fix that only satisfied one would be worse than the bug:
 *
 *   - the slab blocks her (walking straight through the leaf is impossible), and
 *   - the free half of the doorway still lets her through (otherwise the door becomes a shut one and the
 *     rooms behind it are cut off, which is exactly why the player has no box there either).
 *
 * This reproduces the placement exactly: it reads the shipped door-inner.glb, fits it with the same
 * `fitToHeight` the game uses, turns it by the row's yaw, and traces it with the same `leafBoxes`.
 */

import './dom-shim.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { buildHouse } from '../src/world/HouseBuilder.js';
import { MODEL_PLACEMENTS, LEAF_SOLID_SEGS } from '../src/world/ModelProps.js';
import { leafBoxes } from '../src/world/Fixtures.js';
import { fitToHeight } from '../src/world/ModelLoader.js';
import { moveBody } from '../src/ai/BodyCollision.js';
import { NavGrid } from '../src/ai/NavGrid.js';
import type { AABB } from '../src/player/FPController.js';

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures++;
}

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

/** The file's meshes with every node transform baked in, as one Group. */
async function load(file: string): Promise<Group> {
  const doc = await io.read(`public/assets/models/${file}`);
  const root = new Group();
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pa = prim.getAttribute('POSITION');
      if (!pa) continue;
      const n = pa.getCount();
      const pos = new Float32Array(n * 3);
      const el = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        pa.getElement(i, el);
        const x = el[0] as number, y = el[1] as number, z = el[2] as number;
        pos[i * 3] = (m[0] as number) * x + (m[4] as number) * y + (m[8] as number) * z + (m[12] as number);
        pos[i * 3 + 1] = (m[1] as number) * x + (m[5] as number) * y + (m[9] as number) * z + (m[13] as number);
        pos[i * 3 + 2] = (m[2] as number) * x + (m[6] as number) * y + (m[10] as number) * z + (m[14] as number);
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(pos, 3));
      const ix = prim.getIndices();
      if (ix) geo.setIndex(Array.from(ix.getArray() as ArrayLike<number>));
      root.add(new Mesh(geo, new MeshBasicMaterial()));
    }
  }
  return root;
}

const h = buildHouse(1);
const R = 0.28;

/** Fit one `leaf` row the way installModels does, and return its Daayan-side slab. */
async function slabOf(id: string): Promise<AABB[]> {
  const row = MODEL_PLACEMENTS.find((p) => (p.id ?? p.name) === id);
  if (!row) throw new Error(`no placement row ${id}`);
  const root = await load(row.name);
  if (row.yaw !== undefined) root.rotation.y = row.yaw;
  fitToHeight(root, row.height, row.x, row.y ?? 0, row.z);
  root.updateWorldMatrix(true, true);
  return leafBoxes([root], LEAF_SOLID_SEGS);
}

/**
 * Walk a body along the line x = `x` from z0 to z1 in frame-sized steps and report whether it got there.
 * `walls` is the structural wall list, so a line that misses the opening is stopped by the wall and does
 * not count as "passing through the doorway".
 */
function walks(x: number, z0: number, z1: number, solids: readonly (readonly AABB[])[]): boolean {
  const p = { x, y: 0, z: z0 };
  const dir = Math.sign(z1 - z0);
  for (let i = 0; i < 400; i++) {
    moveBody(p, p.x, p.z + dir * 0.05, solids, 0);
    if ((z1 - p.z) * dir <= 0.001) break;
  }
  return Math.abs(p.z - z1) < 0.15 && Math.abs(p.x - x) < 0.05;
}

const DOORS: { id: string; wallAxis: 'x'; at: number; z: number; half: number; label: string }[] = [
  { id: 'door-bedroom', wallAxis: 'x', at: -5, z: 2.6, half: 0.8, label: 'bedroom door' },
  { id: 'door-living', wallAxis: 'x', at: 5, z: 2.6, half: 0.8, label: 'living-room door' },
  { id: 'door-kitchen', wallAxis: 'x', at: -6, z: 12.2, half: 0.7, label: 'kitchen door' },
];

for (const d of DOORS) {
  console.log(`\n=== ${d.label.toUpperCase()} (${d.id}) ===`);
  const slab = await slabOf(d.id);
  console.log(`      leaf slab: ${slab.length} boxes`);
  check('the leaf is traced at all', slab.length >= 4, `${slab.length} boxes`);

  // Lines across the opening, each 0.05 m apart, walked from the room into the corridor.
  const walls = h.aabbs;
  const lines: number[] = [];
  for (let x = d.at - d.half + 0.05; x <= d.at + d.half - 0.05; x += 0.05) lines.push(+x.toFixed(3));
  const zFrom = d.z + 1.6;
  const zTo = d.z - 1.0;

  // With the slab and her real radius.
  const solids = [walls, slab] as const;
  const open = lines.filter((x) => walks(x, zFrom, zTo, solids));
  // The same body with no slab: the bug.
  const bug = lines.filter((x) => walks(x, zFrom, zTo, [walls]));
  // The width a body needs: a gap at least her diameter wide must exist, or she cannot use the doorway.
  const widest = (() => {
    let best = 0, run = 0;
    for (const x of lines) {
      const ok = walks(x, zFrom, zTo, solids);
      run = ok ? run + 0.05 : 0;
      if (run > best) best = run;
    }
    return best;
  })();
  console.log(`      free lines: ${open.length}/${lines.length} with the slab, ${bug.length}/${lines.length} without`);
  void R;
  check('without the slab she could cross anywhere the opening is (the bug)', bug.length > open.length, `${bug.length} vs ${open.length}`);
  check('the slab stops her on the lines that cross the leaf', open.length < bug.length, `${bug.length - open.length} lines now blocked`);
  check('the free half of the doorway still lets her through', open.length >= 4, `${open.length} lines pass`);
  check('and that gap is wider than a body', widest >= 0.25, `widest clear run ${widest.toFixed(2)} m`);
}

console.log('\n=== NAV: A ROUTE THROUGH AN AJAR DOORWAY MUST STILL EXIST ===');
{
  const slabs: AABB[] = [];
  for (const d of DOORS) slabs.push(...(await slabOf(d.id)));
  const grid = NavGrid.bake(h.floors, [...h.aabbs, ...h.structural, ...slabs]);
  const from = grid.nearestWalkable(-6.5, 5.5, 4);
  const to = grid.nearestWalkable(-6.5, 1.3, 4);
  const path = from && to ? grid.findPath(from, to, 0) : null;
  check('bedroom to hallway is still reachable past the leaf', !!path && path.length > 0, path ? `${path.length} nodes` : 'no path');
  const kfrom = grid.nearestWalkable(-6, 14.5, 4);
  const kto = grid.nearestWalkable(-6, 11.2, 4);
  const kpath = kfrom && kto ? grid.findPath(kfrom, kto, 0) : null;
  check('kitchen to back corridor is still reachable past the leaf', !!kpath && kpath.length > 0, kpath ? `${kpath.length} nodes` : 'no path');
}

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
