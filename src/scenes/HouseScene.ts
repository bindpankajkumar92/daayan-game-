/**
 * HouseScene — the playable house: shell, fixtures, lighting, the three puzzles and the gate.
 *
 * This is the only file that knows how the pieces fit. Everything it uses is deliberately dumb —
 * Fixtures returns geometry with handles, Clues returns writing and answers, GameState owns
 * progress — and the wiring between them lives here, once, where it can be read top to bottom.
 *
 * The rules from the brief that shaped this file rather than the ones it calls into:
 *
 * - **No signposting (§8).** Nothing glows, nothing floats, and no prompt appears until the player
 *   is close to something and looking at it. The one concession is the HUD's three empty key
 *   slots, which say how many keys the gate wants — the gate says that itself anyway, in iron.
 * - **Keys in any order (§7).** Each lock is bound to one key, but every key is reachable
 *   independently, so the three puzzles can be done in any sequence and each lock turns the
 *   moment its key exists.
 * - **No arbitrary punishment (§3).** A wrong symbol sequence blows the candles out. A wrong
 *   breaker pull drops the rockers. Neither costs the player anything but the tap.
 * - **Darker below ground (§2).** Ambient and hemisphere light fall off with depth in `update`,
 *   which is one lerp per frame and does what a second fog volume cannot.
 */

import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  FogExp2,
  Group,
  HemisphereLight,
  Object3D,
  PointLight,
  Raycaster,
  Vector3,
  type AnimationClip,
  type Scene,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Engine } from '@/core/Engine';
import { globalBus } from '@/core/EventBus';
import type { AABB, FPController, FloorRect } from '@/player/FPController';
import { installHeldLantern } from '@/player/HeldLantern';
import type { TouchControls } from '@/player/TouchControls';
import { Batch } from '@/world/Batch';
import { buildHouse } from '@/world/HouseBuilder';
import { PLACE, buildProps } from '@/world/HouseProps';
import { BASE_Y, WALL_T } from '@/world/HouseLayout';
import {
  DAAYAN_SPAWN,
  GATE,
  RITUAL_KEYPAD,
  SPAWN,
  UPPER_INNER,
  UP_HIDDEN_DOOR,
  UP_Y,
} from '@/world/HouseRooms';
import {
  aabbOf,
  disposeGroup,
  makeAltar,
  makeCasing,
  makeFixtureMats,
  makeGate,
  hangGatePadlocks,
} from '@/world/Fixtures';
import { GATE_KEYS, GameState, KEY_NAME, type KeyId } from '@/game/GameState';
import { InteractionSystem } from '@/game/Interaction';
import { ANISOTROPY_CAP, fitToHeight, ModelLoader } from '@/world/ModelLoader';
import { findNode, installModels } from '@/world/ModelProps';
import { armDaayan, stampKillClipGrip } from '@/world/DaayanSword';
import { isShut, type NpcDoor } from '@/game/DoorPieces';
import { armUpperDoor } from '@/world/UpperDoor';
import { armInnerDoor } from '@/world/InnerDoor';
import { armLockableDoor, lockableAjarSpecFor, type LockableDoorHandle } from '@/world/LockableDoor';
import { armHiddenDoor } from '@/world/HiddenDoor';
import { armRitualDoors, type RitualDoorsHandle } from '@/world/RitualDoors';
import { DaayanAI, type HidingSpotRef } from '@/ai/DaayanAI';
import { DaayanKill } from '@/ai/DaayanKill';
import { DaayanGrab } from '@/ai/DaayanGrab';
import { installHeldPhone, PHONE_FILL } from '@/player/HeldPhone';
import { CoffinBurn } from '@/story/CoffinBurn';
import { playEnding } from '@/ui/EndingPlayer';
import { CoffinFire } from '@/effects/CoffinFire';
import { armRitualCoffin, type CoffinHandles } from '@/world/Coffin';
import { armAnimatedFurniture, type AnimatedFurnitureHandle } from '@/world/AnimatedFurniture';
import { hingeMainGate } from '@/world/MainGate';
import { armNoiseProps, type NoisePropHandles } from '@/world/NoiseProps';
import { armHiding } from '@/world/Hiding';
import { installAudio } from '@/audio/AudioManager';
import { installBedClimbSfx } from '@/audio/BedClimbSfx';
import { installCatchSting } from '@/audio/CatchSting';
import { installDaayanVocals } from '@/audio/DaayanVocals';
import { installDoorLockAudio } from '@/audio/DoorLockAudio';
import { installFootsteps } from '@/audio/Footsteps';
import { installCat } from '@/world/CatRoamer';
import { CLUES, HIDDEN_DOOR_COORDS, SCREEN_CODE } from '@/game/Clues';
import { Hud } from '@/ui/Hud';
import { KillFx } from '@/ui/KillFx';
import { NoiseSystem } from '@/game/NoiseSystem';
import { OverlayLayer, overlayButton, overlayTitle } from '@/ui/OverlayLayer';
import { showNote } from '@/ui/NoteOverlay';
import { PhysicalInspectOverlay, preloadPhysicalInspect } from '@/ui/PhysicalInspectOverlay';
import { showKeypad } from '@/ui/KeypadOverlay';
import { localize } from '@/ui/Strings';

export interface HouseSceneHandles {
  update: (dt: number) => void;
  /** Gate and spawn bed are ready (or their individual failures were reported). */
  startupReady: Promise<void>;
  /** All imported models have settled, so gameplay will not decode art in the background. */
  allReady: Promise<void>;
  /**
   * Link every model's shaders and upload its textures while the title is still up, so the first frame
   * that draws a room is not also the frame that builds it. See ModelPropsHandles.warm.
   */
  warm: () => Promise<void>;
  /** True while a note, keypad or panel is open, so the loop can hold the player still. */
  overlayOpen: () => boolean;
  /** Close the active note/puzzle layer. Returns true only when it consumed an open overlay. */
  closeOverlay: () => boolean;
  /** Hiding locks translation but deliberately leaves look and INTERACT live. */
  isHidden: () => boolean;
  /** The catch cutscene owns movement, look and the camera for its 1.4 s. */
  isCinematic: () => boolean;
  dispose: () => void;
}

/** Gate lock order, top of the HUD to bottom of the gate. */
const LOCK_KEYS: readonly KeyId[] = GATE_KEYS;

/**
 * The second gate key is not designed yet (docs/mission-flow.md). Until it is, its lock turns
 * without a key so the chain can be played end to end. Set to false once the key has a home.
 */
const SECOND_KEY_PENDING = true;

/**
 * Clues that sit *inside* furniture: their prompt only appears while that furniture is open.
 * Values are AnimatedFurniture ids from the placement hook.
 */
const CLUE_CONTAINER: Record<string, string> = {
  // The wake room's bedside cabinet (cabinet-wake): the note lies in its sliding drawer, the photo in the
  // cell behind its door. One toggle opens both, because the file's two clips play together.
  'bedroom.father-note': 'cabinet-wake',
  'bedroom.mother-photo': 'cabinet-wake',
  'living.coords-note': 'wardrobe-chateau',
  'hidden.book': 'hidden-wardrobe.glb',
  'hidden.key': 'hidden-wardrobe.glb',
};

/**
 * Anchors for the mission clues that HouseProps does not publish.
 *
 * The note's anchor is only a starting value: the note rides the cabinet's drawer, so the hook below
 * re-reads its world position every frame (see `followers`). The photo lies on the floor of the cell
 * behind the door, which does not move. The post-it lies on the chateau almirah's shelf, just inside
 * the doors (x -0.1, z 5.5, shelf top 0.493).
 */
const MISSION_ANCHORS: Record<string, Vector3> = {
  'bedroom.father-note': new Vector3(8.465, 0.67, 14.4),
  // The door's lower cell: floor at y 0.356, x 8.24 .. 8.76. Waits for photo-mother.glb (see photoPlaced).
  'bedroom.mother-photo': new Vector3(8.5, 0.38, 14.4),
  'living.coords-note': new Vector3(-0.1, 0.51, 5.85),
};

/**
 * How far from a clue's anchor the crosshair may be and still count as pointing at it, metres.
 * Small things whose anchor sits on the object itself are tight; the rest keep a forgiving default
 * because their anchors were written loosely, a little off the paper.
 */
const CLUE_RADIUS: Record<string, number> = {
  'bedroom.father-note': 0.2,
  'bedroom.mother-photo': 0.18,
  'living.coords-note': 0.18,
  'hidden.book': 0.28,
  'hidden.key': 0.16,
};
const CLUE_RADIUS_DEFAULT = 0.4;

/**
 * HUD coordinates: whole metres from the spawn point, y from the floor under the feet. The spawn
 * itself reads 0 0 0. Shared with the hidden door's check so the two can never disagree.
 */
function hudCoords(p: Vector3, groundY: number): { x: number; y: number; z: number } {
  return {
    x: Math.round(p.x - SPAWN.x),
    y: Math.round(groundY),
    z: Math.round(p.z - SPAWN.z),
  };
}

interface Tween {
  t: number;
  dur: number;
  apply: (k: number) => void;
}

const easeOut = (u: number): number => 1 - (1 - u) ** 3;

export function buildHouseScene(
  scene: Scene,
  controller: FPController,
  touch: TouchControls,
  engine: Engine,
  reportError: (err: unknown, where: string) => void = (err, where) => {
    // eslint-disable-next-line no-console
    console.error('[daayan]', where, err);
  },
): HouseSceneHandles {
  scene.background = new Color(0x06060a);
  // FogExp2's factor is 1 - exp(-(density * depth)^2), so density is only worth arguing about at the
  // far end of a room: at 0.055 a wall 12 m off was 35% fog before a single light hit it, which is
  // most of the upper storey's main room. 0.038 halves that and still buries the corridor's far end.
  scene.fog = new FogExp2(0x0a0a12, 0.038);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  // --- Shell, materials, dressing ---
  // One anisotropy for the whole house, procedural and imported alike. The device reports 16 and the
  // cap takes it to 8; the two halves have to agree, because a floor that changes sharpness where a
  // built room meets an imported one reads as a bug rather than as either setting.
  const aniso = Math.min(engine.renderer.capabilities.getMaxAnisotropy(), ANISOTROPY_CAP);
  const house = buildHouse(aniso);
  scene.add(house.group);
  const fx = makeFixtureMats(house.mats.trim, house.mats.door, track);
  const props = buildProps(fx);
  scene.add(props.group);
  for (const g of props.geos) track(g);

  const aabbs: AABB[] = [...house.aabbs, ...props.aabbs];
  const floors: FloorRect[] = [...house.floors];
  // The provisional spawn mattress that stood in for bed.glb while it loaded is gone with the bed: the
  // player now wakes standing on the bedroom floor, which is already in `house.floors`.

  // Everything interactive goes in one group so disposal is one traversal.
  const fixtures = new Group();
  fixtures.name = 'fixtures';
  scene.add(fixtures);

  // --- Light ---
  // One lantern does the work. The ambient and hemisphere terms exist only so unlit geometry is
  // not pure black, and both fall away underground — see the depth lerp in update().
  //
  // These two carry more than they look like they should, and it is because of what they multiply:
  // every imported model's albedo map measures around #7c7c7c, i.e. under a quarter of the linear
  // brightness of the procedural plaster, so the fill is the only term that reaches a surface the
  // lantern's falloff has already given up on. Measured on the phone, not guessed.
  const ambient = new AmbientLight(0x8a8296, 0.57);
  const hemi = new HemisphereLight(0x3d4a68, 0x2b2119, 0.66);
  scene.add(ambient, hemi);
  // The two ends of the storey lerp in the frame loop below. GROUND_LOW is the authored warm brown the
  // ground floor is signed off with; GROUND_UP is a neutral grey of about the same luminance, for the
  // upper storey, where hemi is strong enough for that brown to tint the whole apartment.
  const GROUND_LOW = new Color(0x2b2119);
  const GROUND_UP = new Color(0x232323);
  // Decay, not intensity, is the knob that reaches across a room. Three attenuates a point light by
  // 1 / dist^decay, so at 0.8 rather than the physical 2 a surface 6 m away receives 5.5x the light
  // while the lantern's own body 0.35 m away receives about a third *less* — under a metre is the side
  // of the curve where a smaller exponent means less amplification, which is why HeldLantern's albedo
  // constants did not have to move. Intensity then makes up the near field. The cutoff is 26 rather
  // than 16 so that the upper room, 10 x 11 m, is not windowed to black at its far wall.
  const lantern = new PointLight(0xffc27a, 3.0, 26, 0.8);
  lantern.position.set(-0.205, -0.16, -0.30);
  engine.camera.add(lantern);
  scene.add(engine.camera);
  // The burn takes the lantern out of the player's hand. The per-frame flame write below must not
  // switch it back on for the rest of the run.
  let lanternOut = false;
  // Moon through the two windows. A directional light is free and it is the only thing that tells
  // the player which way is outside.
  const moon = new DirectionalLight(0x8fb0ff, 0.5);
  moon.position.set(-14, 12, 18);
  scene.add(moon);
  // The lantern has no off switch any more. It was a button in the thumb column whose only effect was
  // to make the game harder to see, and nothing in the design ever asked the player to go dark —
  // hiding (see armHiding) is what the stealth layer is built on, not darkness. `held.update` still
  // takes the flag, so this reads as a constant rather than as a deleted parameter.
  const LANTERN_LIT = true;

  // --- Built casings: only where an opening actually needs a frame or reveal lining ---
  //
  // Plain brown makeCasing() patti around ordinary doorways was removed by request (user reported the
  // smooth brown AI-built border around the living-room door and its sibling interiors). Those openings
  // are cut by `expandRun` in full-thickness wall boxes, so the wall's own textured reveal faces remain
  // — no gap is opened, no collider changes (casings never added AABBs), and the visible opening now
  // matches the collider opening instead of jamb boxes intruding ~3.7 cm inward. Ritual screen also
  // frames itself against the house's own wall (RitualDoors prunes its model frame for that reason).
  //
  // Kept deliberately:
  //   - Main gate: gate-main.glb is a bare slab and relies on its casing as its frame (MainGate.ts).
  //   - Carved-cut linings upstairs (`UPPER_INNER`, `UP_HIDDEN_DOOR`): their jambs cover paper-thin
  //     cut triangle skins from CarveBox that a wall run cannot draw.
  //   - Two windows: sills and window jambs are window trim, not door borders.
  const casings = [
    { x: GATE.x, z: GATE.z, axis: 'x' as const, half: GATE.half, y0: 0, y1: GATE.top, thickness: WALL_T },
    { x: UPPER_INNER.x, z: UPPER_INNER.z, axis: 'z' as const, half: UPPER_INNER.half, y0: UP_Y, y1: UPPER_INNER.top, thickness: 0.16, sill: false },
    { x: UP_HIDDEN_DOOR.x, z: UP_HIDDEN_DOOR.z, axis: 'z' as const, half: UP_HIDDEN_DOOR.half, y0: UP_Y, y1: UP_HIDDEN_DOOR.top, thickness: WALL_T, sill: false },
    { x: -9, z: 6.0, axis: 'z' as const, half: 0.8, y0: 1.0, y1: 2.2, thickness: WALL_T },
    { x: 4.0, z: 10.2, axis: 'x' as const, half: 1.1, y0: 0.9, y1: 2.3, thickness: WALL_T },
  ];
  for (const c of casings) fixtures.add(makeCasing(fx, c));

  // --- The porch beyond the gate ---
  // Somewhere to actually arrive. Without it the gateway opens onto no floor at all, and the
  // ending would be the player falling through the world.
  // The deck and the two parapets stop just short of the hall's south wall rather than running into
  // it. Both used to end at GATE.z + 0.1, which is exactly where that wall's outer face and the hall
  // floor's edge are: 0.36 m2 of deck coplanar with the floor slab and 0.20 m2 of each parapet
  // coplanar with the wall, near-black against warm plaster, in different meshes — so the winner
  // flipped as the player crossed the threshold. They now finish inside the wall's 0.2 thickness,
  // which covers the join from both sides.
  const porch = new Batch();
  porch.box(fx.dark, 3.6, 0.24, 1.9, GATE.x, -0.12, GATE.z - 0.95);
  porch.box(fx.dark, 4.0, 0.14, 0.44, GATE.x, -0.31, GATE.z - 2.05);
  for (const dx of [-1.7, 1.7]) porch.box(fx.dark, 0.2, 1.0, 1.85, GATE.x + dx, 0.5, GATE.z - 0.975);
  for (const dx of [-1.7, 1.7]) porch.cyl(fx.wood, 0.09, 0.1, 1.9, 6, GATE.x + dx, 0.95, GATE.z - 2.0);
  for (const g of porch.flush(fixtures, 'porch')) track(g);
  floors.push({ x0: GATE.x - 1.6, x1: GATE.x + 1.6, z0: GATE.z - 1.9, z1: GATE.z, y: 0 });
  aabbs.push(aabbOf(GATE.x - 1.75, 0, GATE.z - 0.9, 0.12, 1.0, 1.0));
  aabbs.push(aabbOf(GATE.x + 1.75, 0, GATE.z - 0.9, 0.12, 1.0, 1.0));
  // Far edge: the player may stand on the porch but not wander off into the fog.
  aabbs.push(aabbOf(GATE.x, 0, GATE.z - 2.1, 2.0, 0.12, 1.4));

  // --- Progress, UI, interaction ---
  const state = new GameState();
  const hud = new Hud();
  hud.setKeySlots(LOCK_KEYS);
  const overlay = new OverlayLayer();
  // Physical diary / handwritten paper / coordinate post-it close-up (ink on the object + pen on a
  // lantern-lit desk). Created lazily on first such read so no second WebGL context is made at boot.
  // Shares OverlayLayer's game-loop contract through anyOverlayOpen() and closeOverlay below.
  let inspector: PhysicalInspectOverlay | null = null;
  const anyOverlayOpen = (): boolean => overlay.isOpen() || (inspector?.isOpen() ?? false);
  preloadPhysicalInspect();
  const interact = new InteractionSystem(engine);
  const hiding = armHiding({ player: controller, interact });
  // No authored hiding box is registered here any more. The one that was — 'bedroom-wardrobe', the box of
  // the procedural almirah at (-1.45, 6.6) — existed only because that wardrobe was built synchronously
  // and so could not go through the model-placement hook. HouseProps no longer builds it, and the almirah
  // that replaced it is not in the bedroom either: closet-old.glb stands in the store room at
  // (4.4, 16.65), which Hiding picks up through WARDROBE_NAMES like every other imported hiding spot.
  // Beds join the same way, which is why the two that left the bedroom for the upper wing are still
  // hiding places without a line here changing.
  const tweens: Tween[] = [];
  const tween = (dur: number, apply: (k: number) => void): void => {
    tweens.push({ t: 0, dur, apply });
  };

  /** Reveal a key where its puzzle hides it, and register the pick-up. */
  const placeKey = (id: string, key: Group, anchor: Vector3, k: KeyId, taken: string): void => {
    key.visible = true;
    interact.add({
      id,
      pos: anchor,
      reach: 2.4,
      radius: 0.3,
      label: () => (state.hasKey(k) ? null : `Take the ${KEY_NAME[k]}`),
      onUse: () => {
        if (!state.collectKey(k)) return;
        key.visible = false;
        hud.setKeyHeld(k, true);
        hud.showToast(taken, 3.0);
      },
    });
  };

  // --- The gate ---
  // Only the locks and the casing are built here now; the leaf is gate-main.glb, placed by
  // ModelProps and hinged below.
  const gate = makeGate(fx, GATE.x, GATE.z);
  fixtures.add(gate.group);
  // A leaf has no collider, so the gateway is held shut by one box across it. Mutating this box
  // in place is enough to open the way — the controller holds the array by reference.
  const gateBlock = aabbOf(GATE.x, 0, GATE.z, GATE.half + 0.12, 0.14, GATE.top);
  aabbs.push(gateBlock);
  let gateOpen = false;
  // Filled by the placement hook. Null until the model lands, and the model lands well after the
  // locks are wired, so the swing is optional at every call site rather than awaited.
  let swingGate: ((k: number) => void) | null = null;

  const openGate = (): void => {
    if (gateOpen) return;
    gateOpen = true;
    // Drop the blocker below the world. FPController skips colliders that end under the player's
    // feet, so this is cheaper and less error-prone than splicing the array.
    gateBlock.minY = -60;
    gateBlock.maxY = -59.8;
    tween(2.6, (k) => {
      swingGate?.(k);
    });
    hud.showToast('The gate gives.', 4.0);
  };

  gate.lockAnchors.forEach((anchor, i) => {
    const k = LOCK_KEYS[i];
    const bolt = gate.bolts[i];
    if (!k || !bolt) return;
    interact.add({
      id: `gate.lock${i}`,
      pos: anchor,
      reach: 1.9,
      radius: 0.4,
      label: () => {
        if (state.isLockOpen(k)) return null;
        if (state.hasKey(k)) return `Turn the ${KEY_NAME[k]}`;
        // Placeholder until the second key is designed: this lock can be forced so the chain is playable.
        if (k === 'key-second' && SECOND_KEY_PENDING) return 'Force the middle lock';
        return 'Locked';
      },
      onUse: () => {
        if (k === 'key-second' && SECOND_KEY_PENDING && !state.hasKey(k)) state.collectKey(k);
        if (!state.openLock(k)) return;
        // Physical feedback, per §7: the padlock comes off its staple and hangs open, and stays that way.
        const fromY = bolt.position.y;
        tween(0.55, (p) => {
          bolt.position.y = fromY - p * 0.04;
          bolt.rotation.z = p * 0.5;
        });
        hud.setKeyUsed(k);
        const left = state.locksRemaining();
        if (left === 0) {
          openGate();
          // The third lock is the ending: black, then the video. No toast — the run is over.
          beginEnding();
        } else {
          hud.showToast(`${left} more.`, 2.8);
        }
      },
    });
  });

  // --- The coffin: open it, take the third key, burn it (mission steps 7-8) ---
  /**
   * The coffin's lid, armed by the placement hook below. Null until the model lands — and if its clip
   * did not arrive, null forever, which is survivable: the key still appears, only without the swing.
   */
  let coffinLid: CoffinHandles | null = null;
  let coffinOpenRequested = false;
  let sonSkeleton: Object3D | null = null;
  let sonBurned = false;
  let burnSequence: CoffinBurn | null = null;
  /** After the burn the lantern is gone and the camera light becomes the phone's flashlight. */
  let phoneLight = false;
  let hiddenWardrobe: AnimatedFurnitureHandle | null = null;
  /**
   * Doors Daayan may open for herself. The models land before and after her AI is built, so a door that
   * arrives early waits here and `registerNpcDoor` hands it over once she exists.
   */
  const pendingNpcDoors: NpcDoor[] = [];
  let registerNpcDoor: (door: NpcDoor | null) => void = (door) => {
    if (door) pendingNpcDoors.push(door);
  };
  /** All player-lockable interior doors armed on their model placements, for frame cull and probes. */
  const lockableDoors: LockableDoorHandle[] = [];
  const addLockableDoor = (door: LockableDoorHandle | null): void => {
    if (!door) return;
    lockableDoors.push(door);
    track(door);
    registerNpcDoor(door);
  };
  /** Roots the clue props ride on, kept so a prop placed later can be parented to a moving part. */
  let hiddenWardrobeRoot: Object3D | null = null;
  let cabinetWakeRoot: Object3D | null = null;
  /** The key in the hidden wardrobe's drawer; null before it lands and again once it is taken. */
  let hiddenKeyRoot: Object3D | null = null;
  /**
   * Interaction anchors that must track a prop riding a sliding drawer. `at` is the Vector3 the
   * interactable holds, mutated in place each frame, so the prompt stays on the paper, not on the
   * empty spot it lay at when the drawer was shut.
   */
  const followers: { at: Vector3; dy: number; root: () => Object3D | null }[] = [];
  /** Each clue's own anchor, by id, so a placement hook can hand it to `followers`. */
  const clueAnchors = new Map<string, Vector3>();
  /** True once photo-mother.glb has been placed. Until then the photo clue offers nothing. */
  let photoPlaced = false;
  const followBox = new Box3();
  const animatedFurnitures: AnimatedFurnitureHandle[] = [];
  /** Furniture by AnimatedFurniture id, so clues inside them can ask whether they are open. */
  const furnitureById = new Map<string, AnimatedFurnitureHandle>();
  // makeAltar now only builds the small key that lies with the son's bones.
  const altar = makeAltar(fx, PLACE.altar.x, PLACE.altar.z, BASE_Y, []);
  fixtures.add(altar.group);
  aabbs.push(...altar.aabbs);
  interact.add({
    id: 'coffin.lid',
    pos: new Vector3(PLACE.altar.x, BASE_Y + 0.35, PLACE.altar.z),
    reach: 2.4,
    radius: 1.0,
    label: () => (coffinOpenRequested ? null : 'Open the coffin'),
    onUse: () => {
      if (coffinOpenRequested) return;
      coffinOpenRequested = true;
      coffinLid?.open();
      state.raiseTension('TERRIFYING');
      placeKey('coffin.key', altar.key, altar.keyAnchor, 'key-coffin', 'A key, lying beside the bones.');
      hud.showToast('The lid swings open. A small skeleton, and a key beside it.', 4.0);
    },
  });
  /** Only once the key is taken, so the throw cannot spend the lantern before the key is in hand. */
  interact.add({
    id: 'coffin.burn',
    pos: new Vector3(PLACE.altar.x, BASE_Y + 0.35, PLACE.altar.z),
    reach: 2.4,
    radius: 1.0,
    label: () =>
      !sonBurned && coffinOpenRequested && state.hasKey('key-coffin') && !burnSequence?.isActive()
        ? 'Throw the lantern'
        : null,
    onUse: () => {
      if (sonBurned || !coffinOpenRequested || !state.hasKey('key-coffin')) return;
      if (burnSequence?.start()) hud.setPrompt(null);
    },
  });

  // --- The screen over the ritual doorway, and its digital lock (mission step 6) ---
  // The screen itself is doors-sliding.glb and is armed in the placement hook; it refuses to slide
  // until `screenUnlocked`. The keypad is a small panel on the wall beside it.
  let ritualOpen = false;
  /** The screen's handle — mixer tick plus the DEV-only scripted opener — null until placed. */
  let ritualScreen: RitualDoorsHandle | null = null;
  let screenUnlocked = false;
  // Where the keypad hangs (keypad-wall.glb, placed in ModelProps from RITUAL_KEYPAD). Derived from the
  // same constant so moving the keypad never leaves the crosshair prompt behind at the old wall spot:
  // +0.035 x is its front face (-21.77), +0.1 y is the centre of its 0.2 m height.
  const LOCK_PANEL = new Vector3(RITUAL_KEYPAD.x + 0.035, RITUAL_KEYPAD.y + 0.1, RITUAL_KEYPAD.z);
  interact.add({
    id: 'basement.screen-lock',
    pos: LOCK_PANEL,
    reach: 2.0,
    radius: 0.2,
    label: () => (screenUnlocked || ritualOpen ? null : 'Enter the code'),
    onUse: () => {
      if (screenUnlocked || ritualOpen) return;
      showKeypad(overlay, {
        title: 'A digital lock',
        sub: 'Beside the paper screen',
        onSubmit: (code) => {
          if (code !== SCREEN_CODE) return false;
          screenUnlocked = true;
          state.solve('screen-code');
          hud.showToast('The lock clicks. The screen can slide now.', 3.4);
          return true;
        },
      });
    },
  });

  // --- Everything readable ---
  // One registration per CLUES entry with an anchor (HouseProps' own, or MISSION_ANCHORS). Reading
  // stays available forever; the tension raise and the one-line beat fire on the first read, on close.
  // A clue listed in CLUE_CONTAINER only offers its prompt while that furniture is open.
  const containerOpen = (id: string): boolean => {
    const box = CLUE_CONTAINER[id];
    if (box === undefined) return true;
    const h = box === 'hidden-wardrobe.glb' ? hiddenWardrobe : furnitureById.get(box);
    return h?.isOpen() ?? false;
  };
  for (const [id, spec] of Object.entries(CLUES)) {
    // A copy, so a clue riding a drawer can move its own anchor without editing the module constant.
    const at = (props.anchors[id] ?? MISSION_ANCHORS[id])?.clone();
    if (!at) continue;
    clueAnchors.set(id, at);
    // The photo's model is not in yet: offering a prompt over an empty cell would be a lie.
    const present = (): boolean => id !== 'bedroom.mother-photo' || photoPlaced;
    interact.add({
      id,
      pos: at,
      reach: 2.0,
      radius: CLUE_RADIUS[id] ?? CLUE_RADIUS_DEFAULT,
      label: () => (present() && containerOpen(id) ? spec.prompt : null),
      onUse: () => {
        if (!present() || !containerOpen(id)) return;
        const openDoc = (onClosed?: () => void): void => {
          if (!spec.doc.inspect) {
            showNote(overlay, spec.doc, onClosed);
            return;
          }
          if (!inspector) inspector = new PhysicalInspectOverlay();
          inspector.show(spec.doc, onClosed, () => showNote(overlay, spec.doc, onClosed));
        };
        if (!state.markSeen(id)) {
          openDoc();
          return;
        }
        openDoc(() => {
          if (spec.raises) state.raiseTension(spec.raises);
          if (spec.firstToast) hud.showToast(spec.firstToast, 4.5);
        });
      },
    });
  }

  // --- The first gate key (mission steps 4-5) ---
  // key-old.glb lies in the hidden wardrobe's lower drawer, which slides out with the doors; the key rides
  // it (see the 'hidden-key' placement hook) and `followers` keeps this anchor on it. The diary no longer
  // hands it over: the player has to find the drawer and take it.
  const keyAnchor = new Vector3(17.3, 0.5, -5.5);
  followers.push({ at: keyAnchor, dy: 0.02, root: () => hiddenKeyRoot });
  interact.add({
    id: 'hidden.key',
    pos: keyAnchor,
    reach: 2.0,
    radius: CLUE_RADIUS['hidden.key'] ?? CLUE_RADIUS_DEFAULT,
    label: () =>
      hiddenKeyRoot === null || state.hasKey('key-father') || !containerOpen('hidden.key')
        ? null
        : `Take the ${KEY_NAME['key-father']}`,
    onUse: () => {
      if (hiddenKeyRoot === null || !containerOpen('hidden.key')) return;
      if (!state.collectKey('key-father')) return;
      hiddenKeyRoot.removeFromParent();
      hiddenKeyRoot = null;
      hud.setKeyHeld('key-father', true);
      hud.showToast(`You take the ${KEY_NAME['key-father']}.`, 3.0);
    },
  });

  /** True while the player stands where the almirah note points (see HIDDEN_DOOR_COORDS). */
  const atHiddenDoorCoords = (): boolean => {
    const c = hudCoords(controller.getPosition(), controller.getGroundY());
    return (
      Math.abs(c.x - HIDDEN_DOOR_COORDS.x) <= 1 &&
      c.y === HIDDEN_DOOR_COORDS.y &&
      Math.abs(c.z - HIDDEN_DOOR_COORDS.z) <= 1
    );
  };

  // --- The ending ---
  // The escape is not a walk onto the porch. The moment the third lock turns, the world fades to
  // black and the video cutscene plays: the bike, the chase, and she does not follow. `ended` is
  // shared with the catch flow; nothing here may fire twice.
  let ended = false;
  /** True from the third lock until the run ends; read by isCinematic and the DEV handle. */
  let endingActive = false;

  /**
   * The end card, shown by the cutscene's onFinish once it ends on black. "Ride On" reloads the
   * page — the run is over, there is nothing left to do in this house, and a fresh boot lands on
   * the title menu, which is where an ending belongs.
   */
  const showEndCard = (): void => {
    overlay.show(
      (content) => {
        content.appendChild(
          overlayTitle(localize('You escaped. For now.'), localize('The twelfth nail is still empty.')),
        );
        const body = document.createElement('div');
        body.style.cssText = 'font: italic 400 15px/1.75 Georgia, serif; color: #ddd2bd;';
        for (const line of [
          'The fog takes the road behind you. The headlight shrinks to a spark ahead.',
          'She does not follow. She has never needed to.',
        ]) {
          const p = document.createElement('p');
          p.style.cssText = 'margin: 0 0 0.7em;';
          p.textContent = localize(line);
          body.appendChild(p);
        }
        content.appendChild(body);
        content.appendChild(
          overlayButton(localize('Ride On'), () => window.location.reload(), 'width: 100%; margin-top: 8px;'),
        );
      },
      undefined,
      { dismissible: false },
    );
  };

  /**
   * The third lock just turned. The gate swings in the dark behind the fade; the video takes the
   * story from here. `state.escape()` fires `game:escaped` exactly as it always did.
   */
  const beginEnding = (): void => {
    if (ended) return;
    ended = true;
    endingActive = true;
    state.escape();
    hud.setPrompt(null);
    hud.setCinematic(true);
    touch.setPaused(true);
    controller.setMovementLocked(true);
    void playEnding({ onFinish: showEndCard });
  };

  /**
   * She caught the player — the consequence `game:caught` never had.
   *
   * The AI emits `game:caught` exactly once per catch and then holds a recovery window open
   * (`cfg.catchRecovery`, 6 s on normal) for whoever subscribes. Nothing ever did, so being caught
   * cost the player nothing at all: she grabbed, stunned herself, woke, and the run simply continued.
   * That is the gap this closes.
   *
   * The flow is deliberately the shortest one that reads as a failure rather than a hiccup:
   *
   *   1. `state.caught()` spends a life and tells us whether any are left.
   *   2. Either way the player is warped back to the spawn and the Daayan is reset to her own black
   *      magic room (`DAAYAN_SPAWN`) —
   *      being sent back to the *same room* she is standing in would be a second catch, not a mercy.
   *   3. With lives left: a toast and the run continues. On the last life: the run ends.
   *
   * The respawn is the reason this handler exists rather than the AI doing it. Only the scene knows
   * where the bed is, that the overlay has to be closed first, and that she has to be walked home
   * before the player sees anything — and none of that belongs in the AI, whose recovery window is
   * what makes this window safe to use.
   */
  globalBus.on('game:caught', () => {
    // A catch during the ending is not a failure, and a catch after the last life has already been
    // spent must not spend another. `state.caught()` guards both, but bailing here too keeps the
    // overlay from being replaced under the player as they read the ending.
    if (ended || state.isDead()) return;
    onCaught();
  });

  // --- Hand the world to the player ---
  // The controller holds both arrays by reference, which is what lets the gate blocker and the
  // ritual screen's blocker be animated, or dropped, by mutating the objects already inside them.
  controller.setAabbs(aabbs);
  controller.setFloors(floors);
  controller.warpTo(new Vector3(SPAWN.x, SPAWN.y, SPAWN.z), SPAWN.yaw);
  touch.setOnInteract(() => {
    // INTERACT is also the fastest keyboard way out of a puzzle. Consume the topmost layer first so
    // the same E press cannot hit the world behind it; a press that opens a layer ends here as well.
    if (overlay.isOpen()) overlay.close();
    else if (inspector?.isOpen()) inspector.close();
    else interact.use();
  });
  touch.setOnSecondary(() => {
    // Doors: L / touch LOCK button locks, unlocks, or closes-and-locks without touching puzzle layers.
    if (!anyOverlayOpen()) interact.secondary();
  });
  hud.showToast('You wake on the floor of a dark store room.', 4.0);

  // --- Imported art ---
  // Started after setAabbs on purpose: these load over several frames and push their colliders into
  // the array the controller is already holding, so the house is walkable before any of them land.
  const modelLoader = new ModelLoader(aniso);
  // The three gate padlocks. makeGate() left a pivot per lock; the model lands a few frames later.
  void modelLoader
    .load('lock-and-key.glb')
    .then(({ root }) => hangGatePadlocks(root, gate.bolts, 2.0))
    .catch((e: unknown) => reportError(e instanceof Error ? e : new Error(String(e)), 'gate-padlocks'));
  /**
   * The noise props' arm, which needs the audio listener that is not built until below. Declared here
   * and assigned there rather than leaned on by hoisting: the arms in this hook already read `audio`
   * and `interact` from further down the function by accident of the models loading asynchronously,
   * and one synchronous placement would turn that accident into a TDZ crash. A null this hook checks
   * says the same thing without the trap — the models take several frames to arrive, so by the time
   * any of them do, this is set.
   */
  let noiseProps: NoisePropHandles | null = null;
  let daayanRoot: Object3D | null = null;
  /**
   * Her animation clips, kept separately from the root.
   *
   * `installModels` hands both to the placement hook, but the AI is constructed after this. It owns
   * her sole mixer; her placement deliberately has no `clip`, so locomotion, both kills and this
   * speed control all write her bones through the same mixer.
   */
  let daayanClips: readonly AnimationClip[] = [];
  // The sword goes in on the placement hook rather than here, because it is measured in her bone
  // units and those only mean anything once her fit has written the root scale.
  const models = installModels(modelLoader, scene, engine.camera, aabbs, fx.shadow, house.mats.wallWarm.map, reportError, (name, root, clips) => {
    // The son in the coffin. The other skeleton in the house is a different placement and must stay
    // untouched; this name is the one laid in the coffin.
    if (name === 'skeleton.glb') sonSkeleton = root;
    if (name === 'daayan.glb') {
      daayanRoot = root;
      daayanClips = clips;
      armDaayan(modelLoader, root, clips, reportError);
    }
    // (The bed.glb hook — mattress surface, base collider and spawn re-warp — was removed with the bed.)
    // Imported beds and closet are measured only after fitToHeight has written their scale. The hiding
    // arm ignores every other name, just like NoiseProps below.
    hiding.onPlaced(name, root);
    // The AI's copy of the hiding-spot list is a snapshot, so it has to be rebuilt when a spot lands.
    // Cheap — every placement in the house runs through this, and it is a handful of objects.
    refreshHidingSpots();
    // The four bottles and plates. Unconditional: the arm ignores every other placement.
    noiseProps?.onPlaced(name, root);
    // Same reason as the knife: the hinge is placed from the leaf's world box, which only exists once
    // the fit has written the root's scale and position.
    if (name === 'door.glb') {
      addLockableDoor(
        armUpperDoor(root, {
          aabbs,
          npcLeafSolids: models.leafSolids,
          player: controller,
          interact,
          tween,
          toast: (msg) => hud.showToast(msg, 4.0),
          onError: reportError,
        }),
      );
    }
    if (name === 'door-inner.glb') {
      addLockableDoor(
        armInnerDoor(root, {
          aabbs,
          npcLeafSolids: models.leafSolids,
          player: controller,
          interact,
          tween,
          toast: (msg) => hud.showToast(msg, 4.0),
          onError: reportError,
        }),
      );
    }
    // The eight room leaves placed ajar in ModelProps. They start at that exact ajar pose and
    // become real closeable/lockable doors once placed. Puzzle doors never reach this branch.
    const ajarSpec = lockableAjarSpecFor(name);
    if (ajarSpec) {
      addLockableDoor(
        armLockableDoor(root, ajarSpec, {
          aabbs,
          npcLeafSolids: models.leafSolids,
          player: controller,
          interact,
          tween,
          toast: (msg) => hud.showToast(msg, 3.4),
          onError: reportError,
        }),
      );
    }
    if (name === 'hidden-door') {
      // The leaf for the carved opening in the nook's west wall. Same hinge surgery as the other two
      // doors; what is different is that it only cracks at the almirah note's coordinates. `onOpened` is the reveal's
      // cue.
      armHiddenDoor(root, {
        aabbs,
        player: controller,
        interact,
        state,
        canCrack: atHiddenDoorCoords,
        tween,
        toast: (msg) => hud.showToast(msg, 4.0),
        onOpened: () => state.raiseTension('DISTURBING'),
        onError: reportError,
      });
    }
    if (name === 'doors-ritual') {
      // The one placement that wants the file's clips: the slide is a baked ease this scene must not
      // re-ease, so RitualDoors builds its own mixer and hands back the tick the frame loop calls.
      ritualScreen = armRitualDoors(root, clips, {
        aabbs,
        interact,
        toast: (msg) => hud.showToast(msg, 3.4),
        onError: reportError,
        canOpen: () => screenUnlocked,
        onOpen: () => {
          ritualOpen = true;
          state.raiseTension('DISTURBING');
          // Player deliberately unlocked and opened her ritual room: if she was still sleeping in her
          // own room, she wakes shortly after the slide (and starts investigating from there).
          wakeDaayanAt = performance.now() / 1000 + 1.2;
        },
      });
    }
    if (name === 'coffin-ritual') {
      // The lid's swing is the model's baked ease, so Coffin owns the mixer and the frame loop ticks it.
      coffinLid = armRitualCoffin(root, clips, reportError);
      if (coffinOpenRequested) coffinLid?.open();
    }
    if (name === 'wardrobe-chateau') {
      const h = armAnimatedFurniture({
        id: 'wardrobe-chateau',
        root,
        clips,
        interact,
        openLabel: 'Open the almirah',
        closeLabel: 'Close the almirah',
        openToast: 'You open the almirah.',
        closeToast: 'You close the wardrobe.',
        onClose: (pos) => playAlmirahClose(pos),
        toast: (msg) => hud.showToast(msg, 3.0),
        onError: reportError,
      });
      if (h) {
        animatedFurnitures.push(h);
        furnitureById.set(name, h);
      }
    }
    if (name === 'hidden-wardrobe.glb') {
      hiddenWardrobeRoot = root;
      const h = armAnimatedFurniture({
        id: 'hidden-wardrobe.glb',
        root,
        clips,
        interact,
        openLabel: 'Open Wardrobe',
        closeLabel: 'Close Wardrobe',
        openToast: 'You open the wardrobe.',
        closeToast: 'You close the wardrobe.',
        onClose: (pos) => playAlmirahClose(pos),
        toast: (msg) => hud.showToast(msg, 3.0),
        onError: reportError,
      });
      if (h) {
        animatedFurnitures.push(h);
        furnitureById.set(name, h);
        hiddenWardrobe = h;
      }
    }
    if (name === 'dresser-bedroom') {
      const h = armAnimatedFurniture({
        id: 'dresser-bedroom',
        root,
        clips,
        interact,
        openLabel: 'Open Drawer',
        closeLabel: 'Close Drawer',
        openToast: 'The drawer slides open. Nothing but dust.',
        closeToast: 'You close the drawer.',
        toast: (msg) => hud.showToast(msg, 3.0),
        onError: reportError,
      });
      if (h) {
        animatedFurnitures.push(h);
        furnitureById.set(name, h);
      }
    }
    if (name === 'cabinet-wake') {
      cabinetWakeRoot = root;
      const h = armAnimatedFurniture({
        id: 'cabinet-wake',
        root,
        clips,
        interact,
        openLabel: 'Open the cabinet',
        closeLabel: 'Close the cabinet',
        openToast: 'The drawer slides out and the door swings open.',
        closeToast: 'You close the cabinet.',
        toast: (msg) => hud.showToast(msg, 3.0),
        onError: reportError,
      });
      if (h) {
        animatedFurnitures.push(h);
        furnitureById.set(name, h);
      }
    }
    // The father's note lies on the cabinet's top drawer, and rides it out. `attach` keeps its world
    // transform, so it stays exactly where the row put it while the drawer is shut.
    if (name === 'note-father' && cabinetWakeRoot !== null) {
      const drawer = findNode(cabinetWakeRoot, 'Cube002_2');
      if (drawer) drawer.attach(root);
      else reportError(new Error('cabinet-wake has no top drawer node'), 'note-father:attach');
      const at = clueAnchors.get('bedroom.father-note');
      if (at) followers.push({ at, dy: 0.02, root: () => root });
    }
    // The first gate key lies in the hidden wardrobe's lower drawer and rides it the same way.
    if (name === 'hidden-key' && hiddenWardrobeRoot !== null) {
      const drawer = findNode(hiddenWardrobeRoot, 'Cube008');
      if (drawer) drawer.attach(root);
      else reportError(new Error('hidden wardrobe has no lower drawer node'), 'hidden-key:attach');
      hiddenKeyRoot = root;
    }
    // The mother's photo: the interaction is only offered once its model exists (the art is not in yet).
    if (name === 'photo-mother') photoPlaced = true;
    if (name === 'cabinet-animated') {
      const h = armAnimatedFurniture({
        id: 'cabinet-animated',
        root,
        clips,
        interact,
        openLabel: 'Open Cabinet',
        closeLabel: 'Close Cabinet',
        openToast: 'You open the bedside cabinet.',
        closeToast: 'You close the cabinet.',
        toast: (msg) => hud.showToast(msg, 3.0),
        onError: reportError,
      });
      if (h) {
        animatedFurnitures.push(h);
        furnitureById.set(name, h);
      }
    }
    if (name === 'gate-main.glb') {
      swingGate = hingeMainGate(root);
      // Worth reporting rather than swallowing: the blocker still drops, so the player could still
      // walk out, but through a gate that never visibly opened — which is the game's last shot.
      if (swingGate === null) reportError(new Error('gate leaf arrived with no children'), 'main-gate:hinge');
      // The models load asynchronously, so a saved game that has already drawn all three bolts can
      // finish the load with the gate logically open and the leaf still shut. Snap it.
      else if (gateOpen) swingGate(1);
    }
  });
  // The lantern the light is coming from, and the arm holding it. Camera children, not props — the
  // rows for lantern.glb and arms.glb were removed from MODEL_PLACEMENTS so this owns both files.
  const held = installHeldLantern(modelLoader, engine.camera, reportError);
  // The phone that replaces it after the burn. Loaded now so the hand is there the moment it is needed;
  // its flashlight is only created on activation (see HeldPhone).
  const phone = installHeldPhone(modelLoader, engine.camera, held.hand, reportError);
  // Sound, such as it is: one listener on the camera and one cat. The listener has to be created
  // before anything asks for a sound, and it wants the camera it is going to hear from.
  const audio = installAudio(engine.camera, reportError);
  // Almirah close-only SFX (almirah_closet_door_open_2.wav -> almirah-close.mp3), positioned at the closed wardrobe.
  const almirahCloseHost = new Object3D();
  almirahCloseHost.name = 'almirah-close-sfx';
  scene.add(almirahCloseHost);
  let almirahCloseSound: import('three').PositionalAudio | null = null;
  void audio.attachOptional(almirahCloseHost, 'almirah-close.mp3', {
    ref: 1.6,
    max: 14,
    rolloff: 1.35,
    volume: 0.85,
  }).then((snd) => {
    almirahCloseSound = snd;
  });
  const playAlmirahClose = (pos: Vector3): void => {
    if (!almirahCloseSound?.buffer) return;
    if (almirahCloseSound.isPlaying) almirahCloseSound.stop();
    almirahCloseHost.position.copy(pos);
    almirahCloseHost.updateMatrixWorld(true);
    almirahCloseSound.play();
  };
  // Coffin burning crackling loop (fire_burning_crackling.wav -> coffin-fire.mp3), active while the coffin burns.
  const coffinFireHost = new Object3D();
  coffinFireHost.name = 'coffin-fire-sfx';
  scene.add(coffinFireHost);
  let coffinFireSound: import('three').PositionalAudio | null = null;
  let coffinFireTarget = new Vector3(PLACE.altar.x, BASE_Y + 0.05, PLACE.altar.z);
  void audio.attachOptional(coffinFireHost, 'coffin-fire.mp3', {
    ref: 2.5,
    max: 18,
    rolloff: 1.1,
    volume: 0.82,
  }).then((snd) => {
    snd.setLoop(true);
    coffinFireSound = snd;
  });
  const stopCoffinFireSound = (): void => {
    if (coffinFireSound?.isPlaying) coffinFireSound.stop();
  };
  // Daayan patrol vocals (random witch cackle / crying) + full-house scream when the coffin ignites.
  const daayanVocals = installDaayanVocals(scene, audio);
  // Door SFX (`open`, `close`, `heavyBang`) are wired in DOOR_LOCK_AUDIO_FILES; the lock/unlock/creepy/breach cues stay empty.
  const doorLockAudio = installDoorLockAudio(scene, audio, engine.camera.position);
  // Now that there is a listener, the four noise props can be armed. Any of them already placed are
  // impossible — the loader is asynchronous and this line is synchronous with the call above it. They
  // take the controller and not `interact`: there is no prompt on them any more, and the trigger is the
  // player's own capsule brushing past. See NoiseProps for why that was the wrong affordance.
  noiseProps = armNoiseProps({ audio, player: controller, tween });
  // The player's own boots. Nothing to update — it plays whatever FPController puts on the bus, which is
  // also what jolts the lantern, so the sample and the swing start on the same frame.
  const footsteps = installFootsteps(audio, engine.camera);
  // The catch jumpscare, chosen from sounds/catch-jumpscare-options (06 — Modulated Synth Stab).
  // Preloaded on the camera; onCaught() fires it on the frame the sequence starts (under-bed delays
  // it to onReveal after she climbs on the bed).
  const catchSting = installCatchSting(audio, engine.camera);
  // Real single-take wooden creak (#13, Freesound #646696, CC0 1.0) played as she climbs onto the bed.
  const bedClimbSfx = installBedClimbSfx(audio, engine.camera);
  // The roaming cat owns cat-walk.glb outright — its row came out of MODEL_PLACEMENTS — and reads
  // ritualOpen so it can follow the player into the ritual room once that doorway exists.
  const cat = installCat(
    modelLoader,
    audio,
    scene,
    engine.camera,
    aabbs,
    () => ritualOpen,
    reportError,
  );

  // Dynamic noise tracking: sprinting, object collision impulses, cat meows, scaled by Daayan distance
  const noiseSystem = new NoiseSystem({
    player: controller,
    getDaayanPos: () => {
      if (daayanRoot) {
        const p = new Vector3();
        daayanRoot.getWorldPosition(p);
        return p;
      }
      return new Vector3(DAAYAN_SPAWN.x, DAAYAN_SPAWN.y, DAAYAN_SPAWN.z);
    },
  });

  /**
   * Daayan's brain — see `src/ai/`. She starts in her own black magic room (`DAAYAN_SPAWN`, matching
   * the `daayan.glb` placement row) and perceives, remembers, plans and walks.
   *
   * Built here, after the collider lists are complete but before the frame loop, and given the
   * *live* `aabbs` and `floors` arrays by reference — the same arrays the controller walks on — so her
   * navigation cannot disagree with the world the player experiences.
   *
   * `getRoot` is a thunk because the model arrives asynchronously: by the time her first tick needs a
   * root, `daayanRoot` is set, and until then she simulates perfectly well without a mesh.
   */
  const hidingSpots: HidingSpotRef[] = [];
  /** Her start pose, shared with the model placement through DAAYAN_SPAWN. */
  const daayanStart = {
    position: new Vector3(DAAYAN_SPAWN.x, DAAYAN_SPAWN.y, DAAYAN_SPAWN.z),
    yaw: DAAYAN_SPAWN.yaw,
  };

  const ai = new DaayanAI({
    getRoot: () => daayanRoot,
    getClips: () => daayanClips,
    player: controller,
    obstacles: aabbs,
    // The hall's walls are drawn by imported facings whose own colliders land later; she gets the sealed
    // backing from the first frame, or she paths and sees straight through them.
    structural: house.structural,
    // Ajar door leaves: walls to her body, so a half-open doorway is passable only through its gap.
    extraSolids: models.leafSolids,
    floors,
    hidingSpots,
    start: daayanStart,
    difficulty: 'normal',
    overrides: {
      // Woken by the first real noise or sighting inside her own room. No `canRoam` gate here: her
      // black-magic room's doorway is open from the start, and gating on `ritualOpen` would trap her
      // behind the coffin screen even though she no longer lives there.
      wakeOnTrigger: true,
      debug: import.meta.env.DEV,
    },
    scene,
    camera: engine.camera,
  });

  // From here doors register straight with her, and any that landed first are handed over.
  registerNpcDoor = (door) => {
    if (door) ai.registerDoor(door);
  };
  for (const d of pendingNpcDoors) ai.registerDoor(d);
  pendingNpcDoors.length = 0;
  // Her grid was baked before any model landed. Once they all have, bake it again from the world as it is,
  // so the furniture, the faced walls and the wardrobes are in her map and not just in the player's.
  void models.allReady.then(() => ai.refreshWorld());

  /**
   * Hiding spots are registered asynchronously as their models land, so the list is rebuilt rather than
   * captured: the AI's search consults it every time it plans an itinerary (§14 requires a search to
   * check the places a player could be).
   */
  const refreshHidingSpots = (): void => {
    hidingSpots.length = 0;
    for (const s of hiding.getSpots()) {
      hidingSpots.push({
        id: s.id,
        position: new Vector3(s.use.x, s.use.y, s.use.z),
        kind: s.kind,
        floorY: s.floorY,
        front: new Vector3(s.front.x, s.front.y, s.front.z),
        stand: new Vector3(s.stand.x, s.stand.y, s.stand.z),
        eye: new Vector3(s.eye.x, s.eye.y, s.eye.z),
      });
    }
  };
  refreshHidingSpots();

  /**
   * When to wake her, as a wall-clock deadline, or 0 for "not yet".
   *
   * A deadline rather than a flag because the ritual door's slide is 1.3 s and her first footstep
   * landing on top of it reads as a single confused noise.
   */
  let wakeDaayanAt = 0;

  // Coffin/ritual room stays CLOSED until the player unlocks the digital lock (`screenUnlocked` via
  // SCREEN_CODE) and slides the screen. There is deliberately NO `noise:alert` subscription that opens
  // the ritual screen here: a maxed noise bar only brings the lady to the noise (she is in her own room
  // now, not sealed in the coffin room), never unlocks or slides this door.

  // --- The catch cutscene ---
  /**
   * One grab, one sword hit, black. The clip is optional: if it is missing or has not loaded when a
   * catch lands, the old instant respawn runs instead. That is deliberate — a missing optional asset
   * must never leave the player standing in front of a frozen Daayan, and it must never let a catch
   * cost a life with no consequence.
   *
   * `tryPrepareKill` is retried from the frame loop because the clip and her rig load independently.
   * The fist pose is stamped after both exist; see `stampKillClipGrip` for why the clip cannot ship
   * with its own right-hand finger tracks.
   */
  const killFx = new KillFx();
  const daayanGrab = new DaayanGrab(() => daayanRoot, engine.camera);
  let killClip: AnimationClip | null = null;
  let bedKillClip: AnimationClip | null = null;
  let wardrobeKillClip: AnimationClip | null = null;
  let killClipReady = false;
  let bedKillClipReady = false;
  let wardrobeKillClipReady = false;
  let killDisposed = false;
  let catchSequence: DaayanKill | null = null;

  const showDeathCard = (): void => {
    ended = true;
    overlay.show((content) => {
      content.appendChild(
        overlayTitle(localize('The house keeps you'), localize('There is nothing left to wake into.')),
      );
      const body = document.createElement('div');
      body.style.cssText = 'font: italic 400 15px/1.75 Georgia, serif; color: #ddd2bd;';
      const p = document.createElement('p');
      p.style.cssText = 'margin: 0 0 1em;';
      p.textContent = localize('Her hand closes on your throat and the house goes quiet.');
      body.appendChild(p);
      content.appendChild(body);
      content.appendChild(
        overlayButton(
          localize('Begin again'),
          () => {
            state.reset();
            ended = false;
            hiding.releaseForCatch();
            // A wardrobe catch removes the closed cabinet mesh on its yank beat; the death card
            // can outlive that beat, so put it back before the next run sees the store room.
            hiding.setCatchSpotVisible(true);
            hiding.resetWardrobeCatchDoors?.();
            controller.warpTo(new Vector3(SPAWN.x, SPAWN.y, SPAWN.z), SPAWN.yaw);
            controller.setMovementLocked(false);
            ai.endKill();
            ai.resetToStart();
            held.setVisible(true);
            touch.setPaused(false);
            catchSequence?.reset();
            overlay.close();
            hud.showToast('You wake on the floor of a dark store room.', 4.0);
          },
          'width: 100%; margin-top: 8px;',
        ),
      );
    });
  };

  const respawnAfterCatch = (): void => {
    hiding.releaseForCatch();
    hiding.setCatchSpotVisible(true);
    hiding.resetWardrobeCatchDoors?.();
    controller.warpTo(new Vector3(SPAWN.x, SPAWN.y, SPAWN.z), SPAWN.yaw);
    controller.setMovementLocked(false);
    ai.endKill();
    ai.resetToStart();
    held.setVisible(true);
    touch.setPaused(false);
    hud.showToast('You wake on the floor, and the house has shifted.', 4.0);
  };

  catchSequence = new DaayanKill({
    player: controller,
    ai,
    hud,
    camera: engine.camera,
    fx: killFx,
    onBedClimb: () => bedClimbSfx.play(),
    onReveal: () => catchSting.play(),
    onRespawn: respawnAfterCatch,
    onDeath: showDeathCard,
  });

  function onCaught(): void {
    if (ended || state.isDead()) return;
    const alive = state.caught();
    hud.setPrompt(null);
    // Each hiding kind has its own clip: the bed's climb / inverted-peek and the wardrobe's
    // doors-yank / grab, with the player's camera staying in the pocket for both. Start the beat
    // while the hiding spot is still active — the wardrobe's staging anchor comes from that spot —
    // then clear only the hiding state/mask: releaseForCatch does not warp or unlock the camera.
    // A missing clip or anchor falls through to the old instant consequence.
    const hidingKind = hiding.getActiveKind();
    const mode = hidingKind === 'bed' ? 'under-bed' : hidingKind === 'wardrobe' ? 'wardrobe' : 'standing';
    const started = catchSequence !== null && catchSequence.start(alive, mode);
    if (hidingKind !== null) hiding.releaseForCatch();
    // Under-bed and wardrobe jumpscares delay the stinger until her face slams into view (onReveal at
    // their reveal/grab beat). Standing kills and instant fallbacks still hit on the catch frame.
    if (!((mode === 'under-bed' || mode === 'wardrobe') && started)) catchSting.play();
    if (started) {
      held.setVisible(false);
      touch.setPaused(true);
      return;
    }

    held.setVisible(true);
    touch.setPaused(false);
    // No beat ran, so nothing should have removed the wardrobe; restore defensively anyway.
    hiding.setCatchSpotVisible(true);
    hiding.resetWardrobeCatchDoors?.();
    controller.warpTo(new Vector3(SPAWN.x, SPAWN.y, SPAWN.z), SPAWN.yaw);
    controller.setMovementLocked(false);
    ai.endKill();
    ai.resetToStart();
    if (!alive) showDeathCard();
    else hud.showToast('You wake on the floor, and the house has shifted.', 4.0);
  }

  function tryPrepareKill(): void {
    if (killDisposed || !daayanRoot) return;
    if (killClipReady && bedKillClipReady && wardrobeKillClipReady) return;
    if (!killClipReady && killClip && stampKillClipGrip(killClip, daayanRoot)) {
      ai.setKillClip(killClip);
      killClipReady = true;
    }
    if (!bedKillClipReady && bedKillClip && stampKillClipGrip(bedKillClip, daayanRoot)) {
      ai.setBedKillClip(bedKillClip);
      bedKillClipReady = true;
    }
    if (!wardrobeKillClipReady && wardrobeKillClip && stampKillClipGrip(wardrobeKillClip, daayanRoot)) {
      ai.setWardrobeKillClip(wardrobeKillClip);
      wardrobeKillClipReady = true;
    }
  }

  new GLTFLoader()
    .loadAsync('/assets/models/daayan-kill.glb')
    .then((gltf) => {
      const clip = gltf.animations[0];
      if (!clip) return;
      killClip = clip;
      tryPrepareKill();
    })
    .catch((err) => {
      // Optional asset: the instant catch path is the fallback, so this is a warning, not a red box.
      console.warn('kill clip unavailable; catches will use the instant path', err);
    });

  new GLTFLoader()
    .loadAsync('/assets/models/daayan-bed-kill.glb')
    .then((gltf) => {
      const clip = gltf.animations[0];
      if (!clip) return;
      bedKillClip = clip;
      tryPrepareKill();
    })
    .catch((err) => {
      console.warn('under-bed kill clip unavailable; bed catches will use the instant path', err);
    });

  new GLTFLoader()
    .loadAsync('/assets/models/daayan-wardrobe-kill.glb')
    .then((gltf) => {
      const clip = gltf.animations[0];
      if (!clip) return;
      wardrobeKillClip = clip;
      tryPrepareKill();
    })
    .catch((err) => {
      console.warn('wardrobe kill clip unavailable; wardrobe catches will use the instant path', err);
    });

  // --- The coffin burn ---
  /**
   * The last task before the gate. The three locks are already back, the gate is held, and the player
   * has returned to the open coffin with the lantern. The sequence is in-engine because the room,
   * coffin, skeleton and lantern are all here; only the fire is new.
   *
   * The lantern prop is loaded from the same `lantern.glb` the viewmodel uses. It is optional: if it
   * has not landed, the fire still ignites on schedule, because the beat must never depend on a
   * cosmetic prop.
   */
  const burnFx = new KillFx('burn-fx');
  const burnFire = new CoffinFire(scene, () => sonSkeleton);
  let burnPropRoot: Object3D | null = null;
  let burnDisposed = false;
  const burnProp = {
    show: () => {
      if (burnPropRoot) burnPropRoot.visible = true;
    },
    hide: () => {
      if (burnPropRoot) burnPropRoot.visible = false;
    },
    place: (x: number, y: number, z: number, spin: number) => {
      if (!burnPropRoot) return;
      burnPropRoot.position.set(x, y, z);
      // Tumble about the base as well as yaw; a lantern crossing the coffin upright reads as a prop
      // being slid into place rather than thrown.
      burnPropRoot.rotation.set(spin * 0.55, spin, spin * 0.35);
    },
  };
  void modelLoader
    .load('lantern.glb')
    .then(({ root }) => {
      if (burnDisposed) return;
      const prop = root.clone(true);
      fitToHeight(prop, 0.34, 0, 0, 0);
      prop.visible = false;
      scene.add(prop);
      burnPropRoot = prop;
    })
    .catch((err) => {
      // The fire and the beat still work without the flying prop; do not red-box the finale.
      console.warn('coffin burn lantern prop unavailable', err);
    });

  /**
   * Mission step 9. The burn no longer ends the run: the screen comes back from black, the lantern is
   * gone, and the camera light becomes the phone's flashlight (a cold, steady white). The player then
   * has to reach the main door and turn the three locks. The phone-raise animation is still to come.
   */
  const finishBurn = (): void => {
    if (ended || sonBurned) return;
    sonBurned = true;
    stopCoffinFireSound();
    state.solve('coffin-burn');
    burnSequence?.reset();
    // Same fist, no lantern: the phone goes into the hand the player has carried all game.
    held.setLanternShown(false);
    held.setVisible(true);
    phoneLight = true;
    // The camera light becomes a faint cool fill; the phone's own spot carries the beam.
    lantern.color.setHex(0xc8d4ff);
    phone.setActive(true);
    hud.showToast('The lantern is gone. You switch on your phone’s flashlight. Get to the main door.', 5.0);
  };

  burnSequence = new CoffinBurn({
    player: controller,
    hud,
    touch,
    held,
    camera: engine.camera,
    fx: burnFx,
    fire: burnFire,
    prop: burnProp,
    getTarget: () => {
      const target = new Vector3(PLACE.altar.x, BASE_Y + 0.05, PLACE.altar.z);
      if (sonSkeleton) {
        // The middle of the body, not its root. skeleton.glb's origin sits at its feet — measured,
        // root z 3.16 against a box of z 1.42..3.17 — so aiming at the root threw the lantern onto the
        // foot end and lit only the lower part of the coffin. The box centre is the middle of the
        // coffin bed; y is the bed the bones lie on, so the fire stands on it rather than inside it.
        const box = new Box3().setFromObject(sonSkeleton);
        box.getCenter(target);
        target.y = box.min.y + 0.03;
      }
      coffinFireTarget = target.clone();
      return target;
    },
    onIgnite: () => {
      lanternOut = true;
      if (coffinFireSound?.buffer) {
        if (coffinFireSound.isPlaying) coffinFireSound.stop();
        coffinFireHost.position.copy(coffinFireTarget);
        coffinFireHost.updateMatrixWorld(true);
        coffinFireSound.play();
      }
      daayanVocals.playScream(ai.getEye());
    },
    onFinish: finishBurn,
  });

  // --- Frame ---
  /**
   * Developer probe — extra handles on the existing `window.__daayan` object, in DEV builds only.
   *
   * The noise bar is the one mechanic that cannot be checked from outside the render loop: whether a
   * sprint actually fills the bar, whether the fill fires `noise:alert` at the right moment, and
   * whether the AI then routes to where the player stood, all depend on the live controller and the
   * live scene. A headless suite proves the AI half (see `tools/playtest-check.ts` BUG 3) but cannot
   * prove the wiring half, and the wiring half is what the player reported.
   *
   * `import.meta.env.DEV` is statically folded, so these additions are absent from a release bundle
   * rather than merely unreferenced. `main.ts` already publishes the base object unconditionally,
   * because the on-device perf gate reads it; this adds the scene-local handles it cannot reach.
   *
   *   __daayan.noise()   fill the bar and fire the alert, wherever the player is standing
   *   __daayan.level()   the bar's current value, 0–1
   *   __daayan.state()   her state, why, and how far away she is
   *   __daayan.open()    open the ritual screen without waiting for a full bar
   */
  let devProbe: NoiseSystem | null = null;
  if (import.meta.env.DEV) {
    const handles = (window as unknown as { __daayan?: Record<string, unknown> }).__daayan ?? {};
    handles.noise = () => devProbe?.fill();
    handles.level = () => devProbe?.getLevel() ?? 0;
    /**
     * The gait as the noise system sees it, which is the half that was wrong three times over.
     *
     * `bar()` prints one line: what the run control is doing, what the controller concluded from it,
     * and what the bar has done as a result. The distinction between `intent` and `running` is the
     * whole of the small-room bug — holding run while pressed against a wall is `intent: true,
     * running: false`, and that combination must hold the bar rather than drain it.
     */
    handles.bar = () => ({
      intent: controller.isRunIntent(),
      running: controller.isRunning(),
      level: Number((devProbe?.getLevel() ?? 0).toFixed(3)),
      alerted: devProbe?.hasFiredAlert() ?? false,
    });
    handles.state = () => ({
      state: ai.getState(),
      reason: ai.getReason(),
      awake: ai.isAwake(),
      away: ai.getPosition().distanceTo(engine.camera.position),
    });
    /**
     * Run the catch cutscene without waiting to be hunted. It spends a life exactly like a real
     * catch, so it exercises the respawn and death paths too; `killReady` says whether the clip
     * stamped onto her rig, and `killActive` is true for the 1.4 s the camera is locked.
     */
    handles.kill = () => onCaught();
    handles.killReady = () => killClipReady;
    /** Which of the three catch clips have stamped onto her rig (standing, bed, wardrobe). */
    handles.killModes = () => ({
      standing: killClipReady,
      bed: bedKillClipReady,
      wardrobe: wardrobeKillClipReady,
    });
    handles.killActive = () => catchSequence?.isActive() ?? false;
    handles.killElapsed = () => catchSequence?.getElapsed() ?? 0;
    /**
     * Stage the final burn without solving the whole house. This bypasses the trigger, not the beat:
     * it opens the coffin if needed, then starts the same sequence the interaction starts.
     */
    /**
     * Stage the ending without finding three keys: locks are bypassed, not the cut — the same
     * beginEnding() the third lock calls fires here, so the video and the end card are exercised.
     */
    handles.ending = () => {
      beginEnding();
      return true;
    };
    handles.burn = () => {
      if (!coffinOpenRequested) {
        coffinOpenRequested = true;
        coffinLid?.open();
      }
      return burnSequence?.start() ?? false;
    };
    handles.burnReady = () => ({
      gateUnlocked: state.gateUnlocked(),
      coffinOpen: coffinOpenRequested,
      sonBurned,
      active: burnSequence?.isActive() ?? false,
    });
    // Staging handle: lets a probe put her on a known spot for the cutscene without waiting for a
    // real hunt. DEV-only, like every other handle in this block.
    handles.ai = ai;
    /** Lockable interior door states, and a staging helper for lock/pounding tests from devtools. */
    handles.doors = () =>
      lockableDoors.map((d) => ({
        id: d.id,
        locked: d.isLocked(),
        open: d.isOpen(),
        shut: isShut(d),
        busy: d.isBusy(),
        pos: interact.get(d.id)?.pos.toArray(),
      }));
    handles.lockDoor = (id: string, lock = true) => {
      const d = lockableDoors.find((x) => x.id === id || x.id.endsWith(`.${id}`));
      if (!d || d.isBusy()) return false;
      if (d.isLocked() === lock) return true;
      return d.toggleLock();
    };
    /**
     * Take the red key without walking to it, so the hidden door can be tested end to end.
     *
     * The key lives under a pillow in the black magic room at the far end of the basement, and a door
     * that cannot be opened on demand cannot be checked — the prompt has to be watched changing from
     * "Locked" to "Turn the red key", and that is the whole of what this door does.
     */
    handles.open = () => ritualScreen?.open('A screen slides open.');
    /**
     * What the crosshair is actually on, as one pasteable line.
     *
     * A screenshot cannot say what it is a picture of, and "the lock on the door" is not a thing
     * the code has a name for. This raycasts from the camera and walks up to the nearest named
     * ancestor, which for an imported prop is the placement row's `id` — so it answers both "which
     * object is this" and "where in the world is it", which together are enough to place or remove
     * anything without a debugger.
     */
    handles.look = () => {
      const dir = new Vector3();
      engine.camera.getWorldDirection(dir);
      // Start half a metre out, not at the eye. The camera carries the held lantern, the arm and the
      // fist as children — thirteen of them — so a ray from the eye hits the viewmodel at 0.2 m every
      // single time and the probe answers "grade" for the whole house. Nothing placeable is closer than
      // half a metre anyway, and the reach of every interaction in the game is longer than that.
      const from = engine.camera.position.clone().addScaledVector(dir, 0.5);
      const caster = new Raycaster(from, dir, 0.05, 30);
      const hits = caster.intersectObjects(engine.scene.children, true);
      const hit = hits.find((h) => h.object.visible);
      if (hit === undefined) return 'nothing';
      // The whole chain, innermost first. A placement row names the root it was loaded into, so the
      // useful answer is usually the second or third entry — but which one is only knowable by looking,
      // and reporting one name guessed wrong is worse than reporting five that are right.
      const chain: string[] = [];
      let o: Object3D | null = hit.object;
      while (o !== null && chain.length < 6) {
        if (o.name !== '') chain.push(o.name);
        o = o.parent;
      }
      const p = hit.point;
      return (
        `chain=${chain.join(' < ') || '(unnamed)'} ` +
        `at(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) d=${hit.distance.toFixed(2)}`
      );
    };
    /**
     * Where the player is standing and which way they are looking, as one pasteable line.
     *
     * Prop placement needs both numbers and needs them from the player's own eyes: the position is
     * where the thing goes, and the heading is which way its front faces. It reads the camera's
     * forward vector rather than the controller's yaw so that "stand at the door and look at it"
     * means exactly what it sounds like — the answer describes the sightline, not an internal angle.
     */
    /**
     * What the interaction system currently holds, and which one it is offering.
     *
     * Added while wiring the hidden room's book, because "I published an anchor and no prompt
     * appeared" has two very different causes that look identical from a screenshot: the anchor
     * never reached `interact`, or it reached it and is out of reach / facing away. `ids` answers
     * the first and `nearest` the second, with the distance and the facing dot product for the
     * candidate closest to the crosshair.
     *
     *   __daayan.interactables()  -> { count, ids, current, nearest }
     */
    /** Fire one interaction by id, for staging screenshots and cutscene tests. */
    handles.use = (id: string) => {
      const item = interact.get(id);
      if (!item) return 'missing';
      item.onUse();
      return 'used';
    };
    handles.interactables = () => {
      const cam = engine.camera;
      const dir = new Vector3();
      cam.getWorldDirection(dir);
      const ids = interact.listIds();
      let nearest: Record<string, unknown> | null = null;
      let best = Infinity;
      for (const it of interact.list()) {
        const to = it.pos.clone().sub(cam.position);
        const dist = to.length();
        if (dist > best) continue;
        best = dist;
        nearest = {
          id: it.id,
          dist: Number(dist.toFixed(3)),
          reach: it.reach ?? 2.2,
          facing: Number(dist < 1e-4 ? 1 : to.divideScalar(dist).dot(dir).toFixed(3)),
          label: it.label(),
        };
      }
      return { count: ids.length, ids, current: interact.getCurrent()?.id ?? null, nearest };
    };
    handles.where = () => {
      const p = controller.getPosition();
      const dir = new Vector3();
      engine.camera.getWorldDirection(dir);
      return (
        `pos(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})  ` +
        `dir(${dir.x.toFixed(2)}, ${dir.y.toFixed(2)}, ${dir.z.toFixed(2)})  ` +
        `yaw(${Math.atan2(dir.x, dir.z).toFixed(2)})`
      );
    };
    /**
     * The simulation clock, in seconds. Added because every timing-sensitive probe was wrong without
     * it, and the failure mode was silent and convincing.
     *
     * `engine.clock` advances by the fixed timestep once per logic step, and `GameLoop` clamps a
     * frame's contribution to `maxFrameDt` (0.1 s) while running at most 8 steps per frame. In a
     * Chrome tab that is not being composited, `requestAnimationFrame` drops to about 1 Hz, so the
     * *game* advances ~0.1 s per real second — roughly 16x slower than wall time. A probe that waits
     * on `setTimeout(3000)` therefore waits 0.3 s of game time, and then reports a slow tween as a
     * stuck door. Waiting on this value instead makes a settle wait mean the same thing at any
     * framerate.
     *
     *   __daayan.clock()  -> game seconds since the scene loaded
     */
    handles.clock = () => clock;
    handles.warp = (x: number, y: number, z: number, yaw?: number) => {
      controller.warpTo(new Vector3(x, y, z), yaw);
    };
    handles.openWardrobe = () => {
      if (hiddenWardrobe && !hiddenWardrobe.isOpen()) {
        hiddenWardrobe.toggle();
      }
    };
    /**
     * A live player-position readout, DEV builds only.
     *
     * Added because placing geometry from a screenshot needs the screenshot to carry a world
     * coordinate, and a hand-drawn region cannot be converted into one. "Put a wall here" arrives as
     * a 2D outline with no depth, no yaw and no scale; the same outline from two different rooms
     * describes two different walls. With this on screen a screenshot is self-locating, and the
     * numbers can be read straight off it.
     *
     * It sits above the AI readout rather than in it because that line is written by Debug.ts, which
     * has no handle on the controller — and because this one is about the *player*, which is the thing
     * a geometry report is always implicitly about.
     *
     * Prints the EYE position (what `getPosition()` returns) and the feet height beside it, since
     * every floor and wall in this house is specified by the surface under the feet and the two differ
     * by the eye height.
     */
    const posReadout = document.createElement('div');
    posReadout.id = 'daayan-pos-readout';
    posReadout.style.cssText =
      'position:fixed;left:6px;bottom:66px;z-index:60;font:12px/1.35 ui-monospace,monospace;' +
      'color:#e8e8e8;background:rgba(0,0,0,.62);padding:2px 7px;border-radius:3px;' +
      'pointer-events:none;white-space:pre';
    document.body.appendChild(posReadout);
    const posTimer = window.setInterval(() => {
      const at = controller.getPosition();
      const dir = new Vector3();
      engine.camera.getWorldDirection(dir);
      const yaw = Math.atan2(dir.x, dir.z);
      // The eye height is not reachable from here (`currentEyeHeight` and `opts` are both private), so
      // the readout gives the eye and the feet as eye-minus-eye-height using the controller's standing
      // default of 1.7. Crouched readings will be 0.6 out on the feet figure — visible and obvious
      // rather than silently wrong, and the eye figure is exact either way.
      const feet = at.y - 1.7;
      posReadout.textContent =
        `pos(${at.x.toFixed(2)}, ${at.y.toFixed(2)}, ${at.z.toFixed(2)})` +
        `  feet(~${feet.toFixed(2)})  yaw(${yaw.toFixed(2)})`;
    }, 200);
    void posTimer;
    (window as unknown as { __daayan: unknown }).__daayan = handles;
  }

  let clock = 0;
  const AMB_TOP = ambient.intensity;
  const HEMI_TOP = hemi.intensity;
  /** Engine's baseline grade, so the storey lerp below is relative to it rather than a second source. */
  const EXP_TOP = engine.renderer.toneMappingExposure;

  const update = (dt: number): void => {
    clock += dt;
    // The clips and the rig land in either order. One cheap guard per frame until all three exist.
    if (!killClipReady || !bedKillClipReady || !wardrobeKillClipReady) tryPrepareKill();

    // Animated props advance even behind an open overlay; freezing a visible idle while the player
    // reads a note would make it twitch on close. The Daayan's sole mixer advances in ai.update.
    models.update(dt);
    // Also before the overlay return, and for the same reason: the cat is mid-stride between two
    // waypoints, and freezing it while the player reads a note would leave it standing in a doorway.
    cat.update(dt);
    // The ritual screen, once. It is paused until the player uses it and re-paused by the clip's own
    // clampWhenFinished, so outside those 1.3 seconds this call costs a null check and a timeScale of 0.
    ritualScreen?.tick?.(dt);
    // The coffin's lid, for the same reason and with the same cost: parked shut until the sequence is
    // solved, then one 1.2 s swing, then clamped open.
    coffinLid?.tick(dt);
    for (const f of animatedFurnitures) f.tick(dt);
    // After the drawers have moved this frame, so the prompt is on the paper and not a frame behind it.
    for (const f of followers) {
      const r = f.root();
      if (r === null) continue;
      // Parents too: the drawer node moved this frame and nothing has refreshed its matrix yet. The
      // box centre, not the root's origin, because fitToHeight leaves the origin off the geometry.
      r.updateWorldMatrix(true, true);
      followBox.setFromObject(r).getCenter(f.at);
      f.at.y += f.dy;
    }

    // Tweens run backwards so a finished one can be spliced out mid-loop.
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      if (!tw) continue;
      tw.t += dt;
      const u = Math.min(tw.t / tw.dur, 1);
      tw.apply(easeOut(u));
      if (u >= 1) tweens.splice(i, 1);
    }
    // Near-plane hiding for swinging/ajar leaves, after their tweens and ModelProps' root cull.
    for (const d of lockableDoors) d.update(engine.camera.position);

    // Two out-of-phase sines: one fast enough to read as flame, one slow enough to read as
    // draught. There is no longer an "off" branch here — see LANTERN_LIT.
    const flame = 3.0 + Math.sin(clock * 11.3) * 0.22 + Math.sin(clock * 4.1) * 0.14;
    // After the burn the camera light is the phone flashlight: steady, no flicker.
    lantern.intensity = phoneLight ? PHONE_FILL : lanternOut ? 0 : flame;
    // The arm carrying it. Cosmetic sway only, and it rides the same clock as the flame.
    held.update(dt, LANTERN_LIT);

    // Depth, not rooms (§2). One lerp on the fill terms, so the basement is darker without a
    // second fog volume and without knowing which room the player is standing in.
    const eyeY = engine.camera.position.y;
    const depth = Math.min(Math.max(-eyeY / 3, 0), 1);
    // Height does the opposite, for a reason that is about the art rather than the mood: the upper
    // storey is an imported apartment, its albedo a fraction of the procedural plaster's and its
    // main room 10 x 11 m rather than a 2.6 m corridor, so the same lantern lands far less light per
    // surface and the room read as unlit even with the stronger flame. Keyed off the eye height that
    // culls that room in (ModelProps.minEyeY) so the two agree on where a storey begins, and
    // exclusive with `depth` by construction — nobody is above 1.9 and below 0 at the same time.
    //
    // Quadrupling the fill for one storey was the first version of this and it was the wrong lever:
    // the boost lands on *every* surface above eye 1.9, including the stair shaft's procedural plaster,
    // whose albedo is several times the imported room's — so it saturated to a flat cream slab in the
    // same frame as the still-dark apartment, which is what read as "ajeeb". 1.8 is where the plaster
    // stays a gradient; the room's own darkness is carried by ModelProps.curve instead, at the material
    // level, where it reaches what the lantern lands on it too. Measured on the phone at (16, 4.1, 3.7)
    // and at the far corner (22.5, 4.1, 6.0), the worst sightline in the game.
    //
    // Ambient and hemi move together now. They were split 3.16/3.03 when this term was carrying the
    // whole storey; at 1.8 the difference is below what the phone shows, and one number is one thing
    // to retune.
    const up = Math.min(Math.max((eyeY - 1.9) / 0.6, 0), 1);
    ambient.intensity = AMB_TOP * (1 - 0.72 * depth) * (1 + 1.8 * up);
    hemi.intensity = HEMI_TOP * (1 - 0.74 * depth) * (1 + 1.8 * up);
    // Hemi's ground colour is the other half of "dark redish". It is a warm brown, and hemi hands a
    // *ceiling* its ground colour, so upstairs — where the fill is the strongest light in the room and
    // the ceiling is 10 x 11 m of it — that brown was being painted over the whole apartment. Neutral
    // grey of about the same luminance up there, the authored brown left untouched downstairs, where
    // the user already signed off on how it looks.
    hemi.groundColor.lerpColors(GROUND_LOW, GROUND_UP, up);
    // Exposure rides the same term. Tone mapping is the one control that lifts the *shadows* rather
    // than adding light: ACES has a toe that halves anything under about 0.02, which is exactly where
    // the far half of that room sits, and no amount of fill fixes a curve. It is a uniform, so
    // rewriting it per frame costs nothing — no shader recompile, unlike changing the operator.
    // 0.05 rather than the old 0.2: past about 1.45 the plaster by the stair door goes again.
    engine.renderer.toneMappingExposure = EXP_TOP * (1 + 0.05 * up);

    hud.update(dt);
    noiseSystem.update(dt, controller.isRunning());
    hud.setNoiseLevel(noiseSystem.getLevel());
    // Written every frame rather than on the `player:lives` event, because the "begin again" path
    // restores all three at once from a button handler and an event-only update would need a second
    // emitter for that case. `setLives` is a handful of style writes and only touches changed state.
    hud.setLives(state.getLives());
    {
      const c = hudCoords(controller.getPosition(), controller.getGroundY());
      hud.setCoords(c.x, c.y, c.z);
    }

    /**
     * Her tick.
     *
     * Deliberately after the player has advanced for this frame — `main.ts` has already moved the
     * controller — so she perceives and reacts to where the player *is*, not where they were one frame
     * ago. Running her before `models.update` above would also work, but then her own mixer would be a
     * frame behind the pose she just wrote.
     *
     * Paused behind an open overlay, with everything else that is not scenery: reading a note should
     * not be a chance to be crept up on, and §27's whole scheduling design assumes she is not the
     * thing costing frames while the player is stationary.
     */
    // The burn freezes her too. The player is standing over the coffin; a catch landing during the
    // ignition would only replace the finale with a respawn.
    if (!anyOverlayOpen() && !burnSequence?.isActive() && !endingActive) ai.update(dt);
    // Occasional patrol vocals (cackle / crying) positioned on her live head/mouth in 3D HRTF.
    daayanVocals.update(
      dt,
      ai.getEye(),
      !anyOverlayOpen()
        && !burnSequence?.isActive()
        && !endingActive
        && !(catchSequence?.isActive())
        && ai.isAwake()
        && ai.getState() === 'PATROL',
    );

    // The cutscenes' clocks, cameras and black. They run after her mixer tick so the frame the camera
    // lands on belongs to the pose just produced, and before the prompt/escape code so a locked
    // player cannot interact with the room while a beat owns the camera.
    catchSequence?.update(dt);
    // After the sequence has written this frame's look and shake, so the fist lands on the camera
    // the renderer is about to draw from. Her mixer has already posed the arm; this only re-aims it.
    if (catchSequence?.isActive() && catchSequence.getMode() === 'standing') {
      daayanGrab.apply(catchSequence.getElapsed());
    }
    // Wardrobe sequence: keep the cabinet body/frame visible throughout and swing the two real door
    // leaves open on their hinges while she pulls them (0.07 -> 0.46 s), then she charges at POV.
    if (catchSequence?.isActive() && catchSequence.getMode() === 'wardrobe') {
      hiding.setCatchSpotVisible(true);
      hiding.updateWardrobeCatchDoors?.(catchSequence.getElapsed());
    }
    burnSequence?.update(dt);
    if (catchSequence?.isActive() || burnSequence?.isActive() || endingActive) {
      hud.setPrompt(null);
      hud.setSecondaryPrompt(null);
      touch.setInteractionVerb('interact');
      touch.setSecondaryAction(null);
      return;
    }

    // The hunt's start, once the ritual door has finished sliding.
    if (wakeDaayanAt !== 0 && performance.now() / 1000 >= wakeDaayanAt) {
      wakeDaayanAt = 0;
      ai.wake();
    }

    if (anyOverlayOpen()) {
      // No prompt behind an open overlay, and no picking either: the tap that closes the note
      // must not also be able to fire whatever the camera happens to be aimed at.
      hud.setPrompt(null);
      hud.setSecondaryPrompt(null);
      touch.setInteractionVerb('interact');
      touch.setSecondaryAction(null);
      return;
    }
    // Developer probe: run `noise()` from the devtools console to fill the bar and fire the alert by
    // hand, which is the only way to reproduce the "bar maxed, she never came" report in a real
    // browser without sprinting the whole house. See `__daayan` for the rest of the readout.
    devProbe = noiseSystem;
    hud.setPrompt(interact.update());
    touch.setInteractionVerb(interact.getCurrentVerb());
    const secondaryLabel = interact.getSecondaryLabel();
    hud.setSecondaryPrompt(secondaryLabel);
    touch.setSecondaryAction(secondaryLabel !== null ? interact.getSecondaryVerb() : null);
    // After the overlay return and after the prompt, because this is the other half of the same thing:
    // what the player can touch on purpose, and what they knock over by accident. It reads the
    // controller's position, which main.ts has already advanced for this frame.
    noiseProps?.update(dt);
  };

  const dispose = (): void => {
    killDisposed = true;
    burnDisposed = true;
    catchSequence?.dispose();
    burnSequence?.dispose();
    killFx.dispose();
    burnFx.dispose();
    burnFire.dispose();
    if (burnPropRoot) {
      scene.remove(burnPropRoot);
      burnPropRoot = null;
    }
    ai.dispose();
    interact.clear();
    hiding.dispose();
    hud.dispose();
    inspector?.dispose();
    inspector = null;
    overlay.dispose();
    tweens.length = 0;
    models.dispose();
    held.dispose();
    phone.dispose();
    cat.dispose();
    footsteps.dispose();
    doorLockAudio.dispose();
    daayanVocals.dispose();
    stopCoffinFireSound();
    coffinFireHost.removeFromParent();
    if (almirahCloseSound?.isPlaying) almirahCloseSound.stop();
    almirahCloseHost.removeFromParent();
    audio.dispose();
    noiseSystem.dispose();
    modelLoader.dispose();

    engine.camera.remove(lantern);
    lantern.dispose();
    scene.remove(ambient, hemi, moon, house.group, props.group, fixtures);
    ambient.dispose();
    hemi.dispose();
    moon.dispose();

    disposeGroup(props.group);
    disposeGroup(fixtures);
    house.dispose();
    for (const d of disposables) d.dispose();
    scene.fog = null;
  };

  return {
    update,
    startupReady: models.startupReady,
    allReady: models.allReady,
    warm: () => models.warm(engine.renderer),
    overlayOpen: () => anyOverlayOpen(),
    closeOverlay: () => {
      if (inspector?.isOpen()) {
        inspector.close();
        return true;
      }
      if (!overlay.isOpen()) return false;
      overlay.close();
      return true;
    },
    isHidden: () => hiding.isHidden(),
    isCinematic: () =>
      (catchSequence?.isActive() ?? false) || (burnSequence?.isActive() ?? false) || endingActive,
    dispose,
  };
}

