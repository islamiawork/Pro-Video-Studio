import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { renderCompositeFrame } from '../engine/compositor';
import { Language, TimelineClip, Track } from '../types/editor';
import { t } from '../i18n/translations';

interface PreviewMonitorProps {
  lang: Language;
  width: number;
  height: number;
  fps: number;
  currentTime: number;
  totalDuration: number;
  isPlaying: boolean;
  tracks: Track[];
  clips: TimelineClip[];
  selectedClipId: string | null;
  assetUrls: Map<string, string>;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onChangeResolution: (w: number, h: number) => void;
  onUpdateClipTransform: (clipId: string, patch: Partial<TimelineClip>) => void;
  onOpenBgRemoval: () => void;
  hasActiveBgRemoval?: boolean;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
}

export function formatTimecode(seconds: number, fps = 30): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const frames = Math.floor((safe % 1) * fps);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(
    2,
    '0'
  )}:${String(frames).padStart(2, '0')}`;
}

export const PreviewMonitor: React.FC<PreviewMonitorProps> = ({
  lang,
  width,
  height,
  fps,
  currentTime,
  totalDuration,
  isPlaying,
  tracks,
  clips,
  selectedClipId,
  assetUrls,
  onTogglePlay,
  onSeek,
  onChangeResolution,
  onUpdateClipTransform,
  onOpenBgRemoval,
  hasActiveBgRemoval,
  canvasRef,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const dragState = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Render preview frame whenever playhead, clips, or dimensions update
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const visibleTrackIds = new Set(tracks.filter((tr) => tr.visible).map((tr) => tr.id));
    const trackOrder = new Map(tracks.map((tr, i) => [tr.id, i]));

    renderCompositeFrame(ctx, {
      currentTime,
      isPlaying,
      width: canvas.width,
      height: canvas.height,
      clips,
      visibleTrackIds,
      trackOrder,
      assetUrls,
      showCheckerboard: true,
    });
  }, [currentTime, isPlaying, tracks, clips, assetUrls, width, height, canvasRef]);

  // Periodically redraw images/videos while paused if media finishes loading asynchronously
  useEffect(() => {
    if (isPlaying) return;
    const timer = window.setInterval(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const visibleTrackIds = new Set(tracks.filter((tr) => tr.visible).map((tr) => tr.id));
      const trackOrder = new Map(tracks.map((tr, i) => [tr.id, i]));
      renderCompositeFrame(ctx, {
        currentTime,
        isPlaying: false,
        width: canvas.width,
        height: canvas.height,
        clips,
        visibleTrackIds,
        trackOrder,
        assetUrls,
        showCheckerboard: true,
      });
    }, 350);
    return () => window.clearInterval(timer);
  }, [isPlaying, currentTime, tracks, clips, assetUrls, canvasRef]);

  const selectedClip = clips.find(
    (c) =>
      c.id === selectedClipId &&
      c.type !== 'audio' &&
      currentTime >= c.startTime &&
      currentTime <= c.startTime + c.duration
  );

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!selectedClip) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragState.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: selectedClip.x,
      origY: selectedClip.y,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragState.current || !selectedClip || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dxPct = ((e.clientX - dragState.current.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - dragState.current.startY) / rect.height) * 100;
    onUpdateClipTransform(selectedClip.id, {
      x: Math.round((dragState.current.origX + dxPct) * 10) / 10,
      y: Math.round((dragState.current.origY + dyPct) * 10) / 10,
    });
  };

  const handleCanvasPointerUp = () => {
    dragState.current = null;
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  // Internal preview resolution capped at 1280px max side for snappy 60fps canvas rendering while preserving exact aspect ratio
  const maxPreviewSide = 1280;
  const scaleFactor = Math.min(1, maxPreviewSide / Math.max(width, height));
  const canvasW = Math.round(width * scaleFactor);
  const canvasH = Math.round(height * scaleFactor);

  const aspectValue = `${width}/${height}`;

  return (
    <div
      ref={containerRef}
      className="flex-1 min-w-0 min-h-0 bg-[#0C0A14] flex flex-col justify-between overflow-hidden"
    >
      {/* Top Preview Info Strip */}
      <div className="h-9 px-3 border-b border-white/[0.06] flex items-center justify-between text-xs text-slate-400 shrink-0">
        <div className="flex items-center gap-2">
          <select
            aria-label="Aspect Ratio"
            value={`${width}x${height}`}
            onChange={(e) => {
              const [w, h] = e.target.value.split('x').map(Number);
              if (w && h) onChangeResolution(w, h);
            }}
            className="bg-[#13101E] border border-white/[0.08] text-slate-200 text-xs rounded px-2 py-1 outline-none focus:border-violet-500"
          >
            <option value="1920x1080">16:9 · 1080p</option>
            <option value="1080x1920">9:16 · Vertical</option>
            <option value="1080x1080">1:1 · Square</option>
            <option value="1280x720">16:9 · 720p</option>
            <option value="3840x2160">16:9 · 4K UHD</option>
          </select>
          <span className="font-mono tabular-nums text-[11px] text-slate-500 hidden sm:inline">
            {fps} FPS
          </span>
        </div>

        <div className="font-mono tabular-nums text-xs text-slate-200 tracking-tight" dir="ltr">
          <span className="text-violet-400 font-semibold">{formatTimecode(currentTime, fps)}</span>
          <span className="text-slate-600 mx-1.5">/</span>
          <span className="text-slate-400">{formatTimecode(totalDuration, fps)}</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={onOpenBgRemoval}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap border ${
              hasActiveBgRemoval
                ? 'bg-violet-600/30 hover:bg-violet-600/45 border-violet-400/60 text-white'
                : 'bg-violet-600/20 hover:bg-violet-600/35 border-violet-500/35 text-violet-200'
            }`}
          >
            <Eraser className="w-3 h-3 text-violet-300" />
            <span>{t(lang, 'bgRemoval')}</span>
            {hasActiveBgRemoval && (
              <span className="text-[9px] px-1 py-0.2 rounded bg-emerald-500/25 text-emerald-300 border border-emerald-400/40">
                {t(lang, 'activeBadge')}
              </span>
            )}
          </button>

          <button
            onClick={toggleFullscreen}
            title="Fullscreen Preview"
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-white/[0.06] transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Center Canvas Stage */}
      <div className="flex-1 min-h-0 p-3 flex items-center justify-center overflow-hidden relative">
        <div
          className="relative max-w-full max-h-full flex items-center justify-center shadow-2xl border border-white/[0.08] bg-black rounded-sm overflow-hidden"
          style={{ aspectRatio: aspectValue }}
        >
          <canvas
            ref={canvasRef}
            width={canvasW}
            height={canvasH}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            className={`w-full h-full object-contain block ${
              selectedClip ? 'cursor-move' : 'cursor-default'
            }`}
          />
          {selectedClip && (
            <div className="pointer-events-none absolute top-2 start-2 bg-black/75 border border-violet-500/60 text-[11px] text-slate-200 px-2 py-0.5 rounded font-mono">
              {selectedClip.name} · X:{selectedClip.x.toFixed(0)}% Y:{selectedClip.y.toFixed(0)}%
            </div>
          )}
        </div>
      </div>

      {/* Transport Controls Bar */}
      <div className="h-11 px-4 border-t border-white/[0.06] bg-[#0F0C18] flex items-center justify-center gap-2 shrink-0" dir="ltr">
        <button
          onClick={() => onSeek(0)}
          title="Jump to Start (Home)"
          className="p-1.5 text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-md transition-colors"
        >
          <SkipBack className="w-4 h-4" />
        </button>

        <button
          onClick={() => onSeek(Math.max(0, currentTime - 1 / fps))}
          title="Previous Frame (Left Arrow)"
          className="p-1.5 text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-md transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <button
          onClick={onTogglePlay}
          title={`${isPlaying ? t(lang, 'pause') : t(lang, 'play')} (Space)`}
          className="w-8 h-8 rounded-full bg-violet-600 hover:bg-violet-500 text-white flex items-center justify-center transition-colors shadow-sm shadow-violet-600/30"
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ms-0.5" />}
        </button>

        <button
          onClick={() => onSeek(Math.min(totalDuration, currentTime + 1 / fps))}
          title="Next Frame (Right Arrow)"
          className="p-1.5 text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-md transition-colors"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        <button
          onClick={() => onSeek(totalDuration)}
          title="Jump to End (End)"
          className="p-1.5 text-slate-300 hover:text-white hover:bg-white/[0.06] rounded-md transition-colors"
        >
          <SkipForward className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
