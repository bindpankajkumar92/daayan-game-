/**
 * DaayanMawTeeth — multi-row radial Pennywise fangs + pitch-black gullet for the wardrobe jumpscare ONLY.
 *
 * Components (all restored 100% on setActive(false) / dispose()):
 *  1. Two merged fang meshes (one per arch, 2 draw calls) parented to Teeth01_048 and Teeth02_044 so
 *     fang bases sit rigidly on her natural crown biting curves at every maw level.
 *     Per frame we compute vertex positions in bone-local units from LIVE head and bone matrices:
 *      - bases never drift off gums (fixed bone-local anchors),
 *      - directions aim radially inward toward the maw throat target (converging fang ring, not bars),
 *      - lengths are exact world-metre lengths scaled by `grow(maw)`.
 *  2. Inner-mouth bag on `Object_9` (`Std_Skin_Head`): when the jaw dislocates down ~10 cm that internal
 *     bag stretches into an opaque skin membrane across the mouth opening, hiding angled fangs behind
 *     it. Once the mouth is genuinely open (`maw > 0.25`) we collapse those inner-bag triangles to
 *     (0,0,0) in the index buffer (zero GPU area, no shader recompile) and restore exact original
 *     indices the moment `maw <= 0.25` or the beat ends — never opens holes during door-open/early maw.
 *  3. A pitch-black unlit gullet ellipsoid on the head sits deep in the throat (`z` front surface ~6.9 cm
 *     head-local, behind all fangs and natural front teeth). It scales smoothly with maw so it never
 *     pokes outside her jaw and silhouettes every fang against pure black.
 */

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  FrontSide,
  Matrix3,
  Mesh,
  MeshBasicMaterial,
  MeshPhongMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Material,
  type SkinnedMesh,
} from 'three';

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

interface RowSpec {
  count: number;
  halfSpanCm: number;
  /** Inset toward throat (-forward) of fang bases behind the biting-edge curve (cm). */
  insetCm: number;
  /** Embed along fang axis into crown (cm). */
  embedCm: number;
  lenCm: number;
  radiusCm: number;
  phase: number;
}

const UPPER_ROWS: readonly RowSpec[] = [
  { count: 10, halfSpanCm: 2.25, insetCm: 0.14, embedCm: 0.18, lenCm: 4.0, radiusCm: 0.21, phase: 0 },
  { count: 11, halfSpanCm: 2.05, insetCm: 0.62, embedCm: 0.14, lenCm: 2.6, radiusCm: 0.115, phase: 0.5 },
];

const LOWER_ROWS: readonly RowSpec[] = [
  { count: 10, halfSpanCm: 2.25, insetCm: 0.14, embedCm: 0.18, lenCm: 3.8, radiusCm: 0.2, phase: 0 },
  { count: 11, halfSpanCm: 2.05, insetCm: 0.62, embedCm: 0.14, lenCm: 2.4, radiusCm: 0.11, phase: 0.5 },
];

interface UnitCone {
  ux: Float32Array;
  uy: Float32Array;
  uz: Float32Array;
  indices: Uint16Array;
  count: number;
}

let unitConeCache: UnitCone | null = null;

function getUnitCone(): UnitCone {
  if (unitConeCache) return unitConeCache;
  const geo = new ConeGeometry(1, 1, 10, 4, false);
  const pos = geo.getAttribute('position');
  const n = pos.count;
  const ux = new Float32Array(n);
  const uy = new Float32Array(n);
  const uz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    ux[i] = pos.getX(i);
    uy[i] = Math.max(0, Math.min(1, pos.getY(i) + 0.5));
    uz[i] = pos.getZ(i);
  }
  const idx = geo.getIndex()!;
  const indices = new Uint16Array(idx.array.length);
  for (let i = 0; i < indices.length; i++) indices[i] = idx.array[i]!;
  geo.dispose();
  unitConeCache = { ux, uy, uz, indices, count: n };
  return unitConeCache;
}

interface FangSpec {
  baseLocal: Vector3;
  aimHeadLocal: Vector3;
  lenM: number;
  radM: number;
  embedM: number;
}

interface ArchBuild {
  bone: Object3D;
  fangs: FangSpec[];
  mesh: Mesh;
  geometry: BufferGeometry;
  livePos: Float32Array;
}

interface TintedMaterial {
  mat: Material & {
    color: Color;
    emissive?: Color;
    roughness?: number;
    specular?: Color;
    shininess?: number;
  };
  origColor: Color;
  origEmissive: Color | null;
  origRoughness: number | undefined;
  origSpecular: Color | null;
  origShininess: number | undefined;
  darkTarget: Color;
}

export class DaayanMawTeeth {
  private readonly arches: ArchBuild[] = [];
  private readonly headBone: Object3D | null = null;
  private readonly material: MeshPhongMaterial;
  private readonly backdrop: Mesh | null = null;
  private readonly backdropMat: MeshBasicMaterial | null = null;
  private readonly tinted: TintedMaterial[] = [];
  private headGeom: BufferGeometry | null = null;
  private origIndex: Uint16Array | null = null;
  private mawIndex: Uint16Array | null = null;
  private indicesCut = false;
  private active = false;
  private lastGrow = -1;
  private lastShow = false;

  constructor(root: Object3D) {
    root.updateMatrixWorld(true);
    this.material = new MeshPhongMaterial({
      vertexColors: true,
      shininess: 24,
      specular: new Color(0x3a3020),
      emissive: new Color(0x261e12),
      emissiveIntensity: 1,
      side: FrontSide,
    });

    const headBone = root.getObjectByName('CC_Base_Head_038') ?? null;
    this.headBone = headBone;
    const headP = headBone ? headBone.getWorldPosition(new Vector3()) : new Vector3();
    const headQInv = headBone ? headBone.getWorldQuaternion(new Quaternion()).invert() : new Quaternion();

    const eyeL = root.getObjectByName('CC_Base_L_Eye_046');
    const eyeR = root.getObjectByName('CC_Base_R_Eye_045');
    const upWorld = new Vector3(0, 1, 0);
    let fwdWorld: Vector3;
    if (eyeL && eyeR) {
      const eyeMid = eyeL.getWorldPosition(new Vector3()).add(eyeR.getWorldPosition(new Vector3())).multiplyScalar(0.5);
      fwdWorld = eyeMid.sub(headP);
    } else {
      fwdWorld = new Vector3(0, 0, 1);
    }
    fwdWorld.addScaledVector(upWorld, -fwdWorld.dot(upWorld)).normalize();
    const sideWorld = new Vector3().crossVectors(upWorld, fwdWorld).normalize();

    const hInv = headBone ? new Matrix3().setFromMatrix4(headBone.matrixWorld).invert() : new Matrix3();
    const toHeadLocal = (xCm: number, yCm: number, zCm: number): Vector3 =>
      new Vector3()
        .addScaledVector(sideWorld, xCm * 0.01)
        .addScaledVector(upWorld, yCm * 0.01)
        .addScaledVector(fwdWorld, zCm * 0.01)
        .applyMatrix3(hInv);

    // Find Std_Skin_Head inner-bag vertices and precompute maw index buffer with those triangles collapsed.
    let headMeshFound: SkinnedMesh | null = null;
    const seen = new Set<Material>();
    root.traverse((obj) => {
      const sm = obj as SkinnedMesh;
      if (!sm.isMesh || !sm.material) return;
      const list = Array.isArray(sm.material) ? sm.material : [sm.material];
      for (const mat of list) {
        if (mat.name === 'Std_Skin_Head' && !headMeshFound && sm.isSkinnedMesh) headMeshFound = sm;
        if (seen.has(mat)) continue;
        seen.add(mat);
        if (mat.name !== 'Std_Tongue' && mat.name !== 'Mouth') continue;
        const cMat = mat as TintedMaterial['mat'];
        if (!cMat.color) continue;
        this.tinted.push({
          mat: cMat,
          origColor: cMat.color.clone(),
          origEmissive: cMat.emissive ? cMat.emissive.clone() : null,
          origRoughness: cMat.roughness,
          origSpecular: cMat.specular ? cMat.specular.clone() : null,
          origShininess: cMat.shininess,
          darkTarget: new Color().setRGB(0.0028, 0.0007, 0.0008),
        });
      }
    });

    const hMesh = headMeshFound as SkinnedMesh | null;
    if (hMesh && headBone) {
      const geom = hMesh.geometry;
      const idxAttr = geom.getIndex();
      if (idxAttr) {
        const count = geom.getAttribute('position').count;
        const innerVerts = new Uint8Array(count);
        const bones = hMesh.skeleton.bones;
        const si = geom.getAttribute('skinIndex');
        const sw = geom.getAttribute('skinWeight');
        const jIdx = bones.findIndex((b) => b.name === 'CC_Base_JawRoot_040');
        const uIdx = bones.findIndex((b) => b.name === 'CC_Base_UpperJaw_047');
        const hIdx = bones.findIndex((b) => b.name === 'CC_Base_Head_038');
        const v = new Vector3();
        for (let i = 0; i < count; i++) {
          let jw = 0, uw = 0, hw = 0;
          for (let k = 0; k < 4; k++) {
            const bi = si.getComponent(i, k), w = sw.getComponent(i, k);
            if (bi === jIdx) jw += w;
            if (bi === uIdx) uw += w;
            if (bi === hIdx) hw += w;
          }
          hMesh.getVertexPosition(i, v);
          v.applyMatrix4(hMesh.matrixWorld).sub(headP).applyQuaternion(headQInv).multiplyScalar(100);
          // Inner bag (measured bind z=2.7..6.4, y=-2.2..0.3) + inner roof wall vertices (z=2.8..4.5).
          // Outer lips at z>=10.2 cm and chin/underside below y=-3.2 cm are safely excluded.
          const bagFloor = jw > 0.45 && Math.abs(v.x) < 3.4 && v.y > -3.2 && v.y < 0.9 && v.z > 2.0 && v.z < 9.6;
          const bagRoof = (hw > 0.45 || uw > 0.4) && Math.abs(v.x) < 3.2 && v.y > -1.5 && v.y < 1.7 && v.z > 2.4 && v.z < 9.3;
          if (bagFloor || bagRoof) innerVerts[i] = 1;
        }
        const src = new Uint16Array(idxAttr.array as Uint16Array);
        const dst = new Uint16Array(src);
        for (let t = 0; t < dst.length; t += 3) {
          const a = dst[t]!, b = dst[t + 1]!, c = dst[t + 2]!;
          if (innerVerts[a] || innerVerts[b] || innerVerts[c]) {
            dst[t] = 0; dst[t + 1] = 0; dst[t + 2] = 0;
          }
        }
        this.headGeom = geom;
        this.origIndex = src;
        this.mawIndex = dst;
      }

      // Build pitch-black unlit gullet ellipsoid (unit sphere baked to 1 cm head-local radius -> scaled per frame).
      const upperAim = toHeadLocal(0, -5.0, 8.2);
      const lowerAim = toHeadLocal(0, -5.4, 8.2);
      const sphere = new SphereGeometry(1, 28, 18);
      const sp = sphere.getAttribute('position');
      for (let i = 0; i < sp.count; i++) {
        const vl = toHeadLocal(sp.getX(i), sp.getY(i), sp.getZ(i));
        sp.setXYZ(i, vl.x, vl.y, vl.z);
      }
      sphere.computeVertexNormals();
      const backdropMat = new MeshBasicMaterial({ color: new Color(0x020101), side: FrontSide });
      const backdrop = new Mesh(sphere, backdropMat);
      backdrop.name = 'daayan.maw-gullet';
      backdrop.castShadow = false;
      backdrop.receiveShadow = false;
      backdrop.frustumCulled = false;
      backdrop.visible = false;
      backdrop.position.copy(toHeadLocal(0, -4.4, 4.6)); // centre deep in throat (front face at ~6.8 cm when full)
      headBone.add(backdrop);
      this.backdrop = backdrop;
      this.backdropMat = backdropMat;

      const upperBone = root.getObjectByName('CC_Base_Teeth01_048');
      const lowerBone = root.getObjectByName('CC_Base_Teeth02_044');
      if (upperBone) this.arches.push(this.buildArch(root, upperBone, -1, UPPER_ROWS, sideWorld, upWorld, fwdWorld, 17, upperAim));
      if (lowerBone) this.arches.push(this.buildArch(root, lowerBone, 1, LOWER_ROWS, sideWorld, upWorld, fwdWorld, 911, lowerAim));
    }

    this.setOpenness(0);
  }

  private buildArch(
    root: Object3D,
    bone: Object3D,
    dirSign: number,
    rows: readonly RowSpec[],
    sideWorld: Vector3,
    upWorld: Vector3,
    fwdWorld: Vector3,
    seedBase: number,
    aimHeadLocal: Vector3,
  ): ArchBuild {
    const b3inv = new Matrix3().setFromMatrix4(bone.matrixWorld).invert();
    const unit = getUnitCone();

    // Biting-edge curve measured on >0.5-weighted teeth vertices (extreme biting u per lateral bin).
    const boneP0 = bone.getWorldPosition(new Vector3());
    const raw: { r: number; u: number; f: number }[] = [];
    const pv = new Vector3();
    root.traverse((o) => {
      const sm = o as SkinnedMesh;
      if (!sm.isSkinnedMesh || !sm.visible) return;
      const bi = sm.skeleton.bones.indexOf(bone as never);
      if (bi < 0) return;
      const si = sm.geometry.getAttribute('skinIndex');
      const sw = sm.geometry.getAttribute('skinWeight');
      for (let i = 0; i < si.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi) w += sw.getComponent(i, k);
        if (w < 0.5) continue;
        sm.getVertexPosition(i, pv);
        pv.applyMatrix4(sm.matrixWorld).sub(boneP0);
        const r = pv.dot(sideWorld) * 100, u = pv.dot(upWorld) * 100, f = pv.dot(fwdWorld) * 100;
        if (f > 1.6 && Math.abs(r) < 2.7) raw.push({ r, u, f });
      }
    });
    const nb = 28;
    const rMin = Math.min(...raw.map((p) => p.r)), rMax = Math.max(...raw.map((p) => p.r));
    const bins: { r: number; u: number; f: number }[] = [];
    for (let b = 0; b <= nb; b++) {
      const a = rMin + ((rMax - rMin) * (b - 0.4)) / nb;
      const c = rMin + ((rMax - rMin) * (b + 0.4)) / nb;
      const inB = raw.filter((p) => p.r >= a && p.r < c);
      if (!inB.length) continue;
      const uEdge = dirSign < 0 ? Math.min(...inB.map((p) => p.u)) : Math.max(...inB.map((p) => p.u));
      const near = inB.filter((p) => Math.abs(p.u - uEdge) < 0.3);
      bins.push({
        r: near.reduce((s, p) => s + p.r, 0) / near.length,
        u: uEdge,
        f: near.reduce((s, p) => s + p.f, 0) / near.length,
      });
    }
    bins.sort((x, y) => x.r - y.r);
    const sampleBite = (rTarget: number): { u: number; f: number } => {
      if (rTarget <= bins[0]!.r) return bins[0]!;
      for (let i = 1; i < bins.length; i++) {
        if (rTarget <= bins[i]!.r) {
          const p = bins[i - 1]!, q = bins[i]!;
          const t = (rTarget - p.r) / Math.max(1e-6, q.r - p.r);
          return { u: p.u + (q.u - p.u) * t, f: p.f + (q.f - p.f) * t };
        }
      }
      return bins[bins.length - 1]!;
    };

    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const fangs: FangSpec[] = [];
    const vWorldOff = new Vector3();
    const cGum = new Color(0x5e412c);
    const cMid = new Color(0xcbb782);
    const cTip = new Color(0xf2e5bd);
    const tmpC = new Color();

    for (const [rowIdx, row] of rows.entries()) {
      for (let i = 0; i < row.count; i++) {
        const seed = seedBase + rowIdx * 131 + i * 7.13;
        const h1 = hash01(seed), h2 = hash01(seed + 3.7), h3 = hash01(seed + 17.3);
        const rawT = (i + row.phase) / Math.max(1, row.count - 1);
        const tNorm = Math.max(0, Math.min(1, rawT)) * 2 - 1;
        const rCm = tNorm * row.halfSpanCm;
        const bite = sampleBite(rCm);
        const uBaseCm = bite.u + (h2 - 0.5) * 0.04;
        const fBaseCm = bite.f - row.insetCm;

        const jitter = 1 + 0.14 * (h3 * 2 - 1);
        const alt = i % 2 === 0 ? 1.08 : 0.9;
        const lenCm = row.lenCm * jitter * (rowIdx === 0 ? alt : 1);
        const radM = row.radiusCm * (0.92 + 0.16 * h1) * 0.01;

        vWorldOff.set(0, 0, 0)
          .addScaledVector(sideWorld, rCm * 0.01)
          .addScaledVector(upWorld, uBaseCm * 0.01)
          .addScaledVector(fwdWorld, fBaseCm * 0.01);
        const baseLocal = vWorldOff.clone().applyMatrix3(b3inv);

        fangs.push({
          baseLocal,
          aimHeadLocal: aimHeadLocal.clone(),
          lenM: lenCm * 0.01,
          radM,
          embedM: row.embedCm * 0.01,
        });

        const shade = 0.88 + 0.2 * h2;
        const vertBase = positions.length / 3;
        for (let k = 0; k < unit.count; k++) {
          positions.push(baseLocal.x, baseLocal.y, baseLocal.z);
          const h = unit.uy[k]!;
          if (h < 0.12) tmpC.copy(cGum).lerp(cMid, h / 0.12);
          else tmpC.copy(cMid).lerp(cTip, (h - 0.12) / 0.88);
          colors.push(tmpC.r * shade, tmpC.g * shade, tmpC.b * shade);
        }
        for (let k = 0; k < unit.indices.length; k++) indices.push(vertBase + unit.indices[k]!);
      }
    }

    const geometry = new BufferGeometry();
    const livePos = new Float32Array(positions);
    geometry.setAttribute('position', new BufferAttribute(livePos, 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
    geometry.setIndex(new BufferAttribute(new Uint16Array(indices), 1));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();

    const mesh = new Mesh(geometry, this.material);
    mesh.name = 'daayan.maw-teeth';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.visible = false;
    bone.add(mesh);

    return { bone, fangs, mesh, geometry, livePos };
  }

  private setInnerBagCut(cut: boolean): void {
    if (!this.headGeom || !this.origIndex || !this.mawIndex || cut === this.indicesCut) return;
    const idxAttr = this.headGeom.getIndex();
    if (!idxAttr) return;
    (idxAttr.array as Uint16Array).set(cut ? this.mawIndex : this.origIndex);
    idxAttr.needsUpdate = true;
    this.indicesCut = cut;
  }

  setActive(active: boolean): void {
    this.active = active;
    this.lastGrow = -1;
    this.setInnerBagCut(false);
    if (!active) {
      this.lastShow = false;
      for (const a of this.arches) a.mesh.visible = false;
      if (this.backdrop) this.backdrop.visible = false;
      this.applyInteriorDarken(0);
    }
  }

  private applyInteriorDarken(m: number): void {
    const t = Math.max(0, Math.min(1, (m - 0.06) / 0.44));
    const darkT = t * t * (3 - 2 * t);
    for (const tm of this.tinted) {
      tm.mat.color.copy(tm.origColor).lerp(tm.darkTarget, darkT);
      if (tm.origEmissive && tm.mat.emissive) tm.mat.emissive.copy(tm.origEmissive).multiplyScalar(1 - darkT);
      if (tm.origRoughness !== undefined && tm.mat.roughness !== undefined) {
        tm.mat.roughness = tm.origRoughness + (1 - tm.origRoughness) * darkT;
      }
      if (tm.origSpecular && tm.mat.specular) tm.mat.specular.copy(tm.origSpecular).multiplyScalar(1 - darkT);
      if (tm.origShininess !== undefined && tm.mat.shininess !== undefined) tm.mat.shininess = tm.origShininess * (1 - darkT);
    }
  }

  setOpenness(maw: number): void {
    const m = Math.max(0, Math.min(1, maw));
    const show = this.active && m > 0.04;
    // Non-geometry state always updated before early return so threshold crossings are never skipped:
    this.applyInteriorDarken(show ? m : 0);
    this.setInnerBagCut(this.active && m > 0.25);
    if (this.backdrop) {
      const et = Math.max(0, Math.min(1, (m - 0.14) / 0.62));
      const e = et * et * (3 - 2 * et);
      this.backdrop.visible = this.active && e > 0.02;
      this.backdrop.scale.set(3.2 * e, 4.8 * e, 2.3 * e);
    }

    const t = Math.max(0, Math.min(1, (m - 0.04) / 0.96));
    const grow = t * t * (3 - 2 * t);
    if (Math.abs(grow - this.lastGrow) < 1e-4 && show === this.lastShow) return;
    this.lastGrow = grow;
    this.lastShow = show;
    if (this.arches.length === 0) return;

    const hb = this.headBone;
    if (hb) hb.updateWorldMatrix(true, false);
    const unit = getUnitCone();
    const B3inv = new Matrix3();
    const dirW = new Vector3(), dirL = new Vector3(), uL = new Vector3(), vL = new Vector3();
    const uAx = new Vector3(), vAx = new Vector3(), pBaseW = new Vector3(), pAimW = new Vector3();

    for (const a of this.arches) {
      a.mesh.visible = show;
      if (!show) continue;
      a.bone.updateWorldMatrix(true, false);
      B3inv.setFromMatrix4(a.bone.matrixWorld).invert();
      let vi = 0;
      for (const f of a.fangs) {
        pBaseW.copy(f.baseLocal).applyMatrix4(a.bone.matrixWorld);
        if (hb) pAimW.copy(f.aimHeadLocal).applyMatrix4(hb.matrixWorld);
        else pAimW.copy(pBaseW);
        dirW.copy(pAimW).sub(pBaseW);
        if (dirW.lengthSq() < 1e-8) dirW.set(0, -1, 0);
        dirW.normalize();
        // Right-handed basis (uAx, dirW, vAx): uAx x dirW = vAx -> outward cone winding (FrontSide safe).
        if (Math.abs(dirW.y) < 0.9) uAx.set(0, 1, 0).cross(dirW).normalize();
        else uAx.set(1, 0, 0).cross(dirW).normalize();
        vAx.crossVectors(uAx, dirW).normalize();

        dirL.copy(dirW).applyMatrix3(B3inv);
        uL.copy(uAx).applyMatrix3(B3inv);
        vL.copy(vAx).applyMatrix3(B3inv);

        const lenNow = f.lenM * grow;
        const radNow = f.radM * (0.35 + 0.65 * grow);
        for (let k = 0; k < unit.count; k++) {
          const h = unit.uy[k]!;
          const prof = 1 - h * 0.96;
          const fyM = h * lenNow - f.embedM;
          const cxM = unit.ux[k]! * radNow * prof;
          const czM = unit.uz[k]! * radNow * prof;
          a.livePos[vi++] = f.baseLocal.x + uL.x * cxM + dirL.x * fyM + vL.x * czM;
          a.livePos[vi++] = f.baseLocal.y + uL.y * cxM + dirL.y * fyM + vL.y * czM;
          a.livePos[vi++] = f.baseLocal.z + uL.z * cxM + dirL.z * fyM + vL.z * czM;
        }
      }
      (a.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
      a.geometry.computeVertexNormals();
      a.geometry.computeBoundingSphere();
    }
  }

  dispose(): void {
    this.setInnerBagCut(false);
    this.applyInteriorDarken(0);
    for (const a of this.arches) {
      a.mesh.removeFromParent();
      a.geometry.dispose();
    }
    this.arches.length = 0;
    if (this.backdrop) {
      this.backdrop.removeFromParent();
      this.backdrop.geometry.dispose();
    }
    this.backdropMat?.dispose();
    this.material.dispose();
  }
}
