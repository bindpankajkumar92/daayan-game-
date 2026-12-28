/**
 * Headless checks for Hiding.ts: spot metadata handed to the AI/cutscene, the wardrobe mask fade,
 * and the catch cutscene's hide/restore of the closed wardrobe model.
 *
 * Hiding only touches the DOM for its fixed silhouette element, so a tiny `document` that records
 * that one element's style is all this needs. The bus events let us see enter/leave/release without
 * a real scene.
 */
import './dom-shim.js';
import {
  Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Object3D, Vector3,
} from 'three';
import { globalBus } from '../src/core/EventBus.js';
import { armHiding } from '../src/world/Hiding.js';
import type { InteractionSystem } from '../src/game/Interaction.js';
import type { FPController } from '../src/player/FPController.js';

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures++;
}

interface FakeElement {
  id: string;
  style: Record<string, string>;
  removed: boolean;
  remove: () => void;
}
function makeElement(): FakeElement {
  const element: FakeElement = {
    id: '',
    style: { cssText: '' },
    removed: false,
    remove() {
      element.removed = true;
    },
  };
  return element;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const dist = (a: Vector3, b: Vector3): number => a.distanceTo(b);

const CLOSET_W = 0.9;
const CLOSET_H = 2.1179;
const CLOSET_D = 0.693;
const CLOSET_HALF_DEPTH = CLOSET_D / 2;

function makeCloset(x = 4.4, y = 0, z = 16.65, yaw = 0) {
  const root = new Group();
  root.position.set(x, y, z);
  root.rotation.y = yaw;
  const mesh = new Mesh(new BoxGeometry(CLOSET_W, CLOSET_H, CLOSET_D), new MeshBasicMaterial());
  mesh.position.y = CLOSET_H / 2;
  const detail = new Object3D();
  const knob = new Object3D();
  knob.visible = false; // a pre-hidden descendant must stay hidden across restore
  mesh.add(detail, knob);
  root.add(mesh);
  root.updateWorldMatrix(true, true);
  return { root, mesh, detail, knob };
}

function makeHarness() {
  const mask = makeElement();
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => mask,
    body: { appendChild: () => mask },
  };
  const start = new Vector3(2, 1.7, 12);
  const player = {
    position: start.clone(),
    facing: { x: 0.1, y: 0.4 },
    locked: false,
    warps: 0,
    warpTo(pos: Vector3, yaw: number): void {
      this.position.copy(pos);
      this.facing.y = yaw;
      this.warps++;
    },
    look(yaw: number, pitch: number): void {
      this.facing.x = pitch;
      this.facing.y = yaw;
    },
    setMovementLocked(locked: boolean): void {
      this.locked = locked;
    },
  };
  const entries = new Map<string, {
    id: string;
    verb: () => string;
    label: () => string | null;
    onUse: () => void;
  }>();
  const interact = {
    add: (entry: { id: string; verb: () => string; label: () => string | null; onUse: () => void }) => {
      entries.set(entry.id, entry);
    },
    remove: (id: string) => {
      entries.delete(id);
    },
  };
  const events: { hidden: boolean; spotId: string }[] = [];
  const off = globalBus.on('player:hidden', (payload) => {
    events.push({ hidden: payload.hidden, spotId: payload.spotId });
  });
  const handles = armHiding({
    player: player as unknown as FPController,
    interact: interact as unknown as InteractionSystem,
  });
  return { player, entries, handles, mask, events, start, off };
}

// --- Spot metadata from placed models and procedural boxes -------------------
{
  const h = makeHarness();
  const closet = makeCloset();
  h.handles.onPlaced('table.glb', new Group());
  check('non-hiding models register no spot', h.handles.getSpots().length === 0);
  h.handles.onPlaced('closet-old.glb', closet.root);

  const spots = h.handles.getSpots();
  const w = spots[0];
  check('closet-old registers one wardrobe spot', spots.length === 1 && w.kind === 'wardrobe');
  check('wardrobe floor comes from the fitted base', Math.abs(w.floorY) < 1e-4, `${w.floorY}`);
  check('closet front is its local -Z door face', dist(w.front, new Vector3(0, 0, -1)) < 1e-6,
    `${w.front.x.toFixed(2)},${w.front.y.toFixed(2)},${w.front.z.toFixed(2)}`);
  check('wardrobe stand point is 0.45 m in front of the doors on the floor',
    dist(w.stand, new Vector3(4.4, 0, 16.65 - CLOSET_HALF_DEPTH - 0.45)) < 1e-3,
    `${w.stand.x.toFixed(2)},${w.stand.y.toFixed(2)},${w.stand.z.toFixed(3)}`);
  check('wardrobe eye is the 1.35 m pocket', dist(w.eye, new Vector3(4.4, 1.35, 16.65)) < 1e-4,
    `${w.eye.x.toFixed(2)},${w.eye.y.toFixed(2)},${w.eye.z.toFixed(2)}`);
  check('wardrobe use stays the mid-height centre', dist(w.use, new Vector3(4.4, CLOSET_H / 2, 16.65)) < 1e-3,
    `${w.use.y.toFixed(3)}`);

  // A rotated upstairs wardrobe: front follows the root yaw, floor follows the storey.
  const turned = makeCloset(10, 3.5, 10, Math.PI / 2);
  h.handles.onPlaced('closet-old.glb', turned.root);
  const w2 = h.handles.getSpots()[1];
  check('rotated wardrobe front follows the root yaw', dist(w2.front, new Vector3(-1, 0, 0)) < 1e-6,
    `${w2.front.x.toFixed(2)},${w2.front.z.toFixed(2)}`);
  check('rotated wardrobe keeps its own storey floor',
    Math.abs(w2.floorY - 3.5) < 1e-4 && Math.abs(w2.stand.y - 3.5) < 1e-4 && Math.abs(w2.eye.y - 4.85) < 1e-4,
    `floor ${w2.floorY.toFixed(2)} stand.y ${w2.stand.y.toFixed(2)} eye.y ${w2.eye.y.toFixed(2)}`);
  check('rotated wardrobe stand point sits outside its rotated doors',
    dist(w2.stand, new Vector3(10 - CLOSET_HALF_DEPTH - 0.45, 3.5, 10)) < 1e-3,
    `${w2.stand.x.toFixed(3)},${w2.stand.z.toFixed(2)}`);

  w.front.set(0, 0, 5);
  w.stand.set(0, 0, 0);
  const fresh = h.handles.getSpots()[0];
  check('getSpots returns copies the caller cannot corrupt',
    dist(fresh.front, new Vector3(0, 0, -1)) < 1e-6 &&
      dist(fresh.stand, new Vector3(4.4, 0, 16.65 - CLOSET_HALF_DEPTH - 0.45)) < 1e-3);

  h.handles.addBox('bed-old.glb', 'bed', new Box3(new Vector3(-0.75, 0, -1.05), new Vector3(0.75, 0.68, 1.05)));
  const b = h.handles.getSpots()[2];
  check('procedural bed keeps the bed conventions',
    b.kind === 'bed' && dist(b.front, new Vector3(0, 0, -1)) < 1e-6 &&
      dist(b.use, new Vector3(0, 0.48, 0)) < 1e-6 && dist(b.stand, new Vector3(0, 0.48, 0)) < 1e-6 &&
      dist(b.eye, new Vector3(0, 0.27, 0)) < 1e-6 && Math.abs(b.floorY) < 1e-6,
    `use ${b.use.x.toFixed(2)},${b.use.y.toFixed(2)},${b.use.z.toFixed(2)} eye ${b.eye.y.toFixed(2)}`);
  h.off();
  h.handles.dispose();
}

// --- Wardrobe mask fade, token and catch-root hide/restore -------------------
{
  const h = makeHarness();
  const closet = makeCloset();
  h.handles.onPlaced('closet-old.glb', closet.root);
  const w = h.handles.getSpots()[0];
  const wEntry = h.entries.get(w.id)!;

  check('the wardrobe registers a hide interaction', wEntry !== undefined &&
    wEntry.verb() === 'hide' && wEntry.label() === 'Hide inside the wardrobe');
  wEntry.onUse();
  check('entering locks the player into the wardrobe pocket',
    h.handles.isHidden() && h.player.locked &&
      dist(h.player.position, new Vector3(4.4, 1.35, 16.65)) < 1e-4);
  check('wardrobe mask shows the side-frame silhouette',
    h.mask.style.display === 'block' && h.mask.style.opacity === '1' &&
      /linear-gradient\(to right/.test(h.mask.style.background));
  check('entering emits hidden true for the wardrobe spot',
    h.events.length === 1 && h.events[0]!.hidden === true && h.events[0]!.spotId === w.id);
  check('the active kind is reported to the catch code', h.handles.getActiveKind() === 'wardrobe');

  h.handles.releaseForCatch();
  check('releaseForCatch emits hidden false and leaves the player locked',
    !h.handles.isHidden() && h.handles.getActiveKind() === null && h.player.locked &&
      h.events.length === 2 && h.events[1]!.hidden === false);
  check('wardrobe catch fades the mask out instead of cutting it',
    h.mask.style.display === 'block' && h.mask.style.opacity === '0' &&
      h.mask.style.transition === 'opacity 0.12s linear');
  await sleep(520);
  check('the mask finishes its fade and resets for the next hide',
    h.mask.style.display === 'none' && h.mask.style.opacity === '1' &&
      h.mask.style.transition === 'none');

  // A pending fade timer must not hide the mask of a new hiding session.
  wEntry.onUse();
  check('re-entering shows the mask immediately',
    h.mask.style.display === 'block' && h.mask.style.opacity === '1' &&
      h.mask.style.transition === 'none');
  h.handles.releaseForCatch();
  await sleep(60);
  wEntry.onUse(); // back in before the fade timer fires
  await sleep(500);
  check('a stale fade timer cannot hide a new hiding session',
    h.handles.isHidden() && h.mask.style.display === 'block' && h.mask.style.opacity === '1');
  wEntry.onUse(); // leave
  check('leaving unlocks, clears the mask and reports hidden false',
    !h.handles.isHidden() && !h.player.locked && h.mask.style.display === 'none' &&
      h.events[h.events.length - 1]!.hidden === false);

  // Catch model hiding: descendants are toggled so ModelProps' per-frame root cull cannot undo it.
  const { root, mesh, detail, knob } = closet;
  wEntry.onUse();
  h.handles.releaseForCatch(); // arms the catch spot (closet-old) for setCatchSpotVisible
  h.handles.setCatchSpotVisible(false);
  check('hiding the catch spot hides the root and every descendant',
    !root.visible && !mesh.visible && !detail.visible && !knob.visible);
  root.visible = true; // what ModelProps.update does every frame from its distance cull
  check('a cull restoring the root flag cannot resurrect the hidden descendants',
    root.visible && !mesh.visible && !detail.visible && !knob.visible);
  h.handles.setCatchSpotVisible(false); // idempotent: must not snapshot the forced root flag
  check('hiding twice keeps the snapshot intact', !mesh.visible && !detail.visible);
  h.handles.setCatchSpotVisible(true);
  check('restoring the catch spot restores each prior visibility flag',
    root.visible && mesh.visible && detail.visible && !knob.visible);

  h.handles.dispose();
  check('dispose restores the catch root, removes interactions and the mask',
    root.visible && mesh.visible && detail.visible && !knob.visible &&
      h.entries.size === 0 && h.mask.removed);
  h.off();
}

// --- Entering another spot / disposing restores a model hidden for the catch --
{
  const h = makeHarness();
  const closet = makeCloset();
  h.handles.onPlaced('closet-old.glb', closet.root);
  h.handles.addBox('bed-old.glb', 'bed', new Box3(new Vector3(-0.75, 0, -1.05), new Vector3(0.75, 0.68, 1.05)));
  const [w, b] = h.handles.getSpots();
  const wEntry = h.entries.get(w!.id)!;
  const bEntry = h.entries.get(b!.id)!;
  const { root, mesh, detail, knob } = closet;

  wEntry.onUse();
  h.handles.releaseForCatch();
  h.handles.setCatchSpotVisible(false);
  check('wardrobe model is hidden for the catch', !root.visible && !mesh.visible && !detail.visible);
  bEntry.onUse();
  check('entering another spot restores the hidden catch model',
    root.visible && mesh.visible && detail.visible && !knob.visible &&
      h.handles.getActiveKind() === 'bed' && h.player.locked);
  check('bed mask shows the top-frame silhouette',
    h.mask.style.display === 'block' && /linear-gradient\(to bottom/.test(h.mask.style.background));

  // Bed catches cut the mask rather than fading it (the camera stays under the bed in the dark).
  h.handles.releaseForCatch();
  check('bed catch removes its mask at once', h.mask.style.display === 'none' &&
    h.mask.style.transition === 'none' && h.player.locked);
  h.handles.setCatchSpotVisible(false); // bed spot has no model
  check('a procedural bed catch spot has no model to hide',
    root.visible && mesh.visible && detail.visible && !knob.visible);

  // A normal enter/leave round trip still returns the player to where they stood.
  h.player.setMovementLocked(false);
  h.player.position.copy(h.start);
  h.player.facing = { x: 0.1, y: 0.4 };
  bEntry.onUse();
  bEntry.onUse();
  check('leaving returns the player to the pre-hide spot and facing',
    !h.handles.isHidden() && !h.player.locked && dist(h.player.position, h.start) < 1e-6 &&
      Math.abs(h.player.facing.y - 0.4) < 1e-6 && Math.abs(h.player.facing.x - 0.1) < 1e-6);

  // Dispose restores a wardrobe model hidden for a catch.
  wEntry.onUse();
  h.handles.releaseForCatch();
  h.handles.setCatchSpotVisible(false);
  check('closet hidden before dispose', !root.visible && !mesh.visible);
  h.off();
  h.handles.dispose();
  check('dispose restores the hidden catch model', root.visible && mesh.visible && detail.visible && !knob.visible);
}

console.log(failures === 0 ? '\nHIDING OK' : `\n${failures} HIDING CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
