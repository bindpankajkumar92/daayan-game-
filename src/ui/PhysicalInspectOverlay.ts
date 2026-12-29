/**
 * PhysicalInspectOverlay — reading a book or a written note held up in front of you in the room itself,
 * rather than as text on a dark UI card or on a separate desk scene.
 *
 * The complaint this answers: the diary and the coordinate post-it are real 3D props in the rooms, but
 * interacting used to pop a dark card over the screen with a monospace heading and typeset paragraphs.
 *
 * Two rules confirmed with the user:
 *   1. **Nothing is written live.** The player is finding something already written — the moment it is
 *      held up, the words are already on the page/paper in pen handwriting. Zero reading delay.
 *   2. **No desk props materialize out of nowhere.** No wooden table slab, no inkwell, no loose pen
 *      lying beside it. Instead the player's own bare **right hand** holds the book / crumpled paper /
 *      sticky note up in front of the player's **live room** (lantern left hand still visible at bottom
 *      left). The right hand (`right-hand-hold.glb`, built by `tools/build-right-hand-pinch.py` from
 *      `glb files/hand_pinch_pose_textured.glb`) is in a natural pinch pose — local origin is the
 *      pinch-grip point, thumb rests on the front margin and curled fingers support the back, forearm
 *      exiting bottom-right. Its embedded warm-tan skin texture is shaded with the same matte Lambert
 *      skin model as `HeldLantern` so it matches the main left hand. It is parented to the held group
 *      so hand and paper lift, scale and sway together, and sits on a text-free outer right margin.
 *
 * What is shown:
 *   - Diary (`inspect: 'book'`): the 3D leather diary built in Blender (tools/build-inspect-props.py)
 *     opens in the player's hands onto aged laid-paper pages whose texture itself carries the
 *     handwritten ink (bundled Caveat font, SIL OFL), with page numbers. Pages turn with a curved
 *     two-sided sheet (left/right page tap, ‹ › buttons, swipe, or
 *     ArrowLeft/ArrowRight); every page is already written on both sides.
 *   - Father's note / pinned paper (`inspect: 'paper'`): the crumpled torn geometry of note-father.glb,
 *     re-projected with clean planar UVs so handwriting sits on the paper's real 3D creases instead of
 *     the asset's baked gibberish scribbles.
 *   - Coordinate note (`inspect: 'coords'`): the yellow sticky note already carrying the X/Y/Z
 *     coordinates in blue ballpoint ink (bundled Kalam lettering), underlined by hand.
 *
 * Clues that are *described* rather than read off a page (photographs, plaster tally marks) do not set
 * `NoteDoc.inspect` and keep NoteOverlay's card.
 *
 * Lifecycle contract with HouseScene / main.ts (mirrors OverlayLayer):
 *   - HouseScene includes `isOpen()` in `overlayOpen()`, so main.ts holds movement still and drops look
 *     deltas, and HouseScene pauses DaayanAI and clears prompts.
 *   - Esc / P / pause button reach HouseScene.closeOverlay() via TouchControls.onPause. E reaches
 *     HouseScene's touch.setOnInteract. This class deliberately never calls touch.setPaused(true),
 *     because TouchControls gates E on `paused`. It hides #touch-controls by CSS and restores it on close.
 *   - First-read tension raise and toast stay in HouseScene's `onClosed` and fire once on real close.
 *     Asset/WebGL failure calls `onFallback` (HouseScene opens the classic card) without `onClosed`.
 *
 * Mobile budget: a pool of four canvases is reused for every spread and page turn (~19 MB RAM peak),
 * dynamic textures are disposed on close, and one WebGL context is created lazily and reused across
 * reads (2 contexts total with Engine).
 */

import {
  ACESFilmicToneMapping,
  AmbientLight,
  Box3,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  LinearFilter,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  PCFSoftShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  PointLight,
  Raycaster,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { NoteDoc } from '@/ui/NoteOverlay';
import { localize } from '@/ui/Strings';

type InspectKind = 'book' | 'paper' | 'coords';

const PAGE_W = 0.155;
const PAGE_H = 0.222;

const DIARY_W = 960;
const DIARY_H = 1378;
const PAPER_W = 1400;
const PAPER_H = 1000;
const STICKY_W = 1024;
const STICKY_H = 1024;

const DIARY_FONT_PX = 74;
const DIARY_LINE_H = 100;
const GUTTER_M = 128;
const OUTER_M = 112;
const DIARY_INDENT = 42;

const MODEL_URL = '/assets/models/inspect-props.glb';
const HAND_URL = '/assets/models/right-hand-hold.glb';
/** Camera angle from page normal (+Z): small so rectangles do not keystone, still slight perspective depth. */
const CAM_TILT = 0.06;

// --- Module-level asset & font preloading ------------------------------------------------------

let modelBufferPromise: Promise<ArrayBuffer> | null = null;
let handBufferPromise: Promise<ArrayBuffer> | null = null;
let fontsPromise: Promise<void> | null = null;

function loadHandBuffer(): Promise<ArrayBuffer> {
  if (!handBufferPromise) {
    handBufferPromise = fetch(HAND_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`right-hand-hold.glb HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .catch((err: unknown) => {
        handBufferPromise = null;
        throw err;
      });
  }
  return handBufferPromise;
}

function loadModelBuffer(): Promise<ArrayBuffer> {
  if (!modelBufferPromise) {
    modelBufferPromise = fetch(MODEL_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`inspect-props.glb HTTP ${r.status}`);
        return r.arrayBuffer();
      })
      .catch((err: unknown) => {
        modelBufferPromise = null;
        throw err;
      });
  }
  return modelBufferPromise;
}

function loadFonts(): Promise<void> {
  if (!fontsPromise) {
    const specs: Array<{ family: string; url: string; weight: string }> = [
      { family: 'Caveat', url: '/assets/fonts/caveat.woff2', weight: '400 700' },
      { family: 'Kalam', url: '/assets/fonts/kalam.woff2', weight: '400' },
      { family: 'Kalam', url: '/assets/fonts/kalam-bold.woff2', weight: '700' },
    ];
    fontsPromise = Promise.all(
      specs.map(async (s) => {
        try {
          const ff = new FontFace(s.family, `url(${s.url})`, { weight: s.weight, style: 'normal' });
          const loaded = await ff.load();
          if (!document.fonts.has(loaded)) document.fonts.add(loaded);
        } catch (err) {
          console.warn('[inspect] font fallback used:', s.family, err);
        }
      }),
    ).then(() => undefined);
  }
  return fontsPromise;
}

/** Warm the GLB fetch and handwriting fonts after startup so the first open is instant. */
export function preloadPhysicalInspect(): void {
  const start = (): void => {
    void loadModelBuffer().catch(() => undefined);
    void loadHandBuffer().catch(() => undefined);
    void loadFonts().catch(() => undefined);
  };
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => start(), { timeout: 4000 });
  } else {
    window.setTimeout(start, 2500);
  }
}

// --- Utilities & procedural textures -----------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return { canvas, ctx };
}

function collectMeshes(root: Object3D | undefined | null): Mesh[] {
  const out: Mesh[] = [];
  if (!root) return out;
  root.traverse((o) => {
    if ((o as Mesh).isMesh) out.push(o as Mesh);
  });
  return out;
}

/**
 * Aged paper background on a 2D canvas: base tint, seamless low-res mottling, soft stains, fibres,
 * foxing, laid lines and a gutter shadow on the spine side. Cheap (no full-pixel per-pixel loops).
 */
function paintPaperBase(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  variant: 'book' | 'paper' | 'sticky',
  gutterSide: 'left' | 'right' | null,
  seed: number,
): void {
  const rand = mulberry32(seed);
  const base = variant === 'book' ? '#dfd0ab' : variant === 'paper' ? '#dac69d' : '#f2de77';
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  const small = makeCanvas(64, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const v = 205 + Math.floor(rand() * 50);
      small.ctx.fillStyle = `rgb(${v},${v - 6},${v - 18})`;
      small.ctx.fillRect(x, y, 1, 1);
    }
  }
  const pat = ctx.createPattern(small.canvas, 'repeat');
  if (pat) {
    ctx.save();
    ctx.globalAlpha = variant === 'sticky' ? 0.22 : 0.42;
    ctx.globalCompositeOperation = 'multiply';
    ctx.scale(11, 11);
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, w / 11, h / 11);
    ctx.restore();
  }

  const blotches = variant === 'sticky' ? 10 : 26;
  for (let i = 0; i < blotches; i++) {
    const bx = rand() * w;
    const by = rand() * h;
    const r = (0.05 + rand() * 0.16) * Math.min(w, h);
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, r);
    g.addColorStop(0, `rgba(130, 94, 48, ${(0.025 + rand() * 0.045).toFixed(3)})`);
    g.addColorStop(1, 'rgba(130, 94, 48, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(bx - r, by - r, r * 2, r * 2);
  }

  if (variant !== 'sticky') {
    ctx.strokeStyle = 'rgba(118, 92, 54, 0.042)';
    ctx.lineWidth = 1;
    for (let y = 6; y < h; y += 4) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }
  const fibres = variant === 'sticky' ? 240 : 950;
  for (let i = 0; i < fibres; i++) {
    const fx = rand() * w;
    const fy = rand() * h;
    const ang = rand() * Math.PI * 2;
    const len = 3 + rand() * 10;
    ctx.strokeStyle = rand() > 0.5 ? 'rgba(110,84,48,0.05)' : 'rgba(255,248,226,0.08)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + Math.cos(ang) * len, fy + Math.sin(ang) * len);
    ctx.stroke();
  }

  const spots = variant === 'sticky' ? 6 : 44;
  for (let i = 0; i < spots; i++) {
    const sx = rand() * w;
    const sy = rand() * h;
    const r = 1.2 + rand() * (variant === 'sticky' ? 3 : 6);
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 1.8);
    g.addColorStop(0, `rgba(112, 72, 34, ${(0.07 + rand() * 0.11).toFixed(3)})`);
    g.addColorStop(1, 'rgba(112, 72, 34, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx - r * 2, sy - r * 2, r * 4, r * 4);
  }

  if (variant !== 'sticky') {
    const eg = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.3, w * 0.5, h * 0.5, Math.max(w, h) * 0.74);
    eg.addColorStop(0, 'rgba(105, 75, 36, 0)');
    eg.addColorStop(0.75, 'rgba(105, 75, 36, 0.10)');
    eg.addColorStop(1, 'rgba(88, 58, 26, 0.30)');
    ctx.fillStyle = eg;
    ctx.fillRect(0, 0, w, h);
  } else {
    const ag = ctx.createLinearGradient(0, 0, 0, h * 0.14);
    ag.addColorStop(0, 'rgba(196, 164, 58, 0.22)');
    ag.addColorStop(0.85, 'rgba(196, 164, 58, 0.12)');
    ag.addColorStop(1, 'rgba(196, 164, 58, 0)');
    ctx.fillStyle = ag;
    ctx.fillRect(0, 0, w, h * 0.14);
  }

  if (gutterSide !== null) {
    const gw = w * 0.13;
    const gg = gutterSide === 'left' ? ctx.createLinearGradient(0, 0, gw, 0) : ctx.createLinearGradient(w, 0, w - gw, 0);
    gg.addColorStop(0, 'rgba(48, 32, 16, 0.34)');
    gg.addColorStop(0.35, 'rgba(48, 32, 16, 0.13)');
    gg.addColorStop(1, 'rgba(48, 32, 16, 0)');
    ctx.fillStyle = gg;
    ctx.fillRect(gutterSide === 'left' ? 0 : w - gw, 0, gw, h);
  }
  ctx.restore();
}

function makeLeatherTexture(): CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 512);
  const rand = mulberry32(91);
  ctx.fillStyle = '#381d15';
  ctx.fillRect(0, 0, 512, 512);

  const n = makeCanvas(64, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const v = 80 + Math.floor(rand() * 90);
      n.ctx.fillStyle = `rgb(${v},${Math.floor(v * 0.62)},${Math.floor(v * 0.5)})`;
      n.ctx.fillRect(x, y, 1, 1);
    }
  }
  const pat = ctx.createPattern(n.canvas, 'repeat');
  if (pat) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.globalCompositeOperation = 'overlay';
    ctx.scale(8, 8);
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, 64, 64);
    ctx.restore();
  }
  for (let i = 0; i < 4000; i++) {
    ctx.fillStyle = rand() > 0.45 ? 'rgba(16, 7, 4, 0.34)' : 'rgba(110, 62, 40, 0.15)';
    ctx.fillRect(rand() * 512, rand() * 512, 1.4, 1.4);
  }
  for (let i = 0; i < 160; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const a = rand() * Math.PI * 2;
    ctx.strokeStyle = 'rgba(15, 7, 4, 0.26)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a + 0.4) * 9, y + Math.sin(a + 0.4) * 9, x + Math.cos(a) * 19, y + Math.sin(a) * 19);
    ctx.stroke();
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeGrainBump(): CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  const rand = mulberry32(17);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const v = 92 + Math.floor(rand() * 72);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * 256, rand() * 256, 1.5, 1.5);
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  return tex;
}

function makePageEdgeTexture(): CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  const rand = mulberry32(63);
  ctx.fillStyle = '#cbb992';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    ctx.fillStyle = `rgba(92, 72, 42, ${(0.14 + rand() * 0.24).toFixed(3)})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

// --- Page layout & full-page rendering ---------------------------------------------------------

interface TextLine {
  text: string;
  paraStart: boolean;
  paraEnd: boolean;
}

interface InkOp {
  kind: 'word' | 'stroke';
  ch: string;
  font: string;
  color: string;
  x: number;
  y: number;
  rot: number;
  lineWidth: number;
  pts: Vector2[];
}

interface PageLayout {
  id: number;
  index: number;
  w: number;
  h: number;
  ops: InkOp[];
  pageNumber: number;
}

function wrapParagraph(measure: CanvasRenderingContext2D, text: string, font: string, width: number, firstIndent: number): string[] {
  measure.font = font;
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const candidate = cur === '' ? word : `${cur} ${word}`;
    const avail = cur === '' ? width - firstIndent : width;
    if (measure.measureText(candidate).width <= avail || cur === '') {
      cur = candidate;
    } else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur !== '') lines.push(cur);
  return lines;
}

function wrapAllParagraphs(measure: CanvasRenderingContext2D, paragraphs: string[], font: string, width: number, indent: number): TextLine[] {
  const out: TextLine[] = [];
  for (const p of paragraphs) {
    if (p.trim() === '') {
      out.push({ text: '', paraStart: false, paraEnd: true });
      continue;
    }
    const wrapped = wrapParagraph(measure, p, font, width, indent);
    for (let i = 0; i < wrapped.length; i++) {
      out.push({ text: wrapped[i] ?? '', paraStart: i === 0, paraEnd: i === wrapped.length - 1 });
    }
  }
  return out;
}

let layoutCounter = 1;

/**
 * Draw a whole line of text word by word, character by character with tiny baseline / angle / ink
 * variation so it reads as pen handwriting rather than typeset prose.
 *
 * Important: measure every character advance using the *same* font actually used to draw that run of
 * characters, and draw each word in one run when it has no rotation so kerning is never lost. Drawing
 * whole words (instead of per-character x offsets) avoids any letter-spacing drift or dropped letters.
 */
function pushLineGlyphs(
  ops: InkOp[],
  measure: CanvasRenderingContext2D,
  text: string,
  font: string,
  boldFont: string,
  xLeft: number,
  baseline: number,
  fontPx: number,
  inkColor: () => string,
  rand: () => number,
): void {
  measure.font = font;
  const spaceW = measure.measureText(' ').width;
  let cursorX = xLeft;
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  for (let wi = 0; wi < words.length; wi++) {
    const word = words[wi] ?? '';
    const useBold = /^[A-Z]{2,}[.:?!]?$/.test(word);
    const f = useBold ? boldFont : font;
    measure.font = f;
    const wordW = measure.measureText(word).width;
    const jy = (rand() - 0.5) * fontPx * 0.03;
    // One fillText per word keeps OpenType kerning & ligatures intact; tiny per-word rotation & baseline
    // jitter gives organic pen rhythm without breaking letter connections.
    ops.push({
      kind: 'word', ch: word, font: f, color: inkColor(),
      x: cursorX, y: baseline + jy, rot: (rand() - 0.5) * 0.032, lineWidth: 0, pts: [],
    });
    cursorX += wordW + spaceW * (0.94 + rand() * 0.12);
  }
}

function renderLayout(ctx: CanvasRenderingContext2D, layout: PageLayout, paper: HTMLCanvasElement, drawPageNumber: boolean): void {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.drawImage(paper, 0, 0, layout.w, layout.h);

  if (drawPageNumber && layout.pageNumber > 0) {
    ctx.font = '600 64px Caveat, cursive';
    ctx.fillStyle = 'rgba(56, 42, 30, 0.7)';
    ctx.textAlign = 'center';
    ctx.fillText(String(layout.pageNumber), layout.w * 0.5, layout.h - 52);
  }

  ctx.textAlign = 'left';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const op of layout.ops) {
    if (op.kind === 'word') {
      ctx.save();
      ctx.font = op.font;
      ctx.fillStyle = op.color;
      ctx.translate(op.x, op.y);
      ctx.rotate(op.rot);
      ctx.fillText(op.ch, 0, 0);
      ctx.restore();
    } else if (op.kind === 'stroke' && op.pts.length >= 2) {
      ctx.strokeStyle = op.color;
      ctx.lineWidth = op.lineWidth;
      ctx.beginPath();
      const p0 = op.pts[0];
      if (!p0) continue;
      ctx.moveTo(p0.x, p0.y);
      for (let i = 1; i < op.pts.length; i++) {
        const p = op.pts[i];
        if (p) ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

function buildDiaryPages(doc: NoteDoc, measure: CanvasRenderingContext2D): PageLayout[] {
  const font = `600 ${DIARY_FONT_PX}px Caveat, cursive`;
  const boldFont = `700 ${DIARY_FONT_PX}px Caveat, cursive`;
  const paragraphs = doc.lines.map((l) => localize(l));
  const minTextW = DIARY_W - GUTTER_M - OUTER_M; // identical span on left and right pages
  const visual = wrapAllParagraphs(measure, paragraphs, font, minTextW, DIARY_INDENT);
  const bottomLimit = DIARY_H - 132;
  const topBaseFor = (): number => 152;

  const chunks: TextLine[][] = [];
  let cur: TextLine[] = [];
  let y = topBaseFor();
  for (const tl of visual) {
    if (cur.length > 0 && y > bottomLimit) {
      while (cur.length > 0 && cur[cur.length - 1]?.text === '') cur.pop();
      chunks.push(cur);
      cur = [];
      y = topBaseFor();
    }
    cur.push(tl);
    y += tl.text === '' ? DIARY_LINE_H * 0.56 : DIARY_LINE_H + (tl.paraEnd ? DIARY_LINE_H * 0.24 : 0);
  }
  while (cur.length > 0 && cur[cur.length - 1]?.text === '') cur.pop();
  if (cur.length > 0 || chunks.length === 0) chunks.push(cur);
  if (chunks.length % 2 === 1) chunks.push([]);

  return chunks.map((lines, pageIdx) => {
    const rand = mulberry32(101 + pageIdx * 37);
    const side: 'left' | 'right' = pageIdx % 2 === 0 ? 'left' : 'right';
    const leftMargin = side === 'left' ? OUTER_M : GUTTER_M;
    const ops: InkOp[] = [];

    let yy = topBaseFor();
    for (const tl of lines) {
      if (tl.text === '') {
        yy += DIARY_LINE_H * 0.56;
        continue;
      }
      const xLeft = leftMargin + (tl.paraStart ? DIARY_INDENT : 0);
      pushLineGlyphs(ops, measure, tl.text, font, boldFont, xLeft, yy, DIARY_FONT_PX, () => {
        return `rgba(37, 28, 23, ${(0.87 + rand() * 0.1).toFixed(3)})`;
      }, rand);
      yy += DIARY_LINE_H + (tl.paraEnd ? DIARY_LINE_H * 0.24 : 0);
    }

    return { id: layoutCounter++, index: pageIdx, w: DIARY_W, h: DIARY_H, ops, pageNumber: pageIdx + 1 };
  });
}

function buildPaperLayout(doc: NoteDoc, measure: CanvasRenderingContext2D): PageLayout {
  const paragraphs = doc.lines.map((l) => localize(l));
  const leftM = Math.round(PAPER_W * 0.16);
  const rightM = Math.round(PAPER_W * 0.8);
  const maxW = rightM - leftM;
  const topBase = Math.round(PAPER_H * 0.215);
  const bottomLimit = Math.round(PAPER_H * 0.85);

  let chosenFont = 58;
  let chosenLines: TextLine[] = [];
  for (let fp = 64; fp >= 42; fp -= 2) {
    const lh = fp * 1.48;
    const lines = wrapAllParagraphs(measure, paragraphs, `600 ${fp}px Caveat, cursive`, maxW, 30);
    let height = 0;
    for (const tl of lines) height += tl.text === '' ? lh * 0.56 : lh + (tl.paraEnd ? lh * 0.24 : 0);
    chosenFont = fp;
    chosenLines = lines;
    if (height - lh * 0.24 <= bottomLimit - topBase) break;
  }

  const rand = mulberry32(517);
  const font = `600 ${chosenFont}px Caveat, cursive`;
  const boldFont = `700 ${chosenFont}px Caveat, cursive`;
  const ops: InkOp[] = [];
  let yy = topBase;
  for (const tl of chosenLines) {
    if (tl.text === '') {
      yy += chosenFont * 1.48 * 0.56;
      continue;
    }
    pushLineGlyphs(ops, measure, tl.text, font, boldFont, leftM + (tl.paraStart ? 30 : 0), yy, chosenFont, () => `rgba(27, 31, 54, ${(0.87 + rand() * 0.11).toFixed(3)})`, rand);
    yy += chosenFont * 1.48 + (tl.paraEnd ? chosenFont * 1.48 * 0.24 : 0);
  }
  return { id: layoutCounter++, index: 0, w: PAPER_W, h: PAPER_H, ops, pageNumber: 0 };
}

function buildCoordsLayout(doc: NoteDoc, measure: CanvasRenderingContext2D): PageLayout {
  const joined = doc.lines.map((l) => localize(l)).join(' ');
  const m = /X\s*(-?\d+)\s+Y\s*(-?\d+)\s+Z\s*(-?\d+)/i.exec(joined);
  const rows = m
    ? [`X  ${m[1]}`, `Y  ${m[2]}`, `Z  ${m[3]}`]
    : wrapAllParagraphs(measure, [joined], '700 120px Kalam, cursive', STICKY_W - 220, 0).map((l) => l.text).filter(Boolean);

  const xStart = 156;
  let fontPx = 158;
  let widest = 0;
  for (; fontPx >= 80; fontPx -= 4) {
    measure.font = `700 ${fontPx}px Kalam, cursive`;
    widest = Math.max(...rows.map((r) => measure.measureText(r).width));
    if (widest <= STICKY_W - xStart - 110) break;
  }
  const lineH = fontPx * 1.3;
  const centerY = 458;
  const baseY0 = centerY - lineH * (rows.length - 1) * 0.5;

  const rand = mulberry32(909);
  const font = `700 ${fontPx}px Kalam, cursive`;
  const ops: InkOp[] = [];
  for (let i = 0; i < rows.length; i++) {
    const baseline = baseY0 + i * lineH;
    pushLineGlyphs(ops, measure, rows[i] ?? '', font, font, xStart, baseline, fontPx, () => `rgba(22, 48, 132, ${(0.91 + rand() * 0.06).toFixed(3)})`, rand);
  }

  // Hand-drawn blue ballpoint underline beneath the coordinate block.
  const lastBase = baseY0 + (rows.length - 1) * lineH;
  const uy = lastBase + fontPx * 0.34;
  const ux0 = xStart - 16;
  const ux1 = Math.min(STICKY_W - 90, xStart + widest + 18);
  ops.push({
    kind: 'stroke', ch: '', font: '', color: 'rgba(22, 48, 132, 0.9)',
    x: 0, y: 0, rot: 0, lineWidth: Math.max(4.5, fontPx * 0.032),
    pts: Array.from({ length: 29 }, (_, i) => {
      const t = i / 28;
      return new Vector2(ux0 + (ux1 - ux0) * t, uy + Math.sin(t * Math.PI * 2.4) * 3.4 - Math.sin(t * Math.PI) * 5);
    }),
  });

  return { id: layoutCounter++, index: 0, w: STICKY_W, h: STICKY_H, ops, pageNumber: 0 };
}

// --- Canvas pool (bounded memory) ----------------------------------------------------------------

interface PoolSlot {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: CanvasTexture | null;
  renderedLayoutId: number;
}

// --- Turning sheet mesh pair --------------------------------------------------------------------

interface TurnSheet {
  group: Group;
  frontGeo: BufferGeometry;
  backGeo: BufferGeometry;
  update: (theta: number, bendAmp: number, hingeZ: number) => void;
}

function createTurnSheet(frontMat: MeshStandardMaterial, backMat: MeshStandardMaterial): TurnSheet {
  const NU = 28;
  const NV = 6;
  const stride = NV + 1;
  const count = (NU + 1) * (NV + 1);
  const uArr = new Float32Array(count);
  const vArr = new Float32Array(count);

  const buildGeo = (isBack: boolean): { geo: BufferGeometry; pos: Float32Array } => {
    const pos = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);
    const idx: number[] = [];
    for (let ix = 0; ix <= NU; ix++) {
      for (let iy = 0; iy <= NV; iy++) {
        const k = ix * stride + iy;
        uArr[k] = ix / NU;
        vArr[k] = iy / NV;
        uvs[k * 2] = isBack ? 1 - ix / NU : ix / NU;
        uvs[k * 2 + 1] = iy / NV;
      }
    }
    for (let ix = 0; ix < NU; ix++) {
      for (let iy = 0; iy < NV; iy++) {
        const a = ix * stride + iy;
        const b = (ix + 1) * stride + iy;
        const c = (ix + 1) * stride + (iy + 1);
        const d = ix * stride + (iy + 1);
        if (!isBack) idx.push(a, b, c, a, c, d);
        else idx.push(a, c, b, a, d, c);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('uv', new BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    return { geo, pos };
  };

  const f = buildGeo(false);
  const b = buildGeo(true);
  const front = new Mesh(f.geo, frontMat);
  const back = new Mesh(b.geo, backMat);
  front.castShadow = true;
  back.castShadow = true;
  front.frustumCulled = false;
  back.frustumCulled = false;
  const group = new Group();
  group.add(front, back);
  group.visible = false;

  const update = (theta: number, bendAmp: number, hingeZ: number): void => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    // Sheet rotates from right (+X, theta=0) UP over the spine (+Z at theta=pi/2) onto left (-X, theta=pi).
    // Front-face normal is (-sinT, 0, cosT): +Z on the right, -X standing vertical, -Z once on the left.
    const nx = -sinT;
    const nz = cosT;
    for (let k = 0; k < count; k++) {
      const u = uArr[k] ?? 0;
      const v = vArr[k] ?? 0;
      const r = u * PAGE_W;
      const y = -PAGE_H / 2 + v * PAGE_H;
      const bend = bendAmp * Math.sin(Math.PI * u);
      const xr = r * cosT + nx * bend;
      const zr = hingeZ + r * sinT + nz * bend;
      const fi = k * 3;
      f.pos[fi] = xr + nx * 0.00032;
      f.pos[fi + 1] = y;
      f.pos[fi + 2] = zr + nz * 0.00032;
      b.pos[fi] = xr - nx * 0.00032;
      b.pos[fi + 1] = y;
      b.pos[fi + 2] = zr - nz * 0.00032;
    }
    (f.geo.attributes.position as BufferAttribute).needsUpdate = true;
    (b.geo.attributes.position as BufferAttribute).needsUpdate = true;
    f.geo.computeVertexNormals();
    b.geo.computeVertexNormals();
  };
  update(0, 0, 0.022);
  return { group, frontGeo: f.geo, backGeo: b.geo, update };
}

// --- Overlay class -------------------------------------------------------------------------------

interface TurnAnim {
  dir: 1 | -1;
  startMs: number;
  durMs: number;
  targetSpread: number;
  /** Slots holding new left / new right once landed. */
  nextLeftSlot: PoolSlot | null;
  nextRightSlot: PoolSlot | null;
}


export class PhysicalInspectOverlay {
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly prevBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly hintEl: HTMLDivElement;

  private renderer: WebGLRenderer | null = null;
  private scene: Scene | null = null;
  private camera: PerspectiveCamera | null = null;
  private pmremTarget: { dispose(): void } | null = null;
  private lampLight: PointLight | null = null;

  private model: Object3D | null = null;
  private diarySet: Object3D | null = null;
  private leftHalf: Object3D | null = null;
  private pageLeftMesh: Mesh | null = null;
  private pageRightMesh: Mesh | null = null;
  private paperSet: Object3D | null = null;
  private paperFrontMat: MeshStandardMaterial | null = null;
  private stickySet: Object3D | null = null;
  private stickyMat: MeshStandardMaterial | null = null;

  private pageLeftMat: MeshStandardMaterial | null = null;
  private pageRightMat: MeshStandardMaterial | null = null;
  private turnFrontMat: MeshStandardMaterial | null = null;
  private turnBackMat: MeshStandardMaterial | null = null;
  private turnSheet: TurnSheet | null = null;

  private readonly ownedMaterials: Material[] = [];
  private readonly ownedTextures: Texture[] = [];
  private paperBackTex: CanvasTexture | null = null;

  private slots: PoolSlot[] = [];
  private leftSlot: PoolSlot | null = null;
  private rightSlot: PoolSlot | null = null;
  private paperForLeft: HTMLCanvasElement | null = null;
  private paperForRight: HTMLCanvasElement | null = null;

  private doc: NoteDoc | null = null;
  private kind: InspectKind = 'paper';
  private open = false;
  private session = 0;
  private rafId = 0;
  private clock = 0;
  private openStartMs = 0;
  private pages: PageLayout[] = [];
  private spreadIdx = 0;
  private spreadCount = 1;
  private turn: TurnAnim | null = null;

  private baseCamTarget = new Vector3();
  private baseCamZAxis = new Vector3(0, Math.sin(CAM_TILT), Math.cos(CAM_TILT));
  private baseCamDist = 0.5;
  private camFitBox = new Box3(new Vector3(-0.17, -0.12, -0.02), new Vector3(0.17, 0.12, 0.03));
  /** The object currently held up in the player's hands (diarySet / paperSet / stickySet). */
  private heldGroup: Object3D | null = null;
  private heldBaseY = 0;
  private heldBaseRotZ = 0;
  private rightHand: Mesh | null = null;
  private handGeo: BufferGeometry | null = null;

  private onClosedCb: (() => void) | null = null;
  private onFallbackCb: (() => void) | null = null;
  private savedTouchDisplay: string | null = null;
  private savedCrosshairDisplay: string | null = null;
  private hiddenByVisibility: Array<{ el: HTMLElement; prev: string }> = [];

  private downX = 0;
  private downY = 0;
  private downPointerId: number | null = null;
  private lastHint = '';
  private lastArrowKey = '';
  private readonly raycaster = new Raycaster();

  constructor() {
    this.root = document.createElement('div');
    this.root.id = 'physical-inspect-layer';
    this.root.style.cssText = `
      position: fixed; inset: 0; z-index: 9000; display: none; overflow: hidden;
      background:
        radial-gradient(ellipse at 50% 46%, rgba(4, 3, 5, 0.20) 0%, rgba(4, 3, 5, 0.36) 60%, rgba(3, 2, 4, 0.56) 100%);
      touch-action: none; user-select: none; -webkit-user-select: none;
      font: 400 11px/1.4 ui-monospace, monospace;
    `;
    document.body.appendChild(this.root);

    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none;';
    this.root.appendChild(this.canvas);

    this.closeBtn = this.makeButton('✕', 'right: max(10px, env(safe-area-inset-right)); top: max(10px, env(safe-area-inset-top)); width: 44px; height: 44px; font: 600 15px/1 ui-monospace, monospace;');
    this.closeBtn.style.display = 'flex';
    this.closeBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    });

    this.prevBtn = this.makeButton('‹', 'left: max(12px, env(safe-area-inset-left)); top: 50%; transform: translateY(-50%); width: 46px; height: 58px; font: 400 30px/1 Georgia, serif;');
    this.nextBtn = this.makeButton('›', 'right: max(12px, env(safe-area-inset-right)); top: 50%; transform: translateY(-50%); width: 46px; height: 58px; font: 400 30px/1 Georgia, serif;');
    this.prevBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.prevPage();
    });
    this.nextBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.nextPage();
    });

    this.hintEl = document.createElement('div');
    this.hintEl.style.cssText = `
      position: absolute; left: 12px; right: 12px; bottom: calc(10px + env(safe-area-inset-bottom));
      text-align: center; color: rgba(235, 222, 198, 0.55); pointer-events: none; letter-spacing: 0.03em;
      text-shadow: 0 1px 4px rgba(0,0,0,0.95);
    `;
    this.root.appendChild(this.hintEl);

    this.root.addEventListener('pointerdown', this.onPointerDown);
    this.root.addEventListener('pointerup', this.onPointerUp);
  }

  private makeButton(text: string, posCss: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = text;
    b.type = 'button';
    b.style.cssText = `
      position: absolute; z-index: 3; border-radius: 50%; cursor: pointer; touch-action: none;
      background: radial-gradient(circle at 50% 30%, rgba(66, 54, 44, 0.85), rgba(24, 18, 15, 0.9) 68%, rgba(10, 8, 8, 0.94));
      color: #e7d8bd; border: 1px solid rgba(255, 206, 150, 0.28);
      box-shadow: 0 3px 10px rgba(0,0,0,0.65); padding: 0; display: none;
      align-items: center; justify-content: center; ${posCss}
    `;
    this.root.appendChild(b);
    return b;
  }

  isOpen(): boolean {
    return this.open;
  }

  show(doc: NoteDoc, onClosed?: () => void, onFallback?: () => void): void {
    if (this.open) this.teardownOpenState(true);
    const token = ++this.session;
    this.doc = doc;
    this.kind = doc.inspect ?? 'paper';
    this.onClosedCb = onClosed ?? null;
    this.onFallbackCb = onFallback ?? null;
    this.open = true;

    if (import.meta.env.DEV) {
      (window as unknown as { __inspect?: PhysicalInspectOverlay }).__inspect = this;
    }

    // Hide touch controls & crosshair via display, without touching touch.paused (E key stays live).
    const tc = document.getElementById('touch-controls');
    if (tc) {
      this.savedTouchDisplay = tc.style.display;
      tc.style.display = 'none';
    }
    const ch = document.getElementById('crosshair');
    if (ch) {
      this.savedCrosshairDisplay = ch.style.display;
      ch.style.display = 'none';
    }
    // Hide HUD and dev telemetry so nothing shows above or through the reading view.
    this.hiddenByVisibility = [];
    for (const id of ['hud', 'daayan-debug-readout', 'daayan-pos-readout']) {
      const el = document.getElementById(id);
      if (el) {
        this.hiddenByVisibility.push({ el, prev: el.style.visibility });
        el.style.visibility = 'hidden';
      }
    }

    this.setHint('');
    this.closeBtn.style.display = 'flex';
    this.prevBtn.style.display = 'none';
    this.nextBtn.style.display = 'none';
    this.root.style.display = 'block';
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

    document.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);

    void this.openAsync(token);
  }

  close(): void {
    if (!this.open) return;
    this.teardownOpenState(true);
  }

  private async openAsync(token: number): Promise<void> {
    try {
      await Promise.all([loadFonts(), loadModelBuffer(), loadHandBuffer()]);
      if (!this.open || token !== this.session) return;
      const [buf, handBuf] = await Promise.all([loadModelBuffer(), loadHandBuffer()]);
      if (!this.open || token !== this.session) return;

      this.ensureRendererAndScene();
      if (!this.model) await this.buildModelFromBuffer(buf, handBuf);
      if (!this.open || token !== this.session || !this.scene || !this.model) return;

      this.prepareContent();
      this.lastFrameMsStart();
      cancelAnimationFrame(this.rafId);
      this.rafId = requestAnimationFrame(this.tick);
    } catch (err) {
      console.warn('[inspect] 3D inspect failed; falling back to classic note card', err);
      if (!this.open || token !== this.session) return;
      const fallback = this.onFallbackCb;
      const onClosed = this.onClosedCb;
      this.teardownOpenState(false);
      if (fallback) fallback();
      else if (onClosed) onClosed();
    }
  }

  private ensureRendererAndScene(): void {
    if (this.renderer && this.scene && this.camera) return;
    const renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer = renderer;

    const scene = new Scene();
    const camera = new PerspectiveCamera(36, window.innerWidth / Math.max(1, window.innerHeight), 0.01, 5);
    this.scene = scene;
    this.camera = camera;

    const pmrem = new PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.3;
    this.pmremTarget = envRT;
    pmrem.dispose();

    scene.add(new AmbientLight(0xffe6c8, 0.52), new HemisphereLight(0xfff0d8, 0x2b1d12, 0.55));

    const key = new DirectionalLight(0xffd8a8, 1.7);
    key.position.set(-0.38, 0.62, 0.9);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -0.32;
    key.shadow.camera.right = 0.32;
    key.shadow.camera.top = 0.28;
    key.shadow.camera.bottom = -0.28;
    key.shadow.camera.near = 0.2;
    key.shadow.camera.far = 2.4;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.0012;
    key.target.position.set(0, 0, 0);
    scene.add(key, key.target);

    // Warm accent from below-left, where the player's held lantern hangs, so the paper catches lantern glow.
    const lamp = new PointLight(0xffb46e, 0.18, 2.0, 1.8);
    lamp.position.set(-0.2, -0.06, 0.3);
    scene.add(lamp);
    this.lampLight = lamp;
  }

  private async buildModelFromBuffer(buf: ArrayBuffer, handBuf: ArrayBuffer): Promise<void> {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const [gltf, handGltf] = await Promise.all([
      loader.parseAsync(buf.slice(0), ''),
      loader.parseAsync(handBuf.slice(0), ''),
    ]);
    const model = gltf.scene;

    const leatherMap = makeLeatherTexture();
    const leatherBump = makeGrainBump();
    const edgeTex = makePageEdgeTexture();
    this.ownedTextures.push(leatherMap, leatherBump, edgeTex);

    const leatherMat = new MeshStandardMaterial({
      map: leatherMap, bumpMap: leatherBump, bumpScale: 0.05, roughness: 0.6, metalness: 0.05, envMapIntensity: 0.55,
    });
    const edgeMat = new MeshStandardMaterial({ map: edgeTex, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.2 });
    const blockTopMat = new MeshStandardMaterial({ color: 0xcfc09c, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.2 });
    const pageLeftMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.22 });
    const pageRightMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.22 });
    const turnFrontMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.22 });
    const turnBackMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.22 });
    const paperFrontMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.2 });
    const paperBackMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.2 });
    const stickyMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.2 });

    this.pageLeftMat = pageLeftMat;
    this.pageRightMat = pageRightMat;
    this.turnFrontMat = turnFrontMat;
    this.turnBackMat = turnBackMat;
    this.paperFrontMat = paperFrontMat;
    this.stickyMat = stickyMat;
    this.ownedMaterials.push(leatherMat, edgeMat, blockTopMat, pageLeftMat, pageRightMat, turnFrontMat, turnBackMat, paperFrontMat, paperBackMat, stickyMat);

    const replaceForMaterial = (oldMat: Material): Material => {
      const n = oldMat.name;
      if (n === 'LeatherDark') return leatherMat;
      if (n === 'PageEdge') return edgeMat;
      if (n === 'PageFace') return blockTopMat;
      if (n === 'PaperFront') return paperFrontMat;
      if (n === 'PaperBack') return paperBackMat;
      if (n === 'StickyYellow') return stickyMat;
      if ('metalness' in oldMat && 'envMapIntensity' in oldMat) {
        const std = oldMat as MeshStandardMaterial;
        if (std.metalness > 0.5) {
          std.envMapIntensity = 1.15;
          std.roughness = Math.min(std.roughness, 0.28);
        } else {
          std.envMapIntensity = 0.65;
        }
      }
      return oldMat;
    };

    model.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      m.material = Array.isArray(m.material) ? m.material.map(replaceForMaterial) : replaceForMaterial(m.material);
    });

    const pageLeftMesh = model.getObjectByName('PageLeft') as Mesh | undefined;
    const pageRightMesh = model.getObjectByName('PageRight') as Mesh | undefined;
    if (!pageLeftMesh || !pageRightMesh) throw new Error('inspect-props.glb missing PageLeft/PageRight');
    pageLeftMesh.material = pageLeftMat;
    pageRightMesh.material = pageRightMat;
    this.pageLeftMesh = pageLeftMesh;
    this.pageRightMesh = pageRightMesh;

    this.diarySet = model.getObjectByName('DiarySet') ?? null;
    this.leftHalf = model.getObjectByName('LeftHalf') ?? null;
    this.paperSet = model.getObjectByName('PaperSet') ?? null;
    this.stickySet = model.getObjectByName('StickySet') ?? null;
    if (!this.diarySet || !this.paperSet || !this.stickySet) {
      throw new Error('inspect-props.glb missing required groups');
    }

    // Pens and inkwell exist in the shared GLB for authoring convenience but are never added to the
    // scene: props materializing out of nowhere beside the note looked wrong.
    for (const extraName of ['Inkwell', 'FountainPen', 'BallpointPen']) {
      const extra = model.getObjectByName(extraName);
      if (extra) extra.visible = false;
    }

    const backCanvas = makeCanvas(256, 256);
    paintPaperBase(backCanvas.ctx, 256, 256, 'paper', null, 333);
    this.paperBackTex = new CanvasTexture(backCanvas.canvas);
    this.paperBackTex.colorSpace = SRGBColorSpace;
    this.ownedTextures.push(this.paperBackTex);
    paperBackMat.map = this.paperBackTex;
    paperBackMat.needsUpdate = true;

    for (const set of [this.diarySet, this.paperSet, this.stickySet]) {
      this.scene?.add(set);
    }

    const turnSheet = createTurnSheet(turnFrontMat, turnBackMat);
    this.turnSheet = turnSheet;
    this.diarySet.add(turnSheet.group);

    // Bare right hand in pinch pose (pinch origin at local (0,0,0), thumb on +Z front, fingers behind
    // at local z < 0, forearm exiting down-right). Reparented onto whichever object is being held so
    // hand and paper move as one unit.
    const handMesh = collectMeshes(handGltf.scene)[0];
    if (!handMesh) throw new Error('right-hand-hold.glb has no mesh');
    const handSrcMat = Array.isArray(handMesh.material) ? handMesh.material[0] : handMesh.material;
    const embeddedSkinMap =
      handSrcMat && 'map' in handSrcMat ? (handSrcMat as MeshStandardMaterial).map : null;
    if (embeddedSkinMap) {
      embeddedSkinMap.colorSpace = SRGBColorSpace;
      embeddedSkinMap.needsUpdate = true;
      this.ownedTextures.push(embeddedSkinMap);
    }
    // Same matte Lambert skin model HeldLantern uses on the left lantern fist, with linear RGB tint
    // calibrated against the warm inspect scene lights (1.7 key + warm ambient) so the on-screen
    // skin tone and brightness match the main left hand behind the vignette (mid ~rgb(58,34,26),
    // lit ~rgb(93,56,40)). Base hue stays in the embedded #d69c80 skin texture.
    const skinTint = new Color().setRGB(0.147, 0.225, 0.403);
    const skinMat = new MeshLambertMaterial({
      map: embeddedSkinMap ?? undefined,
      color: embeddedSkinMap ? skinTint : new Color(0xd69c80).multiply(skinTint),
      emissive: new Color(0x2a211e),
      emissiveIntensity: 0.08,
    });
    this.ownedMaterials.push(skinMat);
    // Meshopt quantization moves dequantization scale/offset onto the node transform, so bake that
    // world matrix into a cloned geometry before using our own meter-space placement.
    handGltf.scene.updateMatrixWorld(true);
    const handGeo = handMesh.geometry.clone();
    handGeo.applyMatrix4(handMesh.matrixWorld);
    handMesh.geometry.dispose();
    if (Array.isArray(handMesh.material)) {
      for (const m of handMesh.material) m.dispose();
    } else if (handMesh.material) {
      handMesh.material.dispose();
    }
    const rightHand = new Mesh(handGeo, skinMat);
    rightHand.name = 'InspectRightHand';
    // Cast shadow onto the paper/pages, but do not receive self-shadow (avoids shadow-acne speckles).
    rightHand.castShadow = true;
    rightHand.receiveShadow = false;
    rightHand.visible = false;
    this.handGeo = handGeo;
    this.rightHand = rightHand;

    this.slots = [];
    for (let i = 0; i < 4; i++) {
      const { canvas, ctx } = makeCanvas(DIARY_W, DIARY_H);
      this.slots.push({ canvas, ctx, texture: null, renderedLayoutId: -1 });
    }
    // Publish model only once fully wired, so a mid-build throw never leaves a half-built cache.
    this.model = model;
  }

  private ensureSlotTextures(w: number, h: number): void {
    for (const s of this.slots) {
      if (s.canvas.width !== w || s.canvas.height !== h) {
        s.canvas.width = w;
        s.canvas.height = h;
      } else {
        s.ctx.clearRect(0, 0, w, h);
      }
      if (s.texture) s.texture.dispose();
      const tex = new CanvasTexture(s.canvas);
      tex.flipY = true;
      tex.colorSpace = SRGBColorSpace;
      tex.minFilter = LinearFilter;
      tex.magFilter = LinearFilter;
      tex.generateMipmaps = false;
      tex.anisotropy = 4;
      s.texture = tex;
      s.renderedLayoutId = -1;
    }
  }

  private renderSlotFull(slot: PoolSlot | null, layout: PageLayout, paper: HTMLCanvasElement, drawPageNumber: boolean): void {
    if (!slot || !slot.texture || slot.renderedLayoutId === layout.id) return;
    renderLayout(slot.ctx, layout, paper, drawPageNumber);
    slot.renderedLayoutId = layout.id;
    slot.texture.needsUpdate = true;
  }

  private releaseSlotTextures(): void {
    for (const s of this.slots) {
      if (s.texture) {
        s.texture.dispose();
        s.texture = null;
      }
      s.renderedLayoutId = -1;
    }
    if (this.pageLeftMat) this.pageLeftMat.map = null;
    if (this.pageRightMat) this.pageRightMat.map = null;
    if (this.turnFrontMat) this.turnFrontMat.map = null;
    if (this.turnBackMat) this.turnBackMat.map = null;
    if (this.paperFrontMat) this.paperFrontMat.map = null;
    if (this.stickyMat) this.stickyMat.map = null;
  }

  private measureContext: CanvasRenderingContext2D | null = null;

  private prepareContent(): void {
    const doc = this.doc;
    if (!doc || !this.diarySet || !this.paperSet || !this.stickySet) return;
    if (!this.measureContext) this.measureContext = makeCanvas(64, 64).ctx;
    const measure = this.measureContext;

    this.turn = null;
    this.leftSlot = null;
    this.rightSlot = null;
    // Detach the right hand before measuring any object's Box3, so subsequent opens never include
    // the extended forearm in camFitBox or zCenter calculations.
    if (this.rightHand) {
      this.rightHand.removeFromParent();
      this.rightHand.visible = false;
    }

    this.diarySet.visible = false;
    this.paperSet.visible = false;
    this.stickySet.visible = false;

    if (this.kind === 'book') {
      this.diarySet.visible = true;
      this.heldGroup = this.diarySet;
      this.heldBaseY = 0;
      this.heldBaseRotZ = 0;
      this.diarySet.scale.setScalar(1);
      this.diarySet.position.set(0, 0, 0);
      this.diarySet.rotation.set(0, 0, 0);

      this.ensureSlotTextures(DIARY_W, DIARY_H);
      const lp = makeCanvas(DIARY_W, DIARY_H);
      paintPaperBase(lp.ctx, DIARY_W, DIARY_H, 'book', 'right', 1201);
      const rp = makeCanvas(DIARY_W, DIARY_H);
      paintPaperBase(rp.ctx, DIARY_W, DIARY_H, 'book', 'left', 1202);
      this.paperForLeft = lp.canvas;
      this.paperForRight = rp.canvas;

      this.pages = buildDiaryPages(doc, measure);
      this.spreadCount = Math.max(1, this.pages.length / 2);
      this.spreadIdx = 0;
      this.leftSlot = this.slots[0] ?? null;
      this.rightSlot = this.slots[1] ?? null;
      this.applySpreadPages();

      this.camFitBox.min.set(-0.172, -0.126, -0.012);
      this.camFitBox.max.set(0.172, 0.126, 0.03);
      if (this.leftHalf) this.leftHalf.rotation.y = 0.42;
    } else if (this.kind === 'paper') {
      this.paperSet.visible = true;
      this.heldGroup = this.paperSet;
      this.heldBaseY = 0;
      this.heldBaseRotZ = -0.025;
      this.paperSet.scale.setScalar(1);
      this.paperSet.rotation.set(0, 0, this.heldBaseRotZ);
      this.paperSet.position.set(0, 0, 0);
      this.paperSet.updateMatrixWorld(true);
      const box = new Box3().setFromObject(this.paperSet, true);
      const zCenter = (box.min.z + box.max.z) * 0.5;
      this.paperSet.position.set(0, 0, -zCenter);

      this.ensureSlotTextures(PAPER_W, PAPER_H);
      const p = makeCanvas(PAPER_W, PAPER_H);
      paintPaperBase(p.ctx, PAPER_W, PAPER_H, 'paper', null, 2201);
      this.paperForLeft = p.canvas;
      this.paperForRight = null;

      const layout = buildPaperLayout(doc, measure);
      this.pages = [layout];
      this.spreadCount = 1;
      this.spreadIdx = 0;
      this.leftSlot = this.slots[0] ?? null;
      this.renderSlotFull(this.leftSlot, layout, this.paperForLeft, false);
      if (this.paperFrontMat && this.leftSlot?.texture) {
        this.paperFrontMat.map = this.leftSlot.texture;
        this.paperFrontMat.needsUpdate = true;
      }

      this.paperSet.updateMatrixWorld(true);
      const bb = new Box3().setFromObject(this.paperSet, true);
      this.camFitBox.min.set(bb.min.x - 0.01, bb.min.y - 0.01, -0.02);
      this.camFitBox.max.set(bb.max.x + 0.01, bb.max.y + 0.01, 0.02);
    } else {
      this.stickySet.visible = true;
      this.heldGroup = this.stickySet;
      this.heldBaseY = 0;
      this.heldBaseRotZ = 0.03;
      this.stickySet.scale.setScalar(1);
      this.stickySet.rotation.set(0, 0, this.heldBaseRotZ);
      this.stickySet.position.set(0, 0, 0);
      this.stickySet.updateMatrixWorld(true);
      const box = new Box3().setFromObject(this.stickySet, true);
      const zCenter = (box.min.z + box.max.z) * 0.5;
      this.stickySet.position.set(0, 0, -zCenter);

      this.ensureSlotTextures(STICKY_W, STICKY_H);
      const s = makeCanvas(STICKY_W, STICKY_H);
      paintPaperBase(s.ctx, STICKY_W, STICKY_H, 'sticky', null, 3301);
      this.paperForLeft = s.canvas;
      this.paperForRight = null;

      const layout = buildCoordsLayout(doc, measure);
      this.pages = [layout];
      this.spreadCount = 1;
      this.spreadIdx = 0;
      this.leftSlot = this.slots[0] ?? null;
      this.renderSlotFull(this.leftSlot, layout, this.paperForLeft, false);
      if (this.stickyMat && this.leftSlot?.texture) {
        this.stickyMat.map = this.leftSlot.texture;
        this.stickyMat.needsUpdate = true;
      }

      this.stickySet.updateMatrixWorld(true);
      const bb = new Box3().setFromObject(this.stickySet, true);
      this.camFitBox.min.set(bb.min.x - 0.008, bb.min.y - 0.008, -0.02);
      this.camFitBox.max.set(bb.max.x + 0.008, bb.max.y + 0.008, 0.025);
    }

    if (this.turnSheet) this.turnSheet.group.visible = false;

    // Seat the right pinch hand on the outer right edge of the object: pinch origin at (tx, ty), thumb
    // on the front margin and curled fingers supporting behind, forearm exiting bottom-right.
    if (this.heldGroup) {
      if (this.kind === 'book' && this.pageRightMesh) {
        this.placeRightHandOn(this.heldGroup, this.pageRightMesh, 0.160, -0.068, 0.265, 0.14, 0.012, 0.148);
      } else if (this.kind === 'paper') {
        const pm = collectMeshes(this.paperSet).find((m) => m.material === this.paperFrontMat);
        if (pm) this.placeRightHandOn(this.heldGroup, pm, 0.114, -0.022, 0.23, 0.02, 0.004, 0.105);
      } else {
        const sm = collectMeshes(this.stickySet).find((m) => m.material === this.stickyMat);
        if (sm) this.placeRightHandOn(this.heldGroup, sm, 0.076, -0.018, 0.205, 0.03, 0.004, 0.068);
      }
    }

    this.clock = 0;
    this.openStartMs = performance.now();
    this.fitCamera(true);
    this.updateChrome(true);
    this.setHint(
      this.kind === 'book' && this.spreadCount > 1
        ? localize('Tap a page to turn it · tap outside to put back')
        : localize('Tap outside to put it back'),
    );
  }

  private applySpreadPages(): void {
    if (this.kind !== 'book' || !this.paperForLeft || !this.paperForRight) return;
    const l = this.pages[this.spreadIdx * 2];
    const r = this.pages[this.spreadIdx * 2 + 1];
    if (l) this.renderSlotFull(this.leftSlot, l, this.paperForLeft, true);
    if (r) this.renderSlotFull(this.rightSlot, r, this.paperForRight, true);
    if (this.pageLeftMat) {
      this.pageLeftMat.map = this.leftSlot?.texture ?? null;
      this.pageLeftMat.needsUpdate = true;
    }
    if (this.pageRightMat) {
      this.pageRightMat.map = this.rightSlot?.texture ?? null;
      this.pageRightMat.needsUpdate = true;
    }
  }

  /**
   * Parent the right fist to the held group and seat its grip-tunnel origin at (tx, ty, surfaceZ - zInset).
   * (tx, ty) and surface sample point are in held-group local space; sampling Z on the real page/sheet
   * puts the thumb wall on the front surface while curled fingers wrap behind the edge.
   */
  private placeRightHandOn(
    group: Object3D,
    targetMesh: Mesh,
    tx: number,
    ty: number,
    scale: number,
    rollZ: number,
    zInset: number,
    sampleTx: number,
  ): void {
    if (!this.rightHand || !this.scene) return;
    group.add(this.rightHand);
    this.rightHand.visible = true;
    this.rightHand.scale.setScalar(scale);
    this.scene.updateMatrixWorld(true);

    const originWorld = new Vector3(sampleTx, ty, 2).applyMatrix4(group.matrixWorld);
    const dirWorld = new Vector3(0, 0, -1).transformDirection(group.matrixWorld);
    this.raycaster.set(originWorld, dirWorld);
    const hits = this.raycaster.intersectObject(targetMesh, false);
    if (hits.length > 0 && hits[0]) {
      const pLocal = group.worldToLocal(hits[0].point.clone());
      this.rightHand.position.set(tx, ty, pLocal.z - zInset);
    } else {
      this.rightHand.position.set(tx, ty, 0.02 - zInset);
    }
    this.rightHand.rotation.set(0, 0, rollZ);
    this.rightHand.updateMatrixWorld(true);
  }

  private fitCamera(immediate: boolean): void {
    const camera = this.camera;
    if (!camera) return;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    if (this.renderer) {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h, false);
    }
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    const zAxis = this.baseCamZAxis.set(0, Math.sin(CAM_TILT), Math.cos(CAM_TILT)).normalize();
    const xAxis = new Vector3(1, 0, 0);
    const yAxis = new Vector3().crossVectors(zAxis, xAxis).normalize();

    const target = new Vector3();
    this.camFitBox.getCenter(target);
    target.z = 0.008;

    let dist = 0.3;
    const fillX = 0.9;
    const fillY = 0.86;
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          const px = ix === 0 ? this.camFitBox.min.x : this.camFitBox.max.x;
          const py = iy === 0 ? this.camFitBox.min.y : this.camFitBox.max.y;
          const pz = iz === 0 ? this.camFitBox.min.z : this.camFitBox.max.z;
          const rel = new Vector3(px, py, pz).sub(target);
          const cx = rel.dot(xAxis);
          const cy = rel.dot(yAxis);
          const cz = rel.dot(zAxis);
          dist = Math.max(dist, Math.abs(cy) / (fillY * tanHalf) + cz, Math.abs(cx) / (fillX * tanHalf * camera.aspect) + cz);
        }
      }
    }
    this.baseCamTarget.copy(target);
    this.baseCamDist = dist;
    if (immediate) {
      camera.position.copy(target).addScaledVector(zAxis, dist);
      camera.lookAt(target);
    }
  }

  private lastFrameMs = 0;
  private lastFrameMsStart(): void {
    this.lastFrameMs = performance.now();
  }

  private tick = (nowMs: number): void => {
    if (!this.open) return;
    this.rafId = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, Math.max(0, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.clock += dt;
    this.stepScene(nowMs);
  };

  private stepScene(nowMs: number): void {
    const renderer = this.renderer;
    const scene = this.scene;
    const camera = this.camera;
    if (!renderer || !scene || !camera) return;

    if (this.lampLight) {
      this.lampLight.intensity = 0.22 + Math.sin(this.clock * 11.3) * 0.012 + Math.sin(this.clock * 4.1) * 0.009;
    }

    // Held in hands: the object lifts up from where it lay into reading position over 0.38 s (with the
    // diary's front cover opening as it comes up), then has a tiny natural handheld breathing sway.
    const openElapsed = (nowMs - this.openStartMs) / 1000;
    const tOpen = Math.min(1, Math.max(0, openElapsed / 0.38));
    const ease = 1 - Math.pow(1 - tOpen, 3);
    const inv = 1 - ease;

    if (this.kind === 'book' && this.leftHalf) {
      this.leftHalf.rotation.y = 0.42 * inv;
    }
    if (this.heldGroup) {
      const scale = 0.72 + 0.28 * ease;
      const y = this.heldBaseY - 0.048 * inv + Math.sin(this.clock * 1.55) * 0.0011;
      const x = Math.sin(this.clock * 1.1) * 0.0008;
      const z = -0.03 * inv;
      this.heldGroup.scale.setScalar(scale);
      this.heldGroup.position.set(x, y, z);
      this.heldGroup.rotation.set(
        -0.2 * inv + Math.sin(this.clock * 1.15) * 0.006,
        0,
        this.heldBaseRotZ + 0.05 * inv + Math.sin(this.clock * 1.3) * 0.007,
      );
    }

    camera.position.copy(this.baseCamTarget).addScaledVector(this.baseCamZAxis, this.baseCamDist);
    camera.lookAt(this.baseCamTarget);

    if (this.turn) this.stepTurn(nowMs);

    renderer.render(scene, camera);
  }

  nextPage(): void {
    if (this.kind !== 'book' || this.turn || this.spreadCount <= 1) return;
    if (this.spreadIdx >= this.spreadCount - 1) return;
    this.beginTurn(1);
  }

  prevPage(): void {
    if (this.kind !== 'book' || this.turn || this.spreadCount <= 1) return;
    if (this.spreadIdx <= 0) return;
    this.beginTurn(-1);
  }

  private beginTurn(dir: 1 | -1): void {
    const ts = this.turnSheet;
    if (!ts || !this.leftSlot || !this.rightSlot || !this.paperForLeft || !this.paperForRight) return;
    const targetSpread = this.spreadIdx + dir;
    if (targetSpread < 0 || targetSpread >= this.spreadCount) return;

    const oldLeftLayout = this.pages[this.spreadIdx * 2];
    const oldRightLayout = this.pages[this.spreadIdx * 2 + 1];
    const newLeftLayout = this.pages[targetSpread * 2];
    const newRightLayout = this.pages[targetSpread * 2 + 1];
    if (!oldLeftLayout || !oldRightLayout || !newLeftLayout || !newRightLayout) return;

    const free = this.slots.filter((s) => s !== this.leftSlot && s !== this.rightSlot);
    const slotA = free[0] ?? null;
    const slotB = free[1] ?? null;

    let nextLeftSlot: PoolSlot | null = null;
    let nextRightSlot: PoolSlot | null = null;

    if (dir === 1) {
      // Turning sheet front (top before flip) = old right; back (visible after flip) = new left.
      // Static right underneath reveals new right immediately; static left keeps old left until landing.
      if (slotA) {
        this.renderSlotFull(slotA, oldRightLayout, this.paperForRight, true);
        if (this.turnFrontMat) {
          this.turnFrontMat.map = slotA.texture;
          this.turnFrontMat.needsUpdate = true;
        }
      }
      if (slotB) {
        this.renderSlotFull(slotB, newLeftLayout, this.paperForLeft, true);
        if (this.turnBackMat) {
          this.turnBackMat.map = slotB.texture;
          this.turnBackMat.needsUpdate = true;
        }
      }
      this.renderSlotFull(this.rightSlot, newRightLayout, this.paperForRight, true);
      nextLeftSlot = slotB ?? this.leftSlot;
      nextRightSlot = this.rightSlot;
    } else {
      // Backward: turning sheet lifts off left. Up-facing on left (TurnBack) = old left; once flipped
      // onto right (TurnFront) = new right. Static left underneath reveals new left; static right
      // keeps old right until landing.
      if (slotA) {
        this.renderSlotFull(slotA, newRightLayout, this.paperForRight, true);
        if (this.turnFrontMat) {
          this.turnFrontMat.map = slotA.texture;
          this.turnFrontMat.needsUpdate = true;
        }
      }
      if (this.turnBackMat) {
        this.turnBackMat.map = this.leftSlot.texture;
        this.turnBackMat.needsUpdate = true;
      }
      if (slotB) {
        this.renderSlotFull(slotB, newLeftLayout, this.paperForLeft, true);
      }
      if (this.pageLeftMat) {
        this.pageLeftMat.map = slotB?.texture ?? this.leftSlot.texture;
        this.pageLeftMat.needsUpdate = true;
      }
      nextLeftSlot = slotB ?? this.leftSlot;
      nextRightSlot = slotA ?? this.rightSlot;
    }

    ts.group.visible = true;
    ts.update(dir === 1 ? 0 : Math.PI, 0, 0.0225);
    this.turn = {
      dir, startMs: performance.now(), durMs: 780, targetSpread,
      nextLeftSlot, nextRightSlot,
    };
    this.updateChrome(true);
  }

  private stepTurn(nowMs: number): void {
    const turn = this.turn;
    const ts = this.turnSheet;
    if (!turn || !ts || !this.pageLeftMat || !this.pageRightMat) return;
    const raw = Math.max(0, Math.min(1, (nowMs - turn.startMs) / turn.durMs));
    const ease = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
    const theta = turn.dir === 1 ? ease * Math.PI : Math.PI * (1 - ease);
    const bend = 0.026 * Math.sin(Math.PI * raw);
    ts.update(theta, bend, 0.0225);

    if (raw >= 1) {
      this.spreadIdx = turn.targetSpread;
      if (turn.nextLeftSlot) this.leftSlot = turn.nextLeftSlot;
      if (turn.nextRightSlot) this.rightSlot = turn.nextRightSlot;
      ts.group.visible = false;
      this.turn = null;
      this.pageLeftMat.map = this.leftSlot?.texture ?? null;
      this.pageRightMat.map = this.rightSlot?.texture ?? null;
      this.pageLeftMat.needsUpdate = true;
      this.pageRightMat.needsUpdate = true;
      // Make sure static pages carry full text of current spread (already rendered into slots).
      this.applySpreadPages();
      this.updateChrome(true);
      this.setHint(localize('Tap a page to turn it · tap outside to put back'));
    }
  }

  private updateChrome(force = false): void {
    const showArrows = this.kind === 'book' && this.spreadCount > 1;
    this.prevBtn.style.display = showArrows ? 'flex' : 'none';
    this.nextBtn.style.display = showArrows ? 'flex' : 'none';
    if (showArrows) {
      const canPrev = this.spreadIdx > 0 && !this.turn;
      const canNext = this.spreadIdx < this.spreadCount - 1 && !this.turn;
      const key = `${this.spreadIdx}/${this.spreadCount}/${canPrev}/${canNext}`;
      if (force || key !== this.lastArrowKey) {
        this.lastArrowKey = key;
        this.prevBtn.style.opacity = canPrev ? '0.9' : '0.24';
        this.nextBtn.style.opacity = canNext ? '0.9' : '0.24';
      }
    }
    if (!this.turn) {
      const hint = this.kind === 'book' && this.spreadCount > 1
        ? localize('Tap a page to turn it · tap outside to put back')
        : localize('Tap outside to put it back');
      this.setHint(hint);
    }
  }

  private setHint(text: string): void {
    if (this.lastHint === text) return;
    this.lastHint = text;
    this.hintEl.textContent = text;
  }

  // --- Input --------------------------------------------------------------------------------------

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.open || !e.isPrimary) return;
    this.downX = e.clientX;
    this.downY = e.clientY;
    this.downPointerId = e.pointerId;
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.open || e.pointerId !== this.downPointerId) return;
    this.downPointerId = null;
    const dx = e.clientX - this.downX;
    const dy = e.clientY - this.downY;

    if (this.kind === 'book' && this.spreadCount > 1 && Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      if (dx < 0) this.nextPage();
      else this.prevPage();
      return;
    }

    if (Math.abs(dx) > 14 || Math.abs(dy) > 14) return;

    const hits = this.raycastSceneAt(e.clientX, e.clientY);
    if (hits.length === 0) {
      this.close();
      return;
    }
    if (this.kind === 'book') {
      const hit = hits[0];
      const isLeft = hit && (hit.object === this.pageLeftMesh || (this.turnSheet?.group.visible && hit.point.x < 0 && hit.object !== this.pageRightMesh));
      if (isLeft) this.prevPage();
      else this.nextPage();
    }
  };

  private raycastSceneAt(clientX: number, clientY: number): Array<{ object: Object3D; point: Vector3 }> {
    if (!this.scene || !this.camera) return [];
    this.scene.updateMatrixWorld(true);
    const ndc = new Vector2((clientX / Math.max(1, window.innerWidth)) * 2 - 1, -(clientY / Math.max(1, window.innerHeight)) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);

    const targets: Object3D[] = [];
    if (this.kind === 'book') {
      if (this.pageLeftMesh) targets.push(this.pageLeftMesh);
      if (this.pageRightMesh) targets.push(this.pageRightMesh);
      if (this.turnSheet && this.turnSheet.group.visible) targets.push(this.turnSheet.group);
    } else if (this.kind === 'paper' && this.paperSet) {
      for (const m of collectMeshes(this.paperSet)) targets.push(m);
    } else if (this.kind === 'coords' && this.stickySet) {
      for (const m of collectMeshes(this.stickySet)) if (m.material === this.stickyMat) targets.push(m);
    }
    return this.raycaster.intersectObjects(targets, true).map((h) => ({ object: h.object, point: h.point }));
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.open) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      e.preventDefault();
      if (!e.repeat) this.nextPage();
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      if (!e.repeat) this.prevPage();
    }
  };

  private onResize = (): void => {
    if (!this.open) return;
    this.fitCamera(true);
  };

  // --- Teardown -----------------------------------------------------------------------------------

  private teardownOpenState(callOnClosed: boolean): void {
    const cb = callOnClosed ? this.onClosedCb : null;
    this.onClosedCb = null;
    this.onFallbackCb = null;
    this.open = false;
    this.session++;

    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    document.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);

    this.root.style.display = 'none';
    if (this.savedTouchDisplay !== null) {
      const tc = document.getElementById('touch-controls');
      if (tc) tc.style.display = this.savedTouchDisplay;
      this.savedTouchDisplay = null;
    }
    if (this.savedCrosshairDisplay !== null) {
      const ch = document.getElementById('crosshair');
      if (ch) ch.style.display = this.savedCrosshairDisplay;
      this.savedCrosshairDisplay = null;
    }
    for (const item of this.hiddenByVisibility) {
      item.el.style.visibility = item.prev;
    }
    this.hiddenByVisibility = [];

    this.turn = null;
    this.pages = [];
    this.leftSlot = null;
    this.rightSlot = null;
    if (this.turnSheet) this.turnSheet.group.visible = false;
    if (this.rightHand) {
      this.rightHand.removeFromParent();
      this.rightHand.visible = false;
    }
    if (this.leftHalf) this.leftHalf.rotation.y = 0;
    if (this.heldGroup) {
      this.heldGroup.scale.setScalar(1);
      this.heldGroup.position.set(0, 0, 0);
      this.heldGroup.rotation.set(0, 0, 0);
      this.heldGroup = null;
    }

    this.releaseSlotTextures();
    this.paperForLeft = null;
    this.paperForRight = null;

    if (cb) cb();
  }

  /** Called from HouseScene.dispose: clean everything, matching OverlayLayer.dispose (no onClosed). */
  dispose(): void {
    this.teardownOpenState(false);
    this.root.remove();
    this.releaseSlotTextures();

    for (const m of this.ownedMaterials) m.dispose();
    this.ownedMaterials.length = 0;
    for (const t of this.ownedTextures) t.dispose();
    this.ownedTextures.length = 0;

    if (this.model) {
      const geos = new Set<BufferGeometry>();
      this.model.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh && m.geometry) geos.add(m.geometry);
      });
      for (const g of geos) g.dispose();
      this.model = null;
    }
    if (this.turnSheet) {
      this.turnSheet.frontGeo.dispose();
      this.turnSheet.backGeo.dispose();
    }
    this.handGeo?.dispose();
    this.handGeo = null;
    if (this.pmremTarget) {
      this.pmremTarget.dispose();
      this.pmremTarget = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    this.scene = null;
    this.camera = null;
  }
}
