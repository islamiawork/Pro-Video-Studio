import React, { useRef, useState } from 'react';
import {
  Copy,
  Eraser,
  Eye,
  EyeOff,
  Film,
  GitMerge,
  Layers,
  Lock,
  Magnet,
  Music,
  Plus,
  Scissors,
  Snowflake,
  Trash2,
  Type,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Language, MediaAsset, TimelineClip, Track, TrackType } from '../types/editor';
import { t } from '../i18n/translations';

interface TimelineProps {
  lang: Language;
  tracks: Track[];
  clips: TimelineClip[];
  assets: MediaAsset[];
  currentTime: number;
  totalDuration: number;
  selectedClipId: string | null;
  zoomPxPerSec: number;
  snapEnabled: boolean;
  onZoomChange: (px: number) => void;
  onToggleSnap: () => void;
  onSeek: (time: number) => void;
  onSelectClip: (clipId: string | null) => void;
  onMoveClip: (clipId: string, newStartTime: number, newTrackId: string) => void;
  onTrimClip: (clipId: string, edge: 'left' | 'right', deltaSec: number) => void;
  onSplitClip: () => void;
  onMergeNextClip: () => void;
  onDuplicateClip: () => void;
  onDeleteClip: () => void;
  onFreezeFrame: () => void;
  onExtractAudio: () => void;
  onOpenBgRemoval: () => void;
  onAddTrack: (type: TrackType) => void;
  onToggleTrackLock: (trackId: string) => void;
  onToggleTrackVisible: (trackId: string) => void;
  onToggleTrackMute: (trackId: string) => void;
  onDropMediaOnTrack: (mediaId: string, trackId: string, startTime: number) => void;
}

export const Timeline: React.FC<TimelineProps> = ({
  lang,
  tracks,
  clips,
  assets,
  currentTime,
  totalDuration,
  selectedClipId,
  zoomPxPerSec,
  snapEnabled,
  onZoomChange,
  onToggleSnap,
  onSeek,
  onSelectClip,
  onMoveClip,
  onTrimClip,
  onSplitClip,
  onMergeNextClip,
  onDuplicateClip,
  onDeleteClip,
  onFreezeFrame,
  onExtractAudio,
  onOpenBgRemoval,
  onAddTrack,
  onToggleTrackLock,
  onToggleTrackVisible,
  onToggleTrackMute,
  onDropMediaOnTrack,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [addTrackMenuOpen, setAddTrackMenuOpen] = useState(false);

  const selectedClip = clips.find((c) => c.id === selectedClipId) || null;
  const assetMap = new Map(assets.map((a) => [a.id, a]));

  const hasNextOnSameTrack = selectedClip
    ? clips.some(
        (c) =>
          c.trackId === selectedClip.trackId &&
          c.id !== selectedClip.id &&
          c.startTime >= selectedClip.startTime
      )
    : false;

  const timelineWidthPx = Math.max(900, Math.ceil((totalDuration + 15) * zoomPxPerSec));

  const timeFromClientX = (clientX: number): number => {
    const container = scrollContainerRef.current;
    if (!container) return 0;
    const rect = container.getBoundingClientRect();
    const x = clientX - rect.left + container.scrollLeft;
    return Math.max(0, x / zoomPxPerSec);
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    onSeek(timeFromClientX(e.clientX));
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1) return;
    onSeek(timeFromClientX(e.clientX));
  };

  const snapTime = (rawTime: number, ignoreClipId: string): number => {
    if (!snapEnabled) return Math.max(0, rawTime);
    const thresholdSec = 10 / zoomPxPerSec;
    const targets = [0, currentTime];
    clips.forEach((c) => {
      if (c.id !== ignoreClipId) {
        targets.push(c.startTime, c.startTime + c.duration);
      }
    });
    for (const target of targets) {
      if (Math.abs(rawTime - target) <= thresholdSec) {
        return Math.max(0, target);
      }
    }
    return Math.max(0, rawTime);
  };

  const startMoveClip = (e: React.PointerEvent<HTMLDivElement>, clip: TimelineClip) => {
    e.stopPropagation();
    onSelectClip(clip.id);
    const track = tracks.find((tr) => tr.id === clip.trackId);
    if (track?.locked) return;

    const startX = e.clientX;
    const origStart = clip.startTime;
    const targetEl = e.currentTarget;
    targetEl.setPointerCapture(e.pointerId);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const candidate = origStart + dx / zoomPxPerSec;
      const snapped = snapTime(candidate, clip.id);

      let nextTrackId = clip.trackId;
      const elemUnder = document.elementFromPoint(ev.clientX, ev.clientY);
      const trackRow = elemUnder?.closest('[data-track-id]') as HTMLElement | null;
      if (trackRow) {
        const candidateTrackId = trackRow.dataset.trackId;
        const candidateTrack = tracks.find((tr) => tr.id === candidateTrackId);
        if (candidateTrack && !candidateTrack.locked) {
          const isAudioClip = clip.type === 'audio';
          const isAudioTrack = candidateTrack.type === 'audio';
          if (isAudioClip === isAudioTrack) {
            nextTrackId = candidateTrack.id;
          }
        }
      }
      onMoveClip(clip.id, Number(snapped.toFixed(3)), nextTrackId);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startTrimClip = (
    e: React.PointerEvent<HTMLDivElement>,
    clip: TimelineClip,
    edge: 'left' | 'right'
  ) => {
    e.stopPropagation();
    const track = tracks.find((tr) => tr.id === clip.trackId);
    if (track?.locked) return;

    const startX = e.clientX;
    let lastDelta = 0;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const totalDelta = dx / zoomPxPerSec;
      const stepDelta = totalDelta - lastDelta;
      if (Math.abs(stepDelta) > 0.01) {
        onTrimClip(clip.id, edge, stepDelta);
        lastDelta = totalDelta;
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const tickStepSec = zoomPxPerSec >= 80 ? 1 : zoomPxPerSec >= 35 ? 2 : 5;
  const tickCount = Math.ceil(timelineWidthPx / zoomPxPerSec / tickStepSec);

  const trackIcon = (type: TrackType) => {
    if (type === 'audio') return <Music className="w-3.5 h-3.5 text-emerald-400" />;
    if (type === 'text') return <Type className="w-3.5 h-3.5 text-amber-400" />;
    if (type === 'overlay') return <Layers className="w-3.5 h-3.5 text-fuchsia-400" />;
    return <Film className="w-3.5 h-3.5 text-violet-400" />;
  };

  const clipColorClass = (clip: TimelineClip, isSelected: boolean) => {
    const border = isSelected ? 'ring-2 ring-violet-300 border-violet-300' : 'border-white/15';
    if (clip.type === 'audio') return `bg-emerald-950/85 border ${border}`;
    if (clip.type === 'text' || clip.type === 'caption') return `bg-amber-950/85 border ${border}`;
    if (clip.type === 'sticker') return `bg-fuchsia-950/85 border ${border}`;
    return `bg-[#291E46] border ${border}`;
  };

  return (
    <div className="h-full bg-[#0F0C18] border-t border-white/[0.08] flex flex-col select-none overflow-hidden">
      {/* Timeline Action Toolbar */}
      <div className="h-10 px-3 border-b border-white/[0.06] bg-[#13101E] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto">
          <button
            onClick={onSplitClip}
            disabled={!selectedClip}
            title={`${t(lang, 'split')} (S)`}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-200 hover:text-white hover:bg-white/[0.07] disabled:opacity-35 rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>{t(lang, 'split')}</span>
          </button>

          <button
            onClick={onMergeNextClip}
            disabled={!selectedClip || !hasNextOnSameTrack}
            title="Merge Selected Clip with Next Clip on Track"
            className="flex items-center gap-1.5 px-2 py-1 text-xs text-slate-300 hover:text-white hover:bg-white/[0.07] disabled:opacity-35 rounded transition-colors whitespace-nowrap shrink-0"
          >
            <GitMerge className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Merge Next</span>
          </button>

          <button
            onClick={onDuplicateClip}
            disabled={!selectedClip}
            title={`${t(lang, 'duplicate')} (Ctrl+D)`}
            className="flex items-center gap-1.5 px-2 py-1 text-xs text-slate-300 hover:text-white hover:bg-white/[0.07] disabled:opacity-35 rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Copy className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{t(lang, 'duplicate')}</span>
          </button>

          <button
            onClick={onDeleteClip}
            disabled={!selectedClip}
            title={`${t(lang, 'delete')} (Del)`}
            className="flex items-center gap-1.5 px-2 py-1 text-xs text-slate-300 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-35 rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{t(lang, 'delete')}</span>
          </button>

          <div className="h-4 w-px bg-white/[0.08] mx-1 shrink-0" />

          <button
            onClick={onFreezeFrame}
            disabled={!selectedClip || selectedClip.type !== 'video'}
            title={t(lang, 'freezeFrame')}
            className="flex items-center gap-1.5 px-2 py-1 text-xs text-slate-300 hover:text-white hover:bg-white/[0.07] disabled:opacity-35 rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Snowflake className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{t(lang, 'freezeFrame')}</span>
          </button>

          <button
            onClick={onExtractAudio}
            disabled={!selectedClip || selectedClip.type !== 'video'}
            title={t(lang, 'extractAudio')}
            className="flex items-center gap-1.5 px-2 py-1 text-xs text-slate-300 hover:text-white hover:bg-white/[0.07] disabled:opacity-35 rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Music className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{t(lang, 'extractAudio')}</span>
          </button>

          <button
            onClick={onOpenBgRemoval}
            title={t(lang, 'bgRemovalTitle')}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-violet-600/20 hover:bg-violet-600/35 text-violet-200 border border-violet-500/35 rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Eraser className="w-3.5 h-3.5 text-violet-300" />
            <span>{t(lang, 'bgRemoval')}</span>
          </button>

          <div className="relative">
            <button
              onClick={() => setAddTrackMenuOpen((v) => !v)}
              className="flex items-center gap-1 px-2 py-1 text-xs text-slate-300 hover:text-white hover:bg-white/[0.07] rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t(lang, 'addTrack')}</span>
            </button>
            {addTrackMenuOpen && (
              <div className="absolute top-full start-0 mt-1 bg-[#1B162B] border border-white/10 rounded-lg shadow-xl py-1 z-30 min-w-[140px]">
                {(['video', 'overlay', 'text', 'audio'] as TrackType[]).map((type) => (
                  <button
                    key={type}
                    onClick={() => {
                      onAddTrack(type);
                      setAddTrackMenuOpen(false);
                    }}
                    className="w-full px-3 py-1.5 text-start text-xs text-slate-200 hover:bg-white/10 flex items-center gap-2 capitalize"
                  >
                    {trackIcon(type)}
                    <span>{type}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onToggleSnap}
            title={t(lang, 'snap')}
            className={`flex items-center gap-1 px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
              snapEnabled
                ? 'bg-violet-600/20 text-violet-300 border border-violet-500/40'
                : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t(lang, 'snap')}</span>
          </button>

          <div className="flex items-center gap-1.5" dir="ltr">
            <button
              onClick={() => onZoomChange(Math.max(15, zoomPxPerSec - 15))}
              title={t(lang, 'zoomOut')}
              className="p-1 text-slate-400 hover:text-white rounded hover:bg-white/[0.06]"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={15}
              max={180}
              value={zoomPxPerSec}
              onChange={(e) => onZoomChange(Number(e.target.value))}
              className="studio-slider w-20"
              aria-label="Timeline Zoom"
            />
            <button
              onClick={() => onZoomChange(Math.min(180, zoomPxPerSec + 15))}
              title={t(lang, 'zoomIn')}
              className="p-1 text-slate-400 hover:text-white rounded hover:bg-white/[0.06]"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Multitrack Grid */}
      <div className="flex-1 min-h-0 flex overflow-hidden" dir="ltr">
        <div className="w-44 shrink-0 bg-[#13101E] border-r border-white/[0.08] flex flex-col">
          <div className="h-7 border-b border-white/[0.08] px-3 flex items-center text-[11px] font-mono text-slate-500">
            TRACKS ({tracks.length})
          </div>
          <div className="flex-1 overflow-y-auto">
            {tracks.map((track) => (
              <div
                key={track.id}
                style={{ height: `${track.height}px` }}
                className="px-2.5 border-b border-white/[0.06] flex items-center justify-between gap-1 bg-[#13101E]"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  {trackIcon(track.type)}
                  <span className="text-xs font-medium text-slate-300 truncate">{track.name}</span>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    onClick={() => onToggleTrackLock(track.id)}
                    title={track.locked ? 'Unlock Track' : 'Lock Track'}
                    className={`p-1 rounded hover:bg-white/[0.08] ${
                      track.locked ? 'text-amber-400' : 'text-slate-500 hover:text-slate-200'
                    }`}
                  >
                    {track.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  </button>
                  {track.type !== 'audio' && (
                    <button
                      onClick={() => onToggleTrackVisible(track.id)}
                      title={track.visible ? 'Hide Track' : 'Show Track'}
                      className={`p-1 rounded hover:bg-white/[0.08] ${
                        !track.visible ? 'text-rose-400' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {track.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                  )}
                  {(track.type === 'audio' || track.type === 'video') && (
                    <button
                      onClick={() => onToggleTrackMute(track.id)}
                      title={track.muted ? 'Unmute Track' : 'Mute Track'}
                      className={`p-1 rounded hover:bg-white/[0.08] ${
                        track.muted ? 'text-rose-400' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {track.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div
          ref={scrollContainerRef}
          onClick={() => onSelectClip(null)}
          className="flex-1 min-w-0 overflow-x-auto overflow-y-auto relative bg-[#0C0A14]"
        >
          <div style={{ width: `${timelineWidthPx}px` }} className="relative min-h-full">
            <div
              onPointerDown={handleRulerPointerDown}
              onPointerMove={handleRulerPointerMove}
              className="h-7 border-b border-white/[0.08] bg-[#13101E] sticky top-0 z-20 cursor-ew-resize relative"
            >
              {Array.from({ length: tickCount }).map((_, idx) => {
                const sec = idx * tickStepSec;
                const left = sec * zoomPxPerSec;
                return (
                  <div
                    key={sec}
                    style={{ left: `${left}px` }}
                    className="absolute top-0 bottom-0 border-l border-white/15 pl-1 flex items-center"
                  >
                    <span className="text-[10px] font-mono tabular-nums text-slate-400">
                      {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="relative">
              {tracks.map((track) => {
                const trackClips = clips.filter((c) => c.trackId === track.id);
                return (
                  <div
                    key={track.id}
                    data-track-id={track.id}
                    style={{ height: `${track.height}px` }}
                    onDragOver={(e) => {
                      if (!track.locked) e.preventDefault();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (track.locked) return;
                      const mediaId = e.dataTransfer.getData('application/x-pvs-media');
                      if (!mediaId) return;
                      const dropTime = snapTime(timeFromClientX(e.clientX), '');
                      onDropMediaOnTrack(mediaId, track.id, Number(dropTime.toFixed(2)));
                    }}
                    className={`border-b border-white/[0.06] relative ${
                      track.locked ? 'bg-[#0C0A14]/90 opacity-75' : 'bg-[#0F0C18]'
                    }`}
                  >
                    {trackClips.map((clip) => {
                      const left = clip.startTime * zoomPxPerSec;
                      const widthPx = Math.max(16, clip.duration * zoomPxPerSec);
                      const isSelected = clip.id === selectedClipId;
                      const asset = clip.mediaId ? assetMap.get(clip.mediaId) : undefined;
                      const waveform = asset?.waveform;

                      return (
                        <div
                          key={clip.id}
                          style={{ left: `${left}px`, width: `${widthPx}px` }}
                          onPointerDown={(e) => startMoveClip(e, clip)}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectClip(clip.id);
                          }}
                          className={`absolute top-1.5 bottom-1.5 rounded-md overflow-hidden cursor-grab active:cursor-grabbing group ${clipColorClass(
                            clip,
                            isSelected
                          )}`}
                        >
                          {asset?.thumbnailUrl && (clip.type === 'video' || clip.type === 'image') && (
                            <div
                              className="absolute inset-0 opacity-30 bg-repeat-x bg-contain pointer-events-none"
                              style={{ backgroundImage: `url(${asset.thumbnailUrl})` }}
                            />
                          )}

                          {waveform && waveform.length > 0 && (clip.type === 'audio' || clip.type === 'video') && (
                            <div className="absolute inset-x-0 bottom-0 h-5 flex items-end gap-px px-1 opacity-70 pointer-events-none">
                              {waveform
                                .slice(0, Math.max(8, Math.floor(widthPx / 4)))
                                .map((amp, i) => (
                                  <div
                                    key={i}
                                    style={{ height: `${Math.max(15, amp * 100)}%` }}
                                    className={`flex-1 rounded-t-xs ${
                                      clip.type === 'audio' ? 'bg-emerald-400' : 'bg-violet-300/75'
                                    }`}
                                  />
                                ))}
                            </div>
                          )}

                          {clip.transitionIn.type !== 'none' && (
                            <div
                              title={`Transition: ${clip.transitionIn.type}`}
                              className="absolute top-0 bottom-0 left-0 w-1.5 bg-violet-400/90 pointer-events-none"
                            />
                          )}

                          <div className="relative z-10 px-2 py-0.5 flex items-center justify-between gap-1 pointer-events-none">
                            <span className="text-[11px] font-medium text-white truncate drop-shadow">
                              {clip.freezeFrame ? `❄ ${clip.name}` : clip.name}
                            </span>
                            <span className="text-[10px] font-mono tabular-nums text-slate-300/90 shrink-0">
                              {clip.duration.toFixed(1)}s
                            </span>
                          </div>

                          {clip.keyframes.map((kf) => (
                            <div
                              key={kf.id}
                              style={{
                                left: `${Math.min(widthPx - 6, Math.max(2, kf.time * zoomPxPerSec))}px`,
                              }}
                              title={`Keyframe ${kf.property}: ${kf.value}`}
                              className="absolute bottom-1 w-2 h-2 bg-amber-400 rotate-45 pointer-events-none z-10"
                            />
                          ))}

                          <div
                            onPointerDown={(e) => startTrimClip(e, clip, 'left')}
                            title="Trim Start"
                            className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/0 hover:bg-white/40 z-20"
                          />
                          <div
                            onPointerDown={(e) => startTrimClip(e, clip, 'right')}
                            title="Trim End"
                            className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize bg-white/0 hover:bg-white/40 z-20"
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {clips.length === 0 && (
                <div className="pointer-events-none py-6 text-center text-xs text-slate-500">
                  {t(lang, 'emptyTimeline')}
                </div>
              )}
            </div>

            <div
              style={{ left: `${currentTime * zoomPxPerSec}px` }}
              className="absolute top-0 bottom-0 w-px bg-violet-500 z-30 pointer-events-none"
            >
              <div className="w-3 h-3 -ml-[5.5px] bg-violet-500 rotate-45 -mt-1 rounded-[1px]" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
