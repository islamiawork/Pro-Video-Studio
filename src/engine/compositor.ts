import { Keyframe, TimelineClip } from '../types/editor';
import { STICKER_PRESETS, SUGGESTED_BACKGROUNDS } from '../data/presets';
import {
  getCachedOrQueueSegmentation,
  MatteOptions,
  renderWithExportAlphaMask,
} from '../services/segmentationService';

export function drawTransparencyCheckerboard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  tileSize = Math.max(14, Math.round(Math.min(width, height) / 36))
): void {
  ctx.fillStyle = '#E5E7EB';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#B8BDC7';
  for (let y = 0; y < height; y += tileSize) {
    const rowEven = Math.floor(y / tileSize) % 2 === 0;
    for (let x = rowEven ? tileSize : 0; x < width; x += tileSize * 2) {
      ctx.fillRect(x, y, tileSize, tileSize);
    }
  }
}

export function drawSuggestedGradient(
  ctx: CanvasRenderingContext2D,
  gradientId: string | undefined,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const def = SUGGESTED_BACKGROUNDS.find((b) => b.id === gradientId && b.kind === 'gradient') || SUGGESTED_BACKGROUNDS[0];
  const [c1, c2] = def.colors || ['#5B21B6', '#120A24'];
  if (def.radial) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const grad = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.05, cx, cy, Math.max(w, h) * 0.72);
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
  } else {
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
  }
  ctx.fillRect(x, y, w, h);
}

const imageCache = new Map<string, HTMLImageElement>();
const videoCache = new Map<string, HTMLVideoElement>();
let offscreenFxCanvas: HTMLCanvasElement | null = null;
let offscreenFxCtx: CanvasRenderingContext2D | null = null;

function getOffscreenFx(w: number, h: number) {
  if (!offscreenFxCanvas) {
    offscreenFxCanvas = document.createElement('canvas');
    offscreenFxCtx = offscreenFxCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (offscreenFxCanvas.width !== w || offscreenFxCanvas.height !== h) {
    offscreenFxCanvas.width = w;
    offscreenFxCanvas.height = h;
  }
  return { canvas: offscreenFxCanvas, ctx: offscreenFxCtx! };
}

export function getOrLoadImage(url: string): HTMLImageElement | null {
  let img = imageCache.get(url);
  if (!img) {
    img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    imageCache.set(url, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function getOrLoadVideo(url: string): HTMLVideoElement {
  let vid = videoCache.get(url);
  if (!vid) {
    vid = document.createElement('video');
    vid.crossOrigin = 'anonymous';
    vid.preload = 'auto';
    vid.muted = true;
    vid.playsInline = true;
    vid.src = url;
    videoCache.set(url, vid);
  }
  return vid;
}

export function interpolateKeyframeProperty(
  clip: TimelineClip,
  property: Keyframe['property'],
  localTime: number,
  baseValue: number
): number {
  const kfs = clip.keyframes
    .filter((k) => k.property === property)
    .sort((a, b) => a.time - b.time);

  if (kfs.length === 0) return baseValue;
  if (localTime <= kfs[0].time) return kfs[0].value;
  if (localTime >= kfs[kfs.length - 1].time) return kfs[kfs.length - 1].value;

  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (localTime >= a.time && localTime <= b.time) {
      const span = Math.max(0.0001, b.time - a.time);
      let t = (localTime - a.time) / span;
      if (b.easing === 'easeInOut') {
        t = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      }
      return a.value + (b.value - a.value) * t;
    }
  }
  return baseValue;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  if (Number.isNaN(num)) return [0, 177, 64];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function applyPixelProcessors(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  clip: TimelineClip,
  localTime: number
) {
  const needsChroma = clip.chromaKey.enabled;
  const needsGlitch = clip.effects.glitch > 0 || clip.effects.vhs > 0;
  const needsTemp = Math.abs(clip.effects.temperature) > 1;
  if (!needsChroma && !needsGlitch && !needsTemp) return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  if (needsChroma) {
    const [kr, kg, kb] = hexToRgb(clip.chromaKey.color);
    const sim = clip.chromaKey.similarity * 2.4;
    const smooth = Math.max(1, clip.chromaKey.smoothness * 1.6);

    for (let i = 0; i < data.length; i += 4) {
      const dr = data[i] - kr;
      const dg = data[i + 1] - kg;
      const db = data[i + 2] - kb;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist < sim) {
        data[i + 3] = 0;
      } else if (dist < sim + smooth) {
        const alphaScale = (dist - sim) / smooth;
        data[i + 3] = Math.round(data[i + 3] * alphaScale);
      }
    }
  }

  if (needsTemp) {
    const shift = clip.effects.temperature * 0.65;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = Math.max(0, Math.min(255, data[i] + shift));
      data[i + 2] = Math.max(0, Math.min(255, data[i + 2] - shift));
    }
  }

  if (needsGlitch) {
    const strength = Math.max(clip.effects.glitch, clip.effects.vhs * 0.6);
    const offsetPx = Math.round((strength / 100) * 14 * Math.sin(localTime * 28));
    if (offsetPx !== 0) {
      const copy = new Uint8ClampedArray(data);
      for (let y = 0; y < h; y++) {
        const isScanline = clip.effects.vhs > 0 && y % 4 === 0;
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          const srcX = Math.max(0, Math.min(w - 1, x + offsetPx));
          const rIdx = (y * w + srcX) * 4;
          data[idx] = copy[rIdx];
          if (isScanline) {
            data[idx] *= 0.82;
            data[idx + 1] *= 0.82;
            data[idx + 2] *= 0.82;
          }
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

function drawStickerOnCanvas(
  ctx: CanvasRenderingContext2D,
  stickerId: string,
  width: number,
  height: number,
  localTime: number
) {
  const def = STICKER_PRESETS.find((s) => s.id === stickerId) || STICKER_PRESETS[0];
  const s = Math.min(width, height) * 0.24;
  ctx.save();
  ctx.strokeStyle = def.color;
  ctx.fillStyle = def.color;
  ctx.lineWidth = Math.max(3, s * 0.035);

  if (def.shape === 'rec') {
    const pulse = Math.sin(localTime * 4) > -0.3 ? 1 : 0.25;
    ctx.globalAlpha *= pulse;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath();
    ctx.roundRect(-s * 0.75, -s * 0.28, s * 1.5, s * 0.56, 10);
    ctx.fill();
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.arc(-s * 0.42, 0, s * 0.11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(s * 0.24)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('REC', -s * 0.22, 1);
  } else if (def.shape === 'frame') {
    const bw = s * 1.6;
    const bh = s * 1.0;
    const corner = s * 0.25;
    ctx.beginPath();
    ctx.moveTo(-bw / 2, -bh / 2 + corner);
    ctx.lineTo(-bw / 2, -bh / 2);
    ctx.lineTo(-bw / 2 + corner, -bh / 2);
    ctx.moveTo(bw / 2 - corner, -bh / 2);
    ctx.lineTo(bw / 2, -bh / 2);
    ctx.lineTo(bw / 2, -bh / 2 + corner);
    ctx.moveTo(bw / 2, bh / 2 - corner);
    ctx.lineTo(bw / 2, bh / 2);
    ctx.lineTo(bw / 2 - corner, bh / 2);
    ctx.moveTo(-bw / 2 + corner, bh / 2);
    ctx.lineTo(-bw / 2, bh / 2);
    ctx.lineTo(-bw / 2, bh / 2 - corner);
    ctx.stroke();
  } else if (def.shape === 'arrow') {
    ctx.beginPath();
    ctx.moveTo(-s * 0.65, 0);
    ctx.lineTo(s * 0.45, 0);
    ctx.moveTo(s * 0.15, -s * 0.3);
    ctx.lineTo(s * 0.55, 0);
    ctx.lineTo(s * 0.15, s * 0.3);
    ctx.stroke();
  } else if (def.shape === 'star') {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? s * 0.55 : s * 0.24;
      const angle = (i * Math.PI) / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
      else ctx.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
    }
    ctx.closePath();
    ctx.fill();
  } else if (def.shape === 'play') {
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.16, -s * 0.24);
    ctx.lineTo(s * 0.26, 0);
    ctx.lineTo(-s * 0.16, s * 0.24);
    ctx.closePath();
    ctx.fill();
  } else if (def.shape === 'subscribe') {
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.roundRect(-s * 0.9, -s * 0.28, s * 1.8, s * 0.56, 8);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(s * 0.2)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FOLLOW', 0, 1);
  } else if (def.shape === 'lowerbar') {
    ctx.fillStyle = def.color;
    ctx.fillRect(-s * 1.2, -s * 0.05, s * 2.4, s * 0.1);
  } else {
    ctx.font = `600 ${Math.round(s * 0.22)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`TC 00:00:${String(Math.floor(localTime)).padStart(2, '0')}`, 0, 0);
  }
  ctx.restore();
}

function drawTextLayer(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  canvasWidth: number,
  canvasHeight: number
) {
  const ts = clip.textStyle;
  if (!ts) return;

  let displayText = ts.text;
  let animOffsetY = 0;
  let animScale = 1;
  let animAlpha = 1;

  if (ts.animation === 'fadeIn') {
    animAlpha = Math.min(1, localTime / 0.45);
  } else if (ts.animation === 'slideUp') {
    const p = Math.min(1, localTime / 0.45);
    const eased = 1 - Math.pow(1 - p, 3);
    animOffsetY = (1 - eased) * 40;
    animAlpha = p;
  } else if (ts.animation === 'pop') {
    const p = Math.min(1, localTime / 0.35);
    animScale = p < 0.7 ? 0.6 + (p / 0.7) * 0.5 : 1.1 - ((p - 0.7) / 0.3) * 0.1;
    animAlpha = Math.min(1, p * 2);
  } else if (ts.animation === 'typewriter') {
    const progress = Math.min(1, localTime / Math.max(0.4, clip.duration * 0.65));
    const count = Math.max(1, Math.floor(displayText.length * progress));
    displayText = displayText.slice(0, count);
  }

  ctx.save();
  ctx.globalAlpha *= animAlpha;
  ctx.translate(0, animOffsetY);
  ctx.scale(animScale, animScale);

  const scaledFontSize = Math.round((ts.fontSize / 1080) * canvasHeight);
  ctx.font = `${ts.fontWeight} ${scaledFontSize}px "${ts.fontFamily}", "Cairo", sans-serif`;
  ctx.direction = ts.rtl ? 'rtl' : 'ltr';
  ctx.textAlign = ts.align;
  ctx.textBaseline = 'middle';

  const lines = displayText.split('\n');
  const lineHeight = scaledFontSize * 1.28;
  const totalHeight = lines.length * lineHeight;
  const maxWidth = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);

  const alignOffsetX =
    ts.align === 'left'
      ? -canvasWidth * 0.32
      : ts.align === 'right'
      ? canvasWidth * 0.32
      : 0;

  if (ts.backgroundOpacity > 0) {
    ctx.save();
    ctx.globalAlpha *= ts.backgroundOpacity;
    ctx.fillStyle = ts.backgroundColor;
    const padX = scaledFontSize * 0.55;
    const padY = scaledFontSize * 0.32;
    const boxX =
      ts.align === 'left'
        ? alignOffsetX - padX
        : ts.align === 'right'
        ? alignOffsetX - maxWidth - padX
        : -maxWidth / 2 - padX;
    ctx.beginPath();
    ctx.roundRect(boxX, -totalHeight / 2 - padY, maxWidth + padX * 2, totalHeight + padY * 2, 10);
    ctx.fill();
    ctx.restore();
  }

  lines.forEach((line, idx) => {
    const ly = -totalHeight / 2 + lineHeight * (idx + 0.5);
    if (ts.glowBlur > 0) {
      ctx.shadowColor = ts.glowColor;
      ctx.shadowBlur = ts.glowBlur;
    } else if (ts.shadowBlur > 0) {
      ctx.shadowColor = ts.shadowColor;
      ctx.shadowBlur = ts.shadowBlur;
      ctx.shadowOffsetY = 3;
    }

    if (ts.outlineWidth > 0) {
      ctx.strokeStyle = ts.outlineColor;
      ctx.lineWidth = ts.outlineWidth * 2;
      ctx.lineJoin = 'round';
      ctx.strokeText(line, alignOffsetX, ly);
    }

    ctx.fillStyle = ts.color;
    ctx.fillText(line, alignOffsetX, ly);
  });

  ctx.restore();
}

export interface RenderOptions {
  currentTime: number;
  isPlaying: boolean;
  width: number;
  height: number;
  clips: TimelineClip[];
  visibleTrackIds: Set<string>;
  trackOrder: Map<string, number>;
  assetUrls: Map<string, string>;
  showCheckerboard?: boolean;
  preserveAlpha?: boolean;
  exportSegFps?: number;
}

export function renderCompositeFrame(ctx: CanvasRenderingContext2D, opts: RenderOptions): void {
  const {
    currentTime,
    isPlaying,
    width,
    height,
    clips,
    visibleTrackIds,
    trackOrder,
    assetUrls,
    showCheckerboard,
    preserveAlpha,
    exportSegFps,
  } = opts;

  ctx.save();

  const activeClips = clips
    .filter(
      (c) =>
        c.type !== 'audio' &&
        visibleTrackIds.has(c.trackId) &&
        currentTime >= c.startTime &&
        currentTime <= c.startTime + c.duration
    )
    .sort((a, b) => {
      const oa = trackOrder.get(a.trackId) ?? 0;
      const ob = trackOrder.get(b.trackId) ?? 0;
      return ob - oa;
    });

  const needsTransparentStage = activeClips.some(
    (c) =>
      (c.type === 'video' || c.type === 'image') &&
      (c.chromaKey.aiBackgroundRemoval || c.chromaKey.enabled) &&
      (c.chromaKey.bgReplaceType || 'transparent') === 'transparent' &&
      (c.chromaKey.bgBlur ?? 0) === 0
  );

  if (preserveAlpha) {
    ctx.clearRect(0, 0, width, height);
  } else if (showCheckerboard && needsTransparentStage) {
    drawTransparencyCheckerboard(ctx, width, height);
  } else {
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, width, height);
  }

  const activeVideoUrls = new Set<string>();

  for (const clip of activeClips) {
    const localTime = Math.max(0, currentTime - clip.startTime);
    const xOffset = (interpolateKeyframeProperty(clip, 'x', localTime, clip.x) / 100) * width;
    const yOffset = (interpolateKeyframeProperty(clip, 'y', localTime, clip.y) / 100) * height;
    const scale = interpolateKeyframeProperty(clip, 'scale', localTime, clip.scale);
    const rotation = interpolateKeyframeProperty(clip, 'rotation', localTime, clip.rotation);
    let opacity = interpolateKeyframeProperty(clip, 'opacity', localTime, clip.opacity);

    // Clip / Overlay Fade-In and Fade-Out
    const fadeInSec = clip.fadeInSec ?? 0;
    const fadeOutSec = clip.fadeOutSec ?? 0;
    if (fadeInSec > 0.02 && localTime < fadeInSec) {
      opacity *= Math.max(0, localTime / fadeInSec);
    }
    const timeRemaining = clip.duration - localTime;
    if (fadeOutSec > 0.02 && timeRemaining < fadeOutSec) {
      opacity *= Math.max(0, timeRemaining / fadeOutSec);
    }

    // Overlay Entrance Animation
    let ovX = 0;
    let ovY = 0;
    let ovScale = 1;
    if (clip.overlayAnimation && clip.overlayAnimation !== 'none') {
      const animDur = Math.min(0.65, clip.duration * 0.4);
      if (localTime < animDur) {
        const p = localTime / Math.max(0.05, animDur);
        const eased = 1 - Math.pow(1 - p, 3);
        if (clip.overlayAnimation === 'zoomIn') ovScale = 0.65 + 0.35 * eased;
        else if (clip.overlayAnimation === 'zoomOut') ovScale = 1.35 - 0.35 * eased;
        else if (clip.overlayAnimation === 'slideLeft') ovX = (1 - eased) * width * 0.35;
        else if (clip.overlayAnimation === 'slideRight') ovX = -(1 - eased) * width * 0.35;
        else if (clip.overlayAnimation === 'slideUp') ovY = (1 - eased) * height * 0.35;
        else if (clip.overlayAnimation === 'slideDown') ovY = -(1 - eased) * height * 0.35;
      }
    }

    // Transition In handling (Fade, Cross Dissolve, Slide, Push, Zoom In/Out, Wipe, Blur, Flash)
    let transX = 0;
    let transScale = 1;
    let transBlur = 0;
    let flashOverlay = 0;
    let wipeProgress = 1;

    if (clip.transitionIn.type !== 'none' && clip.transitionIn.duration > 0) {
      const td = Math.min(clip.transitionIn.duration, clip.duration);
      if (localTime < td) {
        const p = localTime / td;
        const eased = 1 - Math.pow(1 - p, 3);
        switch (clip.transitionIn.type) {
          case 'fade':
          case 'crossfade':
            opacity *= eased;
            break;
          case 'slideLeft':
          case 'pushLeft':
            transX = (1 - eased) * width;
            break;
          case 'slideRight':
          case 'pushRight':
            transX = -(1 - eased) * width;
            break;
          case 'zoomIn':
            transScale = 1.45 - 0.45 * eased;
            opacity *= eased;
            break;
          case 'zoomOut':
            transScale = 0.65 + 0.35 * eased;
            opacity *= eased;
            break;
          case 'wipe':
            wipeProgress = eased;
            break;
          case 'blur':
            transBlur = (1 - eased) * 24;
            opacity *= Math.min(1, eased * 1.4);
            break;
          case 'flash':
            flashOverlay = 1 - p;
            break;
        }
      }
    }

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, opacity));

    if (wipeProgress < 1) {
      ctx.beginPath();
      ctx.rect(0, 0, width * wipeProgress, height);
      ctx.clip();
    }

    const stabScale = clip.stabilization > 0 ? 1 + (clip.stabilization / 100) * 0.08 : 1;

    ctx.translate(width / 2 + xOffset + transX + ovX, height / 2 + yOffset + ovY);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(
      scale * transScale * ovScale * stabScale * (clip.flipH ? -1 : 1),
      scale * transScale * ovScale * stabScale * (clip.flipV ? -1 : 1)
    );

    const fx = clip.effects;
    const filters: string[] = [];
    if (fx.brightness !== 0) filters.push(`brightness(${100 + fx.brightness}%)`);
    if (fx.contrast !== 0) filters.push(`contrast(${100 + fx.contrast}%)`);
    if (fx.saturation !== 0) filters.push(`saturate(${100 + fx.saturation}%)`);
    if (fx.vintage > 0) filters.push(`sepia(${fx.vintage * 0.8}%)`);
    const totalBlur = fx.blur + fx.gaussianBlur * 0.8 + fx.motionBlur * 0.15 + transBlur;
    if (totalBlur > 0) filters.push(`blur(${totalBlur.toFixed(1)}px)`);
    if (fx.glow > 0) {
      filters.push(`drop-shadow(0 0 ${Math.round(fx.glow * 0.4)}px rgba(255,255,255,0.45))`);
    }
    ctx.filter = filters.length > 0 ? filters.join(' ') : 'none';

    if (clip.type === 'text' || clip.type === 'caption') {
      drawTextLayer(ctx, clip, localTime, width, height);
    } else if (clip.type === 'sticker' && clip.stickerId) {
      drawStickerOnCanvas(ctx, clip.stickerId, width, height, localTime);
    } else if (clip.mediaId) {
      const url = assetUrls.get(clip.mediaId);
      if (url) {
        let sourceEl: HTMLImageElement | HTMLVideoElement | null = null;
        let srcW = 0;
        let srcH = 0;

        if (clip.type === 'image') {
          const img = getOrLoadImage(url);
          if (img) {
            sourceEl = img;
            srcW = img.naturalWidth;
            srcH = img.naturalHeight;
          }
        } else if (clip.type === 'video') {
          activeVideoUrls.add(url);
          const vid = getOrLoadVideo(url);
          const mediaDuration = vid.duration || clip.sourceDuration || 10;
          let targetSourceTime: number;
          if (clip.freezeFrame) {
            targetSourceTime = clip.freezeSourceTime ?? clip.trimStart;
          } else if (clip.reversed) {
            targetSourceTime = Math.max(
              0,
              Math.min(mediaDuration - 0.05, clip.trimStart + (clip.duration - localTime) * clip.speed)
            );
          } else {
            targetSourceTime = Math.max(
              0,
              Math.min(mediaDuration - 0.05, clip.trimStart + localTime * clip.speed)
            );
          }

          if (clip.freezeFrame || clip.reversed || !isPlaying) {
            if (!vid.paused) vid.pause();
            if (Math.abs(vid.currentTime - targetSourceTime) > 0.06 && vid.readyState >= 1) {
              vid.currentTime = targetSourceTime;
            }
          } else {
            vid.playbackRate = Math.max(0.25, Math.min(4, clip.speed));
            if (Math.abs(vid.currentTime - targetSourceTime) > 0.3 && vid.readyState >= 1) {
              vid.currentTime = targetSourceTime;
            }
            if (vid.paused && vid.readyState >= 2) {
              vid.play().catch(() => {});
            }
          }

          if (vid.readyState >= 2 && vid.videoWidth > 0) {
            sourceEl = vid;
            srcW = vid.videoWidth;
            srcH = vid.videoHeight;
          }
        }

        if (sourceEl && srcW > 0 && srcH > 0) {
          const aspectSrc = srcW / srcH;
          const aspectDst = width / height;
          let drawW = width;
          let drawH = height;
          if (aspectSrc > aspectDst) {
            drawH = width / aspectSrc;
          } else {
            drawW = height * aspectSrc;
          }

          const cTop = (clip.crop.top / 100) * srcH;
          const cBottom = (clip.crop.bottom / 100) * srcH;
          const cLeft = (clip.crop.left / 100) * srcW;
          const cRight = (clip.crop.right / 100) * srcW;
          const sx = cLeft;
          const sy = cTop;
          const sw = Math.max(10, srcW - cLeft - cRight);
          const sh = Math.max(10, srcH - cTop - cBottom);

          const dw = drawW * (1 - (clip.crop.left + clip.crop.right) / 100);
          const dh = drawH * (1 - (clip.crop.top + clip.crop.bottom) / 100);

          // Drop Shadow for Overlay / PiP frames
          if ((clip.shadowBlur ?? 0) > 0) {
            ctx.save();
            ctx.shadowColor = clip.shadowColor || 'rgba(0,0,0,0.8)';
            ctx.shadowBlur = clip.shadowBlur!;
            ctx.shadowOffsetY = 6;
            ctx.fillStyle = 'rgba(0,0,0,0.9)';
            ctx.beginPath();
            ctx.roundRect(-dw / 2, -dh / 2, dw, dh, clip.borderRadius ?? 0);
            ctx.fill();
            ctx.restore();
          }

          // Optional Border Radius clipping for Overlay / PiP
          if ((clip.borderRadius ?? 0) > 0 && clip.mask.type === 'none') {
            ctx.beginPath();
            ctx.roundRect(-dw / 2, -dh / 2, dw, dh, clip.borderRadius!);
            ctx.clip();
          }

          // Masking clip path
          if (clip.mask.type === 'circle') {
            const r = (Math.min(dw, dh) / 2) * (clip.mask.scale / 100);
            ctx.beginPath();
            ctx.arc((clip.mask.x / 100) * dw, (clip.mask.y / 100) * dh, r, 0, Math.PI * 2);
            ctx.clip();
          } else if (clip.mask.type === 'rectangle') {
            const mw = dw * (clip.mask.scale / 100);
            const mh = dh * (clip.mask.scale / 100);
            ctx.beginPath();
            ctx.roundRect(
              (clip.mask.x / 100) * dw - mw / 2,
              (clip.mask.y / 100) * dh - mh / 2,
              mw,
              mh,
              Math.max(0, clip.mask.feather * 0.4)
            );
            ctx.clip();
          }

          // Background Replacement & Background Blur behind segmented foreground if configured
          const bgBlurPct = clip.chromaKey.bgBlur ?? 0;
          const bgBlurPx = Math.round((bgBlurPct / 100) * 28);
          const bgType = clip.chromaKey.bgReplaceType || 'transparent';

          if (clip.chromaKey.aiBackgroundRemoval || clip.chromaKey.enabled) {
            const hasVisibleBg = bgType !== 'transparent' || bgBlurPx > 0;
            if (hasVisibleBg) {
              ctx.save();
              ctx.beginPath();
              ctx.rect(-dw / 2, -dh / 2, dw, dh);
              ctx.clip();
              if (bgBlurPx > 0) {
                ctx.filter = `blur(${bgBlurPx}px)`;
              }
              const pad = bgBlurPx > 0 ? bgBlurPx * 1.6 : 0;

              if (bgType === 'color' && clip.chromaKey.bgReplaceColor) {
                ctx.fillStyle = clip.chromaKey.bgReplaceColor;
                ctx.fillRect(-dw / 2 - pad, -dh / 2 - pad, dw + pad * 2, dh + pad * 2);
              } else if (bgType === 'gradient') {
                drawSuggestedGradient(
                  ctx,
                  clip.chromaKey.bgReplaceGradientId,
                  -dw / 2 - pad,
                  -dh / 2 - pad,
                  dw + pad * 2,
                  dh + pad * 2
                );
              } else if (bgType === 'image' && clip.chromaKey.bgReplaceImageId) {
                const bgUrl = assetUrls.get(clip.chromaKey.bgReplaceImageId);
                if (bgUrl) {
                  const bgImg = getOrLoadImage(bgUrl);
                  if (bgImg) {
                    ctx.drawImage(bgImg, -dw / 2 - pad, -dh / 2 - pad, dw + pad * 2, dh + pad * 2);
                  }
                }
              } else if (bgType === 'video' && clip.chromaKey.bgReplaceVideoId) {
                const bgVidUrl = assetUrls.get(clip.chromaKey.bgReplaceVideoId);
                if (bgVidUrl) {
                  activeVideoUrls.add(bgVidUrl);
                  const bgVid = getOrLoadVideo(bgVidUrl);
                  const bgDur = bgVid.duration || 10;
                  const bgTarget = localTime % Math.max(0.2, bgDur);
                  if (!isPlaying) {
                    if (!bgVid.paused) bgVid.pause();
                    if (Math.abs(bgVid.currentTime - bgTarget) > 0.08 && bgVid.readyState >= 1) {
                      bgVid.currentTime = bgTarget;
                    }
                  } else {
                    if (Math.abs(bgVid.currentTime - bgTarget) > 0.35 && bgVid.readyState >= 1) {
                      bgVid.currentTime = bgTarget;
                    }
                    if (bgVid.paused && bgVid.readyState >= 2) {
                      bgVid.play().catch(() => {});
                    }
                  }
                  if (bgVid.readyState >= 2 && bgVid.videoWidth > 0) {
                    ctx.drawImage(bgVid, -dw / 2 - pad, -dh / 2 - pad, dw + pad * 2, dh + pad * 2);
                  }
                }
              } else if (bgType === 'transparent' && bgBlurPx > 0) {
                // Studio Bokeh: blur original unsegmented background behind sharp segmented subject
                ctx.drawImage(
                  sourceEl,
                  sx,
                  sy,
                  sw,
                  sh,
                  -dw / 2 - pad,
                  -dh / 2 - pad,
                  dw + pad * 2,
                  dh + pad * 2
                );
              }
              ctx.restore();
            }
          }

          // Determine image source (raw or MediaPipe AI segmented foreground with Alpha Matting)
          let drawSource: CanvasImageSource = sourceEl;
          let drawSx = sx;
          let drawSy = sy;
          let drawSw = sw;
          let drawSh = sh;

          if (clip.chromaKey.aiBackgroundRemoval) {
            const spillVal = clip.chromaKey.spillRemoval ?? 62;
            if (exportSegFps && exportSegFps > 0) {
              const exportKey =
                clip.type === 'image'
                  ? `${clip.id}@0`
                  : `${clip.id}@${Math.round(localTime * exportSegFps)}`;
              const exportedSeg = renderWithExportAlphaMask(
                exportKey,
                sourceEl,
                sx,
                sy,
                sw,
                sh,
                Math.max(32, Math.round(dw)),
                Math.max(32, Math.round(dh)),
                spillVal
              );
              if (exportedSeg) {
                drawSource = exportedSeg;
                drawSx = 0;
                drawSy = 0;
                drawSw = exportedSeg.width;
                drawSh = exportedSeg.height;
              }
            } else {
              const segW = Math.min(768, Math.max(96, Math.round(dw)));
              const segH = Math.max(64, Math.round((segW / dw) * dh));
              const quantizedTime = clip.type === 'video' ? Math.floor(localTime * 15) : 0;
              const matteOpts: MatteOptions = {
                threshold: clip.chromaKey.segmentationThreshold ?? 0.45,
                edgeRefinement: clip.chromaKey.edgeRefinement ?? 68,
                feather: clip.chromaKey.feather ?? 18,
                smoothness: clip.chromaKey.bgSmoothness ?? 45,
                spillRemoval: spillVal,
                edgeShift: clip.chromaKey.edgeShift ?? 0,
                brushStrokes: clip.chromaKey.brushStrokes ?? [],
              };
              const strokeSig = (matteOpts.brushStrokes || [])
                .map((s) => `${s.mode[0]}${s.points.length}`)
                .join(',');
              const cacheKey = `${clip.id}_${clip.mediaId}_${matteOpts.threshold?.toFixed(2)}_${matteOpts.edgeRefinement}_${matteOpts.feather}_${matteOpts.smoothness}_${matteOpts.spillRemoval}_${matteOpts.edgeShift}_${strokeSig}@${quantizedTime}`;
              const segCanvas = getCachedOrQueueSegmentation(
                cacheKey,
                sourceEl,
                segW,
                segH,
                matteOpts,
                clip.type === 'video' ? clip.id : undefined
              );
              if (segCanvas) {
                drawSource = segCanvas;
                drawSx = 0;
                drawSy = 0;
                drawSw = segCanvas.width;
                drawSh = segCanvas.height;
              }
            }
          }

          const needsPixelFx =
            clip.chromaKey.enabled ||
            fx.glitch > 0 ||
            fx.vhs > 0 ||
            Math.abs(fx.temperature) > 1;

          if (needsPixelFx) {
            const fxW = Math.max(64, Math.round(dw * 0.5));
            const fxH = Math.max(64, Math.round(dh * 0.5));
            const off = getOffscreenFx(fxW, fxH);
            off.ctx.clearRect(0, 0, fxW, fxH);
            off.ctx.drawImage(drawSource, drawSx, drawSy, drawSw, drawSh, 0, 0, fxW, fxH);
            applyPixelProcessors(off.ctx, fxW, fxH, clip, localTime);
            ctx.drawImage(off.canvas, -dw / 2, -dh / 2, dw, dh);
          } else {
            ctx.drawImage(drawSource, drawSx, drawSy, drawSw, drawSh, -dw / 2, -dh / 2, dw, dh);
          }

          // Vignette mask overlay
          if (clip.mask.type === 'vignette') {
            const grad = ctx.createRadialGradient(
              0,
              0,
              Math.min(dw, dh) * 0.25,
              0,
              0,
              Math.max(dw, dh) * 0.65
            );
            grad.addColorStop(0, 'rgba(0,0,0,0)');
            grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.95, clip.mask.feather / 100 + 0.35)})`);
            ctx.fillStyle = grad;
            ctx.fillRect(-dw / 2, -dh / 2, dw, dh);
          }

          // Optional Border Stroke around Overlay / PiP
          if ((clip.borderWidth ?? 0) > 0) {
            ctx.filter = 'none';
            ctx.strokeStyle = clip.borderColor || '#FFFFFF';
            ctx.lineWidth = clip.borderWidth!;
            ctx.beginPath();
            ctx.roundRect(-dw / 2, -dh / 2, dw, dh, clip.borderRadius ?? 0);
            ctx.stroke();
          }
        }
      }
    }

    if (fx.filmGrain > 0) {
      ctx.filter = 'none';
      ctx.fillStyle = `rgba(255,255,255,${(fx.filmGrain / 100) * 0.08})`;
      for (let g = 0; g < 180; g++) {
        const gx = (Math.sin(g * 12.9898 + localTime * 60) * 43758.5453) % 1;
        const gy = (Math.cos(g * 78.233 + localTime * 45) * 23421.631) % 1;
        ctx.fillRect((gx - 0.5) * width, (gy - 0.5) * height, 2, 2);
      }
    }

    if (flashOverlay > 0) {
      ctx.filter = 'none';
      ctx.fillStyle = `rgba(255,255,255,${flashOverlay})`;
      ctx.fillRect(-width, -height, width * 2, height * 2);
    }

    ctx.restore();

    if (fx.cinematic > 0) {
      const barH = height * 0.11 * (fx.cinematic / 100);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, barH);
      ctx.fillRect(0, height - barH, width, barH);
    }
  }

  videoCache.forEach((vid, url) => {
    if (!activeVideoUrls.has(url) && !vid.paused) {
      vid.pause();
    }
  });

  ctx.restore();
}

export function captureCanvasBase64(canvas: HTMLCanvasElement): string {
  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  return dataUrl.split(',')[1] || '';
}

export async function sampleVideoFrames(
  url: string,
  duration: number,
  sampleCount = 8
): Promise<{ timestamp: number; imageBase64: string }[]> {
  const vid = document.createElement('video');
  vid.crossOrigin = 'anonymous';
  vid.muted = true;
  vid.src = url;

  await new Promise<void>((resolve, reject) => {
    vid.onloadedmetadata = () => resolve();
    vid.onerror = () => reject(new Error('Failed to load video for scene analysis.'));
  });

  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = Math.round((480 / (vid.videoWidth || 16)) * (vid.videoHeight || 9));
  const ctx = canvas.getContext('2d')!;
  const safeDuration = Math.max(0.5, vid.duration || duration);
  const results: { timestamp: number; imageBase64: string }[] = [];

  for (let i = 0; i < sampleCount; i++) {
    const ts = (safeDuration * i) / Math.max(1, sampleCount - 1);
    vid.currentTime = Math.min(safeDuration - 0.05, ts);
    await new Promise<void>((res) => {
      vid.onseeked = () => res();
    });
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    results.push({
      timestamp: Number(ts.toFixed(2)),
      imageBase64: captureCanvasBase64(canvas),
    });
  }

  return results;
}
