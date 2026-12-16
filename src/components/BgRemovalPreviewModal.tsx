import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brush,
  Cpu,
  Eraser,
  Film,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BrushStroke, ChromaKeyConfig, Language, MediaAsset, TimelineClip } from '../types/editor';
import { SUGGESTED_BACKGROUNDS } from '../data/presets';
import {
  drawSuggestedGradient,
  drawTransparencyCheckerboard,
  getOrLoadImage,
  getOrLoadVideo,
} from '../engine/compositor';
import {
  getSegmenterStatus,
  MatteOptions,
  segmentForegroundToCanvas,
} from '../services/segmentationService';
import { t } from '../i18n/translations';

interface BgRemovalPreviewModalProps {
  lang: Language;
  clip: TimelineClip;
  assets: MediaAsset[];
  initialLocalTime?: number;
  initialBrushMode?: 'none' | 'restore' | 'remove';
  onClose: () => void;
  onApply: (patch: Partial<ChromaKeyConfig>) => void;
  onUploadBgImage: (file: File) => Promise<MediaAsset | null>;
  onUploadBgVideo?: (file: File) => Promise<MediaAsset | null>;
}

function computePreviewDims(srcW?: number, srcH?: number): { w: number; h: number } {
  const w0 = srcW && srcW > 0 ? srcW : 16;
  const h0 = srcH && srcH > 0 ? srcH : 9;
  const maxSide = 640;
  if (w0 >= h0) {
    const w = maxSide;
    const h = Math.max(180, Math.round((maxSide * h0) / w0 / 2) * 2);
    return { w, h };
  }
  const h = maxSide;
  const w = Math.max(180, Math.round((maxSide * w0) / h0 / 2) * 2);
  return { w, h };
}

const DEFAULT_MATTE_SETTINGS = {
  threshold: 0.45,
  edgeRefinement: 68,
  feather: 18,
  bgSmoothness: 45,
  spillRemoval: 62,
  edgeShift: 0,
  bgBlur: 0,
};

export const BgRemovalPreviewModal: React.FC<BgRemovalPreviewModalProps> = ({
  lang,
  clip,
  assets,
  initialLocalTime,
  initialBrushMode,
  onClose,
  onApply,
  onUploadBgImage,
  onUploadBgVideo,
}) => {
  const imageAssets = assets.filter((a) => a.type === 'image');
  const videoAssets = assets.filter((a) => a.type === 'video' && a.id !== clip.mediaId);
  const clipAsset = assets.find((a) => a.id === clip.mediaId);

  const [previewDims, setPreviewDims] = useState<{ w: number; h: number }>(() =>
    computePreviewDims(clipAsset?.width, clipAsset?.height)
  );
  const [previewTime, setPreviewTime] = useState<number>(() =>
    Math.max(0, Math.min(clip.duration, initialLocalTime ?? 0))
  );

  const [threshold, setThreshold] = useState(clip.chromaKey.segmentationThreshold ?? 0.45);
  const [edgeRefinement, setEdgeRefinement] = useState(clip.chromaKey.edgeRefinement ?? 68);
  const [feather, setFeather] = useState(clip.chromaKey.feather ?? 18);
  const [bgSmoothness, setBgSmoothness] = useState(clip.chromaKey.bgSmoothness ?? 45);
  const [spillRemoval, setSpillRemoval] = useState(clip.chromaKey.spillRemoval ?? 62);
  const [edgeShift, setEdgeShift] = useState(clip.chromaKey.edgeShift ?? 0);
  const [bgBlur, setBgBlur] = useState(clip.chromaKey.bgBlur ?? 0);
  const [brushStrokes, setBrushStrokes] = useState<BrushStroke[]>(
    clip.chromaKey.brushStrokes ?? []
  );

  const [bgType, setBgType] = useState<NonNullable<ChromaKeyConfig['bgReplaceType']>>(
    clip.chromaKey.bgReplaceType || 'transparent'
  );
  const [bgColor, setBgColor] = useState(clip.chromaKey.bgReplaceColor || '#1E1038');
  const [bgGradientId, setBgGradientId] = useState(
    clip.chromaKey.bgReplaceGradientId || 'royal_violet'
  );
  const [bgImageId, setBgImageId] = useState(
    clip.chromaKey.bgReplaceImageId || imageAssets[0]?.id || ''
  );
  const [bgVideoId, setBgVideoId] = useState(
    clip.chromaKey.bgReplaceVideoId || videoAssets[0]?.id || ''
  );

  const [panelTab, setPanelTab] = useState<'transparent' | 'suggested' | 'color' | 'image' | 'video'>(
    () => {
      const tMode = clip.chromaKey.bgReplaceType || 'transparent';
      if (tMode === 'gradient') return 'suggested';
      if (
        tMode === 'image' &&
        SUGGESTED_BACKGROUNDS.some(
          (b) => b.sampleAssetId && b.sampleAssetId === clip.chromaKey.bgReplaceImageId
        )
      ) {
        return 'suggested';
      }
      if (tMode === 'color' || tMode === 'image' || tMode === 'video') return tMode;
      return 'transparent';
    }
  );

  // Brush tool state
  const [brushMode, setBrushMode] = useState<'none' | 'restore' | 'remove'>(
    initialBrushMode || 'none'
  );
  const [brushRadius, setBrushRadius] = useState(0.035);
  const activeStrokeRef = useRef<BrushStroke | null>(null);
  const isDrawingRef = useRef(false);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [segStatus, setSegStatus] = useState(getSegmenterStatus());
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const renderNonceRef = useRef(0);

  const renderPreview = useCallback(
    async (override?: Partial<{
      threshold: number;
      edgeRefinement: number;
      feather: number;
      bgSmoothness: number;
      spillRemoval: number;
      edgeShift: number;
      bgBlur: number;
      brushStrokes: BrushStroke[];
      bgType: NonNullable<ChromaKeyConfig['bgReplaceType']>;
      bgColor: string;
      bgGradientId: string;
      bgImageId: string;
      bgVideoId: string;
      previewTime: number;
    }>) => {
      if (!clip.mediaId) return;
      const asset = assets.find((a) => a.id === clip.mediaId);
      if (!asset) return;

      const nonce = ++renderNonceRef.current;
      const nextThreshold = override?.threshold ?? threshold;
      const nextEdgeRef = override?.edgeRefinement ?? edgeRefinement;
      const nextFeather = override?.feather ?? feather;
      const nextSmooth = override?.bgSmoothness ?? bgSmoothness;
      const nextSpill = override?.spillRemoval ?? spillRemoval;
      const nextShift = override?.edgeShift ?? edgeShift;
      const nextBlur = override?.bgBlur ?? bgBlur;
      const nextStrokes = override?.brushStrokes ?? brushStrokes;
      const nextType = override?.bgType ?? bgType;
      const nextColor = override?.bgColor ?? bgColor;
      const nextGradientId = override?.bgGradientId ?? bgGradientId;
      const nextImageId = override?.bgImageId ?? bgImageId;
      const nextVideoId = override?.bgVideoId ?? bgVideoId;
      const nextTime = override?.previewTime ?? previewTime;

      setBusy(true);
      setErrorMsg(null);
      try {
        let srcEl: HTMLImageElement | HTMLVideoElement | null = null;
        if (clip.type === 'image') {
          srcEl = getOrLoadImage(asset.url);
          if (!srcEl) {
            srcEl = await new Promise<HTMLImageElement>((resolve, reject) => {
              const img = new Image();
              img.crossOrigin = 'anonymous';
              img.onload = () => resolve(img);
              img.onerror = () => reject(new Error('Failed to load clip image.'));
              img.src = asset.url;
            });
          }
        } else if (clip.type === 'video') {
          const vid = getOrLoadVideo(asset.url);
          if (vid.readyState < 2) {
            await new Promise<void>((resolve) => {
              vid.onloadeddata = () => resolve();
            });
          }
          const rawDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : clip.sourceDuration;
          const seekTarget = Math.min(
            Math.max(0, rawDur - 0.04),
            Math.max(0, clip.trimStart + nextTime * Math.max(0.1, clip.speed || 1))
          );
          if (Math.abs(vid.currentTime - seekTarget) > 0.03) {
            await new Promise<void>((resolve) => {
              let settled = false;
              const done = () => {
                if (settled) return;
                settled = true;
                vid.removeEventListener('seeked', done);
                resolve();
              };
              vid.addEventListener('seeked', done, { once: true });
              vid.currentTime = seekTarget;
              window.setTimeout(done, 450);
            });
          }
          srcEl = vid;
        }

        if (!srcEl) throw new Error('Source frame not ready yet.');
        if (nonce !== renderNonceRef.current) return;

        const naturalW =
          srcEl instanceof HTMLVideoElement ? srcEl.videoWidth : srcEl.naturalWidth;
        const naturalH =
          srcEl instanceof HTMLVideoElement ? srcEl.videoHeight : srcEl.naturalHeight;
        const dims = computePreviewDims(
          naturalW || asset.width,
          naturalH || asset.height
        );
        const pw = dims.w;
        const ph = dims.h;
        setPreviewDims((prev) => (prev.w === pw && prev.h === ph ? prev : dims));

        const matteOpts: MatteOptions = {
          threshold: nextThreshold,
          edgeRefinement: nextEdgeRef,
          feather: nextFeather,
          smoothness: nextSmooth,
          spillRemoval: nextSpill,
          edgeShift: nextShift,
          brushStrokes: nextStrokes,
        };

        const fgCanvas = await segmentForegroundToCanvas(srcEl, pw, ph, matteOpts);
        if (nonce !== renderNonceRef.current) return;
        setSegStatus(getSegmenterStatus());

        const out = canvasRef.current;
        if (!out) return;
        out.width = pw;
        out.height = ph;
        const ctx = out.getContext('2d');
        if (!ctx) return;

        ctx.clearRect(0, 0, pw, ph);
        const bgBlurPx = Math.round((nextBlur / 100) * 24);

        if (nextType === 'transparent' && bgBlurPx === 0) {
          drawTransparencyCheckerboard(ctx, pw, ph, 14);
        } else {
          ctx.save();
          if (bgBlurPx > 0) ctx.filter = `blur(${bgBlurPx}px)`;
          const pad = bgBlurPx > 0 ? bgBlurPx * 1.5 : 0;

          if (nextType === 'transparent' && bgBlurPx > 0) {
            ctx.drawImage(srcEl, -pad, -pad, pw + pad * 2, ph + pad * 2);
          } else if (nextType === 'color') {
            ctx.fillStyle = nextColor;
            ctx.fillRect(0, 0, pw, ph);
          } else if (nextType === 'gradient') {
            drawSuggestedGradient(ctx, nextGradientId, -pad, -pad, pw + pad * 2, ph + pad * 2);
          } else if (nextType === 'image' && nextImageId) {
            const bgAsset = assets.find((a) => a.id === nextImageId);
            if (bgAsset) {
              let bgImg = getOrLoadImage(bgAsset.url);
              if (!bgImg) {
                bgImg = await new Promise<HTMLImageElement>((resolve) => {
                  const img = new Image();
                  img.crossOrigin = 'anonymous';
                  img.onload = () => resolve(img);
                  img.src = bgAsset.url;
                });
              }
              ctx.drawImage(bgImg, -pad, -pad, pw + pad * 2, ph + pad * 2);
            }
          } else if (nextType === 'video' && nextVideoId) {
            const bgVidAsset = assets.find((a) => a.id === nextVideoId);
            if (bgVidAsset) {
              const bgVid = getOrLoadVideo(bgVidAsset.url);
              if (bgVid.readyState < 2) {
                await new Promise<void>((resolve) => {
                  bgVid.onloadeddata = () => resolve();
                });
              }
              ctx.drawImage(bgVid, -pad, -pad, pw + pad * 2, ph + pad * 2);
            }
          }
          ctx.restore();
        }

        ctx.drawImage(fgCanvas, 0, 0, pw, ph);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'MediaPipe AI segmentation model failed to load.'
        );
      } finally {
        if (nonce === renderNonceRef.current) setBusy(false);
      }
    },
    [
      clip.mediaId,
      clip.type,
      clip.trimStart,
      clip.speed,
      clip.sourceDuration,
      assets,
      threshold,
      edgeRefinement,
      feather,
      bgSmoothness,
      spillRemoval,
      edgeShift,
      bgBlur,
      brushStrokes,
      bgType,
      bgColor,
      bgGradientId,
      bgImageId,
      bgVideoId,
      previewTime,
    ]
  );

  useEffect(() => {
    renderPreview();
  }, []);

  const handleDeviceUpload = async (file: File) => {
    const uploaded = await onUploadBgImage(file);
    if (uploaded) {
      setPanelTab('image');
      setBgType('image');
      setBgImageId(uploaded.id);
      renderPreview({ bgType: 'image', bgImageId: uploaded.id });
    }
  };

  const handleVideoUpload = async (file: File) => {
    if (!onUploadBgVideo) return;
    const uploaded = await onUploadBgVideo(file);
    if (uploaded) {
      setPanelTab('video');
      setBgType('video');
      setBgVideoId(uploaded.id);
      renderPreview({ bgType: 'video', bgVideoId: uploaded.id });
    }
  };

  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (brushMode === 'none') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getNormPoint(e);
    activeStrokeRef.current = { mode: brushMode, radius: brushRadius, points: [pt] };

    const cw = e.currentTarget.width || previewDims.w;
    const ch = e.currentTarget.height || previewDims.h;
    const minSide = Math.min(cw, ch);

    // Immediate visual brush feedback circle on preview canvas
    const ctx = e.currentTarget.getContext('2d');
    if (ctx) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(
        pt.x * cw,
        pt.y * ch,
        Math.max(4, brushRadius * minSide),
        0,
        Math.PI * 2
      );
      ctx.fillStyle = brushMode === 'restore' ? 'rgba(16, 185, 129, 0.38)' : 'rgba(244, 63, 94, 0.38)';
      ctx.fill();
      ctx.restore();
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    const pt = getNormPoint(e);
    const pts = activeStrokeRef.current.points;
    const last = pts[pts.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) < 0.008) return;
    pts.push(pt);

    const cw = e.currentTarget.width || previewDims.w;
    const ch = e.currentTarget.height || previewDims.h;
    const minSide = Math.min(cw, ch);

    const ctx = e.currentTarget.getContext('2d');
    if (ctx) {
      ctx.save();
      ctx.strokeStyle =
        activeStrokeRef.current.mode === 'restore'
          ? 'rgba(16, 185, 129, 0.45)'
          : 'rgba(244, 63, 94, 0.45)';
      ctx.lineWidth = Math.max(6, brushRadius * minSide * 2);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(last.x * cw, last.y * ch);
      ctx.lineTo(pt.x * cw, pt.y * ch);
      ctx.stroke();
      ctx.restore();
    }
  };

  const handleCanvasPointerUp = () => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    isDrawingRef.current = false;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    const nextStrokes = [...brushStrokes, finished];
    setBrushStrokes(nextStrokes);
    renderPreview({ brushStrokes: nextStrokes });
  };

  const handleResetMatte = () => {
    setThreshold(DEFAULT_MATTE_SETTINGS.threshold);
    setEdgeRefinement(DEFAULT_MATTE_SETTINGS.edgeRefinement);
    setFeather(DEFAULT_MATTE_SETTINGS.feather);
    setBgSmoothness(DEFAULT_MATTE_SETTINGS.bgSmoothness);
    setSpillRemoval(DEFAULT_MATTE_SETTINGS.spillRemoval);
    setEdgeShift(DEFAULT_MATTE_SETTINGS.edgeShift);
    setBgBlur(DEFAULT_MATTE_SETTINGS.bgBlur);
    renderPreview(DEFAULT_MATTE_SETTINGS);
  };

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
      <div className="bg-[#13101E] border border-violet-500/20 rounded-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-400" />
              <span>{t(lang, 'previewApplyBg')}</span>
            </h3>
            {segStatus.ready && (
              <span className="text-[10px] px-2 py-0.5 rounded bg-violet-600/25 border border-violet-500/35 text-violet-200 flex items-center gap-1">
                <Cpu className="w-3 h-3" />
                <span>{segStatus.delegate || 'GPU'} · {segStatus.modelName?.split(' ')[0]}</span>
              </span>
            )}
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white p-1">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Interactive Preview Canvas + Video Scrubber + Brush Toolbar */}
          <div className="space-y-2">
            <div className="relative bg-[#0C0A14] rounded-lg overflow-hidden border border-white/10 flex items-center justify-center min-h-[200px]">
              <canvas
                ref={canvasRef}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                className={`max-h-[360px] max-w-full w-auto h-auto block touch-none ${
                  brushMode !== 'none' ? 'cursor-crosshair' : 'cursor-default'
                }`}
              />
              {busy && (
                <div className="absolute inset-0 bg-black/55 flex items-center justify-center gap-2 text-xs text-white pointer-events-none">
                  <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
                  <span>
                    {lang === 'ar'
                      ? 'جاري تحليل الحواف وتنقية الألوان...'
                      : 'Refining Alpha Matte & Spill Removal...'}
                  </span>
                </div>
              )}
            </div>

            {/* Video Frame Scrubber */}
            {clip.type === 'video' && (
              <div className="flex items-center gap-3 bg-[#1B162B] border border-white/[0.08] rounded-lg px-3 py-2">
                <span className="text-[11px] text-slate-300 shrink-0">
                  {t(lang, 'previewFrameTime')}
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0.1, clip.duration)}
                  step={0.05}
                  value={previewTime}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setPreviewTime(val);
                    renderPreview({ previewTime: val });
                  }}
                  className="studio-slider flex-1"
                />
                <span className="font-mono tabular-nums text-[11px] text-violet-300 shrink-0">
                  {previewTime.toFixed(2)}s / {clip.duration.toFixed(1)}s
                </span>
              </div>
            )}

            {/* Restore / Remove Brush Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#1B162B] border border-white/[0.08] rounded-lg px-3 py-2">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setBrushMode((m) => (m === 'restore' ? 'none' : 'restore'))}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors ${
                    brushMode === 'restore'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white/[0.07] text-slate-200 hover:bg-white/[0.14]'
                  }`}
                >
                  <Brush className="w-3 h-3" />
                  <span>{t(lang, 'restoreBrush')}</span>
                </button>
                <button
                  onClick={() => setBrushMode((m) => (m === 'remove' ? 'none' : 'remove'))}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors ${
                    brushMode === 'remove'
                      ? 'bg-rose-600 text-white'
                      : 'bg-white/[0.07] text-slate-200 hover:bg-white/[0.14]'
                  }`}
                >
                  <Eraser className="w-3 h-3" />
                  <span>{t(lang, 'removeBrush')}</span>
                </button>
                {brushStrokes.length > 0 && (
                  <>
                    <button
                      onClick={() => {
                        const next = brushStrokes.slice(0, -1);
                        setBrushStrokes(next);
                        renderPreview({ brushStrokes: next });
                      }}
                      className="px-2 py-1 rounded text-[11px] bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 flex items-center gap-1"
                      title={t(lang, 'undo')}
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => {
                        setBrushStrokes([]);
                        renderPreview({ brushStrokes: [] });
                      }}
                      className="px-2 py-1 rounded text-[11px] bg-white/[0.06] hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 flex items-center gap-1"
                      title={t(lang, 'clearBrushes')}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </>
                )}
              </div>

              <label className="flex items-center gap-2 text-[11px] text-slate-300">
                <span>{t(lang, 'brushSize')}</span>
                <input
                  type="range"
                  min={0.012}
                  max={0.09}
                  step={0.004}
                  value={brushRadius}
                  onChange={(e) => setBrushRadius(Number(e.target.value))}
                  className="studio-slider w-24"
                />
              </label>
            </div>
          </div>

          {errorMsg && (
            <div className="p-2.5 bg-rose-500/10 border border-rose-500/30 rounded text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* Pro Matting & Spill Sliders */}
          <div className="bg-[#1B162B] border border-white/[0.08] rounded-lg p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-violet-200">
                {t(lang, 'bgRemoval')}
              </span>
              <button
                onClick={handleResetMatte}
                className="px-2 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10px] text-slate-300 hover:text-white flex items-center gap-1 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{t(lang, 'resetMatte')}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>{t(lang, 'edgePrecision')}</span>
                <span className="font-mono tabular-nums text-violet-300">{threshold.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.15}
                max={0.85}
                step={0.05}
                value={threshold}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setThreshold(val);
                  renderPreview({ threshold: val });
                }}
                className="studio-slider w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>{t(lang, 'edgeRefinement')}</span>
                <span className="font-mono tabular-nums text-violet-300">{edgeRefinement}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={edgeRefinement}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setEdgeRefinement(val);
                  renderPreview({ edgeRefinement: val });
                }}
                className="studio-slider w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>{t(lang, 'feather')}</span>
                <span className="font-mono tabular-nums text-violet-300">{feather}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={feather}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setFeather(val);
                  renderPreview({ feather: val });
                }}
                className="studio-slider w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>{t(lang, 'smoothness')}</span>
                <span className="font-mono tabular-nums text-violet-300">{bgSmoothness}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={bgSmoothness}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setBgSmoothness(val);
                  renderPreview({ bgSmoothness: val });
                }}
                className="studio-slider w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>{t(lang, 'spillRemoval')}</span>
                <span className="font-mono tabular-nums text-violet-300">{spillRemoval}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={spillRemoval}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setSpillRemoval(val);
                  renderPreview({ spillRemoval: val });
                }}
                className="studio-slider w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>{t(lang, 'edgeShift')}</span>
                <span className="font-mono tabular-nums text-violet-300">{edgeShift > 0 ? `+${edgeShift}` : edgeShift}</span>
              </div>
              <input
                type="range"
                min={-50}
                max={50}
                step={2}
                value={edgeShift}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setEdgeShift(val);
                  renderPreview({ edgeShift: val });
                }}
                className="studio-slider w-full"
              />
            </label>

            <label className="block space-y-1 sm:col-span-2">
              <div className="flex justify-between text-slate-300">
                <span>{t(lang, 'bgBlur')}</span>
                <span className="font-mono tabular-nums text-violet-300">{bgBlur}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={bgBlur}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setBgBlur(val);
                  renderPreview({ bgBlur: val });
                }}
                className="studio-slider w-full"
              />
            </label>
            </div>
          </div>

          {/* Replacement Mode */}
          <div className="grid grid-cols-5 gap-1.5">
            {(
              [
                ['transparent', t(lang, 'transparentBg')],
                ['suggested', t(lang, 'suggestedBgs')],
                ['color', t(lang, 'solidColors')],
                ['image', lang === 'ar' ? 'صورة مخصصة' : 'Image'],
                ['video', t(lang, 'videoBg')],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                onClick={() => {
                  setPanelTab(mode);
                  const nextType = mode === 'suggested' ? 'gradient' : mode;
                  setBgType(nextType);
                  renderPreview({ bgType: nextType });
                }}
                className={`py-1.5 px-2 rounded text-[11px] font-medium transition-colors truncate ${
                  panelTab === mode
                    ? 'bg-violet-600 text-white'
                    : 'bg-white/[0.06] text-slate-300 hover:bg-white/10'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {panelTab === 'color' && (
            <div className="flex items-center justify-between bg-[#1B162B] p-2.5 rounded-lg border border-white/[0.07]">
              <div className="flex items-center gap-1.5">
                {['#4C1D95', '#09090B', '#F8FAFC', '#00B140', '#1E3A8A'].map((col) => (
                  <button
                    key={col}
                    onClick={() => {
                      setBgType('color');
                      setBgColor(col);
                      renderPreview({ bgType: 'color', bgColor: col });
                    }}
                    className={`w-6 h-6 rounded-md border ${
                      bgColor.toLowerCase() === col.toLowerCase()
                        ? 'border-white ring-2 ring-violet-400'
                        : 'border-white/20'
                    }`}
                    style={{ backgroundColor: col }}
                  />
                ))}
              </div>
              <input
                type="color"
                value={bgColor}
                onChange={(e) => {
                  setBgType('color');
                  setBgColor(e.target.value);
                  renderPreview({ bgType: 'color', bgColor: e.target.value });
                }}
                className="w-9 h-6 bg-transparent border-0 cursor-pointer"
              />
            </div>
          )}

          {panelTab === 'suggested' && (
            <div className="grid grid-cols-3 gap-2">
              {SUGGESTED_BACKGROUNDS.map((bg) => (
                <button
                  key={bg.id}
                  onClick={() => {
                    if (bg.kind === 'gradient') {
                      setBgType('gradient');
                      setBgGradientId(bg.id);
                      renderPreview({ bgType: 'gradient', bgGradientId: bg.id });
                    } else if (bg.sampleAssetId) {
                      setBgType('image');
                      setBgImageId(bg.sampleAssetId);
                      renderPreview({ bgType: 'image', bgImageId: bg.sampleAssetId });
                    }
                  }}
                  className={`rounded-lg overflow-hidden border text-start transition-all ${
                    (bg.kind === 'gradient' && bgType === 'gradient' && bgGradientId === bg.id) ||
                    (bg.kind === 'image' && bgType === 'image' && bgImageId === bg.sampleAssetId)
                      ? 'border-violet-400 ring-2 ring-violet-500/40'
                      : 'border-white/10 hover:border-white/30'
                  }`}
                >
                  <div
                    className="h-12 w-full bg-cover bg-center"
                    style={
                      bg.kind === 'gradient' && bg.colors
                        ? {
                            background: bg.radial
                              ? `radial-gradient(circle, ${bg.colors[0]}, ${bg.colors[1]})`
                              : `linear-gradient(135deg, ${bg.colors[0]}, ${bg.colors[1]})`,
                          }
                        : { backgroundImage: `url(${bg.previewUrl})` }
                    }
                  />
                  <div className="px-2 py-1 bg-[#1B162B] text-[10px] text-slate-200 truncate">
                    {lang === 'ar' ? bg.nameAr : bg.name}
                  </div>
                </button>
              ))}
            </div>
          )}

          {panelTab === 'image' && (
            <div className="space-y-2">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-2 px-3 border border-dashed border-violet-500/50 hover:border-violet-400 bg-violet-500/10 hover:bg-violet-500/15 text-violet-200 rounded-lg font-medium flex items-center justify-center gap-2 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{t(lang, 'uploadImageBg')}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleDeviceUpload(file);
                  e.target.value = '';
                }}
              />

              <div className="grid grid-cols-3 gap-2 max-h-36 overflow-y-auto">
                {imageAssets.map((img) => (
                  <button
                    key={img.id}
                    onClick={() => {
                      setBgType('image');
                      setBgImageId(img.id);
                      renderPreview({ bgType: 'image', bgImageId: img.id });
                    }}
                    className={`rounded-lg overflow-hidden border text-start ${
                      bgImageId === img.id
                        ? 'border-violet-400 ring-2 ring-violet-500/40'
                        : 'border-white/10 hover:border-white/30'
                    }`}
                  >
                    <img
                      src={img.url}
                      alt={img.name}
                      referrerPolicy="no-referrer"
                      className="h-12 w-full object-cover"
                    />
                    <div className="px-1.5 py-1 bg-[#1B162B] text-[10px] text-slate-200 truncate">
                      {img.name}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {panelTab === 'video' && (
            <div className="space-y-2">
              {onUploadBgVideo && (
                <>
                  <button
                    onClick={() => videoInputRef.current?.click()}
                    className="w-full py-2 px-3 border border-dashed border-violet-500/50 hover:border-violet-400 bg-violet-500/10 hover:bg-violet-500/15 text-violet-200 rounded-lg font-medium flex items-center justify-center gap-2 transition-colors"
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>{t(lang, 'uploadVideoBg')}</span>
                  </button>
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleVideoUpload(file);
                      e.target.value = '';
                    }}
                  />
                </>
              )}
              {videoAssets.length === 0 ? (
                <p className="text-center text-slate-400 py-3">
                  {lang === 'ar'
                    ? 'قم برفع فيديو من جهازك لاستخدامه كخلفية متحركة.'
                    : 'Upload a video from your device to use as a moving background.'}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto">
                  {videoAssets.map((vid) => (
                    <button
                      key={vid.id}
                      onClick={() => {
                        setBgType('video');
                        setBgVideoId(vid.id);
                        renderPreview({ bgType: 'video', bgVideoId: vid.id });
                      }}
                      className={`rounded-lg p-2 bg-[#1B162B] border text-start flex items-center gap-2 ${
                        bgVideoId === vid.id
                          ? 'border-violet-400 ring-2 ring-violet-500/40'
                          : 'border-white/10 hover:border-white/30'
                      }`}
                    >
                      <Film className="w-4 h-4 text-violet-400 shrink-0" />
                      <span className="text-[11px] text-slate-200 truncate">{vid.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-white/[0.08] flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.06] rounded-md"
          >
            {t(lang, 'cancelExport')}
          </button>
          <button
            onClick={() => {
              onApply({
                aiBackgroundRemoval: true,
                segmentationThreshold: threshold,
                edgeRefinement,
                feather,
                bgSmoothness,
                spillRemoval,
                edgeShift,
                bgBlur,
                brushStrokes,
                bgReplaceType: bgType,
                bgReplaceColor: bgColor,
                bgReplaceGradientId: bgGradientId,
                bgReplaceImageId: bgImageId,
                bgReplaceVideoId: bgVideoId,
              });
              onClose();
            }}
            className="px-4 py-1.5 bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold rounded-md transition-colors"
          >
            {t(lang, 'applyToClip')}
          </button>
        </div>
      </div>
    </div>
  );
};
