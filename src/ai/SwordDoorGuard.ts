/**
 * SwordDoorGuard — keeps the Daayan's sword and fist on her OWN side of a locked door while she pounds it.
 *
 * The walk clip drives her right arm through swings that carry the sword up to ~1.78 m in front of her
 * feet. Her body stops ~0.38 m from a closed door, so an ordinary mixer frame pushes the blade straight
 * through the leaf (and when the leaf is shaking, makes her look like she is slicing it open).
 *
 * Runs AFTER `mixer.update()` on every pounding frame:
 *   - Never touches the hand-to-sword holder transform, so the measured finger grip cannot break.
 *   - Checks the 8 corners of the sword's local bounding box plus the grip origin against the halfspace
 *     on HER side of the door. Because a linear halfspace on a convex box bounds every point inside it,
 *     all sword mesh vertices are guaranteed behind that plane, not just a tip marker.
 *   - If the current animation frame already clears the door, changes NOTHING (natural walk motion).
 *   - Otherwise applies the SMALLEST corrective rotation along the shortest arc toward an outward,
 *     downward carry target: forearm first, and upperarm pull-back only if forearm alone is not enough.
 *     Normal animation resumes automatically when pounding stops, because the mixer rewrites the bone
 *     quaternion tracks on its next update.
 */

import { Box3, Matrix4, Quaternion, Vector3, type Mesh, type Object3D } from 'three';
import type { AABB } from '@/player/FPController';
import type { Vec3 } from '@/core/types';

const UPPERARM_BONE = 'CC_Base_R_Upperarm_078';
const FOREARM_BONE = 'CC_Base_R_Forearm_079';
const HOLDER_NAME = 'daayan.sword';

/** Minimum metres beyond the door blocker's outer face that sword and grip stay on her side. */
const SWORD_FACE_CLEARANCE = 0.11;
const COARSE_STEPS = 28;
const REFINE_STEPS = 8;

export class SwordDoorGuard {
  private boundRoot: Object3D | null = null;
  private upperarm: Object3D | null = null;
  private forearm: Object3D | null = null;
  private holder: Object3D | null = null;
  /** Eight corners of the sword's AABB in holder-local space, plus the holder origin (fist centre). */
  private readonly localPoints: Vector3[] = [];

  private readonly h0 = new Matrix4();
  private readonly mRot = new Matrix4();
  private readonly mCand = new Matrix4();
  private readonly qStep = new Quaternion();
  private readonly qFull = new Quaternion();
  private readonly qBest = new Quaternion();
  private readonly parentQ = new Quaternion();
  private readonly boneWorldQ = new Quaternion();
  private readonly localResultQ = new Quaternion();
  private readonly pivot = new Vector3();
  private readonly gripW = new Vector3();
  private readonly endW = new Vector3();
  private readonly curDir = new Vector3();
  private readonly axis = new Vector3(0, 1, 0);
  private readonly rotOffset = new Vector3();
  private readonly localBox = new Box3();

  /** Bind bones and sword; false until both exist (sword loads asynchronously after the rig). */
  private bind(root: Object3D): boolean {
    const upperarm = root.getObjectByName(UPPERARM_BONE);
    const forearm = root.getObjectByName(FOREARM_BONE);
    const holder = root.getObjectByName(HOLDER_NAME);
    this.upperarm = upperarm ?? null;
    this.forearm = forearm ?? null;
    this.holder = holder ?? null;
    if (!upperarm || !forearm || !holder) return false;

    root.updateWorldMatrix(true, true);
    const invHolder = new Matrix4().copy(holder.matrixWorld).invert();
    const rel = new Matrix4();
    const corner = new Vector3();
    this.localBox.makeEmpty();

    holder.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const bb = mesh.geometry.boundingBox;
      if (!bb) return;
      rel.multiplyMatrices(invHolder, mesh.matrixWorld);
      for (let i = 0; i < 8; i++) {
        corner.set(
          i & 1 ? bb.max.x : bb.min.x,
          i & 2 ? bb.max.y : bb.min.y,
          i & 4 ? bb.max.z : bb.min.z,
        );
        corner.applyMatrix4(rel);
        this.localBox.expandByPoint(corner);
      }
    });
    if (this.localBox.isEmpty()) return false;

    this.localPoints.length = 0;
    for (let i = 0; i < 8; i++) {
      this.localPoints.push(
        new Vector3(
          i & 1 ? this.localBox.max.x : this.localBox.min.x,
          i & 2 ? this.localBox.max.y : this.localBox.min.y,
          i & 4 ? this.localBox.max.z : this.localBox.min.z,
        ),
      );
    }
    this.localPoints.push(new Vector3(0, 0, 0)); // fist centre at holder origin
    this.boundRoot = root;
    return true;
  }

  private minOutFor(candidate: Matrix4, pcx: number, pcz: number, nx: number, nz: number): number {
    const e = candidate.elements;
    let min = Infinity;
    for (const p of this.localPoints) {
      const x = p.x, y = p.y, z = p.z;
      const wx = (e[0] ?? 0) * x + (e[4] ?? 0) * y + (e[8] ?? 0) * z + (e[12] ?? 0);
      const wz = (e[2] ?? 0) * x + (e[6] ?? 0) * y + (e[10] ?? 0) * z + (e[14] ?? 0);
      const out = (wx - pcx) * nx + (wz - pcz) * nz;
      if (out < min) min = out;
    }
    return min;
  }

  private candidateFor(q: Quaternion): Matrix4 {
    this.mRot.makeRotationFromQuaternion(q);
    this.mCand.multiplyMatrices(this.mRot, this.h0);
    this.rotOffset.copy(this.pivot).applyQuaternion(q);
    this.mCand.elements[12] += this.pivot.x - this.rotOffset.x;
    this.mCand.elements[13] += this.pivot.y - this.rotOffset.y;
    this.mCand.elements[14] += this.pivot.z - this.rotOffset.z;
    return this.mCand;
  }

  /**
   * Rotate `bone` about its own joint origin by the smallest angle along its shortest arc toward
   * `wantDir` that brings all local check points above `requiredOut`. `forHandReach` selects the
   * reference vector (shoulder→grip for upperarm; blade direction for forearm).
   */
  private solveFor(
    root: Object3D,
    bone: Object3D,
    holder: Object3D,
    wantDir: Vector3,
    forHandReach: boolean,
    pcx: number,
    pcz: number,
    nx: number,
    nz: number,
    requiredOut: number,
  ): void {
    root.updateWorldMatrix(true, true);
    this.h0.copy(holder.matrixWorld);
    this.pivot.setFromMatrixPosition(bone.matrixWorld);
    this.gripW.setFromMatrixPosition(this.h0);
    if (forHandReach) {
      this.curDir.subVectors(this.gripW, this.pivot);
    } else {
      let farLocal = this.localPoints[0];
      let farLen = -1;
      for (const p of this.localPoints) {
        const l = p.lengthSq();
        if (l > farLen) {
          farLen = l;
          farLocal = p;
        }
      }
      this.endW.copy(farLocal ?? this.gripW).applyMatrix4(this.h0);
      this.curDir.subVectors(this.endW, this.gripW);
    }
    if (this.curDir.lengthSq() < 1e-8) this.curDir.set(0, -1, 0);
    this.curDir.normalize();

    this.qFull.setFromUnitVectors(this.curDir, wantDir.clone().normalize());
    if (this.qFull.w < 0) {
      this.qFull.set(-this.qFull.x, -this.qFull.y, -this.qFull.z, -this.qFull.w);
    }
    const w = Math.min(1, Math.max(-1, this.qFull.w));
    const fullAngle = 2 * Math.acos(w);
    const sinHalf = Math.sqrt(Math.max(0, 1 - w * w));
    if (sinHalf < 1e-5 || fullAngle < 1e-5) {
      this.axis.set(0, 1, 0);
      return;
    }
    this.axis.set(this.qFull.x / sinHalf, this.qFull.y / sinHalf, this.qFull.z / sinHalf).normalize();

    // Scan the exact arc [0, fullAngle]: fullAngle aligns the reference direction to wantDir, which
    // maximises outward reach along that arc. Endpoint value is also the best fallback.
    const maxAngle = fullAngle;
    let lo = 0;
    let hi = maxAngle;
    let found = false;
    for (let s = 1; s <= COARSE_STEPS; s++) {
      const theta = (maxAngle * s) / COARSE_STEPS;
      this.qStep.setFromAxisAngle(this.axis, theta);
      if (this.minOutFor(this.candidateFor(this.qStep), pcx, pcz, nx, nz) >= requiredOut) {
        hi = theta;
        found = true;
        break;
      }
      lo = theta;
    }
    if (found) {
      for (let k = 0; k < REFINE_STEPS; k++) {
        const mid = (lo + hi) * 0.5;
        this.qStep.setFromAxisAngle(this.axis, mid);
        if (this.minOutFor(this.candidateFor(this.qStep), pcx, pcz, nx, nz) >= requiredOut) hi = mid;
        else lo = mid;
      }
      this.qBest.setFromAxisAngle(this.axis, hi);
    } else {
      this.qBest.copy(this.qFull);
    }

    if (bone.parent) {
      bone.parent.getWorldQuaternion(this.parentQ);
      bone.getWorldQuaternion(this.boneWorldQ);
      this.parentQ.invert();
      this.localResultQ.copy(this.qBest).multiply(this.boneWorldQ).premultiply(this.parentQ);
      bone.quaternion.copy(this.localResultQ);
      bone.updateMatrixWorld(true);
    }
  }

  /** Enforce sword clearance on the lady's side of `block` (`ladyPos` tells which side she stands on). */
  apply(root: Object3D, block: AABB, ladyPos: Vec3): void {
    if (this.boundRoot !== root || !this.forearm || !this.holder || !this.upperarm) {
      if (!this.bind(root)) return;
    }
    const upperarm = this.upperarm;
    const forearm = this.forearm;
    const holder = this.holder;
    if (!upperarm || !forearm || !holder) return;

    root.updateWorldMatrix(true, true);
    const sizeX = block.maxX - block.minX;
    const sizeZ = block.maxZ - block.minZ;
    const pcx = (block.minX + block.maxX) / 2;
    const pcz = (block.minZ + block.maxZ) / 2;
    let nx = 0;
    let nz = 0;
    let halfThick = 0;
    if (sizeX <= sizeZ) {
      nx = ladyPos.x >= pcx ? 1 : -1;
      halfThick = sizeX / 2;
    } else {
      nz = ladyPos.z >= pcz ? 1 : -1;
      halfThick = sizeZ / 2;
    }
    const requiredOut = halfThick + SWORD_FACE_CLEARANCE;

    if (this.minOutFor(holder.matrixWorld, pcx, pcz, nx, nz) >= requiredOut) return;

    // Stage 1: minimal forearm rotation pulling the blade outward from the door and downward.
    const foreWant = new Vector3(nx * 0.52, -0.8, nz * 0.52);
    this.solveFor(root, forearm, holder, foreWant, false, pcx, pcz, nx, nz, requiredOut);
    root.updateWorldMatrix(true, true);

    // Stage 2 (only for extreme crowding): pull the whole forearm/hand outward from the shoulder too.
    if (this.minOutFor(holder.matrixWorld, pcx, pcz, nx, nz) < requiredOut) {
      const tx = -nz;
      const tz = nx;
      const armWant = new Vector3(nx * 0.9 + tx * 0.3, -0.2, nz * 0.9 + tz * 0.3);
      this.solveFor(root, upperarm, holder, armWant, true, pcx, pcz, nx, nz, requiredOut);
      root.updateWorldMatrix(true, true);
    }
  }

  reset(): void {
    this.boundRoot = null;
    this.upperarm = null;
    this.forearm = null;
    this.holder = null;
    this.localPoints.length = 0;
  }
}
