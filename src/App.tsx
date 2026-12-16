import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import {
  ClipEffects,
  createDefaultClipBase,
  EditorProject,
  Keyframe,
  Language,
  MediaAsset,
  SidebarTab,
  TextStyle,
  TimelineClip,
  Track,
  TrackType,
  TransitionConfig,
} from './types/editor';
import { SAMPLE_MEDIA_ASSETS, TEXT_PRESETS } from './data/presets';
import {
  getLastProjectId,
  getLocalProject,
  getMediaBlob,
  saveLocalProject,
  saveMediaBlob,
} from './services/indexedDb';
import { saveProjectToCloud } from './services/cloudStorage';
import { importMediaFile } from './services/mediaImporter';
import {
  audioBufferToWavBlob,
  decodeMediaAudio,
  extractWaveformPeaks,
  SilenceSegment,
  TimelineAudioScheduler,
} from './services/audioEngine';
import { TopToolbar } from './components/TopToolbar';
import { LeftSidebar } from './components/LeftSidebar';
import { PreviewMonitor } from './components/PreviewMonitor';
import { RightInspector } from './components/RightInspector';
import { Timeline } from './components/Timeline';
import { ExportModal, ProjectSettingsModal, ProjectsModal } from './components/Modals';
import { t } from './i18n/translations';
import { getMediaPipeSegmenter } from './services/segmentationService';

function createDefaultTracks(): Track[] {
  return [
    { id: 't_text', name: 'T1 Text', type: 'text', locked: false, visible: true, muted: false, height: 48 },
    { id: 't_overlay', name: 'V2 Overlay', type: 'overlay', locked: false, visible: true, muted: false, height: 54 },
    { id: 't_video', name: 'V1 Video', type: 'video', locked: false, visible: true, muted: false, height: 64 },
    { id: 't_audio', name: 'A1 Audio', type: 'audio', locked: false, visible: true, muted: false, height: 56 },
  ];
}

function createStarterProject(name = 'Alpine Cinema Edit', width = 1920, height = 1080, fps = 30): EditorProject {
  const now = Date.now();
  const tracks = createDefaultTracks();
  const clips: TimelineClip[] = [
    createDefaultClipBase({
      id: `clip_${now}_1`,
      trackId: 't_video',
      mediaId: 'sample_alpine',
      type: 'image',
      name: 'Alpine Sunrise.jpg',
      startTime: 0,
      duration: 4,
      sourceDuration: 5,
    }),
    createDefaultClipBase({
      id: `clip_${now}_2`,
      trackId: 't_video',
      mediaId: 'sample_urban',
      type: 'image',
      name: 'Urban Rain Night.jpg',
      startTime: 4,
      duration: 4,
      sourceDuration: 5,
      transitionIn: { type: 'crossfade', duration: 0.6 },
    }),
    createDefaultClipBase({
      id: `clip_${now}_3`,
      trackId: 't_video',
      mediaId: 'sample_lens',
      type: 'image',
      name: 'Cinema Lens Macro.jpg',
      startTime: 8,
      duration: 4,
      sourceDuration: 5,
      transitionIn: { type: 'slideLeft', duration: 0.5 },
    }),
    createDefaultClipBase({
      id: `clip_${now}_title`,
      trackId: 't_text',
      type: 'text',
      name: 'PRO VIDEO STUDIO',
      startTime: 0.4,
      duration: 3.2,
      y: 28,
      textStyle: { ...TEXT_PRESETS[0].style, fontSize: 54 },
    }),
  ];

  return {
    id: `proj_${now}`,
    name,
    resolutionWidth: width,
    resolutionHeight: height,
    fps,
    duration: 20,
    tracks,
    clips,
    mediaRefs: SAMPLE_MEDIA_ASSETS.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      mimeType: a.mimeType,
      duration: a.duration,
      width: a.width,
      height: a.height,
      size: a.size,
      isSample: true,
      sampleUrl: a.url,
      folder: a.folder,
    })),
    createdAt: now,
    updatedAt: now,
  };
}

export default function App() {
  const [lang, setLang] = useState<Language>('en');
  const [project, setProject] = useState<EditorProject>(() => createStarterProject());
  const [assets, setAssets] = useState<MediaAsset[]>(SAMPLE_MEDIA_ASSETS);
  const [activeTab, setActiveTab] = useState<SidebarTab>('media');
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [zoomPxPerSec, setZoomPxPerSec] = useState(65);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [timelineHeight, setTimelineHeight] = useState(270);
  const [autoBgRemoval, setAutoBgRemoval] = useState<boolean>(
    () => localStorage.getItem('pvs_auto_bg_removal') !== 'false'
  );

  const [undoStack, setUndoStack] = useState<EditorProject[]>([]);
  const [redoStack, setRedoStack] = useState<EditorProject[]>([]);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'cloud'>('saved');

  const [user, setUser] = useState<User | null>(null);
  const [showProjectsModal, setShowProjectsModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioSchedulerRef = useRef(new TimelineAudioScheduler());
  const playStartWallRef = useRef(0);
  const playStartTimeRef = useRef(0);
  const hydratedRef = useRef(false);

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3800);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
    });
    return unsub;
  }, []);

  const hydrateMediaAssets = useCallback(async (proj: EditorProject) => {
    const restored: MediaAsset[] = [...SAMPLE_MEDIA_ASSETS];
    for (const ref of proj.mediaRefs || []) {
      if (ref.isSample || restored.some((a) => a.id === ref.id)) continue;
      if (ref.fileBlobId) {
        const stored = await getMediaBlob(ref.fileBlobId);
        if (stored) {
          const url = URL.createObjectURL(stored.blob);
          restored.push({
            id: ref.id,
            name: ref.name,
            type: ref.type,
            url,
            mimeType: ref.mimeType,
            duration: stored.duration || ref.duration,
            width: stored.width || ref.width,
            height: stored.height || ref.height,
            size: ref.size,
            thumbnailUrl: stored.thumbnailUrl || (ref.type === 'image' ? url : undefined),
            waveform: stored.waveform,
            fileBlobId: ref.fileBlobId,
            folder: ref.folder || 'Imported',
          });
        }
      }
    }
    setAssets(restored);
  }, []);

  useEffect(() => {
    getMediaPipeSegmenter().catch(() => {});
    (async () => {
      const lastId = getLastProjectId();
      const migrated = localStorage.getItem('pvs_auto_bg_default_applied') === '1';
      if (lastId) {
        const saved = await getLocalProject(lastId);
        if (saved) {
          const nextProj = !migrated
            ? {
                ...saved,
                clips: saved.clips.map((c) =>
                  c.type === 'video' || c.type === 'image'
                    ? { ...c, chromaKey: { ...c.chromaKey, aiBackgroundRemoval: true } }
                    : c
                ),
              }
            : saved;
          setProject(nextProj);
          await hydrateMediaAssets(nextProj);
        }
      }
      if (!migrated) {
        localStorage.setItem('pvs_auto_bg_default_applied', '1');
      }
      hydratedRef.current = true;
    })();
  }, [hydrateMediaAssets]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    setSaveStatus('saving');
    const timer = window.setTimeout(async () => {
      try {
        await saveLocalProject(project);
        setSaveStatus('saved');
      } catch {
        setSaveStatus('saved');
      }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [project]);

  const assetUrls = useMemo(() => new Map(assets.map((a) => [a.id, a.url])), [assets]);

  const totalDuration = useMemo(() => {
    const maxClip = project.clips.reduce((acc, c) => Math.max(acc, c.startTime + c.duration), 0);
    return Math.max(12, Math.ceil(maxClip + 2));
  }, [project.clips]);

  const commitProject = useCallback(
    (updater: (prev: EditorProject) => EditorProject, recordHistory = true) => {
      setProject((prev) => {
        const next = updater(prev);
        if (recordHistory) {
          setUndoStack((u) => [...u.slice(-39), prev]);
          setRedoStack([]);
        }
        return { ...next, updatedAt: Date.now() };
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, project]);
    setProject(prev);
  }, [undoStack, project]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, project]);
    setProject(next);
  }, [redoStack, project]);

  const stopPlayback = useCallback(() => {
    setIsPlaying(false);
    audioSchedulerRef.current.stopAll();
  }, []);

  const startPlayback = useCallback(async () => {
    const startAt = currentTime >= totalDuration - 0.05 ? 0 : currentTime;
    setCurrentTime(startAt);
    playStartTimeRef.current = startAt;
    playStartWallRef.current = performance.now();
    setIsPlaying(true);

    const mutedTrackIds = new Set(project.tracks.filter((tr) => tr.muted).map((tr) => tr.id));
    await audioSchedulerRef.current.startFrom(startAt, project.clips, mutedTrackIds, assetUrls);
  }, [currentTime, totalDuration, project.tracks, project.clips, assetUrls]);

  const togglePlay = useCallback(() => {
    if (isPlaying) stopPlayback();
    else startPlayback();
  }, [isPlaying, stopPlayback, startPlayback]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const step = () => {
      const elapsed = (performance.now() - playStartWallRef.current) / 1000;
      const nextTime = playStartTimeRef.current + elapsed;
      if (nextTime >= totalDuration) {
        setCurrentTime(totalDuration);
        stopPlayback();
        return;
      }
      setCurrentTime(nextTime);
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration, stopPlayback]);

  const handleSeek = useCallback(
    (time: number) => {
      const clamped = Math.max(0, Math.min(totalDuration, time));
      if (isPlaying) stopPlayback();
      setCurrentTime(clamped);
    },
    [totalDuration, isPlaying, stopPlayback]
  );

  const handleImportFiles = useCallback(
    async (files: FileList | File[]) => {
      const fileArr = Array.from(files);
      let importedCount = 0;
      const newAssets: MediaAsset[] = [];

      for (const file of fileArr) {
        const asset = await importMediaFile(file);
        if (asset) {
          newAssets.push(asset);
          importedCount++;
        }
      }

      if (newAssets.length > 0) {
        setAssets((prev) => [...newAssets, ...prev]);
        commitProject(
          (prev) => ({
            ...prev,
            mediaRefs: [
              ...newAssets.map((a) => ({
                id: a.id,
                name: a.name,
                type: a.type,
                mimeType: a.mimeType,
                duration: a.duration,
                width: a.width,
                height: a.height,
                size: a.size,
                fileBlobId: a.fileBlobId,
                folder: a.folder,
              })),
              ...prev.mediaRefs,
            ],
          }),
          false
        );
        showToast(`Imported ${importedCount} media file(s)`);
      } else {
        showToast('No supported video, image, or audio files found.', true);
      }
    },
    [commitProject, showToast]
  );

  const handleUploadBgImage = useCallback(
    async (file: File): Promise<MediaAsset | null> => {
      if (!file.type.startsWith('image/')) {
        showToast('Please select an image file for the background.', true);
        return null;
      }
      const asset = await importMediaFile(file);
      if (!asset) {
        showToast('Could not read the selected background image.', true);
        return null;
      }
      setAssets((prev) => [asset, ...prev]);
      commitProject(
        (prev) => ({
          ...prev,
          mediaRefs: [
            {
              id: asset.id,
              name: asset.name,
              type: asset.type,
              mimeType: asset.mimeType,
              duration: asset.duration,
              width: asset.width,
              height: asset.height,
              size: asset.size,
              fileBlobId: asset.fileBlobId,
              folder: asset.folder,
            },
            ...prev.mediaRefs,
          ],
        }),
        false
      );
      return asset;
    },
    [commitProject, showToast]
  );

  const handleUploadBgVideo = useCallback(
    async (file: File): Promise<MediaAsset | null> => {
      if (!file.type.startsWith('video/')) {
        showToast('Please select a video file for the background.', true);
        return null;
      }
      const asset = await importMediaFile(file);
      if (!asset) {
        showToast('Could not read the selected background video.', true);
        return null;
      }
      setAssets((prev) => [asset, ...prev]);
      commitProject(
        (prev) => ({
          ...prev,
          mediaRefs: [
            {
              id: asset.id,
              name: asset.name,
              type: asset.type,
              mimeType: asset.mimeType,
              duration: asset.duration,
              width: asset.width,
              height: asset.height,
              size: asset.size,
              fileBlobId: asset.fileBlobId,
              folder: asset.folder,
            },
            ...prev.mediaRefs,
          ],
        }),
        false
      );
      return asset;
    },
    [commitProject, showToast]
  );

  const findTargetTrack = useCallback(
    (clipType: TimelineClip['type']): string => {
      if (clipType === 'audio') {
        return project.tracks.find((tr) => tr.type === 'audio' && !tr.locked)?.id || project.tracks[0].id;
      }
      if (clipType === 'text' || clipType === 'caption' || clipType === 'sticker') {
        return (
          project.tracks.find((tr) => tr.type === 'text' && !tr.locked)?.id ||
          project.tracks.find((tr) => tr.type === 'overlay' && !tr.locked)?.id ||
          project.tracks[0].id
        );
      }
      return (
        project.tracks.find((tr) => tr.type === 'video' && !tr.locked)?.id ||
        project.tracks.find((tr) => tr.type === 'overlay' && !tr.locked)?.id ||
        project.tracks[0].id
      );
    },
    [project.tracks]
  );

  const addClipToTrackEndOrPlayhead = useCallback(
    (asset: MediaAsset, explicitTrackId?: string, explicitStart?: number) => {
      const trackId = explicitTrackId || findTargetTrack(asset.type);
      const trackClips = project.clips.filter((c) => c.trackId === trackId);
      const trackEnd = trackClips.reduce((acc, c) => Math.max(acc, c.startTime + c.duration), 0);
      const startTime = explicitStart !== undefined ? explicitStart : trackEnd;

      const clip = createDefaultClipBase({
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        trackId,
        mediaId: asset.id,
        type: asset.type,
        name: asset.name,
        startTime,
        duration: Math.max(0.5, asset.duration),
        sourceDuration: Math.max(0.5, asset.duration),
      });
      clip.chromaKey.aiBackgroundRemoval = autoBgRemoval;

      const shouldAutoMatchRes =
        asset.type === 'video' &&
        !asset.isSample &&
        asset.width > 0 &&
        asset.height > 0 &&
        !project.clips.some(
          (c) => c.type === 'video' && c.mediaId && !c.mediaId.startsWith('sample_')
        );

      commitProject((prev) => ({
        ...prev,
        ...(shouldAutoMatchRes
          ? { resolutionWidth: asset.width, resolutionHeight: asset.height }
          : {}),
        clips: [...prev.clips, clip],
      }));
      setSelectedClipId(clip.id);
      if (shouldAutoMatchRes) {
        showToast(
          lang === 'ar'
            ? `تم ضبط أبعاد المشروع تلقائياً على ${asset.width}×${asset.height}`
            : `Project resolution matched to ${asset.width}×${asset.height}`
        );
      }
    },
    [project.clips, findTargetTrack, commitProject, autoBgRemoval, showToast, lang]
  );

  /** Dedicated Overlay Insertion: places overlay on a non-overlapping Overlay track (creating a new Overlay track if needed) */
  const handleAddOverlayAsset = useCallback(
    (asset: MediaAsset) => {
      const start = currentTime;
      const dur = Math.max(0.5, asset.duration);

      const availableOverlay = project.tracks.find((tr) => {
        if (tr.type !== 'overlay' || tr.locked) return false;
        const collides = project.clips.some(
          (c) =>
            c.trackId === tr.id &&
            !(c.startTime + c.duration <= start || c.startTime >= start + dur)
        );
        return !collides;
      });

      let targetTrackId = availableOverlay?.id;
      let newTrack: Track | null = null;
      if (!targetTrackId) {
        const count = project.tracks.filter((tr) => tr.type === 'overlay').length + 2;
        newTrack = {
          id: `t_overlay_${Date.now()}`,
          name: `V${count} Overlay`,
          type: 'overlay',
          locked: false,
          visible: true,
          muted: false,
          height: 54,
        };
        targetTrackId = newTrack.id;
      }

      const overlayClip = createDefaultClipBase({
        id: `clip_ov_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        trackId: targetTrackId,
        mediaId: asset.id,
        type: asset.type,
        name: `${asset.name} (Overlay)`,
        startTime: start,
        duration: dur,
        sourceDuration: dur,
        scale: 0.48,
        x: 22,
        y: -18,
        borderWidth: 2,
        borderColor: '#FFFFFF',
        borderRadius: 12,
        shadowBlur: 18,
        fadeInSec: 0.25,
        fadeOutSec: 0.25,
      });
      overlayClip.chromaKey.aiBackgroundRemoval = autoBgRemoval;

      commitProject((prev) => ({
        ...prev,
        tracks: newTrack ? [newTrack, ...prev.tracks] : prev.tracks,
        clips: [...prev.clips, overlayClip],
      }));
      setSelectedClipId(overlayClip.id);
      showToast('Added to dedicated Overlay track');
    },
    [currentTime, project.tracks, project.clips, commitProject, showToast, autoBgRemoval]
  );

  const handleMoveClipLayer = useCallback(
    (clipId: string, direction: 'forward' | 'backward') => {
      const clip = project.clips.find((c) => c.id === clipId);
      if (!clip) return;
      const visualTracks = project.tracks.filter((tr) => tr.type !== 'audio');
      const idx = visualTracks.findIndex((tr) => tr.id === clip.trackId);
      if (idx === -1) return;

      if (direction === 'forward') {
        if (idx > 0) {
          const upperTrack = visualTracks[idx - 1];
          commitProject((prev) => ({
            ...prev,
            clips: prev.clips.map((c) => (c.id === clipId ? { ...c, trackId: upperTrack.id } : c)),
          }));
        } else {
          const newTrack: Track = {
            id: `t_overlay_${Date.now()}`,
            name: `V${visualTracks.length + 1} Overlay`,
            type: 'overlay',
            locked: false,
            visible: true,
            muted: false,
            height: 54,
          };
          commitProject((prev) => ({
            ...prev,
            tracks: [newTrack, ...prev.tracks],
            clips: prev.clips.map((c) => (c.id === clipId ? { ...c, trackId: newTrack.id } : c)),
          }));
        }
      } else if (idx < visualTracks.length - 1) {
        const lowerTrack = visualTracks[idx + 1];
        commitProject((prev) => ({
          ...prev,
          clips: prev.clips.map((c) => (c.id === clipId ? { ...c, trackId: lowerTrack.id } : c)),
        }));
      }
    },
    [project.clips, project.tracks, commitProject]
  );

  const handleAddTextClip = useCallback(
    (style: TextStyle, name: string, duration = 4, startTime?: number) => {
      const trackId = findTargetTrack('text');
      const clip = createDefaultClipBase({
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        trackId,
        type: 'text',
        name,
        startTime: startTime ?? currentTime,
        duration,
        textStyle: { ...style },
      });
      commitProject((prev) => ({ ...prev, clips: [...prev.clips, clip] }));
      setSelectedClipId(clip.id);
    },
    [findTargetTrack, currentTime, commitProject]
  );

  const handleAddStickerClip = useCallback(
    (stickerId: string, name: string) => {
      const trackId = findTargetTrack('sticker');
      const clip = createDefaultClipBase({
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        trackId,
        type: 'sticker',
        stickerId,
        name,
        startTime: currentTime,
        duration: 3.5,
      });
      commitProject((prev) => ({ ...prev, clips: [...prev.clips, clip] }));
      setSelectedClipId(clip.id);
    },
    [findTargetTrack, currentTime, commitProject]
  );

  const handleUpdateClip = useCallback(
    (clipId: string, patch: Partial<TimelineClip>) => {
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
      }));
    },
    [commitProject]
  );

  const handleMoveClip = useCallback(
    (clipId: string, newStartTime: number, newTrackId: string) => {
      setProject((prev) => ({
        ...prev,
        updatedAt: Date.now(),
        clips: prev.clips.map((c) =>
          c.id === clipId ? { ...c, startTime: Math.max(0, newStartTime), trackId: newTrackId } : c
        ),
      }));
    },
    []
  );

  const handleTrimClip = useCallback((clipId: string, edge: 'left' | 'right', deltaSec: number) => {
    setProject((prev) => ({
      ...prev,
      updatedAt: Date.now(),
      clips: prev.clips.map((c) => {
        if (c.id !== clipId) return c;
        if (edge === 'left') {
          const maxShift = c.duration - 0.3;
          const shift = Math.min(maxShift, Math.max(-c.trimStart, deltaSec));
          const nextStart = Math.max(0, c.startTime + shift);
          const actualShift = nextStart - c.startTime;
          return {
            ...c,
            startTime: nextStart,
            duration: Math.max(0.3, c.duration - actualShift),
            trimStart: Math.max(0, c.trimStart + actualShift * c.speed),
          };
        } else {
          const nextDur = Math.max(0.3, c.duration + deltaSec);
          const maxDur =
            c.type === 'video' || c.type === 'audio'
              ? Math.max(0.3, (c.sourceDuration - c.trimStart) / c.speed)
              : 120;
          return { ...c, duration: Math.min(maxDur, nextDur) };
        }
      }),
    }));
  }, []);

  const handleSplitClip = useCallback(() => {
    if (!selectedClipId) return;
    const clip = project.clips.find((c) => c.id === selectedClipId);
    if (!clip) return;
    if (currentTime <= clip.startTime + 0.1 || currentTime >= clip.startTime + clip.duration - 0.1) {
      showToast('Place playhead inside the selected clip to split.', true);
      return;
    }
    const leftDur = currentTime - clip.startTime;
    const rightDur = clip.duration - leftDur;

    const leftClip: TimelineClip = { ...clip, duration: leftDur };
    const rightClip: TimelineClip = {
      ...clip,
      id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      startTime: currentTime,
      duration: rightDur,
      trimStart: clip.trimStart + leftDur * clip.speed,
      transitionIn: { type: 'none', duration: 0 },
      keyframes: clip.keyframes
        .filter((k) => k.time >= leftDur)
        .map((k) => ({ ...k, time: k.time - leftDur })),
    };

    commitProject((prev) => ({
      ...prev,
      clips: prev.clips.flatMap((c) => (c.id === clip.id ? [leftClip, rightClip] : [c])),
    }));
    setSelectedClipId(rightClip.id);
  }, [selectedClipId, project.clips, currentTime, commitProject, showToast]);

  /** Merge selected clip with the next clip on the same track */
  const handleMergeNextClip = useCallback(() => {
    if (!selectedClipId) return;
    const current = project.clips.find((c) => c.id === selectedClipId);
    if (!current) return;

    const next = project.clips
      .filter((c) => c.trackId === current.trackId && c.id !== current.id && c.startTime >= current.startTime)
      .sort((a, b) => a.startTime - b.startTime)[0];

    if (!next) {
      showToast('No following clip on this track to merge.', true);
      return;
    }

    // If contiguous split segments from the same media source, seamlessly fuse them
    if (
      current.mediaId &&
      current.mediaId === next.mediaId &&
      Math.abs(current.trimStart + current.duration * current.speed - next.trimStart) < 0.25
    ) {
      const merged: TimelineClip = {
        ...current,
        duration: current.duration + next.duration,
      };
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips
          .filter((c) => c.id !== next.id)
          .map((c) => (c.id === current.id ? merged : c)),
      }));
      showToast('Clips merged seamlessly');
      return;
    }

    // Otherwise snap-join them tightly on the track and combine duration if text/same type
    const gap = next.startTime - (current.startTime + current.duration);
    if (current.type === 'text' && next.type === 'text' && current.textStyle && next.textStyle) {
      const mergedText: TimelineClip = {
        ...current,
        duration: current.duration + next.duration,
        textStyle: {
          ...current.textStyle,
          text: `${current.textStyle.text}\n${next.textStyle.text}`,
        },
      };
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips
          .filter((c) => c.id !== next.id)
          .map((c) => (c.id === current.id ? mergedText : c)),
      }));
      showToast('Merged text layers');
      return;
    }

    if (gap > 0.02) {
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) =>
          c.id === next.id ? { ...c, startTime: current.startTime + current.duration } : c
        ),
      }));
      showToast('Joined clips end-to-end (seamless playback)');
    } else {
      showToast('Clips are already joined seamlessly');
    }
  }, [selectedClipId, project.clips, commitProject, showToast]);

  const handleSplitClipAtTimestamps = useCallback(
    (clipId: string, timestamps: number[]) => {
      const clip = project.clips.find((c) => c.id === clipId);
      if (!clip) return;
      const validCuts = timestamps
        .map((ts) => Number(ts))
        .filter((ts) => ts > 0.2 && ts < clip.duration - 0.2)
        .sort((a, b) => a - b);
      if (validCuts.length === 0) return;

      const points = [0, ...validCuts, clip.duration];
      const pieces: TimelineClip[] = [];
      for (let i = 0; i < points.length - 1; i++) {
        const segStart = points[i];
        const segDur = points[i + 1] - segStart;
        if (segDur < 0.2) continue;
        pieces.push({
          ...clip,
          id: i === 0 ? clip.id : `clip_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
          startTime: clip.startTime + segStart,
          duration: segDur,
          trimStart: clip.trimStart + segStart * clip.speed,
          transitionIn: i === 0 ? clip.transitionIn : { type: 'none', duration: 0 },
        });
      }
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.flatMap((c) => (c.id === clip.id ? pieces : [c])),
      }));
      showToast(`Split clip into ${pieces.length} segments`);
    },
    [project.clips, commitProject, showToast]
  );

  /** Removes silent segments from a clip and ripples remaining audible segments tightly */
  const handleRemoveSilences = useCallback(
    (clipId: string, segments: SilenceSegment[]) => {
      const clip = project.clips.find((c) => c.id === clipId);
      if (!clip || segments.length === 0) return;

      const sorted = segments
        .filter((s) => s.start < clip.duration && s.end > 0)
        .sort((a, b) => a.start - b.start);

      const audibleRanges: { start: number; end: number }[] = [];
      let cursor = 0;
      for (const sil of sorted) {
        if (sil.start > cursor + 0.15) {
          audibleRanges.push({ start: cursor, end: Math.min(clip.duration, sil.start) });
        }
        cursor = Math.max(cursor, sil.end);
      }
      if (cursor < clip.duration - 0.15) {
        audibleRanges.push({ start: cursor, end: clip.duration });
      }

      if (audibleRanges.length === 0) {
        showToast('Entire clip was detected as silent.', true);
        return;
      }

      let timelineCursor = clip.startTime;
      const newClips: TimelineClip[] = audibleRanges.map((rng, idx) => {
        const dur = rng.end - rng.start;
        const piece: TimelineClip = {
          ...clip,
          id: idx === 0 ? clip.id : `clip_${Date.now()}_ns_${idx}`,
          startTime: timelineCursor,
          duration: dur,
          trimStart: clip.trimStart + rng.start * clip.speed,
          transitionIn: idx === 0 ? clip.transitionIn : { type: 'none', duration: 0 },
        };
        timelineCursor += dur;
        return piece;
      });

      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.flatMap((c) => (c.id === clip.id ? newClips : [c])),
      }));
      showToast(`Removed ${sorted.length} silent interval(s)`);
    },
    [project.clips, commitProject, showToast]
  );

  const handleDuplicateClip = useCallback(() => {
    if (!selectedClipId) return;
    const clip = project.clips.find((c) => c.id === selectedClipId);
    if (!clip) return;
    const copy: TimelineClip = {
      ...clip,
      id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `${clip.name} (Copy)`,
      startTime: clip.startTime + clip.duration,
    };
    commitProject((prev) => ({ ...prev, clips: [...prev.clips, copy] }));
    setSelectedClipId(copy.id);
  }, [selectedClipId, project.clips, commitProject]);

  const handleDeleteClip = useCallback(() => {
    if (!selectedClipId) return;
    commitProject((prev) => ({
      ...prev,
      clips: prev.clips.filter((c) => c.id !== selectedClipId),
    }));
    setSelectedClipId(null);
  }, [selectedClipId, commitProject]);

  const handleFreezeFrame = useCallback(() => {
    if (!selectedClipId) return;
    const clip = project.clips.find((c) => c.id === selectedClipId);
    if (!clip || clip.type !== 'video') return;
    const localTime = Math.max(0, Math.min(clip.duration, currentTime - clip.startTime));
    const sourceFreeze = clip.trimStart + localTime * clip.speed;
    const freezeClip: TimelineClip = {
      ...clip,
      id: `clip_freeze_${Date.now()}`,
      name: `${clip.name} (Freeze)`,
      startTime: clip.startTime + clip.duration,
      duration: 2.5,
      freezeFrame: true,
      freezeSourceTime: sourceFreeze,
      audio: { ...clip.audio, muted: true },
    };
    commitProject((prev) => ({ ...prev, clips: [...prev.clips, freezeClip] }));
    setSelectedClipId(freezeClip.id);
    showToast('Freeze frame clip created');
  }, [selectedClipId, project.clips, currentTime, commitProject, showToast]);

  const handleExtractAudio = useCallback(async () => {
    if (!selectedClipId) return;
    const clip = project.clips.find((c) => c.id === selectedClipId);
    if (!clip || clip.type !== 'video' || !clip.mediaId) return;
    const asset = assets.find((a) => a.id === clip.mediaId);
    if (!asset) return;

    const buffer = await decodeMediaAudio(asset.id, asset.url);
    if (!buffer) {
      showToast('No audio stream found in this video clip.', true);
      return;
    }

    const wavBlob = audioBufferToWavBlob(buffer);
    const id = `media_ext_${Date.now()}`;
    const blobId = `blob_${id}`;
    const url = URL.createObjectURL(wavBlob);
    const waveform = extractWaveformPeaks(buffer, 100);
    const name = `${asset.name.replace(/\.[^.]+$/, '')} (Audio).wav`;

    await saveMediaBlob({
      id: blobId,
      name,
      mimeType: 'audio/wav',
      blob: wavBlob,
      waveform,
      duration: buffer.duration,
      width: 0,
      height: 0,
      createdAt: Date.now(),
    });

    const newAsset: MediaAsset = {
      id,
      name,
      type: 'audio',
      url,
      mimeType: 'audio/wav',
      duration: buffer.duration,
      width: 0,
      height: 0,
      size: wavBlob.size,
      waveform,
      fileBlobId: blobId,
      folder: 'Imported',
    };
    setAssets((prev) => [newAsset, ...prev]);

    const audioTrackId = findTargetTrack('audio');
    const audioClip = createDefaultClipBase({
      id: `clip_${Date.now()}_ext`,
      trackId: audioTrackId,
      mediaId: newAsset.id,
      type: 'audio',
      name,
      startTime: clip.startTime,
      duration: clip.duration,
      trimStart: clip.trimStart,
      sourceDuration: buffer.duration,
    });

    commitProject((prev) => ({
      ...prev,
      clips: [
        ...prev.clips.map((c) =>
          c.id === clip.id ? { ...c, audio: { ...c.audio, muted: true } } : c
        ),
        audioClip,
      ],
      mediaRefs: [
        ...prev.mediaRefs,
        {
          id: newAsset.id,
          name: newAsset.name,
          type: 'audio',
          mimeType: 'audio/wav',
          duration: newAsset.duration,
          width: 0,
          height: 0,
          size: wavBlob.size,
          fileBlobId: blobId,
          folder: 'Imported',
        },
      ],
    }));
    setSelectedClipId(audioClip.id);
    showToast('Audio extracted to A1 Audio track');
  }, [selectedClipId, project.clips, assets, findTargetTrack, commitProject, showToast]);

  const handleAddGeneratedAudio = useCallback(
    async (blob: Blob, name: string, duration: number, waveform: number[]) => {
      const id = `media_ai_${Date.now()}`;
      const blobId = `blob_${id}`;
      const url = URL.createObjectURL(blob);
      await saveMediaBlob({
        id: blobId,
        name,
        mimeType: 'audio/wav',
        blob,
        waveform,
        duration,
        width: 0,
        height: 0,
        createdAt: Date.now(),
      });
      const newAsset: MediaAsset = {
        id,
        name,
        type: 'audio',
        url,
        mimeType: 'audio/wav',
        duration,
        width: 0,
        height: 0,
        size: blob.size,
        waveform,
        fileBlobId: blobId,
        folder: 'Imported',
      };
      setAssets((prev) => [newAsset, ...prev]);
      const audioTrackId = findTargetTrack('audio');
      const audioClip = createDefaultClipBase({
        id: `clip_${Date.now()}_tts`,
        trackId: audioTrackId,
        mediaId: newAsset.id,
        type: 'audio',
        name,
        startTime: currentTime,
        duration,
        sourceDuration: duration,
      });
      commitProject((prev) => ({
        ...prev,
        clips: [...prev.clips, audioClip],
        mediaRefs: [
          ...prev.mediaRefs,
          {
            id: newAsset.id,
            name: newAsset.name,
            type: 'audio',
            mimeType: 'audio/wav',
            duration,
            width: 0,
            height: 0,
            size: blob.size,
            fileBlobId: blobId,
            folder: 'Imported',
          },
        ],
      }));
      setSelectedClipId(audioClip.id);
    },
    [findTargetTrack, currentTime, commitProject]
  );

  const handleAddCaptions = useCallback(
    (segments: { startTime: number; endTime: number; text: string }[], baseTime: number) => {
      const trackId = findTargetTrack('caption');
      const newCaps: TimelineClip[] = segments.map((seg, i) => {
        const dur = Math.max(0.8, seg.endTime - seg.startTime);
        return createDefaultClipBase({
          id: `cap_${Date.now()}_${i}`,
          trackId,
          type: 'caption',
          name: seg.text.slice(0, 24),
          startTime: baseTime + seg.startTime,
          duration: dur,
          y: 36,
          textStyle: {
            ...TEXT_PRESETS[4].style,
            text: seg.text,
            rtl: lang === 'ar',
          },
        });
      });
      commitProject((prev) => ({
        ...prev,
        clips: [...prev.clips, ...newCaps],
      }));
    },
    [findTargetTrack, lang, commitProject]
  );

  const handleSaveProject = useCallback(async () => {
    setSaveStatus('saving');
    try {
      await saveLocalProject(project);
      if (user) {
        await saveProjectToCloud(project);
        setSaveStatus('cloud');
        showToast('Project saved locally and synced to Cloud');
      } else {
        setSaveStatus('saved');
        showToast('Project saved locally');
      }
    } catch (err) {
      setSaveStatus('saved');
      showToast(err instanceof Error ? err.message : 'Cloud sync failed', true);
    }
  }, [project, user, showToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const isEditingText = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveProject();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (isEditingText) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSplitClip();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateClip();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteClip();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSeek(currentTime - 1 / project.fps);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSeek(currentTime + 1 / project.fps);
      } else if (e.key === 'Home') {
        e.preventDefault();
        handleSeek(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        handleSeek(totalDuration);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleSaveProject,
    handleUndo,
    handleRedo,
    togglePlay,
    handleSplitClip,
    handleDuplicateClip,
    handleDeleteClip,
    handleSeek,
    currentTime,
    project.fps,
    totalDuration,
  ]);

  const startResizeTimeline = (e: React.PointerEvent<HTMLDivElement>) => {
    const startY = e.clientY;
    const origH = timelineHeight;
    const onMove = (ev: PointerEvent) => {
      const dy = startY - ev.clientY;
      setTimelineHeight(Math.max(180, Math.min(480, origH + dy)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const selectedClip = project.clips.find((c) => c.id === selectedClipId) || null;

  const handleOpenBgRemoval = useCallback(() => {
    setActiveTab('bgRemoval');
    if (!selectedClip || (selectedClip.type !== 'video' && selectedClip.type !== 'image')) {
      const visual =
        project.clips.find(
          (c) =>
            (c.type === 'video' || c.type === 'image') &&
            currentTime >= c.startTime &&
            currentTime <= c.startTime + c.duration
        ) || project.clips.find((c) => c.type === 'video' || c.type === 'image');
      if (visual) setSelectedClipId(visual.id);
    }
  }, [selectedClip, project.clips, currentTime]);

  const handleToggleAutoBgRemoval = useCallback(() => {
    setAutoBgRemoval((prev) => {
      const next = !prev;
      localStorage.setItem('pvs_auto_bg_removal', String(next));
      return next;
    });
  }, []);

  const handleEnableBgRemovalAllClips = useCallback(() => {
    commitProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c) =>
        c.type === 'video' || c.type === 'image'
          ? { ...c, chromaKey: { ...c.chromaKey, aiBackgroundRemoval: true } }
          : c
      ),
    }));
    showToast(
      lang === 'ar'
        ? 'تم تفعيل الحذف التلقائي للخلفية على جميع المقاطع'
        : 'Enabled AI background removal on all clips'
    );
  }, [commitProject, showToast, lang]);

  const hasActiveBgRemoval = useMemo(() => {
    if (selectedClip && (selectedClip.type === 'video' || selectedClip.type === 'image')) {
      return Boolean(selectedClip.chromaKey.aiBackgroundRemoval);
    }
    return project.clips.some(
      (c) =>
        (c.type === 'video' || c.type === 'image') &&
        currentTime >= c.startTime &&
        currentTime <= c.startTime + c.duration &&
        Boolean(c.chromaKey.aiBackgroundRemoval)
    );
  }, [selectedClip, project.clips, currentTime]);

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsDraggingFiles(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFiles(false);
      }}
      onDrop={(e) => {
        setIsDraggingFiles(false);
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          handleImportFiles(e.dataTransfer.files);
        }
      }}
      className="h-screen w-screen bg-[#0C0A14] text-[#ECE9F5] flex flex-col overflow-hidden relative"
    >
      <TopToolbar
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'en' ? 'ar' : 'en'))}
        projectName={project.name}
        onRenameProject={(name) => commitProject((prev) => ({ ...prev, name }))}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onNewProject={() => setShowProjectsModal(true)}
        onOpenProjects={() => setShowProjectsModal(true)}
        onSaveProject={handleSaveProject}
        onOpenSettings={() => setShowSettingsModal(true)}
        onOpenExport={() => {
          stopPlayback();
          setShowExportModal(true);
        }}
        saveStatus={saveStatus}
        user={user}
        onSignIn={async () => {
          try {
            await signInWithPopup(auth, googleProvider);
            showToast('Signed in for Cloud Sync');
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Sign-in cancelled', true);
          }
        }}
        onSignOut={() => signOut(auth)}
      />

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <LeftSidebar
          lang={lang}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          assets={assets}
          selectedClip={selectedClip}
          clips={project.clips}
          currentTime={currentTime}
          projectWidth={project.resolutionWidth}
          projectHeight={project.resolutionHeight}
          canvasRef={canvasRef}
          onImportFiles={handleImportFiles}
          onRenameAsset={(id, name) =>
            setAssets((prev) => prev.map((a) => (a.id === id ? { ...a, name } : a)))
          }
          onAddAssetToTimeline={(asset) => addClipToTrackEndOrPlayhead(asset)}
          onAddOverlayAsset={handleAddOverlayAsset}
          onAddTextClip={handleAddTextClip}
          onAddStickerClip={handleAddStickerClip}
          onUpdateClip={handleUpdateClip}
          onApplyEffectPatch={(patch) => {
            if (!selectedClip) return;
            handleUpdateClip(selectedClip.id, {
              effects: { ...selectedClip.effects, ...patch },
            });
          }}
          onApplyTransition={(transition: TransitionConfig) => {
            if (!selectedClip) return;
            handleUpdateClip(selectedClip.id, { transitionIn: transition });
          }}
          onAddGeneratedAudio={handleAddGeneratedAudio}
          onAddCaptions={handleAddCaptions}
          onSplitClipAtTimestamps={handleSplitClipAtTimestamps}
          onRemoveSilences={handleRemoveSilences}
          onApplySmartReframe={(xPct, yPct, scale, grade: Partial<ClipEffects>) => {
            if (!selectedClip) return;
            handleUpdateClip(selectedClip.id, {
              x: xPct,
              y: yPct,
              scale,
              effects: { ...selectedClip.effects, ...grade },
            });
            showToast('Applied AI auto-reframe & color grade');
          }}
          onExtractAudio={handleExtractAudio}
          onUploadBgImage={handleUploadBgImage}
          onUploadBgVideo={handleUploadBgVideo}
          autoBgRemoval={autoBgRemoval}
          onToggleAutoBgRemoval={handleToggleAutoBgRemoval}
          onEnableBgRemovalAllClips={handleEnableBgRemovalAllClips}
          onSelectClip={setSelectedClipId}
          onShowToast={showToast}
        />

        <PreviewMonitor
          lang={lang}
          width={project.resolutionWidth}
          height={project.resolutionHeight}
          fps={project.fps}
          currentTime={currentTime}
          totalDuration={totalDuration}
          isPlaying={isPlaying}
          tracks={project.tracks}
          clips={project.clips}
          selectedClipId={selectedClipId}
          assetUrls={assetUrls}
          onTogglePlay={togglePlay}
          onSeek={handleSeek}
          onChangeResolution={(w, h) =>
            commitProject((prev) => ({ ...prev, resolutionWidth: w, resolutionHeight: h }))
          }
          onUpdateClipTransform={(clipId, patch) => handleUpdateClip(clipId, patch)}
          onOpenBgRemoval={handleOpenBgRemoval}
          hasActiveBgRemoval={hasActiveBgRemoval}
          canvasRef={canvasRef}
        />

        <RightInspector
          lang={lang}
          selectedClip={selectedClip}
          assets={assets}
          currentTime={currentTime}
          onUpdateClip={handleUpdateClip}
          onMoveClipLayer={handleMoveClipLayer}
          onFreezeFrame={handleFreezeFrame}
          onExtractAudio={handleExtractAudio}
          onUploadBgImage={handleUploadBgImage}
          onUploadBgVideo={handleUploadBgVideo}
          onAddKeyframe={(property, value, easing) => {
            if (!selectedClip) return;
            const localTime = Math.max(
              0,
              Math.min(selectedClip.duration, currentTime - selectedClip.startTime)
            );
            const kf: Keyframe = {
              id: `kf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              time: Number(localTime.toFixed(2)),
              property,
              value,
              easing,
            };
            handleUpdateClip(selectedClip.id, {
              keyframes: [...selectedClip.keyframes, kf],
            });
          }}
          onDeleteKeyframe={(kfId) => {
            if (!selectedClip) return;
            handleUpdateClip(selectedClip.id, {
              keyframes: selectedClip.keyframes.filter((k) => k.id !== kfId),
            });
          }}
          onSeek={handleSeek}
          onShowToast={showToast}
        />
      </div>

      <div
        onPointerDown={startResizeTimeline}
        className="h-1.5 bg-[#0C0A14] hover:bg-violet-500/60 cursor-ns-resize transition-colors shrink-0 border-t border-white/[0.06]"
        title="Drag to resize timeline"
      />

      <div style={{ height: `${timelineHeight}px` }} className="shrink-0">
        <Timeline
          lang={lang}
          tracks={project.tracks}
          clips={project.clips}
          assets={assets}
          currentTime={currentTime}
          totalDuration={totalDuration}
          selectedClipId={selectedClipId}
          zoomPxPerSec={zoomPxPerSec}
          snapEnabled={snapEnabled}
          onZoomChange={setZoomPxPerSec}
          onToggleSnap={() => setSnapEnabled((s) => !s)}
          onSeek={handleSeek}
          onSelectClip={setSelectedClipId}
          onMoveClip={handleMoveClip}
          onTrimClip={handleTrimClip}
          onSplitClip={handleSplitClip}
          onMergeNextClip={handleMergeNextClip}
          onDuplicateClip={handleDuplicateClip}
          onDeleteClip={handleDeleteClip}
          onFreezeFrame={handleFreezeFrame}
          onExtractAudio={handleExtractAudio}
          onOpenBgRemoval={handleOpenBgRemoval}
          onAddTrack={(type: TrackType) => {
            const count = project.tracks.filter((tr) => tr.type === type).length + 1;
            const prefix = type === 'audio' ? 'A' : type === 'text' ? 'T' : 'V';
            const newTrack: Track = {
              id: `t_${type}_${Date.now()}`,
              name: `${prefix}${count} ${type[0].toUpperCase() + type.slice(1)}`,
              type,
              locked: false,
              visible: true,
              muted: false,
              height: type === 'video' ? 64 : 52,
            };
            commitProject((prev) => ({ ...prev, tracks: [newTrack, ...prev.tracks] }));
          }}
          onToggleTrackLock={(trackId) =>
            commitProject((prev) => ({
              ...prev,
              tracks: prev.tracks.map((tr) =>
                tr.id === trackId ? { ...tr, locked: !tr.locked } : tr
              ),
            }))
          }
          onToggleTrackVisible={(trackId) =>
            commitProject((prev) => ({
              ...prev,
              tracks: prev.tracks.map((tr) =>
                tr.id === trackId ? { ...tr, visible: !tr.visible } : tr
              ),
            }))
          }
          onToggleTrackMute={(trackId) =>
            commitProject((prev) => ({
              ...prev,
              tracks: prev.tracks.map((tr) =>
                tr.id === trackId ? { ...tr, muted: !tr.muted } : tr
              ),
            }))
          }
          onDropMediaOnTrack={(mediaId, trackId, startTime) => {
            const asset = assets.find((a) => a.id === mediaId);
            if (!asset) return;
            const targetTrack = project.tracks.find((tr) => tr.id === trackId);
            if (!targetTrack) return;
            const isAudioAsset = asset.type === 'audio';
            const isAudioTrack = targetTrack.type === 'audio';
            if (isAudioAsset !== isAudioTrack) {
              addClipToTrackEndOrPlayhead(asset, undefined, startTime);
            } else {
              addClipToTrackEndOrPlayhead(asset, trackId, startTime);
            }
          }}
        />
      </div>

      {isDraggingFiles && (
        <div className="fixed inset-0 bg-violet-600/15 border-2 border-dashed border-violet-500 z-50 flex items-center justify-center pointer-events-none">
          <div className="bg-[#13101E] border border-violet-500/30 rounded-xl px-6 py-4 text-sm font-medium text-white shadow-2xl">
            {t(lang, 'dragDropHint')}
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`fixed bottom-4 end-4 z-50 px-4 py-2.5 rounded-lg border text-xs font-medium shadow-xl ${
            toast.isError
              ? 'bg-rose-950/95 border-rose-500/40 text-rose-200'
              : 'bg-[#1B162B] border-violet-500/30 text-white'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {showProjectsModal && (
        <ProjectsModal
          lang={lang}
          user={user}
          currentProject={project}
          onClose={() => setShowProjectsModal(false)}
          onCreateNew={(name, width, height, fps) => {
            stopPlayback();
            const fresh = createStarterProject(name, width, height, fps);
            setProject(fresh);
            setSelectedClipId(null);
            setCurrentTime(0);
            setUndoStack([]);
            setRedoStack([]);
          }}
          onLoadProject={async (loaded) => {
            stopPlayback();
            setProject(loaded);
            await hydrateMediaAssets(loaded);
            setSelectedClipId(null);
            setCurrentTime(0);
            setUndoStack([]);
            setRedoStack([]);
            showToast(`Loaded "${loaded.name}"`);
          }}
          onShowToast={showToast}
        />
      )}

      {showSettingsModal && (
        <ProjectSettingsModal
          lang={lang}
          project={project}
          onClose={() => setShowSettingsModal(false)}
          onApply={(w, h, fps) =>
            commitProject((prev) => ({
              ...prev,
              resolutionWidth: w,
              resolutionHeight: h,
              fps,
            }))
          }
        />
      )}

      {showExportModal && (
        <ExportModal
          lang={lang}
          project={project}
          assetUrls={assetUrls}
          onClose={() => setShowExportModal(false)}
        />
      )}
    </div>
  );
}
