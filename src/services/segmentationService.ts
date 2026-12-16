import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { BrushStroke } from '../types/editor';

export interface MatteOptions {
  threshold?: number; // 0.15..0.85
  edgeRefinement?: number; // 0..100
  feather?: number; // 0..100
  smoothness?: number; // 0..100
  spillRemoval?: number; // 0..100
  edgeShift?: number; // -50..50
  brushStrokes?: BrushStroke[];
}

export interface SegmenterStatus {
  ready: boolean;
  modelName: string | null;
  delegate: 'GPU' | 'CPU' | null;
  error: string | null;
}

const WASM_ROOT = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.34/wasm';

const MODEL_CANDIDATES: { name: string; url: string; multiclass: boolean }[] = [
  {
    name: 'Selfie Multiclass Pro (Hair/Body/Clothes)',
    url: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite',
    multiclass: true,
  },
  {
    name: 'Selfie Segmenter Landscape',
    url: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter_landscape/float16/latest/selfie_segmenter_landscape.tflite',
    multiclass: false,
  },
  {
    name: 'Selfie Segmenter',
    url: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
    multiclass: false,
  },
];

let segmenterPromise: Promise<ImageSegmenter> | null = null;
let segmenterInstance: ImageSegmenter | null = null;
let activeModelName: string | null = null;
let activeDelegate: 'GPU' | 'CPU' | null = null;
let isMulticlassModel = false;
let segmenterError: string | null = null;

// Preview frame cache (bounded)
const segmentedFrameCache = new Map<string, { canvas: HTMLCanvasElement; ts: number }>();
const pendingKeys = new Set<string>();

// Temporal consistency state per clip/source
interface TemporalState {
  width: number;
  height: number;
  alpha: Float32Array;
  luma: Uint8Array;
  ts: number;
}
const temporalStateMap = new Map<string, TemporalState>();

// Deterministic export alpha-mask cache (stores compact 1-byte/pixel masks, cleared right after export)
const exportAlphaCache = new Map<string, { alpha: Uint8Array; width: number; height: number }>();
let exportReusableCanvas: HTMLCanvasElement | null = null;
let exportReusableCtx: CanvasRenderingContext2D | null = null;
let exportMaskCanvas: HTMLCanvasElement | null = null;
let exportMaskCtx: CanvasRenderingContext2D | null = null;
let exportMaskImgData: ImageData | null = null;

export async function getMediaPipeSegmenter(): Promise<ImageSegmenter> {
  if (segmenterInstance) return segmenterInstance;
  if (segmenterPromise) return segmenterPromise;

  segmenterPromise = (async () => {
    const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);
    let lastErr: unknown = null;

    for (const candidate of MODEL_CANDIDATES) {
      for (const delegate of ['GPU', 'CPU'] as const) {
        try {
          const segmenter = await ImageSegmenter.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: candidate.url,
              delegate,
            },
            runningMode: 'IMAGE',
            outputCategoryMask: false,
            outputConfidenceMasks: true,
          });
          segmenterInstance = segmenter;
          activeModelName = candidate.name;
          activeDelegate = delegate;
          isMulticlassModel = candidate.multiclass;
          segmenterError = null;
          return segmenter;
        } catch (err) {
          lastErr = err;
        }
      }
    }

    const msg =
      lastErr instanceof Error
        ? lastErr.message
        : 'Unable to load MediaPipe AI Segmentation model.';
    segmenterError = msg;
    segmenterPromise = null;
    throw new Error(msg);
  })();

  return segmenterPromise;
}

export function getSegmenterStatus(): SegmenterStatus {
  return {
    ready: Boolean(segmenterInstance),
    modelName: activeModelName,
    delegate: activeDelegate,
    error: segmenterError,
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function morphologicalShift(
  src: Float32Array,
  w: number,
  h: number,
  radius: number,
  dilate: boolean
): Float32Array {
  if (radius <= 0) return src;
  const horiz = new Float32Array(w * h);
  const out = new Float32Array(w * h);

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      let best = src[rowOff + x];
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      if (dilate) {
        for (let nx = x0; nx <= x1; nx++) {
          const v = src[rowOff + nx];
          if (v > best) best = v;
        }
      } else {
        for (let nx = x0; nx <= x1; nx++) {
          const v = src[rowOff + nx];
          if (v < best) best = v;
        }
      }
      horiz[rowOff + x] = best;
    }
  }

  // Vertical pass
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      let best = horiz[rowOff + x];
      if (dilate) {
        for (let ny = y0; ny <= y1; ny++) {
          const v = horiz[ny * w + x];
          if (v > best) best = v;
        }
      } else {
        for (let ny = y0; ny <= y1; ny++) {
          const v = horiz[ny * w + x];
          if (v < best) best = v;
        }
      }
      out[rowOff + x] = best;
    }
  }
  return out;
}

function separableBoxBlur(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  if (radius <= 0) return src;
  const horiz = new Float32Array(w * h);
  const out = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(w - 1, radius); x++) {
      sum += src[rowOff + x];
      count++;
    }
    for (let x = 0; x < w; x++) {
      if (x + radius < w && x > 0) {
        sum += src[rowOff + x + radius];
        count++;
      }
      if (x - radius - 1 >= 0) {
        sum -= src[rowOff + x - radius - 1];
        count--;
      }
      horiz[rowOff + x] = Math.max(0, sum / count);
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(h - 1, radius); y++) {
      sum += horiz[y * w + x];
      count++;
    }
    for (let y = 0; y < h; y++) {
      if (y + radius < h && y > 0) {
        sum += horiz[(y + radius) * w + x];
        count++;
      }
      if (y - radius - 1 >= 0) {
        sum -= horiz[(y - radius - 1) * w + x];
        count--;
      }
      out[y * w + x] = Math.max(0, sum / count);
    }
  }

  return out;
}

/**
 * Joint Bilateral Edge Refinement: snaps soft matte boundary accurately onto RGB image edges
 * (hair strands, beard contours, ears, fingers, dark garments) without blurring interiors.
 */
function applyJointBilateralEdgeMatting(
  alpha: Float32Array,
  pixels: Uint8ClampedArray,
  w: number,
  h: number,
  strength: number,
  hairWeight?: Float32Array | null
): Float32Array {
  if (strength <= 0.01) return alpha;
  const out = new Float32Array(alpha);
  const colorSigma = 36; // RGB L1 sensitivity
  const invColorSigma = 1 / colorSigma;

  for (let y = 2; y < h - 2; y++) {
    const rowOff = y * w;
    for (let x = 2; x < w - 2; x++) {
      const idx = rowOff + x;
      const a = alpha[idx];

      // Only refine transition & immediate border band pixels for speed & crisp interiors
      const isEdgeBand =
        (a > 0.01 && a < 0.99) ||
        Math.abs(alpha[idx - 1] - alpha[idx + 1]) > 0.06 ||
        Math.abs(alpha[idx - w] - alpha[idx + w]) > 0.06;
      if (!isEdgeBand) continue;

      const pIdx = idx * 4;
      const r0 = pixels[pIdx];
      const g0 = pixels[pIdx + 1];
      const b0 = pixels[pIdx + 2];

      let wSum = 0;
      let aSum = 0;
      const radius = hairWeight && hairWeight[idx] > 0.12 ? 3 : 2;
      const yMin = Math.max(0, y - radius);
      const yMax = Math.min(h - 1, y + radius);
      const xMin = Math.max(0, x - radius);
      const xMax = Math.min(w - 1, x + radius);

      for (let ny = yMin; ny <= yMax; ny++) {
        const nRow = ny * w;
        const dy = ny - y;
        for (let nx = xMin; nx <= xMax; nx++) {
          const nIdx = nRow + nx;
          const np = nIdx * 4;
          const dx = nx - x;
          const dr = Math.abs(pixels[np] - r0);
          const dg = Math.abs(pixels[np + 1] - g0);
          const db = Math.abs(pixels[np + 2] - b0);
          const colorDist = (dr + dg + db) * 0.333 * invColorSigma;
          const spatialDist = (dx * dx + dy * dy) * 0.14;
          const weight = Math.exp(-(colorDist * colorDist + spatialDist));
          wSum += weight;
          aSum += weight * alpha[nIdx];
        }
      }

      if (wSum > 0) {
        const refined = aSum / wSum;
        out[idx] = a * (1 - strength) + refined * strength;
      }
    }
  }
  return out;
}

/**
 * Rasterizes Restore (+) and Remove (-) user brush strokes cleanly into alpha adjustments.
 */
function applyManualBrushStrokes(
  alpha: Float32Array,
  w: number,
  h: number,
  strokes: BrushStroke[]
): void {
  if (!strokes || strokes.length === 0) return;

  const restoreCanvas = document.createElement('canvas');
  restoreCanvas.width = w;
  restoreCanvas.height = h;
  const rCtx = restoreCanvas.getContext('2d')!;

  const removeCanvas = document.createElement('canvas');
  removeCanvas.width = w;
  removeCanvas.height = h;
  const dCtx = removeCanvas.getContext('2d')!;

  const minSide = Math.min(w, h);
  let hasRestore = false;
  let hasRemove = false;

  for (const stroke of strokes) {
    if (stroke.points.length === 0) continue;
    const ctx = stroke.mode === 'restore' ? rCtx : dCtx;
    if (stroke.mode === 'restore') hasRestore = true;
    else hasRemove = true;

    const pxRadius = Math.max(3, stroke.radius * minSide);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,1)';
    ctx.fillStyle = 'rgba(255,255,255,1)';
    ctx.shadowColor = 'rgba(255,255,255,0.85)';
    ctx.shadowBlur = Math.max(2, pxRadius * 0.35);
    ctx.lineWidth = pxRadius * 2;

    if (stroke.points.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke.points[0].x * w, stroke.points[0].y * h, pxRadius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * w, stroke.points[i].y * h);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  const rData = hasRestore ? rCtx.getImageData(0, 0, w, h).data : null;
  const dData = hasRemove ? dCtx.getImageData(0, 0, w, h).data : null;

  for (let i = 0; i < alpha.length; i++) {
    if (rData) {
      const rv = rData[i * 4 + 3] / 255;
      if (rv > 0) {
        alpha[i] = alpha[i] + (1 - alpha[i]) * rv;
      }
    }
    if (dData) {
      const dv = dData[i * 4 + 3] / 255;
      if (dv > 0) {
        alpha[i] = alpha[i] * (1 - dv);
      }
    }
  }
}

/**
 * Estimates 4-quadrant background RGB colors from background pixels and applies:
 * 1) True Alpha-Matting Foreground Color Decontamination: F = (C - (1 - a) * B) / max(a, 0.3)
 * 2) Automatic Green/Blue/Cyan Spill Suppression along fringe & edge pixels.
 */
export function applySpillAndDecontamination(
  pixels: Uint8ClampedArray,
  alpha: Float32Array,
  w: number,
  h: number,
  spillRemovalPct: number
): void {
  const strength = clamp01(spillRemovalPct / 100);
  if (strength <= 0.01) return;

  // Estimate per-quadrant background color (TL, TR, BL, BR)
  const qSumR = [0, 0, 0, 0];
  const qSumG = [0, 0, 0, 0];
  const qSumB = [0, 0, 0, 0];
  const qCnt = [0, 0, 0, 0];
  const halfW = w >> 1;
  const halfH = h >> 1;

  for (let y = 0; y < h; y += 2) {
    const qy = y >= halfH ? 2 : 0;
    const row = y * w;
    for (let x = 0; x < w; x += 2) {
      const idx = row + x;
      if (alpha[idx] < 0.08) {
        const q = qy + (x >= halfW ? 1 : 0);
        const p = idx * 4;
        qSumR[q] += pixels[p];
        qSumG[q] += pixels[p + 1];
        qSumB[q] += pixels[p + 2];
        qCnt[q]++;
      }
    }
  }

  const bgR = [128, 128, 128, 128];
  const bgG = [128, 128, 128, 128];
  const bgB = [128, 128, 128, 128];
  let globalR = 0;
  let globalG = 0;
  let globalB = 0;
  let globalCnt = 0;
  for (let q = 0; q < 4; q++) {
    globalR += qSumR[q];
    globalG += qSumG[q];
    globalB += qSumB[q];
    globalCnt += qCnt[q];
  }
  const fallbackR = globalCnt > 0 ? globalR / globalCnt : 128;
  const fallbackG = globalCnt > 0 ? globalG / globalCnt : 128;
  const fallbackB = globalCnt > 0 ? globalB / globalCnt : 128;

  for (let q = 0; q < 4; q++) {
    if (qCnt[q] > 0) {
      bgR[q] = qSumR[q] / qCnt[q];
      bgG[q] = qSumG[q] / qCnt[q];
      bgB[q] = qSumB[q] / qCnt[q];
    } else {
      bgR[q] = fallbackR;
      bgG[q] = fallbackG;
      bgB[q] = fallbackB;
    }
  }

  for (let y = 0; y < h; y++) {
    const qy = y >= halfH ? 2 : 0;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const a = alpha[idx];
      if (a <= 0.015) continue;

      const p = idx * 4;
      let r = pixels[p];
      let g = pixels[p + 1];
      let b = pixels[p + 2];

      // 1) Color decontamination on boundary & semi-transparent pixels (fade cleanly above a > 0.08)
      if (a < 0.96 && a > 0.08) {
        const q = qy + (x >= halfW ? 1 : 0);
        const denom = Math.max(0.32, a);
        const deconW = strength * Math.min(1, (1 - a) * 2.2) * Math.min(1, (a - 0.08) / 0.14);
        const estR = (r - (1 - a) * bgR[q]) / denom;
        const estG = (g - (1 - a) * bgG[q]) / denom;
        const estB = (b - (1 - a) * bgB[q]) / denom;
        r = r * (1 - deconW) + clamp255(estR) * deconW;
        g = g * (1 - deconW) + clamp255(estG) * deconW;
        b = b * (1 - deconW) + clamp255(estB) * deconW;
      }

      // 2) Green / Blue / Cyan spill suppression on fringe & hair halos
      const edgeBias = a < 0.96 ? 1.0 : 0.25;
      const spillW = strength * edgeBias;
      const maxRB = Math.max(r, b);
      if (g > maxRB) {
        const excessG = g - maxRB;
        g = g - excessG * 0.78 * spillW;
        const lumRestore = excessG * 0.16 * spillW;
        r = Math.min(255, r + lumRestore);
        b = Math.min(255, b + lumRestore * 0.5);
      }
      const maxRG = Math.max(r, g * 0.94);
      if (b > maxRG) {
        const excessB = b - maxRG;
        b = b - excessB * 0.72 * spillW;
      }

      pixels[p] = clamp255(r);
      pixels[p + 1] = clamp255(g);
      pixels[p + 2] = clamp255(b);
    }
  }
}

/**
 * Removes disconnected semi-transparent background blobs / corner clutter islands
 * while keeping the primary subject and any solid secondary subjects (>= 1.8% of frame).
 */
export function pruneIsolatedAlphaIslands(alpha: Float32Array, w: number, h: number): void {
  const len = w * h;
  const compId = new Int32Array(len);
  const queue = new Int32Array(len);

  const compCount: number[] = [0];
  const compMass: number[] = [0];
  const compMax: number[] = [0];
  let nextCid = 0;

  for (let i = 0; i < len; i++) {
    if (alpha[i] <= 0.03 || compId[i] !== 0) continue;

    const cid = ++nextCid;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    compId[i] = cid;

    let count = 0;
    let mass = 0;
    let maxA = 0;

    while (head < tail) {
      const idx = queue[head++];
      const a = alpha[idx];
      count++;
      mass += a;
      if (a > maxA) maxA = a;

      const x = idx % w;
      const y = (idx - x) / w;
      const yMin = y > 0 ? y - 1 : 0;
      const yMax = y < h - 1 ? y + 1 : h - 1;
      const xMin = x > 0 ? x - 1 : 0;
      const xMax = x < w - 1 ? x + 1 : w - 1;

      for (let ny = yMin; ny <= yMax; ny++) {
        const rowOff = ny * w;
        for (let nx = xMin; nx <= xMax; nx++) {
          const nIdx = rowOff + nx;
          if (compId[nIdx] === 0 && alpha[nIdx] > 0.03) {
            compId[nIdx] = cid;
            queue[tail++] = nIdx;
          }
        }
      }
    }

    compCount.push(count);
    compMass.push(mass);
    compMax.push(maxA);
  }

  if (nextCid <= 1) return;

  let largestCid = 1;
  let largestMass = compMass[1];
  for (let cid = 2; cid <= nextCid; cid++) {
    if (compMass[cid] > largestMass) {
      largestMass = compMass[cid];
      largestCid = cid;
    }
  }

  const keep = new Uint8Array(nextCid + 1);
  for (let cid = 1; cid <= nextCid; cid++) {
    const isPrimary = cid === largestCid;
    const isSolidSecondary =
      compMax[cid] >= 0.88 &&
      compMass[cid] >= largestMass * 0.14 &&
      compCount[cid] >= len * 0.018;
    if (isPrimary || isSolidSecondary) {
      keep[cid] = 1;
    }
  }

  for (let i = 0; i < len; i++) {
    const cid = compId[i];
    if (cid > 0 && !keep[cid]) {
      alpha[i] = 0;
    }
  }
}

/**
 * Pure pixel-level Alpha Matting + Spill Suppression + Temporal Consistency pipeline.
 * Exported directly so automated verification tests can validate pixel quality deterministically.
 */
export function refineAlphaMattePipeline(
  pixels: Uint8ClampedArray,
  w: number,
  h: number,
  foregroundConf: Float32Array,
  options: MatteOptions = {},
  extras?: {
    hairWeight?: Float32Array | null;
    temporalKey?: string;
    hasManualBrushes?: boolean;
  }
): Float32Array {
  const threshold = options.threshold ?? 0.45;
  const edgeRefinement = (options.edgeRefinement ?? 68) / 100;
  const feather = options.feather ?? 18;
  const smoothness = options.smoothness ?? 45;
  const spillRemoval = options.spillRemoval ?? 62;
  const edgeShift = options.edgeShift ?? 0;
  const brushStrokes = options.brushStrokes ?? [];
  const hairWeight = extras?.hairWeight ?? null;
  const len = w * h;

  // Guard: if MediaPipe finds no subject at all (<0.3% foreground) and user has no brushes, preserve image
  let fgCount = 0;
  for (let i = 0; i < len; i++) {
    if (foregroundConf[i] >= threshold - 0.16) fgCount++;
  }
  if (fgCount / len < 0.003 && brushStrokes.length === 0) {
    const fullOpaque = new Float32Array(len);
    fullOpaque.fill(1);
    return fullOpaque;
  }

  // Stage 1: Detail-preserving Soft Trimap (wider soft band on hair/beard regions)
  let alpha: Float32Array = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const isHair = hairWeight && hairWeight[i] > 0.12;
    const band = isHair ? 0.28 : 0.16;
    const c = foregroundConf[i];
    if (c <= threshold - band) {
      alpha[i] = 0;
    } else if (c >= threshold + band) {
      alpha[i] = 1;
    } else {
      alpha[i] = (c - (threshold - band)) / (band * 2);
    }
  }

  // Stage 2: Morphological Edge Shift (expand > 0 / choke < 0)
  if (Math.abs(edgeShift) >= 3) {
    const maxPx = Math.max(1, Math.round(Math.min(w, h) / 150));
    const shiftRadius = Math.max(1, Math.round((Math.abs(edgeShift) / 50) * maxPx));
    alpha = morphologicalShift(alpha, w, h, shiftRadius, edgeShift > 0);
  }

  // Remove isolated corner blotches & weak background islands before blur/edge matting
  pruneIsolatedAlphaIslands(alpha, w, h);

  // Stage 3: Joint Bilateral Edge-Aware Alpha Matting (snaps matte to real hair/beard/finger RGB edges)
  if (edgeRefinement > 0.02) {
    alpha = applyJointBilateralEdgeMatting(alpha, pixels, w, h, edgeRefinement, hairWeight);
  }

  // Stage 4: Separable Spatial Feather + Contour Smoothness
  const blurScale = Math.max(1, Math.min(w, h) / 360);
  const blurRadius = Math.round(((feather * 0.055 + smoothness * 0.025) * blurScale));
  if (blurRadius >= 1) {
    alpha = separableBoxBlur(alpha, w, h, blurRadius);
    alpha = separableBoxBlur(alpha, w, h, Math.max(1, Math.floor(blurRadius * 0.65)));
  }

  // Subtle silhouette curve tightening driven by smoothness so cores remain 100% solid
  if (smoothness > 5) {
    const tight = 0.08 + (smoothness / 100) * 0.14;
    for (let i = 0; i < len; i++) {
      const a = alpha[i];
      if (a <= 0.005 || a >= 0.995) continue;
      if (hairWeight && hairWeight[i] > 0.18) continue; // Keep hair wisps natural
      const mapped = clamp01((a - tight) / (1 - 2 * tight));
      // Smoothstep
      alpha[i] = mapped * mapped * (3 - 2 * mapped);
    }
  }

  // Second island cleanup pass after feathering so no detached translucent halo remains
  pruneIsolatedAlphaIslands(alpha, w, h);

  // Stage 5: Motion-Adaptive Temporal Consistency across video frames (edge-only, zero ghost trails)
  if (extras?.temporalKey) {
    const currLuma = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      const p = i * 4;
      currLuma[i] = (pixels[p] * 77 + pixels[p + 1] * 150 + pixels[p + 2] * 29) >> 8;
    }
    const prev = temporalStateMap.get(extras.temporalKey);
    const now = Date.now();
    if (prev && prev.width === w && prev.height === h && now - prev.ts < 1500) {
      const baseTempWeight = 0.25 + (smoothness / 100) * 0.35; // up to 0.60 blend in static areas
      for (let i = 0; i < len; i++) {
        const currA = alpha[i];
        const prevA = prev.alpha[i];
        // Never resurrect pruned background pixels or smear large frame-to-frame disocclusions
        if (currA <= 0.02 || Math.abs(prevA - currA) > 0.42) continue;
        const lumaDiff = Math.abs(currLuma[i] - prev.luma[i]);
        const motionFactor = lumaDiff <= 14 ? 1 : lumaDiff >= 42 ? 0 : (42 - lumaDiff) / 28;
        const tw = baseTempWeight * motionFactor;
        alpha[i] = prevA * tw + currA * (1 - tw);
      }
    }
    temporalStateMap.set(extras.temporalKey, {
      width: w,
      height: h,
      alpha: new Float32Array(alpha),
      luma: currLuma,
      ts: now,
    });
    if (temporalStateMap.size > 16) {
      const firstKey = temporalStateMap.keys().next().value;
      if (firstKey) temporalStateMap.delete(firstKey);
    }
  }

  // Stage 6: Manual Restore / Remove Brush Overrides
  if (brushStrokes.length > 0) {
    applyManualBrushStrokes(alpha, w, h, brushStrokes);
  }

  // Stage 7: Background Color Decontamination & Spill Suppression
  applySpillAndDecontamination(pixels, alpha, w, h, spillRemoval);

  // Write final alpha to RGBA buffer
  for (let i = 0; i < len; i++) {
    const p = i * 4;
    pixels[p + 3] = Math.round(pixels[p + 3] * clamp01(alpha[i]));
  }

  return alpha;
}

function extractForegroundConfidence(
  masks: { getAsFloat32Array: () => Float32Array }[],
  w: number,
  h: number
): { fgConf: Float32Array; hairWeight: Float32Array | null } {
  const len = w * h;
  if (isMulticlassModel && masks.length >= 5) {
    const bgMask = masks[0].getAsFloat32Array();
    const hairMask = masks[1].getAsFloat32Array();
    const bodyMask = masks[2].getAsFloat32Array();
    const faceMask = masks[3].getAsFloat32Array();
    const clothesMask = masks[4].getAsFloat32Array();
    const othersMask = masks.length >= 6 ? masks[5].getAsFloat32Array() : null;

    const fgConf = new Float32Array(len);
    const hairWeight = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const personCore = bodyMask[i] + faceMask[i] + clothesMask[i] + hairMask[i] * 1.08;
      // Suppress weak corner/room false positives from the 'others' channel while keeping strong props
      const othersSignal = othersMask ? othersMask[i] : Math.max(0, 1 - bgMask[i] - personCore);
      const dampedBgInverse = (1 - bgMask[i]) * (othersSignal > 0.6 ? 0.92 : 0.72);
      fgConf[i] = clamp01(Math.max(personCore, dampedBgInverse));
      hairWeight[i] = hairMask[i];
    }
    return { fgConf, hairWeight };
  }

  const raw = masks[0].getAsFloat32Array();
  const cornerSum =
    (raw[0] || 0) +
    (raw[w - 1] || 0) +
    (raw[(h - 1) * w] || 0) +
    (raw[h * w - 1] || 0);
  const invertMask = cornerSum / 4 > 0.6;
  const fgConf = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    fgConf[i] = invertMask ? 1 - raw[i] : raw[i];
  }
  return { fgConf, hairWeight: null };
}

/**
 * Runs real MediaPipe AI Segmentation + Alpha Matting + Spill Suppression on a CanvasImageSource.
 */
export async function segmentForegroundToCanvas(
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  width: number,
  height: number,
  options: MatteOptions | number = {},
  temporalKey?: string
): Promise<HTMLCanvasElement> {
  const opts: MatteOptions =
    typeof options === 'number' ? { threshold: options } : options;

  const segmenter = await getMediaPipeSegmenter();
  const workCanvas = document.createElement('canvas');
  workCanvas.width = width;
  workCanvas.height = height;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, width, height);

  const result = segmenter.segment(workCanvas);
  const masks = result.confidenceMasks;
  if (!masks || masks.length === 0) {
    result.close?.();
    return workCanvas;
  }

  const { fgConf, hairWeight } = extractForegroundConfidence(masks, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  refineAlphaMattePipeline(imgData.data, width, height, fgConf, opts, {
    hairWeight,
    temporalKey,
  });

  ctx.putImageData(imgData, 0, 0);
  result.close?.();
  return workCanvas;
}

/**
 * Non-blocking cache lookup used during real-time preview playback.
 */
export function getCachedOrQueueSegmentation(
  cacheKey: string,
  source: HTMLImageElement | HTMLVideoElement,
  width: number,
  height: number,
  options: MatteOptions,
  temporalKey?: string
): HTMLCanvasElement | null {
  const existing = segmentedFrameCache.get(cacheKey);
  if (existing) {
    return existing.canvas;
  }
  if (pendingKeys.has(cacheKey)) {
    const prefix = cacheKey.split('@')[0];
    for (const [k, v] of segmentedFrameCache.entries()) {
      if (k.startsWith(prefix)) return v.canvas;
    }
    return null;
  }

  pendingKeys.add(cacheKey);
  const snapshot = document.createElement('canvas');
  snapshot.width = width;
  snapshot.height = height;
  snapshot.getContext('2d')?.drawImage(source, 0, 0, width, height);

  segmentForegroundToCanvas(snapshot, width, height, options, temporalKey)
    .then((segCanvas) => {
      if (segmentedFrameCache.size > 48) {
        const oldestKey = segmentedFrameCache.keys().next().value;
        if (oldestKey) segmentedFrameCache.delete(oldestKey);
      }
      segmentedFrameCache.set(cacheKey, { canvas: segCanvas, ts: Date.now() });
    })
    .catch((err) => {
      console.warn('MediaPipe segmentation error:', err);
    })
    .finally(() => {
      pendingKeys.delete(cacheKey);
    });

  // While computing new key, show nearest cached frame for smooth playback without flicker
  const prefix = cacheKey.split('@')[0];
  for (const [k, v] of segmentedFrameCache.entries()) {
    if (k.startsWith(prefix)) return v.canvas;
  }
  return null;
}

/**
 * Computes and stores a compact 1-byte-per-pixel refined alpha mask for deterministic export.
 */
export async function precomputeExportAlphaMask(
  exportKey: string,
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  width: number,
  height: number,
  options: MatteOptions,
  temporalKey?: string
): Promise<void> {
  if (exportAlphaCache.has(exportKey)) return;
  const segmenter = await getMediaPipeSegmenter();
  const workCanvas = document.createElement('canvas');
  workCanvas.width = width;
  workCanvas.height = height;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, width, height);

  const result = segmenter.segment(workCanvas);
  const masks = result.confidenceMasks;
  if (!masks || masks.length === 0) {
    result.close?.();
    return;
  }

  const { fgConf, hairWeight } = extractForegroundConfidence(masks, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  // Run full matting pipeline without spill (spill runs at full export res on composite)
  const alphaFloat = refineAlphaMattePipeline(
    imgData.data,
    width,
    height,
    fgConf,
    { ...options, spillRemoval: 0 },
    { hairWeight, temporalKey }
  );
  result.close?.();

  const compact = new Uint8Array(alphaFloat.length);
  for (let i = 0; i < alphaFloat.length; i++) {
    compact[i] = Math.round(clamp01(alphaFloat[i]) * 255);
  }
  exportAlphaCache.set(exportKey, { alpha: compact, width, height });
}

export function getExportAlphaMask(exportKey: string) {
  return exportAlphaCache.get(exportKey) || null;
}

/**
 * Composites a full-resolution exported frame using a precomputed compact alpha mask + spill removal.
 */
export function renderWithExportAlphaMask(
  exportKey: string,
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  outW: number,
  outH: number,
  spillRemovalPct: number
): HTMLCanvasElement | null {
  const maskEntry = exportAlphaCache.get(exportKey);
  if (!maskEntry) return null;

  if (!exportReusableCanvas) {
    exportReusableCanvas = document.createElement('canvas');
    exportReusableCtx = exportReusableCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (exportReusableCanvas.width !== outW || exportReusableCanvas.height !== outH) {
    exportReusableCanvas.width = outW;
    exportReusableCanvas.height = outH;
  }
  const ctx = exportReusableCtx!;
  ctx.clearRect(0, 0, outW, outH);
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, outW, outH);

  const mw = maskEntry.width;
  const mh = maskEntry.height;
  const mData = maskEntry.alpha;

  if (!exportMaskCanvas) {
    exportMaskCanvas = document.createElement('canvas');
    exportMaskCtx = exportMaskCanvas.getContext('2d');
  }
  if (exportMaskCanvas.width !== mw || exportMaskCanvas.height !== mh || !exportMaskImgData) {
    exportMaskCanvas.width = mw;
    exportMaskCanvas.height = mh;
    exportMaskImgData = exportMaskCtx!.createImageData(mw, mh);
  }
  const mPixels = exportMaskImgData.data;
  for (let i = 0; i < mData.length; i++) {
    const p = i * 4;
    mPixels[p] = 255;
    mPixels[p + 1] = 255;
    mPixels[p + 2] = 255;
    mPixels[p + 3] = mData[i];
  }
  exportMaskCtx!.putImageData(exportMaskImgData, 0, 0);

  // Edge-only spill suppression & color decontamination for 1080p and below (skipped at 4K for 60fps speed)
  const strength = clamp01(spillRemovalPct / 100);
  if (strength > 0.01 && outW * outH <= 2_200_000) {
    const imgData = ctx.getImageData(0, 0, outW, outH);
    const data = imgData.data;
    const scaleX = (mw - 1) / Math.max(1, outW - 1);
    const scaleY = (mh - 1) / Math.max(1, outH - 1);
    const halfW = outW >> 1;
    const halfH = outH >> 1;

    const qSumR = [0, 0, 0, 0];
    const qSumG = [0, 0, 0, 0];
    const qSumB = [0, 0, 0, 0];
    const qCnt = [0, 0, 0, 0];
    for (let y = 0; y < outH; y += 4) {
      const my = Math.round(y * scaleY);
      const qy = y >= halfH ? 2 : 0;
      const mRow = my * mw;
      const row = y * outW;
      for (let x = 0; x < outW; x += 4) {
        const mx = Math.round(x * scaleX);
        if (mData[mRow + mx] < 20) {
          const q = qy + (x >= halfW ? 1 : 0);
          const p = (row + x) * 4;
          qSumR[q] += data[p];
          qSumG[q] += data[p + 1];
          qSumB[q] += data[p + 2];
          qCnt[q]++;
        }
      }
    }

    const gR = qSumR[0] + qSumR[1] + qSumR[2] + qSumR[3];
    const gG = qSumG[0] + qSumG[1] + qSumG[2] + qSumG[3];
    const gB = qSumB[0] + qSumB[1] + qSumB[2] + qSumB[3];
    const gC = qCnt[0] + qCnt[1] + qCnt[2] + qCnt[3];
    const fbR = gC > 0 ? gR / gC : 128;
    const fbG = gC > 0 ? gG / gC : 128;
    const fbB = gC > 0 ? gB / gC : 128;
    const bgR = qCnt.map((c, q) => (c > 0 ? qSumR[q] / c : fbR));
    const bgG = qCnt.map((c, q) => (c > 0 ? qSumG[q] / c : fbG));
    const bgB = qCnt.map((c, q) => (c > 0 ? qSumB[q] / c : fbB));

    for (let y = 0; y < outH; y++) {
      const my = Math.round(y * scaleY);
      const mRow = my * mw;
      const qy = y >= halfH ? 2 : 0;
      const row = y * outW;
      for (let x = 0; x < outW; x++) {
        const mx = Math.round(x * scaleX);
        const mByte = mData[mRow + mx];
        if (mByte <= 4 || mByte >= 246) continue;

        const a = mByte / 255;
        const p = (row + x) * 4;
        let r = data[p];
        let g = data[p + 1];
        let b = data[p + 2];

        if (a > 0.08) {
          const q = qy + (x >= halfW ? 1 : 0);
          const denom = Math.max(0.32, a);
          const deconW = strength * Math.min(1, (1 - a) * 2.2) * Math.min(1, (a - 0.08) / 0.14);
          r = r * (1 - deconW) + clamp255((r - (1 - a) * bgR[q]) / denom) * deconW;
          g = g * (1 - deconW) + clamp255((g - (1 - a) * bgG[q]) / denom) * deconW;
          b = b * (1 - deconW) + clamp255((b - (1 - a) * bgB[q]) / denom) * deconW;
        }

        const maxRB = Math.max(r, b);
        if (g > maxRB + 6) {
          const greenExcess = g - maxRB;
          const edgeFactor = a < 0.9 ? 1 : 0.4;
          g = Math.max(maxRB, g - greenExcess * strength * edgeFactor * 0.88);
          const avgRB = (r + b) * 0.5;
          r = r + (avgRB - r) * strength * 0.12 * edgeFactor;
          b = b + (avgRB - b) * strength * 0.12 * edgeFactor;
        }
        const maxRG = Math.max(r, g);
        if (b > maxRG + 10 && a < 0.9) {
          const blueExcess = b - maxRG;
          b = Math.max(maxRG, b - blueExcess * strength * 0.72);
        }

        data[p] = clamp255(r);
        data[p + 1] = clamp255(g);
        data[p + 2] = clamp255(b);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  // Hardware-accelerated GPU alpha mask compositing
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(exportMaskCanvas, 0, 0, outW, outH);
  ctx.restore();

  return exportReusableCanvas;
}

export function clearSegmentationCache() {
  segmentedFrameCache.clear();
  temporalStateMap.clear();
}

export function clearExportAlphaCache() {
  exportAlphaCache.clear();
  temporalStateMap.clear();
}
