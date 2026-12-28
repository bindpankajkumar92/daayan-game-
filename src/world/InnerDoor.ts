/**
 * InnerDoor — the leaf standing in the doorway cut through the upper flat's east partition.
 *
 * Geometry is carved out of `room-upper.glb` at `UPPER_INNER_CUT` and lined by HouseScene's casing; the
 * hinge, blocker, lockable bolt and near-plane handling are shared in LockableDoor.ts. This wrapper
 * preserves the original hook signature, pivot name, speed and strings.
 */

import type { Object3D } from 'three';
import type { AABB, FPController } from '@/player/FPController';
import type { InteractionSystem } from '@/game/Interaction';
import { UPPER_INNER, UP_Y } from '@/world/HouseRooms';
import { armLockableDoor, type LockableDoorHandle } from '@/world/LockableDoor';

export interface InnerDoorDeps {
  aabbs: AABB[];
  npcLeafSolids?: AABB[];
  /** For the leaf's own keep-out: its radius, and where it is when the leaf needs to move. */
  player: FPController;
  interact: InteractionSystem;
  tween: (dur: number, apply: (k: number) => void) => void;
  toast: (msg: string) => void;
  onError: (err: unknown, where: string) => void;
}

export function armInnerDoor(root: Object3D, deps: InnerDoorDeps): LockableDoorHandle | null {
  return armLockableDoor(
    root,
    {
      id: 'upper.inner-door',
      pivotName: 'inner-door.pivot',
      opening: {
        axis: 'z',
        x: UPPER_INNER.x,
        z: UPPER_INNER.z,
        half: UPPER_INNER.half,
        y0: UP_Y,
        top: UPPER_INNER.top,
        thickness: 0.28,
      },
      leafSelector: 'all',
      start: 'closed',
      hinge: 'min',
      openAngleRad: (100 * Math.PI) / 180,
      openTime: 1.0,
      openToast: 'The door swings back, and the rest of the flat opens up.',
      closeToast: 'You swing it shut, and the corridor clears.',
    },
    deps,
  );
}
