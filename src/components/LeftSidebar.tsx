import React, { useRef, useState } from 'react';
import {
  AudioWaveform,
  Brush,
  Captions,
  Clapperboard,
  Download,
  Edit3,
  Eraser,
  Eye,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mic,
  Music,
  Palette,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sticker,
  Type,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  ClipEffects,
  Language,
  MediaAsset,
  SidebarTab,
  TextStyle,
  TimelineClip,
  TransitionConfig,
} from '../types/editor';
import {
  EFFECT_PRESETS,
  STICKER_PRESETS,
  SUGGESTED_BACKGROUNDS,
  TEXT_PRESETS,
  TRANSITION_PRESETS,
} from '../data/presets';
import { t } from '../i18n/translations';
import { BgRemovalPreviewModal } from './BgRemovalPreviewModal';
import {
  base64ToBlob,
  blobToBase64,
  decodeMediaAudio,
  detectSilenceSegments,
  exportProcessedAudio,
  extractWaveformPeaks,
  SilenceSegment,
} from '../services/audioEngine';
import { captureCanvasBase64, sampleVideoFrames } from '../engine/compositor';

interface LeftSidebarProps {
  lang: Language;
  activeTab: SidebarTab;
  onChangeTab: (tab: SidebarTab) => void;
  assets: MediaAsset[];
  selectedClip: TimelineClip | null;
  clips: TimelineClip[];
  currentTime: number;
  projectWidth: number;
  projectHeight: number;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  onImportFiles: (files: FileList | File[]) => void;
  onRenameAsset: (id: string, name: string) => void;
  onAddAssetToTimeline: (asset: MediaAsset) => void;
  onAddOverlayAsset: (asset: MediaAsset) => void;
  onAddTextClip: (style: TextStyle, name: string, duration?: number, startTime?: number) => void;
  onAddStickerClip: (stickerId: string, name: string) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  onApplyEffectPatch: (patch: Partial<ClipEffects>) => void;
  onApplyTransition: (transition: TransitionConfig) => void;
  onAddGeneratedAudio: (blob: Blob, name: string, duration: number, waveform: number[]) => void;
  onAddCaptions: (segments: { startTime: number; endTime: number; text: string }[], baseTime: number) => void;
  onSplitClipAtTimestamps: (clipId: string, timestamps: number[]) => void;
  onRemoveSilences: (clipId: string, segments: SilenceSegment[]) => void;
  onApplySmartReframe: (xPct: number, yPct: number, scale: number, grade: Partial<ClipEffects>) => void;
  onExtractAudio: () => void;
  onUploadBgImage: (file: File) => Promise<MediaAsset | null>;
  onUploadBgVideo: (file: File) => Promise<MediaAsset | null>;
  autoBgRemoval: boolean;
  onToggleAutoBgRemoval: () => void;
  onEnableBgRemovalAllClips: () => void;
  onSelectClip: (clipId: string | null) => void;
  onShowToast: (msg: string, isError?: boolean) => void;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  lang,
  activeTab,
  onChangeTab,
  assets,
  selectedClip,
  clips,
  currentTime,
  projectWidth,
  projectHeight,
  canvasRef,
  onImportFiles,
  onRenameAsset,
  onAddAssetToTimeline,
  onAddOverlayAsset,
  onAddTextClip,
  onAddStickerClip,
  onUpdateClip,
  onApplyEffectPatch,
  onApplyTransition,
  onAddGeneratedAudio,
  onAddCaptions,
  onSplitClipAtTimestamps,
  onRemoveSilences,
  onApplySmartReframe,
  onExtractAudio,
  onUploadBgImage,
  onUploadBgVideo,
  autoBgRemoval,
  onToggleAutoBgRemoval,
  onEnableBgRemovalAllClips,
  onSelectClip,
  onShowToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bgFileInputRef = useRef<HTMLInputElement>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [mediaFolder, setMediaFolder] = useState<'All' | 'Samples' | 'Imported'>('All');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [bgPreviewOpen, setBgPreviewOpen] = useState(false);
  const [bgModalInitialBrush, setBgModalInitialBrush] = useState<'none' | 'restore'>('none');

  // AI Tool States
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [ttsText, setTtsText] = useState('');
  const [ttsVoice, setTtsVoice] = useState('Kore');
  const [ttsStyle, setTtsStyle] = useState('Clear, warm narrator');

  const [scriptTopic, setScriptTopic] = useState('');
  const [scriptTone, setScriptTone] = useState('Cinematic & Inspiring');
  const [scriptResult, setScriptResult] = useState<{
    title: string;
    hook: string;
    scenes: {
      sceneNumber: number;
      durationSeconds: number;
      visualDirection: string;
      voiceover: string;
      onScreenText: string;
    }[];
  } | null>(null);

  const [storyboardConcept, setStoryboardConcept] = useState('');
  const [storyboardResult, setStoryboardResult] = useState<{
    projectTitle: string;
    pacingNote: string;
    shots: {
      shotNumber: number;
      shotType: string;
      cameraMovement: string;
      lighting: string;
      durationSeconds: number;
      transition: string;
      captionOverlay: string;
      colorGrade: string;
    }[];
  } | null>(null);

  const [smartAnalysis, setSmartAnalysis] = useState<{
    focalPoint: { x: number; y: number; recommendedScale: number };
    colorAdjustments: { brightness: number; contrast: number; saturation: number; temperature: number };
    suggestions: string[];
    suggestedTitle: string;
  } | null>(null);

  const [detectedCuts, setDetectedCuts] = useState<{ timestamp: number; label: string; confidence: string }[]>([]);
  const [silenceSegments, setSilenceSegments] = useState<SilenceSegment[]>([]);
  const [manualCaptionText, setManualCaptionText] = useState('');

  const navItems: { id: SidebarTab; label: string; icon: React.ReactNode }[] = [
    { id: 'media', label: t(lang, 'media'), icon: <FolderOpen className="w-4 h-4" /> },
    { id: 'bgRemoval', label: t(lang, 'bgRemoval'), icon: <Eraser className="w-4 h-4" /> },
    { id: 'audio', label: t(lang, 'audio'), icon: <Music className="w-4 h-4" /> },
    { id: 'text', label: t(lang, 'text'), icon: <Type className="w-4 h-4" /> },
    { id: 'stickers', label: t(lang, 'stickers'), icon: <Sticker className="w-4 h-4" /> },
    { id: 'effects', label: t(lang, 'effects'), icon: <Sparkles className="w-4 h-4" /> },
    { id: 'transitions', label: t(lang, 'transitions'), icon: <Layers className="w-4 h-4" /> },
    { id: 'filters', label: t(lang, 'filters'), icon: <Palette className="w-4 h-4" /> },
    { id: 'captions', label: t(lang, 'captions'), icon: <Captions className="w-4 h-4" /> },
    { id: 'ai', label: t(lang, 'aiTools'), icon: <Wand2 className="w-4 h-4" /> },
  ];

  const visualClips = clips.filter((c) => c.type === 'video' || c.type === 'image');
  const activeBgClip =
    (selectedClip && (selectedClip.type === 'video' || selectedClip.type === 'image')
      ? selectedClip
      : visualClips.find(
          (c) => currentTime >= c.startTime && currentTime <= c.startTime + c.duration
        )) ||
    visualClips[0] ||
    null;

  const customDeviceImages = assets.filter((a) => a.type === 'image' && !a.isSample);

  const formatBytes = (bytes: number) => {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  // --- AI Handlers ---
  const handleGenerateTts = async () => {
    if (!ttsText.trim()) return;
    setAiBusy('tts');
    try {
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: ttsText,
          voice: ttsVoice,
          language: lang,
          style: ttsStyle,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'TTS failed');
      const blob = await base64ToBlob(data.audioBase64, data.mimeType || 'audio/wav');
      const url = URL.createObjectURL(blob);
      const buf = await decodeMediaAudio(`tts_${Date.now()}`, url);
      const duration = buf ? buf.duration : 4;
      const waveform = buf ? extractWaveformPeaks(buf, 80) : new Array(40).fill(0.4);
      onAddGeneratedAudio(blob, `AI Voice (${ttsVoice}).wav`, duration, waveform);
      onShowToast('AI Voiceover added to Audio Track');
      setTtsText('');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'TTS failed', true);
    } finally {
      setAiBusy(null);
    }
  };

  const handleGenerateCaptions = async () => {
    const targetClip =
      selectedClip && (selectedClip.type === 'audio' || selectedClip.type === 'video')
        ? selectedClip
        : clips.find((c) => c.type === 'audio' || c.type === 'video');

    if (!targetClip?.mediaId) {
      onShowToast('Select or add an audio/video clip first.', true);
      return;
    }
    const asset = assets.find((a) => a.id === targetClip.mediaId);
    if (!asset) return;

    setAiBusy('captions');
    try {
      const resp = await fetch(asset.url);
      const blob = await resp.blob();
      const base64 = await blobToBase64(blob);
      const res = await fetch('/api/ai/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: base64,
          mimeType: asset.mimeType || 'audio/mp3',
          durationSeconds: targetClip.duration,
          language: lang,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Transcription failed');
      if (!Array.isArray(data.segments) || data.segments.length === 0) {
        onShowToast('No spoken words were detected in the audio.', true);
      } else {
        onAddCaptions(data.segments, targetClip.startTime);
        onShowToast(`Added ${data.segments.length} timed captions to timeline`);
      }
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Auto-captions failed', true);
    } finally {
      setAiBusy(null);
    }
  };

  const handleGenerateScript = async () => {
    if (!scriptTopic.trim()) return;
    setAiBusy('script');
    try {
      const res = await fetch('/api/ai/script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: scriptTopic,
          tone: scriptTone,
          targetDuration: 30,
          language: lang,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Script generation failed');
      setScriptResult(data);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Script error', true);
    } finally {
      setAiBusy(null);
    }
  };

  const handleGenerateStoryboard = async () => {
    if (!storyboardConcept.trim()) return;
    setAiBusy('storyboard');
    try {
      const res = await fetch('/api/ai/storyboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          concept: storyboardConcept,
          aspectRatio: `${projectWidth}:${projectHeight}`,
          language: lang,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Storyboard failed');
      setStoryboardResult(data);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Storyboard error', true);
    } finally {
      setAiBusy(null);
    }
  };

  const handleAnalyzeFrame = async () => {
    if (!canvasRef.current) return;
    setAiBusy('analyze');
    try {
      const frameBase64 = captureCanvasBase64(canvasRef.current);
      const res = await fetch('/api/ai/analyze-frame', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          frameBase64,
          targetAspect: projectHeight > projectWidth ? '9:16' : '16:9',
          language: lang,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis failed');
      setSmartAnalysis(data);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Frame analysis error', true);
    } finally {
      setAiBusy(null);
    }
  };

  const handleSceneDetect = async () => {
    if (!selectedClip || selectedClip.type !== 'video' || !selectedClip.mediaId) {
      onShowToast('Select a video clip on the timeline first.', true);
      return;
    }
    const asset = assets.find((a) => a.id === selectedClip.mediaId);
    if (!asset) return;
    setAiBusy('scene');
    try {
      const frames = await sampleVideoFrames(asset.url, asset.duration, 8);
      const res = await fetch('/api/ai/scene-detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frames, language: lang }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Scene detection failed');
      setDetectedCuts(Array.isArray(data.cuts) ? data.cuts : []);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Scene detection failed', true);
    } finally {
      setAiBusy(null);
    }
  };

  const handleSilenceDetect = async () => {
    const targetClip =
      selectedClip && (selectedClip.type === 'audio' || selectedClip.type === 'video')
        ? selectedClip
        : clips.find((c) => c.type === 'audio' || c.type === 'video');
    if (!targetClip?.mediaId) {
      onShowToast('Select an audio or video clip first.', true);
      return;
    }
    const asset = assets.find((a) => a.id === targetClip.mediaId);
    if (!asset) return;
    setAiBusy('silence');
    try {
      const buf = await decodeMediaAudio(asset.id, asset.url);
      if (!buf) throw new Error('This clip contains no decodable audio track.');
      const segs = detectSilenceSegments(buf, 0.025, 0.45);
      setSilenceSegments(segs);
      onShowToast(`Detected ${segs.length} silent interval(s)`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Silence analysis failed', true);
    } finally {
      setAiBusy(null);
    }
  };

  const handleQuickExportAudio = async (format: 'wav' | 'mp3') => {
    const targetClip =
      selectedClip && (selectedClip.type === 'audio' || selectedClip.type === 'video')
        ? selectedClip
        : clips.find((c) => c.type === 'audio' || c.type === 'video');
    if (!targetClip?.mediaId) {
      onShowToast('Select or add an audio/video clip first.', true);
      return;
    }
    const asset = assets.find((a) => a.id === targetClip.mediaId);
    if (!asset) return;
    setAiBusy(`export_${format}`);
    try {
      const buf = await decodeMediaAudio(asset.id, asset.url);
      if (!buf) throw new Error('No decodable audio in this clip.');
      const res = await exportProcessedAudio(buf, targetClip.audio, format);
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${targetClip.name.replace(/\.[^.]+$/, '')}.${res.ext}`;
      a.click();
      URL.revokeObjectURL(url);
      onShowToast(res.note || `Exported ${res.ext.toUpperCase()} audio`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Audio export failed', true);
    } finally {
      setAiBusy(null);
    }
  };

  const filteredAssets = assets.filter((a) => {
    if (mediaFolder !== 'All' && a.folder !== mediaFolder) return false;
    if (searchQuery.trim() && !a.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    return true;
  });

  const filteredEffects = EFFECT_PRESETS.filter((fx) => {
    if (activeTab === 'effects' && fx.category !== 'effect') return false;
    if (activeTab === 'filters' && fx.category !== 'filter') return false;
    const q = searchQuery.toLowerCase();
    return (
      !q ||
      fx.name.toLowerCase().includes(q) ||
      fx.nameAr.includes(searchQuery) ||
      fx.description.toLowerCase().includes(q)
    );
  });

  const exportSrtFile = () => {
    const captionClips = clips
      .filter((c) => c.type === 'caption' || c.type === 'text')
      .sort((a, b) => a.startTime - b.startTime);
    if (captionClips.length === 0) {
      onShowToast('No captions or text layers on timeline to export.', true);
      return;
    }
    const fmt = (s: number) => {
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const sec = Math.floor(s % 60);
      const ms = Math.floor((s % 1) * 1000);
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(
        2,
        '0'
      )},${String(ms).padStart(3, '0')}`;
    };
    const srt = captionClips
      .map(
        (c, i) =>
          `${i + 1}\n${fmt(c.startTime)} --> ${fmt(c.startTime + c.duration)}\n${
            c.textStyle?.text || c.name
          }\n`
      )
      .join('\n');
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'subtitles.srt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside className="w-[340px] shrink-0 bg-[#13101E] border-e border-white/[0.08] flex overflow-hidden select-none">
      {/* Vertical Icon Rail */}
      <nav className="w-16 shrink-0 bg-[#0F0C18] border-e border-white/[0.06] py-2 flex flex-col items-center gap-1 overflow-y-auto">
        {navItems.map((item) => (
          <button
            key={item.id}
            onClick={() => onChangeTab(item.id)}
            className={`w-14 py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
              activeTab === item.id
                ? 'bg-violet-600/25 text-violet-300'
                : 'text-slate-400 hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            {item.icon}
            <span className="truncate max-w-full">{item.label}</span>
          </button>
        ))}
      </nav>

      {/* Active Drawer Content */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Drawer Header + Search */}
        <div className="p-3 border-b border-white/[0.06] space-y-2 shrink-0">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-white">
              {navItems.find((n) => n.id === activeTab)?.label}
            </h2>
            {(activeTab === 'media' || activeTab === 'audio') && (
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-violet-600 hover:bg-violet-500 text-white rounded transition-colors"
              >
                <Upload className="w-3 h-3" />
                <span>{t(lang, 'importMedia')}</span>
              </button>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="video/*,image/*,audio/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                onImportFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />

          {(activeTab === 'media' || activeTab === 'effects' || activeTab === 'filters') && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute start-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(lang, 'searchEffects')}
                className="w-full bg-[#0C0A14] border border-white/[0.08] rounded-md ps-8 pe-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 outline-none focus:border-violet-500"
              />
            </div>
          )}
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {/* MEDIA TAB */}
          {activeTab === 'media' && (
            <>
              <div className="flex items-center gap-1 bg-[#0C0A14] p-1 rounded-md">
                {(['All', 'Samples', 'Imported'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setMediaFolder(f)}
                    className={`flex-1 py-1 text-[11px] font-medium rounded transition-colors ${
                      mediaFolder === f
                        ? 'bg-[#1B162B] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files?.length) onImportFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className="border border-dashed border-white/15 hover:border-violet-500/60 rounded-lg p-3 text-center cursor-pointer transition-colors bg-[#0F0C18]/60"
              >
                <Upload className="w-4 h-4 text-violet-400 mx-auto mb-1" />
                <p className="text-[11px] text-slate-400">{t(lang, 'emptyLibrary')}</p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {filteredAssets.map((asset) => (
                  <div
                    key={asset.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/x-pvs-media', asset.id);
                    }}
                    className="group bg-[#1B162B] border border-white/[0.07] rounded-lg overflow-hidden hover:border-violet-500/50 transition-colors"
                  >
                    <div className="aspect-video bg-black relative overflow-hidden">
                      {asset.thumbnailUrl ? (
                        <img
                          src={asset.thumbnailUrl}
                          alt={asset.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-[#161028] text-violet-300">
                          {asset.type === 'audio' ? (
                            <AudioWaveform className="w-6 h-6" />
                          ) : asset.type === 'video' ? (
                            <Film className="w-6 h-6" />
                          ) : (
                            <ImageIcon className="w-6 h-6" />
                          )}
                        </div>
                      )}
                      <span className="absolute bottom-1 end-1 bg-black/75 text-[10px] font-mono tabular-nums text-white px-1.5 py-0.5 rounded">
                        {asset.duration.toFixed(1)}s
                      </span>
                      <div className="absolute top-1 end-1 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        {(asset.type === 'image' || asset.type === 'video') && (
                          <button
                            onClick={() => onAddOverlayAsset(asset)}
                            title="Add as Overlay Track"
                            className="w-6 h-6 rounded bg-fuchsia-600 hover:bg-fuchsia-500 text-white flex items-center justify-center"
                          >
                            <Layers className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => onAddAssetToTimeline(asset)}
                          title="Add to Main Timeline"
                          className="w-6 h-6 rounded bg-violet-600 hover:bg-violet-500 text-white flex items-center justify-center"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="p-2 space-y-0.5">
                      {renamingId === asset.id ? (
                        <input
                          autoFocus
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => {
                            if (renameDraft.trim()) onRenameAsset(asset.id, renameDraft.trim());
                            setRenamingId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              if (renameDraft.trim()) onRenameAsset(asset.id, renameDraft.trim());
                              setRenamingId(null);
                            }
                          }}
                          className="w-full bg-[#0C0A14] border border-violet-500 text-[11px] text-white px-1 rounded outline-none"
                        />
                      ) : (
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-medium text-slate-200 truncate">
                            {asset.name}
                          </span>
                          <button
                            onClick={() => {
                              setRenamingId(asset.id);
                              setRenameDraft(asset.name);
                            }}
                            className="text-slate-500 hover:text-white shrink-0"
                            title="Rename"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      <div className="text-[10px] font-mono tabular-nums text-slate-500 truncate">
                        {asset.width > 0 ? `${asset.width}x${asset.height} · ` : ''}
                        {formatBytes(asset.size)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* DEDICATED PROMINENT BACKGROUND REMOVAL TAB */}
          {activeTab === 'bgRemoval' && (
            <div className="space-y-3.5">
              {/* Global Auto-Enable Setting */}
              <div className="bg-[#1B162B] border border-violet-500/25 rounded-lg p-2.5 space-y-2">
                <button
                  onClick={onToggleAutoBgRemoval}
                  className="w-full flex items-center justify-between gap-2 text-start"
                >
                  <span className="text-[11px] font-semibold text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <span>{t(lang, 'autoBgOnImport')}</span>
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded font-semibold shrink-0 ${
                      autoBgRemoval
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-white/10 text-slate-400'
                    }`}
                  >
                    {autoBgRemoval ? t(lang, 'activeBadge') : t(lang, 'inactiveBadge')}
                  </span>
                </button>
                {visualClips.some((c) => !c.chromaKey.aiBackgroundRemoval) && (
                  <button
                    onClick={onEnableBgRemovalAllClips}
                    className="w-full py-1.5 px-2 bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/35 text-violet-200 rounded text-[11px] font-medium transition-colors"
                  >
                    {t(lang, 'enableAllClips')}
                  </button>
                )}
              </div>

              {!activeBgClip ? (
                <div className="p-4 bg-[#1B162B] border border-violet-500/25 rounded-lg text-center space-y-2.5">
                  <Eraser className="w-6 h-6 text-violet-400 mx-auto" />
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {lang === 'ar'
                      ? 'أضف مقطع فيديو أو صورة إلى المخطط الزمني أولاً لإزالة خلفيته.'
                      : 'Add a video or image clip to the timeline first to remove its background.'}
                  </p>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-2 bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium rounded-md flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{t(lang, 'importMedia')}</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Target Clip Picker */}
                  <div className="bg-[#1B162B] border border-white/[0.08] rounded-lg p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>{lang === 'ar' ? 'المقطع المحدد' : 'Target Clip'}</span>
                      <select
                        value={activeBgClip.id}
                        onChange={(e) => onSelectClip(e.target.value)}
                        className="bg-[#0C0A14] border border-white/10 rounded px-2 py-1 text-[11px] text-white max-w-[165px]"
                      >
                        {visualClips.map((vc) => (
                          <option key={vc.id} value={vc.id}>
                            {vc.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Main AI Toggle */}
                    <button
                      onClick={() =>
                        onUpdateClip(activeBgClip.id, {
                          chromaKey: {
                            ...activeBgClip.chromaKey,
                            aiBackgroundRemoval: !activeBgClip.chromaKey.aiBackgroundRemoval,
                          },
                        })
                      }
                      className={`w-full py-2.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-between transition-colors ${
                        activeBgClip.chromaKey.aiBackgroundRemoval
                          ? 'bg-violet-600 text-white shadow-sm shadow-violet-600/30'
                          : 'bg-[#0C0A14] border border-violet-500/40 text-violet-200 hover:bg-violet-600/20'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Eraser className="w-4 h-4" />
                        <span>{t(lang, 'enableBgRemoval')}</span>
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/25">
                        {activeBgClip.chromaKey.aiBackgroundRemoval
                          ? lang === 'ar'
                            ? 'مفعّل'
                            : 'ON'
                          : lang === 'ar'
                          ? 'إيقاف'
                          : 'OFF'}
                      </span>
                    </button>

                    <div className="grid grid-cols-1 gap-1.5">
                      <button
                        onClick={() => {
                          setBgModalInitialBrush('none');
                          setBgPreviewOpen(true);
                        }}
                        className="w-full py-1.5 px-3 bg-white/[0.07] hover:bg-white/[0.12] text-white rounded-md text-[11px] font-medium flex items-center justify-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5 text-violet-300" />
                        <span>{t(lang, 'previewApplyBg')}</span>
                      </button>
                      <button
                        onClick={() => {
                          setBgModalInitialBrush('restore');
                          setBgPreviewOpen(true);
                        }}
                        className="w-full py-1.5 px-3 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-200 rounded-md text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Brush className="w-3.5 h-3.5 text-emerald-300" />
                        <span>{t(lang, 'brushTouchUp')}</span>
                      </button>
                    </div>

                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-end">
                        <button
                          onClick={() =>
                            onUpdateClip(activeBgClip.id, {
                              chromaKey: {
                                ...activeBgClip.chromaKey,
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
                        const rawVal = Number(activeBgClip.chromaKey[field] ?? fallback);
                        return (
                          <label key={field} className="block space-y-0.5">
                            <div className="flex justify-between text-[10px] text-slate-300">
                              <span>{label}</span>
                              <span className="font-mono tabular-nums text-violet-300">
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
                                onUpdateClip(activeBgClip.id, {
                                  chromaKey: {
                                    ...activeBgClip.chromaKey,
                                    aiBackgroundRemoval: true,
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
                  </div>

                  {/* Upload Image or Video Background from Device */}
                  <div className="bg-[#1B162B] border border-white/[0.08] rounded-lg p-2.5 space-y-2.5">
                    <span className="text-[11px] font-semibold text-white block">
                      {t(lang, 'uploadBgDevice')}
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => bgFileInputRef.current?.click()}
                        className="py-2 px-2 border border-dashed border-violet-500/50 hover:border-violet-400 bg-violet-600/15 hover:bg-violet-600/25 rounded-lg text-[11px] font-medium text-violet-100 flex items-center justify-center gap-1.5 transition-colors text-center"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-violet-300 shrink-0" />
                        <span className="truncate">{t(lang, 'uploadImageBg')}</span>
                      </button>
                      <label className="py-2 px-2 border border-dashed border-violet-500/50 hover:border-violet-400 bg-violet-600/15 hover:bg-violet-600/25 rounded-lg text-[11px] font-medium text-violet-100 flex items-center justify-center gap-1.5 cursor-pointer transition-colors text-center">
                        <Film className="w-3.5 h-3.5 text-violet-300 shrink-0" />
                        <span className="truncate">{t(lang, 'uploadVideoBg')}</span>
                        <input
                          type="file"
                          accept="video/*"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (!f) return;
                            const uploaded = await onUploadBgVideo(f);
                            if (uploaded) {
                              onUpdateClip(activeBgClip.id, {
                                chromaKey: {
                                  ...activeBgClip.chromaKey,
                                  aiBackgroundRemoval: true,
                                  bgReplaceType: 'video',
                                  bgReplaceVideoId: uploaded.id,
                                },
                              });
                              onShowToast(
                                lang === 'ar'
                                  ? 'تم تعيين خلفية الفيديو من جهازك'
                                  : 'Video background applied from device'
                              );
                            }
                          }}
                        />
                      </label>
                    </div>
                    <input
                      ref={bgFileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          const uploaded = await onUploadBgImage(f);
                          if (uploaded) {
                            onUpdateClip(activeBgClip.id, {
                              chromaKey: {
                                ...activeBgClip.chromaKey,
                                aiBackgroundRemoval: true,
                                bgReplaceType: 'image',
                                bgReplaceImageId: uploaded.id,
                              },
                            });
                            onShowToast(
                              lang === 'ar'
                                ? 'تم تعيين صورة الخلفية من جهازك'
                                : 'Image background applied from device'
                            );
                          }
                        }
                        e.target.value = '';
                      }}
                    />

                    {customDeviceImages.length > 0 && (
                      <div className="space-y-1">
                        <span className="text-[10px] text-slate-400 block">
                          {t(lang, 'imageBg')}
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {customDeviceImages.map((img) => {
                            const selected =
                              activeBgClip.chromaKey.bgReplaceType === 'image' &&
                              activeBgClip.chromaKey.bgReplaceImageId === img.id;
                            return (
                              <button
                                key={img.id}
                                onClick={() =>
                                  onUpdateClip(activeBgClip.id, {
                                    chromaKey: {
                                      ...activeBgClip.chromaKey,
                                      aiBackgroundRemoval: true,
                                      bgReplaceType: 'image',
                                      bgReplaceImageId: img.id,
                                    },
                                  })
                                }
                                className={`rounded overflow-hidden border transition-all ${
                                  selected
                                    ? 'border-violet-400 ring-2 ring-violet-500/40'
                                    : 'border-white/10 hover:border-white/30'
                                }`}
                              >
                                <img
                                  src={img.url}
                                  alt={img.name}
                                  referrerPolicy="no-referrer"
                                  className="h-11 w-full object-cover"
                                />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {assets.some((a) => a.type === 'video' && a.id !== activeBgClip.mediaId) && (
                      <div className="space-y-1">
                        <span className="text-[10px] text-slate-400 block">
                          {t(lang, 'videoBg')}
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {assets
                            .filter((a) => a.type === 'video' && a.id !== activeBgClip.mediaId)
                            .slice(0, 4)
                            .map((vid) => (
                              <button
                                key={vid.id}
                                onClick={() =>
                                  onUpdateClip(activeBgClip.id, {
                                    chromaKey: {
                                      ...activeBgClip.chromaKey,
                                      aiBackgroundRemoval: true,
                                      bgReplaceType: 'video',
                                      bgReplaceVideoId: vid.id,
                                    },
                                  })
                                }
                                className={`p-1.5 rounded border text-start flex items-center gap-1.5 text-[10px] truncate ${
                                  activeBgClip.chromaKey.bgReplaceType === 'video' &&
                                  activeBgClip.chromaKey.bgReplaceVideoId === vid.id
                                    ? 'border-violet-400 bg-violet-500/20 text-white'
                                    : 'border-white/10 bg-[#0C0A14] text-slate-300 hover:border-white/30'
                                }`}
                              >
                                <Film className="w-3 h-3 text-violet-400 shrink-0" />
                                <span className="truncate">{vid.name}</span>
                              </button>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Transparent & Solid Color Swatches */}
                  <div className="bg-[#1B162B] border border-white/[0.08] rounded-lg p-2.5 space-y-2">
                    <span className="text-[11px] font-semibold text-white block">
                      {t(lang, 'solidColors')}
                    </span>
                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        title={t(lang, 'transparentBg')}
                        onClick={() =>
                          onUpdateClip(activeBgClip.id, {
                            chromaKey: {
                              ...activeBgClip.chromaKey,
                              aiBackgroundRemoval: true,
                              bgReplaceType: 'transparent',
                            },
                          })
                        }
                        className={`h-7 flex-1 rounded border text-[10px] text-white font-medium ${
                          activeBgClip.chromaKey.bgReplaceType === 'transparent'
                            ? 'border-violet-400 ring-2 ring-violet-500/40'
                            : 'border-white/15'
                        }`}
                        style={{
                          backgroundImage:
                            'linear-gradient(45deg, #27203a 25%, transparent 25%), linear-gradient(-45deg, #27203a 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #27203a 75%), linear-gradient(-45deg, transparent 75%, #27203a 75%)',
                          backgroundSize: '8px 8px',
                        }}
                      >
                        {t(lang, 'transparentBg')}
                      </button>
                      {['#5B21B6', '#09090B', '#F8FAFC', '#00B140'].map((col) => (
                        <button
                          key={col}
                          onClick={() =>
                            onUpdateClip(activeBgClip.id, {
                              chromaKey: {
                                ...activeBgClip.chromaKey,
                                aiBackgroundRemoval: true,
                                bgReplaceType: 'color',
                                bgReplaceColor: col,
                              },
                            })
                          }
                          className={`w-7 h-7 rounded border shrink-0 ${
                            activeBgClip.chromaKey.bgReplaceType === 'color' &&
                            activeBgClip.chromaKey.bgReplaceColor?.toLowerCase() ===
                              col.toLowerCase()
                              ? 'border-violet-400 ring-2 ring-violet-500/40'
                              : 'border-white/20'
                          }`}
                          style={{ backgroundColor: col }}
                        />
                      ))}
                      <input
                        type="color"
                        value={activeBgClip.chromaKey.bgReplaceColor || '#5B21B6'}
                        onChange={(e) =>
                          onUpdateClip(activeBgClip.id, {
                            chromaKey: {
                              ...activeBgClip.chromaKey,
                              aiBackgroundRemoval: true,
                              bgReplaceType: 'color',
                              bgReplaceColor: e.target.value,
                            },
                          })
                        }
                        className="w-7 h-7 bg-transparent border-0 cursor-pointer shrink-0"
                        title="Custom Color"
                      />
                    </div>
                  </div>

                  {/* Suggested Backgrounds Grid */}
                  <div className="bg-[#1B162B] border border-white/[0.08] rounded-lg p-2.5 space-y-2">
                    <span className="text-[11px] font-semibold text-white block">
                      {t(lang, 'suggestedBgs')}
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {SUGGESTED_BACKGROUNDS.map((bg) => {
                        const isActive =
                          (bg.kind === 'gradient' &&
                            activeBgClip.chromaKey.bgReplaceType === 'gradient' &&
                            activeBgClip.chromaKey.bgReplaceGradientId === bg.id) ||
                          (bg.kind === 'image' &&
                            activeBgClip.chromaKey.bgReplaceType === 'image' &&
                            activeBgClip.chromaKey.bgReplaceImageId === bg.sampleAssetId);
                        return (
                          <button
                            key={bg.id}
                            onClick={() => {
                              if (bg.kind === 'gradient') {
                                onUpdateClip(activeBgClip.id, {
                                  chromaKey: {
                                    ...activeBgClip.chromaKey,
                                    aiBackgroundRemoval: true,
                                    bgReplaceType: 'gradient',
                                    bgReplaceGradientId: bg.id,
                                  },
                                });
                              } else if (bg.sampleAssetId) {
                                onUpdateClip(activeBgClip.id, {
                                  chromaKey: {
                                    ...activeBgClip.chromaKey,
                                    aiBackgroundRemoval: true,
                                    bgReplaceType: 'image',
                                    bgReplaceImageId: bg.sampleAssetId,
                                  },
                                });
                              }
                            }}
                            className={`rounded-md overflow-hidden border text-start transition-all ${
                              isActive
                                ? 'border-violet-400 ring-2 ring-violet-500/40'
                                : 'border-white/10 hover:border-white/30'
                            }`}
                          >
                            <div
                              className="h-11 w-full bg-cover bg-center"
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
                            <div className="px-1.5 py-1 bg-[#0C0A14] text-[9px] text-slate-200 truncate">
                              {lang === 'ar' ? bg.nameAr : bg.name}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>


                  {/* Green Screen / Chroma Key */}
                  <div className="bg-[#1B162B] border border-white/[0.08] rounded-lg p-2.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-white">
                        {t(lang, 'chromaKey')}
                      </span>
                      <input
                        type="checkbox"
                        checked={activeBgClip.chromaKey.enabled}
                        onChange={(e) =>
                          onUpdateClip(activeBgClip.id, {
                            chromaKey: {
                              ...activeBgClip.chromaKey,
                              enabled: e.target.checked,
                            },
                          })
                        }
                        className="accent-violet-500"
                      />
                    </div>
                    {activeBgClip.chromaKey.enabled && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>{lang === 'ar' ? 'لون الكروما' : 'Key Color'}</span>
                          <input
                            type="color"
                            value={activeBgClip.chromaKey.color}
                            onChange={(e) =>
                              onUpdateClip(activeBgClip.id, {
                                chromaKey: {
                                  ...activeBgClip.chromaKey,
                                  color: e.target.value,
                                },
                              })
                            }
                            className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                          />
                        </div>
                        <label className="block space-y-1">
                          <div className="flex justify-between text-[11px] text-slate-400">
                            <span>{lang === 'ar' ? 'درجة التشابه' : 'Similarity'}</span>
                            <span className="font-mono">{activeBgClip.chromaKey.similarity}</span>
                          </div>
                          <input
                            type="range"
                            min={5}
                            max={90}
                            value={activeBgClip.chromaKey.similarity}
                            onChange={(e) =>
                              onUpdateClip(activeBgClip.id, {
                                chromaKey: {
                                  ...activeBgClip.chromaKey,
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
                </>
              )}
            </div>
          )}

          {/* AUDIO TAB */}
          {activeTab === 'audio' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={onExtractAudio}
                  disabled={!selectedClip || selectedClip.type !== 'video'}
                  className="p-2 bg-[#1B162B] hover:bg-white/10 disabled:opacity-40 border border-white/[0.08] rounded-lg text-[11px] text-slate-200 flex flex-col items-center gap-1"
                >
                  <Music className="w-4 h-4 text-emerald-400" />
                  <span>{t(lang, 'extractAudio')}</span>
                </button>
                <button
                  onClick={handleSilenceDetect}
                  disabled={aiBusy === 'silence'}
                  className="p-2 bg-[#1B162B] hover:bg-white/10 border border-white/[0.08] rounded-lg text-[11px] text-slate-200 flex flex-col items-center gap-1"
                >
                  {aiBusy === 'silence' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
                  ) : (
                    <SlidersHorizontal className="w-4 h-4 text-amber-400" />
                  )}
                  <span>{t(lang, 'silenceDetect')}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleQuickExportAudio('wav')}
                  disabled={aiBusy === 'export_wav'}
                  className="py-1.5 px-2 bg-[#1B162B] hover:bg-white/10 border border-white/[0.08] rounded text-[11px] text-slate-200 flex items-center justify-center gap-1"
                >
                  <Download className="w-3 h-3 text-emerald-400" />
                  <span>Export WAV</span>
                </button>
                <button
                  onClick={() => handleQuickExportAudio('mp3')}
                  disabled={aiBusy === 'export_mp3'}
                  className="py-1.5 px-2 bg-[#1B162B] hover:bg-white/10 border border-white/[0.08] rounded text-[11px] text-slate-200 flex items-center justify-center gap-1"
                >
                  <Download className="w-3 h-3 text-violet-300" />
                  <span>Export MP3</span>
                </button>
              </div>

              {silenceSegments.length > 0 && (
                <div className="bg-[#0F0C18] border border-white/[0.08] rounded-lg p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-white">
                      Silent Regions ({silenceSegments.length})
                    </span>
                    {selectedClip && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            const cuts = silenceSegments.flatMap((s) => [s.start, s.end]);
                            onSplitClipAtTimestamps(selectedClip.id, cuts);
                          }}
                          className="text-violet-300 hover:underline"
                        >
                          Split
                        </button>
                        <button
                          onClick={() => {
                            onRemoveSilences(selectedClip.id, silenceSegments);
                            setSilenceSegments([]);
                          }}
                          className="text-emerald-400 hover:underline font-medium"
                        >
                          Remove All
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {silenceSegments.map((seg, i) => (
                      <div key={i} className="text-[10px] font-mono text-slate-400 flex justify-between">
                        <span>
                          {seg.start.toFixed(2)}s – {seg.end.toFixed(2)}s
                        </span>
                        <span>{seg.duration.toFixed(2)}s</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-slate-400">Audio Clips</span>
                {assets.filter((a) => a.type === 'audio').length === 0 ? (
                  <p className="text-[11px] text-slate-500 py-2">
                    Import MP3/WAV audio files or generate AI Voiceover in AI Studio.
                  </p>
                ) : (
                  assets
                    .filter((a) => a.type === 'audio')
                    .map((audio) => (
                      <div
                        key={audio.id}
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData('application/x-pvs-media', audio.id)}
                        className="p-2 bg-[#1B162B] border border-white/[0.07] rounded-lg flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs text-white truncate">{audio.name}</div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {audio.duration.toFixed(1)}s
                          </div>
                        </div>
                        <button
                          onClick={() => onAddAssetToTimeline(audio)}
                          className="p-1.5 bg-violet-600 hover:bg-violet-500 text-white rounded"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                )}
              </div>
            </div>
          )}

          {/* TEXT TAB */}
          {activeTab === 'text' && (
            <div className="space-y-2.5">
              <button
                onClick={() => onAddTextClip(TEXT_PRESETS[0].style, 'Title Layer', 4)}
                className="w-full py-2 px-3 bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium rounded-md flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t(lang, 'addTextLayer')}</span>
              </button>

              {TEXT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  onClick={() =>
                    onAddTextClip(preset.style, lang === 'ar' ? preset.nameAr : preset.name, 4)
                  }
                  className="w-full p-3 bg-[#1B162B] hover:bg-white/[0.08] border border-white/[0.07] rounded-lg text-start space-y-1 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-white">
                      {lang === 'ar' ? preset.nameAr : preset.name}
                    </span>
                    <Plus className="w-3.5 h-3.5 text-slate-400" />
                  </div>
                  <div
                    dir={preset.style.rtl ? 'rtl' : 'ltr'}
                    style={{ fontFamily: preset.style.fontFamily }}
                    className="text-xs text-slate-400 truncate"
                  >
                    {preset.style.text}
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* STICKERS TAB */}
          {activeTab === 'stickers' && (
            <div className="grid grid-cols-2 gap-2">
              {STICKER_PRESETS.map((st) => (
                <button
                  key={st.id}
                  onClick={() => onAddStickerClip(st.id, lang === 'ar' ? st.labelAr : st.label)}
                  className="p-3 bg-[#1B162B] hover:bg-white/[0.08] border border-white/[0.07] rounded-lg flex flex-col items-center gap-1.5 text-center transition-colors"
                >
                  <div
                    className="w-8 h-8 rounded-md flex items-center justify-center border border-white/10"
                    style={{ color: st.color }}
                  >
                    <Sticker className="w-4 h-4" />
                  </div>
                  <span className="text-[11px] font-medium text-slate-200">
                    {lang === 'ar' ? st.labelAr : st.label}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* EFFECTS & FILTERS TABS */}
          {(activeTab === 'effects' || activeTab === 'filters') && (
            <div className="space-y-2">
              {!selectedClip && (
                <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded p-2">
                  Select a video or image clip on the timeline to apply{' '}
                  {activeTab === 'effects' ? 'effects' : 'color filters'}.
                </p>
              )}
              {filteredEffects.map((fx) => (
                <button
                  key={fx.id}
                  disabled={!selectedClip || selectedClip.type === 'audio'}
                  onClick={() => onApplyEffectPatch(fx.patch)}
                  className="w-full p-2.5 bg-[#1B162B] hover:bg-white/[0.08] disabled:opacity-45 border border-white/[0.07] rounded-lg text-start transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-white">
                      {lang === 'ar' ? fx.nameAr : fx.name}
                    </span>
                    <Plus className="w-3.5 h-3.5 text-violet-300" />
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">{fx.description}</p>
                </button>
              ))}
            </div>
          )}

          {/* TRANSITIONS TAB */}
          {activeTab === 'transitions' && (
            <div className="space-y-2">
              {!selectedClip && (
                <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded p-2">
                  Select any visual clip on the timeline to apply a free transition.
                </p>
              )}
              {TRANSITION_PRESETS.map((tr) => (
                <button
                  key={tr.id}
                  disabled={!selectedClip || selectedClip.type === 'audio'}
                  onClick={() => onApplyTransition({ type: tr.id, duration: tr.duration })}
                  className={`w-full p-2.5 border rounded-lg text-start flex items-center justify-between transition-colors disabled:opacity-45 ${
                    selectedClip?.transitionIn.type === tr.id
                      ? 'bg-violet-500/20 border-violet-500/60 text-white'
                      : 'bg-[#1B162B] border-white/[0.07] text-slate-200 hover:bg-white/[0.08]'
                  }`}
                >
                  <span className="text-xs font-medium">{lang === 'ar' ? tr.nameAr : tr.name}</span>
                  <span className="text-[10px] font-mono text-slate-400">{tr.duration}s</span>
                </button>
              ))}
            </div>
          )}

          {/* CAPTIONS TAB */}
          {activeTab === 'captions' && (
            <div className="space-y-3">
              <button
                onClick={handleGenerateCaptions}
                disabled={aiBusy === 'captions'}
                className="w-full py-2 px-3 bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white text-xs font-medium rounded-md flex items-center justify-center gap-2"
              >
                {aiBusy === 'captions' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Captions className="w-4 h-4" />
                )}
                <span>{t(lang, 'autoCaptions')}</span>
              </button>

              <div className="bg-[#1B162B] border border-white/[0.07] rounded-lg p-2.5 space-y-2">
                <span className="text-[11px] font-medium text-slate-300 block">
                  Add Subtitle at Playhead ({currentTime.toFixed(1)}s)
                </span>
                <textarea
                  rows={2}
                  dir={lang === 'ar' ? 'rtl' : 'ltr'}
                  value={manualCaptionText}
                  onChange={(e) => setManualCaptionText(e.target.value)}
                  placeholder="Enter subtitle text (Arabic or English)..."
                  className="w-full bg-[#0C0A14] border border-white/10 rounded p-2 text-xs text-white outline-none"
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      if (!manualCaptionText.trim()) return;
                      onAddCaptions(
                        [{ startTime: 0, endTime: 3, text: manualCaptionText.trim() }],
                        currentTime
                      );
                      setManualCaptionText('');
                    }}
                    className="flex-1 py-1.5 bg-white/10 hover:bg-white/15 text-xs text-white rounded"
                  >
                    Add Subtitle
                  </button>
                  <button
                    onClick={exportSrtFile}
                    className="py-1.5 px-2.5 bg-white/[0.06] hover:bg-white/10 text-xs text-slate-200 rounded"
                  >
                    Export .SRT
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-[11px] text-slate-400">Subtitle Timing & Position</span>
                {clips
                  .filter((c) => c.type === 'caption')
                  .sort((a, b) => a.startTime - b.startTime)
                  .map((cap) => (
                    <div
                      key={cap.id}
                      className="p-2.5 bg-[#0F0C18] border border-white/[0.06] rounded text-xs space-y-2"
                    >
                      <input
                        value={cap.textStyle?.text || ''}
                        dir={cap.textStyle?.rtl ? 'rtl' : 'ltr'}
                        onChange={(e) =>
                          onUpdateClip(cap.id, {
                            name: e.target.value.slice(0, 24) || 'Caption',
                            textStyle: { ...cap.textStyle!, text: e.target.value },
                          })
                        }
                        className="w-full bg-[#1B162B] border border-white/10 rounded px-2 py-1 text-xs text-white"
                      />
                      <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                        <label className="space-y-0.5">
                          <span className="text-slate-500">Start (s)</span>
                          <input
                            type="number"
                            min={0}
                            step={0.1}
                            value={Number(cap.startTime.toFixed(1))}
                            onChange={(e) =>
                              onUpdateClip(cap.id, {
                                startTime: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-full bg-[#1B162B] border border-white/10 rounded px-1.5 py-0.5 font-mono text-white"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-slate-500">Dur (s)</span>
                          <input
                            type="number"
                            min={0.3}
                            step={0.1}
                            value={Number(cap.duration.toFixed(1))}
                            onChange={(e) =>
                              onUpdateClip(cap.id, {
                                duration: Math.max(0.3, Number(e.target.value) || 0.5),
                              })
                            }
                            className="w-full bg-[#1B162B] border border-white/10 rounded px-1.5 py-0.5 font-mono text-white"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-slate-500">Pos Y%</span>
                          <input
                            type="number"
                            min={-45}
                            max={45}
                            step={2}
                            value={Math.round(cap.y)}
                            onChange={(e) =>
                              onUpdateClip(cap.id, { y: Number(e.target.value) || 0 })
                            }
                            className="w-full bg-[#1B162B] border border-white/10 rounded px-1.5 py-0.5 font-mono text-white"
                          />
                        </label>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* AI STUDIO TAB */}
          {activeTab === 'ai' && (
            <div className="space-y-4">
              {/* 1. AI Voiceover (TTS) */}
              <div className="bg-[#1B162B] border border-white/[0.07] rounded-lg p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Mic className="w-3.5 h-3.5 text-violet-400" />
                  <span>{t(lang, 'generateVoice')}</span>
                </div>
                <textarea
                  rows={2}
                  dir={lang === 'ar' ? 'rtl' : 'ltr'}
                  value={ttsText}
                  onChange={(e) => setTtsText(e.target.value)}
                  placeholder="Write narration text to generate studio speech..."
                  className="w-full bg-[#0C0A14] border border-white/10 rounded p-2 text-xs text-white outline-none"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={ttsVoice}
                    onChange={(e) => setTtsVoice(e.target.value)}
                    className="bg-[#0C0A14] border border-white/10 rounded px-2 py-1 text-[11px] text-white"
                  >
                    <option value="Kore">Kore (Balanced)</option>
                    <option value="Puck">Puck (Energetic)</option>
                    <option value="Charon">Charon (Deep)</option>
                    <option value="Fenrir">Fenrir (Cinema)</option>
                    <option value="Zephyr">Zephyr (Bright)</option>
                  </select>
                  <input
                    value={ttsStyle}
                    onChange={(e) => setTtsStyle(e.target.value)}
                    placeholder="Delivery style"
                    className="bg-[#0C0A14] border border-white/10 rounded px-2 py-1 text-[11px] text-white"
                  />
                </div>
                <button
                  onClick={handleGenerateTts}
                  disabled={aiBusy === 'tts' || !ttsText.trim()}
                  className="w-full py-1.5 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-medium rounded flex items-center justify-center gap-1.5"
                >
                  {aiBusy === 'tts' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Generate Speech Clip</span>
                </button>
              </div>

              {/* 2. Smart Frame Reframe & Editing Tips */}
              <div className="bg-[#1B162B] border border-white/[0.07] rounded-lg p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Wand2 className="w-3.5 h-3.5 text-amber-400" />
                  <span>{t(lang, 'smartAnalyze')}</span>
                </div>
                <button
                  onClick={handleAnalyzeFrame}
                  disabled={aiBusy === 'analyze'}
                  className="w-full py-1.5 bg-white/10 hover:bg-white/15 text-white text-xs font-medium rounded flex items-center justify-center gap-1.5"
                >
                  {aiBusy === 'analyze' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Analyze Current Frame</span>
                </button>

                {smartAnalysis && (
                  <div className="space-y-2 pt-1 text-[11px]">
                    <ul className="space-y-1 text-slate-300 list-disc ps-4">
                      {smartAnalysis.suggestions.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                    {selectedClip && selectedClip.type !== 'audio' && (
                      <button
                        onClick={() =>
                          onApplySmartReframe(
                            Math.round(-smartAnalysis.focalPoint.x * 40),
                            Math.round(-smartAnalysis.focalPoint.y * 40),
                            smartAnalysis.focalPoint.recommendedScale,
                            smartAnalysis.colorAdjustments
                          )
                        }
                        className="w-full py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-xs font-medium"
                      >
                        Apply Auto-Reframe & Grade
                      </button>
                    )}
                    <button
                      onClick={() =>
                        onAddTextClip(
                          { ...TEXT_PRESETS[0].style, text: smartAnalysis.suggestedTitle },
                          smartAnalysis.suggestedTitle,
                          4
                        )
                      }
                      className="w-full py-1 bg-white/[0.06] hover:bg-white/10 text-slate-200 rounded text-[11px]"
                    >
                      Add Suggested Title: "{smartAnalysis.suggestedTitle}"
                    </button>
                  </div>
                )}
              </div>

              {/* 3. AI Scene Detection */}
              <div className="bg-[#1B162B] border border-white/[0.07] rounded-lg p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Scissors className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{t(lang, 'sceneDetect')}</span>
                </div>
                <button
                  onClick={handleSceneDetect}
                  disabled={aiBusy === 'scene' || !selectedClip || selectedClip.type !== 'video'}
                  className="w-full py-1.5 bg-white/10 hover:bg-white/15 disabled:opacity-45 text-white text-xs font-medium rounded flex items-center justify-center gap-1.5"
                >
                  {aiBusy === 'scene' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Detect Cuts in Selected Video</span>
                </button>
                {detectedCuts.length > 0 && selectedClip && (
                  <div className="space-y-1.5">
                    {detectedCuts.map((cut, idx) => (
                      <div key={idx} className="text-[11px] flex justify-between text-slate-300">
                        <span>{cut.label}</span>
                        <span className="font-mono text-amber-400">{cut.timestamp.toFixed(2)}s</span>
                      </div>
                    ))}
                    <button
                      onClick={() =>
                        onSplitClipAtTimestamps(
                          selectedClip.id,
                          detectedCuts.map((c) => c.timestamp)
                        )
                      }
                      className="w-full py-1.5 bg-violet-600 hover:bg-violet-500 text-white rounded text-xs"
                    >
                      Split Clip at Detected Cuts
                    </button>
                  </div>
                )}
              </div>

              {/* 4. Script Writing Assistant */}
              <div className="bg-[#1B162B] border border-white/[0.07] rounded-lg p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Type className="w-3.5 h-3.5 text-violet-400" />
                  <span>{t(lang, 'scriptAssistant')}</span>
                </div>
                <input
                  value={scriptTopic}
                  onChange={(e) => setScriptTopic(e.target.value)}
                  placeholder="Video topic (e.g. Alpine expedition trailer)"
                  className="w-full bg-[#0C0A14] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  value={scriptTone}
                  onChange={(e) => setScriptTone(e.target.value)}
                  placeholder="Tone"
                  className="w-full bg-[#0C0A14] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  onClick={handleGenerateScript}
                  disabled={aiBusy === 'script' || !scriptTopic.trim()}
                  className="w-full py-1.5 bg-white/10 hover:bg-white/15 disabled:opacity-45 text-white text-xs font-medium rounded flex items-center justify-center gap-1.5"
                >
                  {aiBusy === 'script' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Write Script</span>
                </button>
                {scriptResult && (
                  <div className="space-y-2 pt-1 text-[11px] max-h-44 overflow-y-auto">
                    <div className="font-semibold text-white">{scriptResult.title}</div>
                    {scriptResult.scenes.map((sc) => (
                      <div key={sc.sceneNumber} className="p-2 bg-[#0C0A14] rounded space-y-1">
                        <div className="text-violet-300 font-mono">
                          Scene {sc.sceneNumber} · {sc.durationSeconds}s
                        </div>
                        <div className="text-slate-300">{sc.voiceover}</div>
                        <button
                          onClick={() =>
                            onAddTextClip(
                              {
                                ...TEXT_PRESETS[lang === 'ar' ? 1 : 2].style,
                                text: sc.onScreenText,
                              },
                              `Scene ${sc.sceneNumber}`,
                              sc.durationSeconds
                            )
                          }
                          className="text-amber-400 hover:underline"
                        >
                          + Add Title "{sc.onScreenText}"
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 5. AI Storyboard & Scene Planner */}
              <div className="bg-[#1B162B] border border-white/[0.07] rounded-lg p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Clapperboard className="w-3.5 h-3.5 text-rose-400" />
                  <span>{t(lang, 'storyboardGen')}</span>
                </div>
                <input
                  value={storyboardConcept}
                  onChange={(e) => setStoryboardConcept(e.target.value)}
                  placeholder="Concept (e.g. Cinema lens commercial)"
                  className="w-full bg-[#0C0A14] border border-white/10 rounded px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  onClick={handleGenerateStoryboard}
                  disabled={aiBusy === 'storyboard' || !storyboardConcept.trim()}
                  className="w-full py-1.5 bg-white/10 hover:bg-white/15 disabled:opacity-45 text-white text-xs font-medium rounded flex items-center justify-center gap-1.5"
                >
                  {aiBusy === 'storyboard' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Plan Shots & Storyboard</span>
                </button>
                {storyboardResult && (
                  <div className="space-y-2 pt-1 text-[11px] max-h-48 overflow-y-auto">
                    <div className="text-slate-300">{storyboardResult.pacingNote}</div>
                    <button
                      onClick={() => {
                        let cursor = currentTime;
                        storyboardResult.shots.forEach((sh) => {
                          onAddTextClip(
                            {
                              ...TEXT_PRESETS[lang === 'ar' ? 1 : 0].style,
                              text: `${sh.shotType}\n${sh.captionOverlay}`,
                              fontSize: 44,
                            },
                            `Shot ${sh.shotNumber}: ${sh.shotType}`,
                            Math.max(2, sh.durationSeconds),
                            cursor
                          );
                          cursor += Math.max(2, sh.durationSeconds);
                        });
                        onShowToast('Storyboard shots inserted onto timeline');
                      }}
                      className="w-full py-1.5 bg-violet-600 hover:bg-violet-500 text-white rounded text-xs font-medium"
                    >
                      Insert All Shots to Timeline
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {bgPreviewOpen && activeBgClip && (
        <BgRemovalPreviewModal
          lang={lang}
          clip={activeBgClip}
          assets={assets}
          initialLocalTime={Math.max(0, Math.min(activeBgClip.duration, currentTime - activeBgClip.startTime))}
          initialBrushMode={bgModalInitialBrush}
          onClose={() => setBgPreviewOpen(false)}
          onUploadBgImage={onUploadBgImage}
          onUploadBgVideo={onUploadBgVideo}
          onApply={(patch) => {
            onUpdateClip(activeBgClip.id, {
              chromaKey: { ...activeBgClip.chromaKey, ...patch },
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
