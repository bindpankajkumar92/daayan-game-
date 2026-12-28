/**
 * DoorPounding — the locked-door assault clock, kept pure so its timing is testable without a scene.
 *
 * This is NOT polite knocking. The lady throws herself at a bolted door in hard, irregular wallops:
 * five or six of them, with a heavy beat between each and creepy vocal cues in the gaps. Only after
 * the last blow and a short strain beat does the latch give (`breach`) and the door swing open.
 *
 * At most one cue phase is produced per `update()` call, so a slow frame can never bunch three hits
 * into the same instant. `cancel()` ends the attempt with no breach when the player unlocks the door,
 * she gets stunned, or she spots the player on her own side of it.
 */

export interface DoorPoundingTune {
  /** Minimum number of heavy blows before the door gives. */
  minHits: number;
  /** Maximum number of heavy blows (inclusive). */
  maxHits: number;
  /** Creepy intake/stare beat on reaching the door before the first impact. */
  firstHitDelay: number;
  /** Fastest gap between heavy blows, seconds. */
  minInterval: number;
  /** Slowest gap between heavy blows, seconds. */
  maxInterval: number;
  /** Spacing of extra creepy vocal cues while she is at the door. */
  voiceInterval: number;
  /** Beat between the last heavy blow and the latch/door giving way. */
  breachDelay: number;
}

export const DOOR_POUNDING_TUNE: DoorPoundingTune = {
  minHits: 5,
  maxHits: 6,
  firstHitDelay: 0.68,
  minInterval: 0.66,
  maxInterval: 0.86,
  voiceInterval: 1.85,
  breachDelay: 0.5,
};

export type DoorPoundingSignalType = 'start' | 'bang' | 'voice' | 'breach' | 'end';

export interface DoorPoundingSignal {
  type: DoorPoundingSignalType;
  /** Completed blows so far (0 on start). */
  hit: number;
  /** Total blows planned for this attempt: always 5 or 6 with the default tune. */
  totalHits: number;
  /** 0..1 strength hint for audio pitch/volume and door shake. */
  intensity: number;
}

export class DoorPounding {
  private running = false;
  private hits = 0;
  private total = 0;
  private hitTimer = 0;
  private voiceTimer = 0;
  private breachTimer = 0;

  constructor(
    private readonly rng: () => number = Math.random,
    private readonly tune: DoorPoundingTune = DOOR_POUNDING_TUNE,
  ) {}

  get isActive(): boolean {
    return this.running;
  }

  /** Begin a new assault. Returns the start cue, or [] if one is already in progress. */
  start(): DoorPoundingSignal[] {
    if (this.running) return [];
    const span = Math.max(0, Math.floor(this.tune.maxHits - this.tune.minHits));
    this.total = this.tune.minHits + Math.min(span, Math.floor(this.rng() * (span + 1)));
    this.hits = 0;
    this.hitTimer = this.tune.firstHitDelay;
    this.voiceTimer = this.tune.voiceInterval;
    this.breachTimer = 0;
    this.running = true;
    return [{ type: 'start', hit: 0, totalHits: this.total, intensity: 0.75 }];
  }

  /** Advance the assault clock. At most one bang/voice phase (plus terminal events) per call. */
  update(dt: number): DoorPoundingSignal[] {
    if (!this.running || dt <= 0) return [];

    if (this.hits < this.total) {
      this.hitTimer -= dt;
      this.voiceTimer -= dt;
      if (this.hitTimer <= 0) {
        this.hits++;
        const progress = this.total > 1 ? (this.hits - 1) / (this.total - 1) : 1;
        const intensity = 0.78 + 0.22 * progress;
        const bang: DoorPoundingSignal = { type: 'bang', hit: this.hits, totalHits: this.total, intensity };
        if (this.hits >= this.total) {
          this.breachTimer = this.tune.breachDelay;
          this.voiceTimer = this.tune.voiceInterval;
        } else {
          this.hitTimer = this.tune.minInterval + this.rng() * (this.tune.maxInterval - this.tune.minInterval);
        }
        return [bang];
      }
      if (this.voiceTimer <= 0) {
        this.voiceTimer = this.tune.voiceInterval;
        return [{ type: 'voice', hit: this.hits, totalHits: this.total, intensity: 0.85 }];
      }
      return [];
    }

    this.breachTimer -= dt;
    this.voiceTimer -= dt;
    if (this.breachTimer <= 0) {
      this.running = false;
      return [
        { type: 'breach', hit: this.hits, totalHits: this.total, intensity: 1 },
        { type: 'end', hit: this.hits, totalHits: this.total, intensity: 0 },
      ];
    }
    if (this.voiceTimer <= 0) {
      this.voiceTimer = this.tune.voiceInterval;
      return [{ type: 'voice', hit: this.hits, totalHits: this.total, intensity: 0.9 }];
    }
    return [];
  }

  /** Stop an unfinished assault cleanly (player unlocked, stun, target became reachable). */
  cancel(): DoorPoundingSignal[] {
    if (!this.running) return [];
    this.running = false;
    return [{ type: 'end', hit: this.hits, totalHits: this.total, intensity: 0 }];
  }
}
