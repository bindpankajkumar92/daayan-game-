/**
 * Core type primitives used across the engine.
 * Kept in a separate file so other modules can import without circular deps.
 */

import type { Vector3 } from 'three';

export type Vec3 = Vector3;

/** Identifier for a logical entity in the world (room, door, key, prop, etc.). */
export type EntityId = string;

/** Generic event payload map. Add new event names as the system grows. */
export type GameEventMap = {
  // Phase 1+ events
  'engine:ready': void;
  'frame:tick': { dt: number; elapsed: number };
  'resize': { width: number; height: number; pixelRatio: number };
  'debug:toggle': void;
  'quality:change': { tier: 'low' | 'mid' | 'high' };
  'resolution:change': { scale: number };

  // Phase 3+ events (declared now so the bus is typed end-to-end)
  'noise:emitted': { pos: Vec3; radius: number; kind: 'footstep' | 'door' | 'object' | 'impact' | 'cat' };
  'noise:alert': { pos: Vec3; level: number };
  'item:collected': { id: EntityId; kind: 'key' | 'item' };
  /**
   * `pos` is the doorway centre, where the audio cue is placed. `swingTime` is the leaf's tween
   * duration in seconds (LockableDoor's `openTime`, or the short push-open swing) so the close cue can
   * land its thud when the leaf visually reaches the frame. `pushed` marks an ajar leaf walked wide
   * open by the player's body rather than swung by a press — a lighter touch, played a little softer.
   */
  'door:state': { id: EntityId; state: 'locked' | 'unlocked' | 'open' | 'closed' | 'slam'; pos?: Vec3; swingTime?: number; pushed?: boolean };
  /**
   * Daayan attacking a player-locked door. This is deliberately NOT `noise:emitted`: her own racket
   * must never fill the player's noise bar or make her investigate herself. Audio subscribes here.
   * `pos` is where this cue is heard (her position for creepy vocals, the door for impacts); `doorPos`
   * is always the door centre. Phases run start → bang/voice* → breach → end, or end on cancel.
   */
  'daayan:door-pounding': {
    phase: 'start' | 'bang' | 'voice' | 'breach' | 'end';
    doorId: EntityId;
    pos: Vec3;
    doorPos: Vec3;
    hit: number;
    totalHits: number;
    intensity: number;
  };
  'puzzle:solved': { id: EntityId };
  'gate:progress': { locksRemaining: number };
  'player:hidden': { hidden: boolean; spotId: EntityId };
  'player:lives': { remaining: number; atCheckpoint: EntityId };
  'checkpoint:saved': { id: EntityId };
  'daayan:state': { state: string };
  'game:caught': void;
  'game:escaped': void;
  'story:beat': { id: string };
};

export type QualityTier = 'low' | 'mid' | 'high';

export interface QualitySettings {
  tier: QualityTier;
  renderScale: number; // 0.6 - 1.5
  maxRealTimeLights: number;
  shadowMapEnabled: boolean;
  textureMaxSize: number;
  fpsCap: number; // 0 = uncapped
  dynamicResolutionEnabled: boolean;
}
