/**
 * Hiding — enter/leave pockets under imported beds and inside the old wardrobe.
 *
 * Hiding is not a second movement mode. It owns the camera position for a while, locks controller
 * translation (including gravity), and gives the same INTERACT button a "Leave hiding place" action.
 * Look remains live, so hiding is not a modal screen and the player can still watch the room.
 *
 * Spots are measured from the fitted Object3D rather than copied from MODEL_PLACEMENTS. Those rows scale
 * each file by its longest axis, and the source files do not share origins; a hand-written offset that
 * is correct for bed.glb can put the camera in bed-old.glb's headboard or outside closet-old.glb.
 *
 * There is no collision manipulation here. A hidden player is intentionally inside a prop's collider,
 * and FPController.setMovementLocked makes collision irrelevant until exit. Exit returns to the exact
 * position occupied before entering — a position already proven collision-free — rather than guessing
 * which face of a rotated model is its front.
 */

import {
  Box3, BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Mesh, Object3D, Quaternion, Vector3,
  type Material,
} from 'three';
import { globalBus } from '@/core/EventBus';
import { wardrobeDoorAngleRad } from '@/ai/DaayanKill';
import type { InteractionSystem } from '@/game/Interaction';
import type { FPController } from '@/player/FPController';

export type HidingKind = 'bed' | 'wardrobe';

interface Spot {
  id: string;
  kind: HidingKind;
  /** Interaction point at the accessible centre of the model. */
  use: Vector3;
  /** Camera pocket while hidden. */
  pocket: Vector3;
  /** Range includes half a large bed plus one arm's reach. */
  reach: number;
  /** Floor the piece stands on. The wardrobe catch needs the storey, not the pocket height. */
  floorY: number;
  /** Unit horizontal direction out of the front of the piece (doors / foot). */
  front: Vector3;
  /** Where someone stands to use it, on its floor. */
  stand: Vector3;
  /** The placed model, for imported spots; null for procedural boxes. */
  root: Object3D | null;
}

/** Snapshot of a registered hiding spot handed to callers (AI search, catch cutscene). */
export interface HidingSpot {
  id: string;
  kind: HidingKind;
  /** Accessible centre of the model. */
  use: Vector3;
  /** Floor the piece stands on. */
  floorY: number;
  /** Unit horizontal direction out of the front of the piece. */
  front: Vector3;
  /** Standing position in front of the piece, on its floor. */
  stand: Vector3;
  /** Camera eye while hidden (the pocket). */
  eye: Vector3;
}

export interface HidingDeps {
  player: FPController;
  interact: InteractionSystem;
}

export interface HidingHandles {
  /** Arm one fitted imported model. Non-hiding model names are ignored. */
  onPlaced: (name: string, root: Object3D) => void;
  /** Arm procedural furniture from its known world box. */
  addBox: (id: string, kind: HidingKind, bounds: Box3) => void;
  isHidden: () => boolean;
  /** The active pocket's kind, so a catch can keep its own cinematic. */
  getActiveKind: () => HidingKind | null;
  /**
   * Clear a pocket without returning the camera to the pre-hide position.
   * The catch sequence owns the camera and movement lock from this point on.
   */
  releaseForCatch: () => void;
  /**
   * Hide or restore the placed model of the spot most recently released for a catch.
   *
   * The wardrobe catch clip opens doors that the shipped mesh does not have as separate nodes, so the
   * scene removes the closed wardrobe mesh on the yank beat and restores it on respawn. Safe to call
   * when no model is bound (procedural spots) or when nothing is hidden.
   */
  setCatchSpotVisible: (visible: boolean) => void;
  /**
   * Drive the real hinged wardrobe door leaves during the wardrobe catch cutscene. Built lazily on the
   * first call by splitting the closed door slab triangles out of `Closet__0` (keeping its frame,
   * interior and UVs intact) and hinging left and right leaves on their outer vertical door edges so
   * they genuinely swing outward open (`wardrobeDoorAngleRad(elapsed)`). Safe no-op for non-wardrobe.
   */
  updateWardrobeCatchDoors?: (elapsedSeconds: number) => void;
  /** Restore original closet door triangles and remove hinged leaf meshes immediately. */
  resetWardrobeCatchDoors?: () => void;
  /**
   * Every registered hiding spot, with the geometry the AI and the cutscene need.
   *
   * Added for the AI, which needs to know *where a player could be hiding* in order to search for
   * them (§14 requires the search to check hiding places). `use` is the accessible point the player
   * walks to; `stand` is the same idea in front of the doors for a wardrobe; `eye` is where the
   * hidden player's camera sits.
   *
   * Copies, so a caller cannot move a spot that the interaction layer still holds.
   */
  getSpots: () => readonly HidingSpot[];
  dispose: () => void;
}

const BED_NAMES = new Set(['bed.glb', 'bed-horror.glb', 'bed-old.glb', 'bed-hospital-wake']);
const WARDROBE_NAMES = new Set(['closet-old.glb']);

/** Eye height under a bed. Low enough to read as underneath, high enough not to z-fight the floor. */
const UNDER_BED_EYE = 0.27;

export function armHiding(deps: HidingDeps): HidingHandles {
  const { player, interact } = deps;
  const box = new Box3();
  const size = new Vector3();
  const centre = new Vector3();
  const exit = new Vector3();
  let exitYaw = 0;
  let exitPitch = 0;
  let active: Spot | null = null;
  const ids: string[] = [];
  /** Every spot ever registered, so the AI can enumerate them without re-deriving them. */
  const spots: Spot[] = [];
  /** Invalidates a pending mask fade when the mask is shown, hidden at once, or re-faded. */
  let maskToken = 0;
  /** The model belonging to the spot released for the current catch cutscene. */
  let catchSpot: Spot | null = null;
  /** Nodes of that model's tree whose visibility this arm turned off, with their previous flags. */
  const hiddenModelNodes: { node: Object3D; was: boolean }[] = [];

  // --- Swinging wardrobe door rig (real door triangles split out of Closet__0 on their hinges) ---
  interface WardrobeDoorRig {
    spotId: string;
    mesh: Mesh;
    origIndex: Uint16Array;
    hinges: { obj: Object3D; axis: Vector3; sign: number }[];
    geometries: BufferGeometry[];
    material: Material;
  }
  let doorRig: WardrobeDoorRig | null = null;
  let doorAttemptedSpotId: string | null = null;

  const resetWardrobeCatchDoors = (): void => {
    if (doorRig) {
      const geo = doorRig.mesh.geometry;
      geo.setIndex(new BufferAttribute(doorRig.origIndex.slice(), 1));
      for (const h of doorRig.hinges) h.obj.removeFromParent();
      for (const g of doorRig.geometries) g.dispose();
      doorRig.material.dispose();
      doorRig = null;
    }
    doorAttemptedSpotId = null;
  };

  const buildWardrobeDoors = (spot: Spot): boolean => {
    const root = spot.root;
    if (!root) return false;
    let mesh: Mesh | null = null;
    let bestTris = 0;
    root.traverse((obj) => {
      const m = obj as Mesh;
      if (!m.isMesh || !m.geometry) return;
      const n = m.geometry.getIndex()?.count ?? 0;
      if (n > bestTris) { bestTris = n; mesh = m; }
    });
    const targetMesh = mesh as Mesh | null;
    if (!targetMesh) return false;
    const geo = targetMesh.geometry;
    const idxAttr = geo.getIndex();
    if (!idxAttr) return false;
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');

    root.updateWorldMatrix(true, true);
    targetMesh.updateWorldMatrix(true, false);
    const mWorld = targetMesh.matrixWorld.clone();
    const box = new Box3().setFromObject(root);
    const size = box.getSize(new Vector3());
    const centre = box.getCenter(new Vector3());
    const floorY = box.min.y;
    const up = new Vector3(0, 1, 0);
    const front = spot.front.clone().setY(0).normalize();
    const right = new Vector3().crossVectors(up, front).normalize();
    const halfDepth = (Math.abs(front.x) * size.x + Math.abs(front.z) * size.z) * 0.5;
    const halfWidth = (Math.abs(right.x) * size.x + Math.abs(right.z) * size.z) * 0.5;

    // Doors on closet-old.glb occupy the outer front slab (d within ~0.11 m of front face) with a wide
    // empty hollow interior behind them, lateral |s| < 0.83*halfWidth inside the frame jambs, and body
    // height between plinth and cornice. Two clean slabs split by centre s=0.
    interface DoorTri { ids: [number, number, number]; ws: [Vector3, Vector3, Vector3]; s: number }
    const negTris: DoorTri[] = [], posTris: DoorTri[] = [];
    const keep: number[] = [];
    const idxArr = idxAttr.array;
    const triCount = Math.floor(idxArr.length / 3);
    for (let t = 0; t < triCount; t++) {
      const i0 = idxArr[t * 3]!, i1 = idxArr[t * 3 + 1]!, i2 = idxArr[t * 3 + 2]!;
      const v0 = new Vector3().fromBufferAttribute(pos, i0).applyMatrix4(mWorld);
      const v1 = new Vector3().fromBufferAttribute(pos, i1).applyMatrix4(mWorld);
      const v2 = new Vector3().fromBufferAttribute(pos, i2).applyMatrix4(mWorld);
      const c = v0.clone().add(v1).add(v2).divideScalar(3);
      const rel = c.clone().sub(centre);
      const d = rel.dot(front), s = rel.dot(right), yRel = c.y - floorY;
      const isDoor = d > halfDepth - 0.115 && Math.abs(s) < halfWidth * 0.83 && yRel > size.y * 0.06 && yRel < size.y * 0.97;
      if (!isDoor) keep.push(i0, i1, i2);
      else if (s < 0) negTris.push({ ids: [i0, i1, i2], ws: [v0, v1, v2], s });
      else posTris.push({ ids: [i0, i1, i2], ws: [v0, v1, v2], s });
    }
    // Never mutilate a mesh that does not cleanly contain two door leaves:
    if (negTris.length < 30 || posTris.length < 30) return false;

    const origIndex = new Uint16Array(idxArr.length);
    for (let i = 0; i < origIndex.length; i++) origIndex[i] = idxArr[i]!;
    geo.setIndex(new BufferAttribute(new Uint16Array(keep), 1));

    const origMat = Array.isArray(targetMesh.material) ? targetMesh.material[0]! : targetMesh.material;
    const doorMat = origMat.clone();
    doorMat.side = DoubleSide;

    const parentObj: Object3D = root.parent ?? root;
    parentObj.updateWorldMatrix(true, false);
    const pInv = new Matrix4().copy(parentObj.matrixWorld).invert();
    const qParent = parentObj.getWorldQuaternion(new Quaternion()).invert();
    const localAxis = up.clone().applyQuaternion(qParent).normalize();

    const geometries: BufferGeometry[] = [];
    const hinges: { obj: Object3D; axis: Vector3; sign: number }[] = [];

    const makeSide = (tris: DoorTri[], negSide: boolean): boolean => {
      if (!tris.length) return false;
      // Hinge on the outer vertical edge of this door's triangles:
      const ss = tris.map((t) => (t.ws[0].clone().add(t.ws[1]).add(t.ws[2]).divideScalar(3).sub(centre)).dot(right));
      const sH = negSide ? Math.min(...ss) : Math.max(...ss);
      const hingeW = centre.clone().addScaledVector(right, sH).addScaledVector(front, halfDepth);
      hingeW.y = floorY;
      const hingeLocal = hingeW.clone().applyMatrix4(pInv);

      const pArr: number[] = [];
      const uvArr: number[] = [];
      for (const tri of tris) {
        for (let k = 0; k < 3; k++) {
          const vp = tri.ws[k]!.clone().applyMatrix4(pInv).sub(hingeLocal);
          pArr.push(vp.x, vp.y, vp.z);
          if (uv) uvArr.push(uv.getX(tri.ids[k]!), uv.getY(tri.ids[k]!));
        }
      }
      const doorGeo = new BufferGeometry();
      doorGeo.setAttribute('position', new BufferAttribute(new Float32Array(pArr), 3));
      if (uv) doorGeo.setAttribute('uv', new BufferAttribute(new Float32Array(uvArr), 2));
      doorGeo.computeVertexNormals();
      doorGeo.computeBoundingSphere();

      const doorMesh = new Mesh(doorGeo, doorMat);
      doorMesh.castShadow = targetMesh!.castShadow;
      doorMesh.receiveShadow = targetMesh!.receiveShadow;
      const hinge = new Object3D();
      hinge.position.copy(hingeLocal);
      hinge.add(doorMesh);
      parentObj.add(hinge);

      // Sign that swings this door OUTWARD along `front` (away from player inside the pocket):
      const inward = right.clone().multiplyScalar(negSide ? 1 : -1);
      const probe = inward.clone().applyAxisAngle(up, 1);
      const sign = probe.dot(front) >= 0 ? 1 : -1;
      hinge.quaternion.setFromAxisAngle(localAxis, 0);

      geometries.push(doorGeo);
      hinges.push({ obj: hinge, axis: localAxis.clone(), sign });
      return true;
    };

    const okL = makeSide(negTris, true);
    const okR = makeSide(posTris, false);
    if (!okL || !okR) {
      for (const h of hinges) h.obj.removeFromParent();
      for (const g of geometries) g.dispose();
      doorMat.dispose();
      geo.setIndex(new BufferAttribute(origIndex.slice(), 1));
      return false;
    }

    doorRig = { spotId: spot.id, mesh: targetMesh, origIndex, hinges, geometries, material: doorMat };
    return true;
  };

  const updateWardrobeCatchDoors = (elapsedSeconds: number): void => {
    if (!doorRig) {
      if (!catchSpot || catchSpot.kind !== 'wardrobe' || !catchSpot.root) return;
      if (doorAttemptedSpotId === catchSpot.id) return;
      doorAttemptedSpotId = catchSpot.id;
      if (!buildWardrobeDoors(catchSpot)) return;
    }
    const rig = doorRig;
    if (!rig) return;
    const angle = wardrobeDoorAngleRad(elapsedSeconds);
    for (const h of rig.hinges) h.obj.quaternion.setFromAxisAngle(h.axis, h.sign * angle);
  };

  // A screen-space silhouette supplies the enclosure the camera cannot get from a model alone. It is
  // plain gradients, not backdrop-filter, so it does not read the WebGL framebuffer back every frame.
  const mask = document.createElement('div');
  mask.id = 'hiding-mask';
  mask.style.cssText = `
    position: fixed; inset: 0; z-index: 7100; display: none; pointer-events: none;
  `;
  document.body.appendChild(mask);

  const showMask = (kind: HidingKind): void => {
    maskToken++;
    mask.style.transition = 'none';
    mask.style.opacity = '1';
    mask.style.display = 'block';
    mask.style.background =
      kind === 'bed'
        ? `linear-gradient(to bottom,
            rgba(0,0,0,0.98) 0%, rgba(0,0,0,0.96) 36%, rgba(0,0,0,0.38) 48%,
            rgba(0,0,0,0.08) 60%, rgba(0,0,0,0.62) 82%, rgba(0,0,0,0.94) 100%)`
        : `linear-gradient(to right,
            rgba(0,0,0,0.98) 0%, rgba(0,0,0,0.88) 42%, rgba(0,0,0,0.28) 48%,
            rgba(0,0,0,0.28) 52%, rgba(0,0,0,0.88) 58%, rgba(0,0,0,0.98) 100%)`;
  };

  /** Removing the mask outright, for ordinary exit and for the bed (which stays in the dark pocket). */
  const hideMaskNow = (): void => {
    maskToken++;
    mask.style.transition = 'none';
    mask.style.opacity = '1';
    mask.style.display = 'none';
  };

  /**
   * Bring back every node of the released model's tree that `setCatchSpotVisible(false)` turned off.
   *
   * Descendants are toggled, not just the root: `ModelProps.update` rewrites each placed root's
   * `visible` from its distance cull every frame, so hiding the root alone is undone by the next
   * frame. A hidden parent skips its whole subtree in the renderer whichever way the root flag lands.
   */
  const restoreCatchRoot = (): void => {
    for (const { node, was } of hiddenModelNodes) node.visible = was;
    hiddenModelNodes.length = 0;
  };

  const setCatchSpotVisible = (visible: boolean): void => {
    if (visible) {
      restoreCatchRoot();
      return;
    }
    const root = catchSpot?.root ?? null;
    if (root === null || hiddenModelNodes.length > 0) return;
    root.traverse((node) => {
      hiddenModelNodes.push({ node, was: node.visible });
      node.visible = false;
    });
  };

  const releaseForCatch = (): void => {
    const spot = active;
    if (spot === null) return;
    active = null;
    resetWardrobeCatchDoors();
    restoreCatchRoot();
    catchSpot = spot;
    if (spot.kind === 'wardrobe') {
      // The player is looking at the back of the closed doors, so the wood stays visible behind the
      // fading silhouette while the cutscene's door-opening phase swings the real hinged leaves
      // outward (DOOR_START=0.07 -> OPEN=0.46). Fast fade (0.12 s) so the dark slit mask clears as
      // the doors start to swing.
      const token = ++maskToken;
      mask.style.transition = 'opacity 0.12s linear';
      mask.style.opacity = '0';
      globalThis.setTimeout(() => {
        if (token !== maskToken) return;
        mask.style.display = 'none';
        mask.style.opacity = '1';
        mask.style.transition = 'none';
      }, 140);
    } else {
      hideMaskNow();
    }
    // Deliberately no warp and no unlock: the kill camera stays in the pocket and remains locked.
    globalBus.emit('player:hidden', { hidden: false, spotId: spot.id });
  };

  const leave = (): void => {
    const spot = active;
    if (spot === null) return;
    active = null;
    player.setMovementLocked(false);
    player.warpTo(exit, exitYaw);
    player.look(exitYaw, exitPitch);
    hideMaskNow();
    globalBus.emit('player:hidden', { hidden: false, spotId: spot.id });
  };

  const enter = (spot: Spot): void => {
    if (active !== null) return;
    resetWardrobeCatchDoors();
    restoreCatchRoot();
    catchSpot = null;
    exit.copy(player.position);
    exitYaw = player.facing.y;
    exitPitch = player.facing.x;
    active = spot;

    // Warp first, then lock. warpTo resolves its floor bookkeeping, while the lock prevents the next
    // frame's gravity/ground-snap from pulling this deliberately non-standing camera back to the floor.
    player.warpTo(spot.pocket, player.facing.y);
    player.setMovementLocked(true);
    showMask(spot.kind);
    globalBus.emit('player:hidden', { hidden: true, spotId: spot.id });
  };

  const registerSpot = (
    sourceId: string,
    kind: HidingKind,
    bounds: Box3,
    front: Vector3,
    root: Object3D | null,
  ): void => {
    bounds.getSize(size);
    bounds.getCenter(centre);

    const id = `hide:${sourceId}:${ids.length}`;
    ids.push(id);
    const floorY = bounds.min.y;
    const pocket =
      kind === 'bed'
        ? new Vector3(centre.x, floorY + UNDER_BED_EYE, centre.z)
        : new Vector3(centre.x, Math.min(bounds.max.y - 0.25, floorY + 1.35), centre.z);
    // Depth along `front` for an axis-aligned box: the projection of its horizontal extents. A
    // rotated box's footprint is at most this large, which errs the standing point outward.
    const halfDepth = (Math.abs(front.x) * size.x + Math.abs(front.z) * size.z) * 0.5;
    // In front of the doors with a body's clearance (0.45 m) so the stand point is outside the
    // wardrobe's collider (which is inset 0.04 m from the visible box).
    const stand =
      kind === 'wardrobe'
        ? new Vector3(
            centre.x + front.x * (halfDepth + 0.45),
            floorY,
            centre.z + front.z * (halfDepth + 0.45),
          )
        : new Vector3(centre.x, floorY + 0.48, centre.z);
    const spot: Spot = {
      id,
      kind,
      // A bed's interaction point sits 0.48 m above its floor; a wardrobe's is its mid-height centre.
      use: kind === 'bed' ? stand.clone() : new Vector3(centre.x, centre.y, centre.z),
      pocket,
      reach: Math.max(size.x, size.z) * 0.52 + 0.85,
      floorY,
      front: front.clone(),
      stand,
      root,
    };
    spots.push(spot);

    interact.add({
      id,
      pos: spot.use,
      reach: spot.reach,
      // The dot must be on the bed or wardrobe: half its footprint, at least 0.6 m, at most 1.1 m.
      radius: Math.min(1.1, Math.max(0.6, Math.max(size.x, size.z) * 0.5)),
      label: () => {
        if (active === spot) return 'Leave hiding place';
        if (active !== null) return null;
        return kind === 'bed' ? 'Hide under the bed' : 'Hide inside the wardrobe';
      },
      verb: () => (active === spot ? 'exit' : 'hide'),
      onUse: () => {
        if (active === spot) leave();
        else enter(spot);
      },
    });
  };

  const addBox = (sourceId: string, kind: HidingKind, bounds: Box3): void => {
    registerSpot(sourceId, kind, bounds, new Vector3(0, 0, -1), null);
  };

  const onPlaced = (name: string, root: Object3D): void => {
    const kind: HidingKind | null = BED_NAMES.has(name)
      ? 'bed'
      : WARDROBE_NAMES.has(name)
        ? 'wardrobe'
        : null;
    if (kind === null) return;

    root.updateWorldMatrix(true, true);
    box.setFromObject(root);
    // closet-old's doors and knobs sit on its local -Z face, so that is its front. The placement
    // row's yaw turns the root; project the world-facing direction onto the floor. Beds keep the
    // default front — nothing asks which way a bed faces.
    const front = new Vector3(0, 0, -1);
    if (kind === 'wardrobe') {
      front.applyQuaternion(root.getWorldQuaternion(new Quaternion()));
      front.y = 0;
      if (front.lengthSq() < 1e-6) front.set(0, 0, -1);
      else front.normalize();
    }
    // registerSpot reads the bounds synchronously, so reusing the scratch Box3 on the next placement is safe.
    registerSpot(name, kind, box, front, root);
  };

  return {
    onPlaced,
    addBox,
    isHidden: () => active !== null,
    getActiveKind: () => active?.kind ?? null,
    releaseForCatch,
    setCatchSpotVisible,
    updateWardrobeCatchDoors,
    resetWardrobeCatchDoors,
    getSpots: () =>
      spots.map((s) => ({
        id: s.id,
        kind: s.kind,
        use: s.use.clone(),
        floorY: s.floorY,
        front: s.front.clone(),
        stand: s.stand.clone(),
        eye: s.pocket.clone(),
      })),
    dispose: () => {
      if (active !== null) leave();
      resetWardrobeCatchDoors();
      restoreCatchRoot();
      catchSpot = null;
      for (const id of ids) interact.remove(id);
      mask.remove();
    },
  };
}
