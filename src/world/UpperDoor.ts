/**
 * UpperDoor — the flat's front door, in the opening at the top of the stair.
 *
 * Placement and casing notes live with the model row (`door.glb` in ModelProps) and HouseRooms. The
 * leaf/arming mechanics are shared with every other lockable door in LockableDoor.ts; this wrapper
 * keeps the historical hook signature, pivot name, timings and prompts.
 */

import type { Object3D } from 'three';
import type { AABB, FPController } from '@/player/FPController';
import type { InteractionSystem } from '@/game/Interaction';
import { UPPER, UPPER_DOOR, UP_Y } from '@/world/HouseRooms';
import { armLockableDoor, type LockableDoorHandle } from '@/world/LockableDoor';

export interface UpperDoorDeps {
  aabbs: AABB[];
  npcLeafSolids?: AABB[];
  /** For the leaf's own keep-out: its radius, and where it is when the leaf needs to move. */
  player: FPController;
  interact: InteractionSystem;
  tween: (dur: number, apply: (k: number) => void) => void;
  toast: (msg: string) => void;
  onError: (err: unknown, where: string) => void;
}

export function armUpperDoor(root: Object3D, deps: UpperDoorDeps): LockableDoorHandle | null {
  return armLockableDoor(
    root,
    {
      id: 'upper.door',
      pivotName: 'upper-door.pivot',
      opening: {
        axis: 'z',
        x: UPPER.x0,
        z: UPPER_DOOR.z,
        half: UPPER_DOOR.half,
        y0: UP_Y,
        top: UPPER_DOOR.top,
        thickness: 0.28,
      },
      leafSelector: 'named',
      start: 'closed',
      hinge: 'min',
      openAngleRad: (100 * Math.PI) / 180,
      openTime: 1.4,
      openToast: 'The door gives, and the flat exhales.',
      closeToast: 'You pull the door shut behind you.',
    },
    deps,
  );
}
