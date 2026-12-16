import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  AudioWaveform,
  Brush,
  Diamond,
  Download,
  Eraser,
  Eye,
  Film,
  FlipHorizontal,
  FlipVertical,
  Image as ImageIcon,
  Layers,
  Music,
  Palette,
  PictureInPicture2,
  Play,
  RotateCcw,
  Sliders,
  Snowflake,
  Sparkles,
  Square,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import {
  ClipEffects,
  InspectorTab,
  Keyframe,
  Language,
  MediaAsset,
  OverlayAnimationType,
  TimelineClip,
} from '../types/editor';
import { SUGGESTED_BACKGROUNDS, TRANSITION_PRESETS } from '../data/presets';
import { t } from '../i18n/translations';
import { BgRemovalPreviewModal } from './BgRemovalPreviewModal';
import {
  AudioPreviewPlayer,
  computeNormalizationGain,
  decodeMediaAudio,
  exportProcessedAudio,
} from '../services/audioEngine';

interface RightInspectorProps {
  lang: Language;
  selectedClip: TimelineClip | null;
  assets: MediaAsset[];
  currentTime: number;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  onMoveClipLayer: (clipId: string, direction: 'forward' | 'backward') => void;
  onFreezeFrame: () => void;
  onExtractAudio: () => void;
  onUploadBgImage: (file: File) => Promise<MediaAsset | null>;
  onUploadBgVideo: (file: File) => Promise<MediaAsset | null>;
  onAddKeyframe: (property: Keyframe['property'], value: number, easing: Keyframe['easing']) => void;
  onDeleteKeyframe: (keyframeId: string) => void;
  onSeek: (time: number) => void;
  onShowToast: (msg: string, isError?: boolean) => void;
}

export const RightInspector: React.FC<RightInspectorProps> = ({
  lang,
  selectedClip,
  assets,
  currentTime,
  onUpdateClip,
  onMoveClipLayer,
  onFreezeFrame,
  onExtractAudio,
  onUploadBgImage,
  onUploadBgVideo,
  onAddKeyframe,
  onDeleteKeyframe,
  onSeek,
  onShowToast,
}) => {
  const [tab, setTab] = useState<InspectorTab>('transform');
  const [kfEasing, setKfEasing] = useState<Keyframe['easing']>('easeInOut');
  const [segPreviewOpen, setSegPreviewOpen] = useState(false);
  const [segPreviewBrushMode, setSegPreviewBrushMode] = useState<'none' | 'restore'>('none');
  const bgUploadInputRef = useRef<HTMLInputElement>(null);
  const bgVideoUploadInputRef = useRef<HTMLInputElement>(null);

  // Audio Preview & Export State
  const audioPreviewRef = useRef(new AudioPreviewPlayer());
  const [isPreviewingAudio, setIsPreviewingAudio] = useState(false);
  const [exportingAudioFmt, setExportingAudioFmt] = useState<'wav' | 'mp3' | null>(null);

  useEffect(() => {
    return () => {
      audioPreviewRef.current.stop();
    };
  }, [selectedClip?.id]);

  if (!selectedClip) {
    return (
      <aside className="w-80 shrink-0 bg-[#13101E] border-s border-white/[0.08] p-5 flex flex-col items-center justify-center text-center select-none">
        <Sliders className="w-7 h-7 text-violet-400/50 mb-3" />
        <p className="text-xs text-slate-400 leading-relaxed max-w-[210px]">
          {t(lang, 'selectClipHint')}
        </p>
      </aside>
    );
  }

  const updateEffects = (patch: Partial<ClipEffects>) => {
    onUpdateClip(selectedClip.id, {
      effects: { ...selectedClip.effects, ...patch },
    });
  };

  const handleToggleAudioPreview = async () => {
    if (isPreviewingAudio) {
      audioPreviewRef.current.stop();
      setIsPreviewingAudio(false);
      return;
    }
    if (!selectedClip.mediaId) return;
    const asset = assets.find((a) => a.id === selectedClip.mediaId);
    if (!asset) return;
    const buf = await decodeMediaAudio(asset.id, asset.url);
    if (!buf) {
      onShowToast('No decodable audio stream in this clip.', true);
      return;
    }
    setIsPreviewingAudio(true);
    await audioPreviewRef.current.playPreview(buf, selectedClip.audio, selectedClip.trimStart, () => {
      setIsPreviewingAudio(false);
    });
  };

  const handleExportClipAudio = async (format: 'wav' | 'mp3') => {
    if (!selectedClip.mediaId) return;
    const asset = assets.find((a) => a.id === selectedClip.mediaId);
    if (!asset) return;
    const buf = await decodeMediaAudio(asset.id, asset.url);
    if (!buf) {
      onShowToast('No decodable audio stream in this clip.', true);
      return;
    }
    setExportingAudioFmt(format);
    try {
      const res = await exportProcessedAudio(buf, selectedClip.audio, format);
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${selectedClip.name.replace(/\.[^.]+$/, '')}_enhanced.${res.ext}`;
      a.click();
      URL.revokeObjectURL(url);
      onShowToast(res.note || `Exported ${res.ext.toUpperCase()} audio`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Audio export failed', true);
    } finally {
      setExportingAudioFmt(null);
    }
  };

  const tabs: { id: InspectorTab; label: string; icon: React.ReactNode; show: boolean }[] = [
    {
      id: 'transform',
      label: t(lang, 'transform'),
      icon: <Layers className="w-3.5 h-3.5" />,
      show: selectedClip.type !== 'audio',
    },
    {
      id: 'effects',
      label: t(lang, 'effects'),
      icon: <Sparkles className="w-3.5 h-3.5" />,
      show: selectedClip.type !== 'audio',
    },
    {
      id: 'color',
      label: t(lang, 'color'),
      icon: <Palette className="w-3.5 h-3.5" />,
      show: selectedClip.type === 'video' || selectedClip.type === 'image',
    },
    {
      id: 'text',
      label: t(lang, 'text'),
      icon: <Type className="w-3.5 h-3.5" />,
      show: selectedClip.type === 'text' || selectedClip.type === 'caption',
    },
    {
      id: 'audio',
      label: t(lang, 'audio'),
      icon: <AudioWaveform className="w-3.5 h-3.5" />,
      show: selectedClip.type === 'audio' || selectedClip.type === 'video',
    },
    {
      id: 'keyframes',
      label: t(lang, 'keyframes'),
      icon: <Diamond className="w-3.5 h-3.5" />,
      show: selectedClip.type !== 'audio',
    },
  ];

  const visibleTabs = tabs.filter((tb) => tb.show);
  const activeTab = visibleTabs.some((tb) => tb.id === tab) ? tab : visibleTabs[0]?.id || 'audio';

  const localTime = Math.max(0, Math.min(selectedClip.duration, currentTime - selectedClip.startTime));

  return (
    <aside className="w-80 shrink-0 bg-[#13101E] border-s border-white/[0.08] flex flex-col overflow-hidden select-none">
      {/* Clip Title Header */}
      <div className="px-3 py-2.5 border-b border-white/[0.06] flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-white truncate">{selectedClip.name}</span>
        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
          {selectedClip.duration.toFixed(2)}s
        </span>
      </div>

      {/* Inspector Tabs */}
      <div className="px-2 py-1.5 border-b border-white/[0.06] flex items-center gap-1 overflow-x-auto">
        {visibleTabs.map((tb) => (
          <button
            key={tb.id}
            onClick={() => setTab(tb.id)}
            className={`flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tb.id
                ? 'bg-violet-600/25 text-violet-300'
                : 'text-slate-400 hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            {tb.icon}
            <span>{tb.label}</span>
          </button>
        ))}
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-5 text-xs">
        {activeTab === 'transform' && (
          <>
            {/* Timing & Layer Order */}
            <div className="space-y-2.5 pb-3 border-b border-white/[0.06]">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Start (s)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={Number(selectedClip.startTime.toFixed(2))}
                    onChange={(e) =>
                      onUpdateClip(selectedClip.id, {
                        startTime: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full bg-[#0C0A14] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">Duration (s)</span>
                  <input
                    type="number"
                    min={0.3}
                    step={0.1}
                    value={Number(selectedClip.duration.toFixed(2))}
                    onChange={(e) =>
                      onUpdateClip(selectedClip.id, {
                        duration: Math.max(0.3, Number(e.target.value) || 0.3),
                      })
                    }
                    className="w-full bg-[#0C0A14] border border-white/10 rounded px-2 py-1 text-xs font-mono text-white"
                  />
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => onMoveClipLayer(selectedClip.id, 'forward')}
                  className="flex-1 py-1.5 px-2 bg-white/[0.05] hover:bg-white/10 rounded text-[11px] text-slate-200 flex items-center justify-center gap-1"
                  title="Move Layer Forward"
                >
                  <ArrowUp className="w-3 h-3" /> Forward
                </button>
                <button
                  onClick={() => onMoveClipLayer(selectedClip.id, 'backward')}
                  className="flex-1 py-1.5 px-2 bg-white/[0.05] hover:bg-white/10 rounded text-[11px] text-slate-200 flex items-center justify-center gap-1"
                  title="Move Layer Backward"
                >
                  <ArrowDown className="w-3 h-3" /> Backward
                </button>
                {(selectedClip.type === 'video' || selectedClip.type === 'image') && (
                  <button
                    onClick={() =>
                      onUpdateClip(selectedClip.id, {
                        scale: 0.34,
                        x: 28,
                        y: 26,
                        borderWidth: 4,
                        borderColor: '#FFFFFF',
                        borderRadius: 16,
                        shadowBlur: 20,
                        shadowColor: 'rgba(0,0,0,0.85)',
                      })
                    }
                    className="py-1.5 px-2.5 bg-violet-500/20 hover:bg-violet-500/30 text-violet-300 rounded text-[11px] flex items-center gap-1"
                    title="Picture-in-Picture Preset"
                  >
                    <PictureInPicture2 className="w-3 h-3" /> PiP
                  </button>
                )}
              </div>
            </div>

            {/* Position & Scale */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-300">{t(lang, 'transform')}</span>
                <button
                  onClick={() =>
                    onUpdateClip(selectedClip.id, {
                      x: 0,
                      y: 0,
                      scale: 1,
                      rotation: 0,
                      opacity: 1,
                      flipH: false,
                      flipV: false,
                      borderWidth: 0,
                      borderRadius: 0,
                      shadowBlur: 0,
                    })
                  }
                  className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>{t(lang, 'positionX')}</span>
                    <span className="font-mono tabular-nums">{selectedClip.x.toFixed(0)}%</span>
                  </div>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    step={1}
                    value={selectedClip.x}
                    onChange={(e) => onUpdateClip(selectedClip.id, { x: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>{t(lang, 'positionY')}</span>
                    <span className="font-mono tabular-nums">{selectedClip.y.toFixed(0)}%</span>
                  </div>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    step={1}
                    value={selectedClip.y}
                    onChange={(e) => onUpdateClip(selectedClip.id, { y: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>{t(lang, 'scale')}</span>
                  <span className="font-mono tabular-nums">{Math.round(selectedClip.scale * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={3}
                  step={0.05}
                  value={selectedClip.scale}
                  onChange={(e) => onUpdateClip(selectedClip.id, { scale: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>{t(lang, 'rotation')}</span>
                  <span className="font-mono tabular-nums">{selectedClip.rotation}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={selectedClip.rotation}
                  onChange={(e) => onUpdateClip(selectedClip.id, { rotation: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>{t(lang, 'opacity')}</span>
                  <span className="font-mono tabular-nums">{Math.round(selectedClip.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={selectedClip.opacity}
                  onChange={(e) => onUpdateClip(selectedClip.id, { opacity: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>

              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={() => onUpdateClip(selectedClip.id, { flipH: !selectedClip.flipH })}
                  className={`flex-1 py-1.5 px-2 rounded border text-[11px] flex items-center justify-center gap-1.5 ${
                    selectedClip.flipH
                      ? 'bg-violet-500/20 border-violet-500/50 text-violet-300'
                      : 'border-white/10 text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <FlipHorizontal className="w-3.5 h-3.5" /> Flip H
                </button>
                <button
                  onClick={() => onUpdateClip(selectedClip.id, { flipV: !selectedClip.flipV })}
                  className={`flex-1 py-1.5 px-2 rounded border text-[11px] flex items-center justify-center gap-1.5 ${
                    selectedClip.flipV
                      ? 'bg-violet-500/20 border-violet-500/50 text-violet-300'
                      : 'border-white/10 text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <FlipVertical className="w-3.5 h-3.5" /> Flip V
                </button>
              </div>
            </div>

            {/* Overlay Borders, Shadows, Fades & Animations */}
            {(selectedClip.type === 'video' || selectedClip.type === 'image') && (
              <div className="pt-4 border-t border-white/[0.06] space-y-2.5">
                <span className="font-medium text-slate-300 block">Overlay Style & Animation</span>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>Border</span>
                      <span className="font-mono">{selectedClip.borderWidth ?? 0}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={20}
                      value={selectedClip.borderWidth ?? 0}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, { borderWidth: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>Radius</span>
                      <span className="font-mono">{selectedClip.borderRadius ?? 0}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      value={selectedClip.borderRadius ?? 0}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, { borderRadius: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2 items-center">
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>Shadow</span>
                      <span className="font-mono">{selectedClip.shadowBlur ?? 0}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={selectedClip.shadowBlur ?? 0}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, { shadowBlur: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                  <label className="flex items-center justify-between text-[11px] text-slate-400 pt-2">
                    <span>Border Color</span>
                    <input
                      type="color"
                      value={selectedClip.borderColor || '#FFFFFF'}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, { borderColor: e.target.value })
                      }
                      className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>Fade In</span>
                      <span className="font-mono">{(selectedClip.fadeInSec ?? 0).toFixed(1)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={3}
                      step={0.1}
                      value={selectedClip.fadeInSec ?? 0}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, { fadeInSec: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>Fade Out</span>
                      <span className="font-mono">{(selectedClip.fadeOutSec ?? 0).toFixed(1)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={3}
                      step={0.1}
                      value={selectedClip.fadeOutSec ?? 0}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, { fadeOutSec: Number(e.target.value) })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Overlay Entrance Animation</span>
                  <select
                    value={selectedClip.overlayAnimation || 'none'}
                    onChange={(e) =>
                      onUpdateClip(selectedClip.id, {
                        overlayAnimation: e.target.value as OverlayAnimationType,
                      })
                    }
                    className="w-full bg-[#0C0A14] border border-white/10 rounded px-2 py-1.5 text-xs text-white"
                  >
                    <option value="none">None</option>
                    <option value="zoomIn">Zoom In</option>
                    <option value="zoomOut">Zoom Out</option>
                    <option value="slideLeft">Slide In Left</option>
                    <option value="slideRight">Slide In Right</option>
                    <option value="slideUp">Slide Up</option>
                    <option value="slideDown">Slide Down</option>
                  </select>
                </label>
              </div>
            )}

            {/* Video Speed, Reverse, Freeze, Stabilization */}
            {selectedClip.type === 'video' && (
              <div className="pt-4 border-t border-white/[0.06] space-y-3">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>{t(lang, 'speed')}</span>
                    <span className="font-mono tabular-nums">{selectedClip.speed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={4}
                    step={0.25}
                    value={selectedClip.speed}
                    onChange={(e) => onUpdateClip(selectedClip.id, { speed: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>{t(lang, 'stabilization')}</span>
                    <span className="font-mono tabular-nums">{selectedClip.stabilization}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={selectedClip.stabilization}
                    onChange={(e) =>
                      onUpdateClip(selectedClip.id, { stabilization: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedClip.reversed}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, { reversed: e.target.checked })
                      }
                      className="accent-violet-500"
                    />
                    <span>{t(lang, 'reverse')}</span>
                  </label>

                  <button
                    onClick={onFreezeFrame}
                    className="px-2.5 py-1 bg-white/[0.06] hover:bg-white/[0.12] rounded text-[11px] text-slate-200 flex items-center gap-1"
                  >
                    <Snowflake className="w-3 h-3" /> {t(lang, 'freezeFrame')}
                  </button>
                </div>
              </div>
            )}

            {/* Crop Controls */}
            {(selectedClip.type === 'video' || selectedClip.type === 'image') && (
              <div className="pt-4 border-t border-white/[0.06] space-y-2.5">
                <span className="font-medium text-slate-300 block">{t(lang, 'crop')}</span>
                <div className="grid grid-cols-2 gap-2.5">
                  {(['top', 'bottom', 'left', 'right'] as const).map((edge) => (
                    <label key={edge} className="space-y-1">
                      <div className="flex justify-between text-[11px] text-slate-400 capitalize">
                        <span>{edge}</span>
                        <span className="font-mono tabular-nums">{selectedClip.crop[edge]}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={45}
                        value={selectedClip.crop[edge]}
                        onChange={(e) =>
                          onUpdateClip(selectedClip.id, {
                            crop: { ...selectedClip.crop, [edge]: Number(e.target.value) },
                          })
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Masking, AI Background Removal (MediaPipe), & Chroma Key */}
            {(selectedClip.type === 'video' || selectedClip.type === 'image') && (
              <div className="pt-4 border-t border-white/[0.06] space-y-3">
                <span className="font-medium text-slate-300 block">{t(lang, 'masking')}</span>
                <div className="grid grid-cols-4 gap-1">
                  {(['none', 'rectangle', 'circle', 'vignette'] as const).map((mType) => (
                    <button
                      key={mType}
                      onClick={() =>
                        onUpdateClip(selectedClip.id, {
                          mask: { ...selectedClip.mask, type: mType },
                        })
                      }
                      className={`py-1 px-1.5 rounded text-[11px] capitalize ${
                        selectedClip.mask.type === mType
                          ? 'bg-violet-600 text-white'
                          : 'bg-white/[0.05] text-slate-400 hover:text-white'
                      }`}
                    >
                      {mType}
                    </button>
                  ))}
                </div>

                {/* Real MediaPipe AI Background Removal */}
                <div className="pt-3 border-t border-white/[0.06] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-200 flex items-center gap-1.5">
                      <Eraser className="w-3.5 h-3.5 text-violet-400" />
                      {t(lang, 'bgRemovalTitle')}
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(selectedClip.chromaKey.aiBackgroundRemoval)}
                      onChange={(e) =>
                        onUpdateClip(selectedClip.id, {
                          chromaKey: {
                            ...selectedClip.chromaKey,
                            aiBackgroundRemoval: e.target.checked,
                          },
                        })
                      }
                      className="accent-violet-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <button
                      onClick={() => {
                        setSegPreviewBrushMode('none');
                        setSegPreviewOpen(true);
                      }}
                      className="w-full py-1.5 px-2.5 bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-200 rounded text-[11px] font-medium flex items-center justify-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5 text-violet-300" />
                      <span>{t(lang, 'previewApplyBg')}</span>
                    </button>
                    <button
                      onClick={() => {
                        setSegPreviewBrushMode('restore');
                        setSegPreviewOpen(true);
                      }}
                      className="w-full py-1.5 px-2.5 bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/35 text-emerald-200 rounded text-[11px] font-medium flex items-center justify-center gap-1.5"
                    >
                      <Brush className="w-3.5 h-3.5 text-emerald-300" />
                      <span>{t(lang, 'brushTouchUp')}</span>
                    </button>
                  </div>

                  {/* Quick Suggested Backgrounds & Device Upload (Image + Video) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>{t(lang, 'suggestedBgs')}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => bgUploadInputRef.current?.click()}
                        className="py-1.5 px-2 border border-dashed border-violet-500/45 hover:border-violet-400 bg-violet-600/10 hover:bg-violet-600/20 text-violet-200 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors"
                      >
                        <ImageIcon className="w-3 h-3 shrink-0" />
                        <span className="truncate">{t(lang, 'uploadImageBg')}</span>
                      </button>
                      <button
                        onClick={() => bgVideoUploadInputRef.current?.click()}
                        className="py-1.5 px-2 border border-dashed border-violet-500/45 hover:border-violet-400 bg-violet-600/10 hover:bg-violet-600/20 text-violet-200 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors"
                      >
                        <Film className="w-3 h-3 shrink-0" />
                        <span className="truncate">{t(lang, 'uploadVideoBg')}</span>
                      </button>
                    </div>
                    <input
                      ref={bgUploadInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        const asset = await onUploadBgImage(file);
                        if (asset) {
                          onUpdateClip(selectedClip.id, {
                            chromaKey: {
                              ...selectedClip.chromaKey,
                              aiBackgroundRemoval: true,
                              bgReplaceType: 'image',
                              bgReplaceImageId: asset.id,
                            },
                          });
                        }
                      }}
                    />
                    <input
                      ref={bgVideoUploadInputRef}
                      type="file"
                      accept="video/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        const asset = await onUploadBgVideo(file);
                        if (asset) {
                          onUpdateClip(selectedClip.id, {
                            chromaKey: {
                              ...selectedClip.chromaKey,
                              aiBackgroundRemoval: true,
                              bgReplaceType: 'video',
                              bgReplaceVideoId: asset.id,
                            },
                          });
                        }
                      }}
                    />
                    <div className="grid grid-cols-5 gap-1.5">
                      {SUGGESTED_BACKGROUNDS.slice(0, 5).map((bg) => (
                        <button
                          key={bg.id}
                          title={lang === 'ar' ? bg.nameAr : bg.name}
                          onClick={() =>
                            onUpdateClip(selectedClip.id, {
                              chromaKey: {
                                ...selectedClip.chromaKey,
                                aiBackgroundRemoval: true,
                                bgReplaceType: bg.kind === 'gradient' ? 'gradient' : 'image',
                                bgReplaceGradientId: bg.kind === 'gradient' ? bg.id : selectedClip.chromaKey.bgReplaceGradientId,
                                bgReplaceImageId: bg.sampleAssetId || selectedClip.chromaKey.bgReplaceImageId,
                              },
                            })
                          }
                          className={`h-7 rounded border bg-cover bg-center ${
                            (bg.kind === 'gradient' &&
                              selectedClip.chromaKey.bgReplaceType === 'gradient' &&
                              selectedClip.chromaKey.bgReplaceGradientId === bg.id) ||
                            (bg.kind === 'image' &&
                              selectedClip.chromaKey.bgReplaceType === 'image' &&
                              selectedClip.chromaKey.bgReplaceImageId === bg.sampleAssetId)
                              ? 'border-violet-400 ring-1 ring-violet-400'
                              : 'border-white/15 hover:border-white/40'
                          }`}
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
                      ))}
                    </div>
                  </div>

                  {selectedClip.chromaKey.aiBackgroundRemoval && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-end">
                        <button
                          onClick={() =>
                            onUpdateClip(selectedClip.id, {
                              chromaKey: {
                                ...selectedClip.chromaKey,
                                segmentationThreshold: 0.45,
                                edgeRefinement: 68,
                                feather: 18,
                                bgSmoothness: 45,
                                spillRemoval: 62,
                                edgeShift: 0,
                                bgBlur: 0,
                              },
                            })
                          }
                          className="px-2 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10px] text-slate-300 hover:text-white flex items-center gap-1 transition-colors"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>{t(lang, 'resetMatte')}</span>
                        </button>
                      </div>
                      {(
                        [
                          ['segmentationThreshold', t(lang, 'edgePrecision'), 0.15, 0.85, 0.05, 0.45],
                          ['edgeRefinement', t(lang, 'edgeRefinement'), 0, 100, 1, 68],
                          ['feather', t(lang, 'feather'), 0, 100, 1, 18],
                          ['bgSmoothness', t(lang, 'smoothness'), 0, 100, 1, 45],
                          ['spillRemoval', t(lang, 'spillRemoval'), 0, 100, 1, 62],
                          ['edgeShift', t(lang, 'edgeShift'), -50, 50, 2, 0],
                          ['bgBlur', t(lang, 'bgBlur'), 0, 100, 1, 0],
                        ] as const
                      ).map(([field, label, min, max, step, fallback]) => {
                        const rawVal = Number(selectedClip.chromaKey[field] ?? fallback);
                        return (
                          <label key={field} className="block space-y-0.5">
                            <div className="flex justify-between text-[11px] text-slate-400">
                              <span>{label}</span>
                              <span className="font-mono">
                                {field === 'segmentationThreshold'
                                  ? rawVal.toFixed(2)
                                  : field === 'edgeShift' && rawVal > 0
                                  ? `+${rawVal}`
                                  : `${rawVal}${field === 'edgeShift' ? '' : '%'}`}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={min}
                              max={max}
                              step={step}
                              value={rawVal}
                              onChange={(e) =>
                                onUpdateClip(selectedClip.id, {
                                  chromaKey: {
                                    ...selectedClip.chromaKey,
                                    [field]: Number(e.target.value),
                                  },
                                })
                              }
                              className="studio-slider w-full"
                            />
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {/* Green Screen / Chroma Key */}
                  <div className="pt-2 border-t border-white/[0.06] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-300">{t(lang, 'chromaKey')}</span>
                      <input
                        type="checkbox"
                        checked={selectedClip.chromaKey.enabled}
                        onChange={(e) =>
                          onUpdateClip(selectedClip.id, {
                            chromaKey: { ...selectedClip.chromaKey, enabled: e.target.checked },
                          })
                        }
                        className="accent-violet-500"
                      />
                    </div>

                    {selectedClip.chromaKey.enabled && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-slate-400">Key Color</span>
                          <input
                            type="color"
                            value={selectedClip.chromaKey.color}
                            onChange={(e) =>
                              onUpdateClip(selectedClip.id, {
                                chromaKey: { ...selectedClip.chromaKey, color: e.target.value },
                              })
                            }
                            className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                          />
                        </div>
                        <label className="block space-y-1">
                          <div className="flex justify-between text-[11px] text-slate-400">
                            <span>Similarity</span>
                            <span className="font-mono tabular-nums">
                              {selectedClip.chromaKey.similarity}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={5}
                            max={90}
                            value={selectedClip.chromaKey.similarity}
                            onChange={(e) =>
                              onUpdateClip(selectedClip.id, {
                                chromaKey: {
                                  ...selectedClip.chromaKey,
                                  similarity: Number(e.target.value),
                                },
                              })
                            }
                            className="studio-slider w-full"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === 'effects' && (
          <div className="space-y-3">
            <div className="space-y-2 pb-3 border-b border-white/[0.06]">
              <span className="font-medium text-slate-300 block">{t(lang, 'transitions')}</span>
              <select
                value={selectedClip.transitionIn.type}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, {
                    transitionIn: {
                      ...selectedClip.transitionIn,
                      type: e.target.value as TimelineClip['transitionIn']['type'],
                    },
                  })
                }
                className="w-full bg-[#0C0A14] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white outline-none"
              >
                {TRANSITION_PRESETS.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {lang === 'ar' ? tr.nameAr : tr.name}
                  </option>
                ))}
              </select>
              {selectedClip.transitionIn.type !== 'none' && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Duration</span>
                    <span className="font-mono tabular-nums">
                      {selectedClip.transitionIn.duration.toFixed(2)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={2.5}
                    step={0.05}
                    value={selectedClip.transitionIn.duration}
                    onChange={(e) =>
                      onUpdateClip(selectedClip.id, {
                        transitionIn: {
                          ...selectedClip.transitionIn,
                          duration: Number(e.target.value),
                        },
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>
              )}
            </div>

            {(
              [
                ['blur', 'Soft Blur', 20],
                ['gaussianBlur', 'Gaussian Blur', 30],
                ['glow', 'Glow', 100],
                ['glitch', 'Glitch', 100],
                ['cinematic', 'Cinematic Bars', 100],
                ['vhs', 'VHS', 100],
                ['vintage', 'Vintage', 100],
                ['filmGrain', 'Film Grain', 100],
                ['motionBlur', 'Motion Blur', 100],
              ] as [keyof ClipEffects, string, number][]
            ).map(([key, label, max]) => (
              <label key={key} className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>{label}</span>
                  <span className="font-mono tabular-nums">{selectedClip.effects[key]}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={max}
                  value={selectedClip.effects[key]}
                  onChange={(e) => updateEffects({ [key]: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
            ))}
          </div>
        )}

        {activeTab === 'color' && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-300">Color Grading</span>
              <button
                onClick={() =>
                  updateEffects({ brightness: 0, contrast: 0, saturation: 0, temperature: 0 })
                }
                className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> Reset
              </button>
            </div>
            {(
              [
                ['brightness', 'Brightness'],
                ['contrast', 'Contrast'],
                ['saturation', 'Saturation'],
                ['temperature', 'Temperature (Cool / Warm)'],
              ] as [keyof ClipEffects, string][]
            ).map(([key, label]) => (
              <label key={key} className="block space-y-1">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>{label}</span>
                  <span className="font-mono tabular-nums">{selectedClip.effects[key]}</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  value={selectedClip.effects[key]}
                  onChange={(e) => updateEffects({ [key]: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
            ))}
          </div>
        )}

        {activeTab === 'text' && selectedClip.textStyle && (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">Text Content</span>
              <textarea
                rows={3}
                dir={selectedClip.textStyle.rtl ? 'rtl' : 'ltr'}
                value={selectedClip.textStyle.text}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, {
                    name: e.target.value.slice(0, 28) || 'Text Layer',
                    textStyle: { ...selectedClip.textStyle!, text: e.target.value },
                  })
                }
                className="w-full bg-[#0C0A14] border border-white/10 rounded p-2 text-xs text-white outline-none focus:border-violet-500"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Font Family</span>
                <select
                  value={selectedClip.textStyle.fontFamily}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      textStyle: { ...selectedClip.textStyle!, fontFamily: e.target.value },
                    })
                  }
                  className="w-full bg-[#0C0A14] border border-white/10 rounded px-2 py-1.5 text-xs text-white"
                >
                  <option value="Cairo">Cairo (Arabic/EN)</option>
                  <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
                  <option value="DM Sans">DM Sans</option>
                  <option value="JetBrains Mono">JetBrains Mono</option>
                  <option value="Georgia">Georgia Serif</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">Animation</span>
                <select
                  value={selectedClip.textStyle.animation}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      textStyle: {
                        ...selectedClip.textStyle!,
                        animation: e.target.value as NonNullable<TimelineClip['textStyle']>['animation'],
                      },
                    })
                  }
                  className="w-full bg-[#0C0A14] border border-white/10 rounded px-2 py-1.5 text-xs text-white"
                >
                  <option value="none">None</option>
                  <option value="fadeIn">Fade In</option>
                  <option value="slideUp">Slide Up</option>
                  <option value="typewriter">Typewriter</option>
                  <option value="pop">Pop Bounce</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>Font Size</span>
                <span className="font-mono tabular-nums">{selectedClip.textStyle.fontSize}px</span>
              </div>
              <input
                type="range"
                min={18}
                max={140}
                value={selectedClip.textStyle.fontSize}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, {
                    textStyle: { ...selectedClip.textStyle!, fontSize: Number(e.target.value) },
                  })
                }
                className="studio-slider w-full"
              />
            </label>

            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedClip.textStyle.rtl}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      textStyle: { ...selectedClip.textStyle!, rtl: e.target.checked },
                    })
                  }
                  className="accent-violet-500"
                />
                <span>RTL (Arabic)</span>
              </label>

              <div className="flex items-center gap-1">
                {(['left', 'center', 'right'] as const).map((al) => (
                  <button
                    key={al}
                    onClick={() =>
                      onUpdateClip(selectedClip.id, {
                        textStyle: { ...selectedClip.textStyle!, align: al },
                      })
                    }
                    className={`px-2 py-1 rounded text-[11px] capitalize ${
                      selectedClip.textStyle!.align === al
                        ? 'bg-violet-600 text-white'
                        : 'bg-white/[0.06] text-slate-400'
                    }`}
                  >
                    {al}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400 block">Text</span>
                <input
                  type="color"
                  value={selectedClip.textStyle.color}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      textStyle: { ...selectedClip.textStyle!, color: e.target.value },
                    })
                  }
                  className="w-full h-7 bg-transparent border border-white/10 rounded cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400 block">Background</span>
                <input
                  type="color"
                  value={selectedClip.textStyle.backgroundColor}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      textStyle: { ...selectedClip.textStyle!, backgroundColor: e.target.value },
                    })
                  }
                  className="w-full h-7 bg-transparent border border-white/10 rounded cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400 block">Outline</span>
                <input
                  type="color"
                  value={selectedClip.textStyle.outlineColor}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      textStyle: { ...selectedClip.textStyle!, outlineColor: e.target.value },
                    })
                  }
                  className="w-full h-7 bg-transparent border border-white/10 rounded cursor-pointer"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>Background Opacity</span>
                <span className="font-mono tabular-nums">
                  {Math.round(selectedClip.textStyle.backgroundOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={selectedClip.textStyle.backgroundOpacity}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, {
                    textStyle: {
                      ...selectedClip.textStyle!,
                      backgroundOpacity: Number(e.target.value),
                    },
                  })
                }
                className="studio-slider w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>Outline Width</span>
                <span className="font-mono tabular-nums">{selectedClip.textStyle.outlineWidth}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={10}
                value={selectedClip.textStyle.outlineWidth}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, {
                    textStyle: { ...selectedClip.textStyle!, outlineWidth: Number(e.target.value) },
                  })
                }
                className="studio-slider w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>Shadow Blur</span>
                <span className="font-mono tabular-nums">{selectedClip.textStyle.shadowBlur}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={32}
                value={selectedClip.textStyle.shadowBlur}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, {
                    textStyle: { ...selectedClip.textStyle!, shadowBlur: Number(e.target.value) },
                  })
                }
                className="studio-slider w-full"
              />
            </label>
          </div>
        )}

        {activeTab === 'audio' && (
          <div className="space-y-3.5">
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>{t(lang, 'volume')}</span>
                <span className="font-mono tabular-nums">
                  {Math.round(selectedClip.audio.volume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={selectedClip.audio.volume}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, {
                    audio: { ...selectedClip.audio, volume: Number(e.target.value) },
                  })
                }
                className="studio-slider w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>{t(lang, 'fadeIn')}</span>
                <span className="font-mono tabular-nums">{selectedClip.audio.fadeIn.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={5}
                step={0.1}
                value={selectedClip.audio.fadeIn}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, {
                    audio: { ...selectedClip.audio, fadeIn: Number(e.target.value) },
                  })
                }
                className="studio-slider w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>{t(lang, 'fadeOut')}</span>
                <span className="font-mono tabular-nums">{selectedClip.audio.fadeOut.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={5}
                step={0.1}
                value={selectedClip.audio.fadeOut}
                onChange={(e) =>
                  onUpdateClip(selectedClip.id, {
                    audio: { ...selectedClip.audio, fadeOut: Number(e.target.value) },
                  })
                }
                className="studio-slider w-full"
              />
            </label>

            <div className="pt-2 space-y-2 border-t border-white/[0.06]">
              <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                <span>{t(lang, 'noiseReduction')}</span>
                <input
                  type="checkbox"
                  checked={selectedClip.audio.noiseReduction}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      audio: { ...selectedClip.audio, noiseReduction: e.target.checked },
                    })
                  }
                  className="accent-violet-500"
                />
              </label>
              <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                <span>{t(lang, 'voiceEnhance')}</span>
                <input
                  type="checkbox"
                  checked={selectedClip.audio.voiceEnhance}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      audio: { ...selectedClip.audio, voiceEnhance: e.target.checked },
                    })
                  }
                  className="accent-violet-500"
                />
              </label>
              <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                <span>Normalize Volume (-1 dB)</span>
                <input
                  type="checkbox"
                  checked={Boolean(selectedClip.audio.normalize)}
                  onChange={async (e) => {
                    const enabled = e.target.checked;
                    let gain = 1;
                    if (enabled && selectedClip.mediaId) {
                      const asset = assets.find((a) => a.id === selectedClip.mediaId);
                      if (asset) {
                        const buf = await decodeMediaAudio(asset.id, asset.url);
                        if (buf) gain = computeNormalizationGain(buf);
                      }
                    }
                    onUpdateClip(selectedClip.id, {
                      audio: { ...selectedClip.audio, normalize: enabled, normalizedGain: gain },
                    });
                  }}
                  className="accent-violet-500"
                />
              </label>
              <label className="flex items-center justify-between text-slate-300 cursor-pointer">
                <span>Mute Clip Audio</span>
                <input
                  type="checkbox"
                  checked={selectedClip.audio.muted}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, {
                      audio: { ...selectedClip.audio, muted: e.target.checked },
                    })
                  }
                  className="accent-violet-500"
                />
              </label>
            </div>

            <button
              onClick={handleToggleAudioPreview}
              className="w-full py-2 px-3 bg-violet-600/20 hover:bg-violet-600/30 text-violet-300 border border-violet-500/30 rounded-md text-xs font-medium flex items-center justify-center gap-2 transition-colors"
            >
              {isPreviewingAudio ? (
                <>
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop Enhanced Preview</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Preview Enhanced Audio</span>
                </>
              )}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleExportClipAudio('wav')}
                disabled={exportingAudioFmt !== null}
                className="py-1.5 px-2 bg-white/[0.06] hover:bg-white/[0.12] rounded text-[11px] text-slate-200 flex items-center justify-center gap-1"
              >
                <Download className="w-3 h-3" /> Export WAV
              </button>
              <button
                onClick={() => handleExportClipAudio('mp3')}
                disabled={exportingAudioFmt !== null}
                className="py-1.5 px-2 bg-white/[0.06] hover:bg-white/[0.12] rounded text-[11px] text-slate-200 flex items-center justify-center gap-1"
              >
                <Download className="w-3 h-3" /> Export MP3
              </button>
            </div>

            {selectedClip.type === 'video' && (
              <button
                onClick={onExtractAudio}
                className="w-full py-2 px-3 bg-white/[0.06] hover:bg-white/[0.12] rounded-md text-xs text-white flex items-center justify-center gap-2 transition-colors"
              >
                <Music className="w-3.5 h-3.5 text-emerald-400" />
                <span>{t(lang, 'extractAudio')}</span>
              </button>
            )}
          </div>
        )}

        {activeTab === 'keyframes' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Clip Time: {localTime.toFixed(2)}s</span>
              <select
                value={kfEasing}
                onChange={(e) => setKfEasing(e.target.value as Keyframe['easing'])}
                className="bg-[#0C0A14] border border-white/10 rounded px-2 py-1 text-slate-200"
              >
                <option value="easeInOut">Ease In-Out</option>
                <option value="linear">Linear</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['x', 'Pos X', selectedClip.x],
                  ['y', 'Pos Y', selectedClip.y],
                  ['scale', 'Scale', selectedClip.scale],
                  ['rotation', 'Rotation', selectedClip.rotation],
                  ['opacity', 'Opacity', selectedClip.opacity],
                ] as [Keyframe['property'], string, number][]
              ).map(([prop, label, val]) => (
                <button
                  key={prop}
                  onClick={() => onAddKeyframe(prop, val, kfEasing)}
                  className="py-1.5 px-2 bg-white/[0.05] hover:bg-amber-500/20 border border-white/10 hover:border-amber-400/40 rounded text-[11px] text-slate-200 flex items-center justify-between"
                >
                  <span>+ {label}</span>
                  <Diamond className="w-3 h-3 text-amber-400" />
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
              {selectedClip.keyframes.length === 0 ? (
                <p className="text-[11px] text-slate-500 py-2">
                  Move playhead inside clip and click any property above to animate it over time.
                </p>
              ) : (
                selectedClip.keyframes
                  .slice()
                  .sort((a, b) => a.time - b.time)
                  .map((kf) => (
                    <div
                      key={kf.id}
                      className="flex items-center justify-between px-2 py-1.5 bg-[#0C0A14] border border-white/[0.06] rounded text-[11px]"
                    >
                      <button
                        onClick={() => onSeek(selectedClip.startTime + kf.time)}
                        className="text-left flex items-center gap-2 text-slate-200 hover:text-amber-300"
                      >
                        <Diamond className="w-3 h-3 text-amber-400 shrink-0" />
                        <span className="font-mono tabular-nums">{kf.time.toFixed(2)}s</span>
                        <span className="capitalize text-slate-400">{kf.property}</span>
                        <span className="font-mono tabular-nums text-white">
                          {Number(kf.value).toFixed(2)}
                        </span>
                      </button>
                      <button
                        onClick={() => onDeleteKeyframe(kf.id)}
                        className="text-slate-500 hover:text-rose-400 p-0.5"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))
              )}
            </div>
          </div>
        )}
      </div>

      {segPreviewOpen && (
        <BgRemovalPreviewModal
          lang={lang}
          clip={selectedClip}
          assets={assets}
          initialLocalTime={Math.max(0, Math.min(selectedClip.duration, currentTime - selectedClip.startTime))}
          initialBrushMode={segPreviewBrushMode}
          onClose={() => setSegPreviewOpen(false)}
          onUploadBgImage={onUploadBgImage}
          onUploadBgVideo={onUploadBgVideo}
          onApply={(patch) => {
            onUpdateClip(selectedClip.id, {
              chromaKey: { ...selectedClip.chromaKey, ...patch },
            });
            onShowToast(
              lang === 'ar'
                ? 'تم تطبيق إزالة الخلفية على المقطع'
                : 'Applied MediaPipe background removal to clip'
            );
          }}
        />
      )}
    </aside>
  );
};
