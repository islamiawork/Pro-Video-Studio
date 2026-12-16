import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';
import { getOrLoadImage, getOrLoadVideo, renderCompositeFrame } from '../engine/compositor';
import { getSharedAudioContext, TimelineAudioScheduler } from './audioEngine';
import {
  clearExportAlphaCache,
  getMediaPipeSegmenter,
  MatteOptions,
  precomputeExportAlphaMask,
} from './segmentationService';
import { EditorProject, ExportSettings } from '../types/editor';

export interface ExportProgress {
  phase: 'matting' | 'rendering' | 'transcoding' | 'done' | 'error';
  percent: number;
  currentFrame: number;
  totalFrames: number;
  message: string;
}

export interface ExportResult {
  blob: Blob;
  url: string;
  filename: string;
  actualMimeType: string;
  usedFFmpeg: boolean;
}

const RESOLUTION_MAP: Record<Exclude<ExportSettings['resolution'], 'original'>, { w: number; h: number }> = {
  '480p': { w: 854, h: 480 },
  '720p': { w: 1280, h: 720 },
  '1080p': { w: 1920, h: 1080 },
  '2k': { w: 2560, h: 1440 },
  '4k': { w: 3840, h: 2160 },
};

export function getExportDimensions(
  project: EditorProject,
  preset: ExportSettings['resolution']
): { width: number; height: number } {
  if (preset === 'original') {
    return {
      width: Math.max(240, project.resolutionWidth || 1920),
      height: Math.max(240, project.resolutionHeight || 1080),
    };
  }
  const base = RESOLUTION_MAP[preset];
  const isPortrait = project.resolutionHeight > project.resolutionWidth;
  if (isPortrait) {
    return { width: base.h, height: base.w };
  }
  return { width: base.w, height: base.h };
}

export function supportsWebmVp9Alpha(): boolean {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return false;
  }
  return (
    MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ||
    MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
  );
}

async function seekVideoToTime(video: HTMLVideoElement, targetSec: number): Promise<void> {
  if (video.readyState < 1) {
    await new Promise<void>((resolve) => {
      const done = () => {
        video.removeEventListener('loadedmetadata', done);
        resolve();
      };
      video.addEventListener('loadedmetadata', done, { once: true });
      window.setTimeout(done, 1500);
    });
  }
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
  const clamped = Math.max(0, Math.min(dur - 0.04, targetSec));
  if (Math.abs(video.currentTime - clamped) < 0.015 && video.readyState >= 2) {
    return;
  }
  await new Promise<void>((resolve) => {
    const done = () => {
      video.removeEventListener('seeked', done);
      resolve();
    };
    video.addEventListener('seeked', done, { once: true });
    video.currentTime = clamped;
    window.setTimeout(done, 400);
  });
}

let ffmpegInstance: FFmpeg | null = null;

async function tryTranscodeWithFFmpeg(
  inputBlob: Blob,
  settings: ExportSettings,
  onProgress: (pct: number) => void
): Promise<{ blob: Blob; ext: string; mime: string } | null> {
  try {
    if (!ffmpegInstance) {
      ffmpegInstance = new FFmpeg();
    }
    if (!ffmpegInstance.loaded) {
      await ffmpegInstance.load();
    }
    ffmpegInstance.on('progress', ({ progress }) => {
      onProgress(Math.min(99, Math.round(progress * 100)));
    });

    await ffmpegInstance.writeFile('input.webm', await fetchFile(inputBlob));
    const ext = settings.format === 'mov' ? 'mov' : 'mp4';
    const outFile = `output.${ext}`;
    const vCodec = settings.codec === 'h265' ? 'libx265' : 'libx264';

    await ffmpegInstance.exec([
      '-i',
      'input.webm',
      '-c:v',
      vCodec,
      '-preset',
      'veryfast',
      '-b:v',
      `${settings.bitrateMbps}M`,
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      outFile,
    ]);

    const data = await ffmpegInstance.readFile(outFile);
    const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new TextEncoder().encode(String(data));
    const mime = ext === 'mov' ? 'video/quicktime' : 'video/mp4';
    return { blob: new Blob([bytes], { type: mime }), ext, mime };
  } catch (err) {
    console.warn('FFmpeg.wasm transcode unavailable in current browser environment, falling back to native MediaRecorder stream:', err);
    return null;
  }
}

export async function exportProjectVideo(
  project: EditorProject,
  assetUrls: Map<string, string>,
  settings: ExportSettings,
  signal: AbortSignal,
  onProgress: (progress: ExportProgress) => void
): Promise<ExportResult> {
  const { width, height } = getExportDimensions(project, settings.resolution);
  const fps = settings.fps;

  const maxClipEnd = project.clips.reduce((acc, c) => Math.max(acc, c.startTime + c.duration), 0);
  const totalDuration = Math.max(1, maxClipEnd || 5);
  const totalFrames = Math.ceil(totalDuration * fps);

  const visibleTrackIds = new Set(project.tracks.filter((t) => t.visible).map((t) => t.id));
  const mutedTrackIds = new Set(project.tracks.filter((t) => t.muted).map((t) => t.id));
  const trackOrder = new Map(project.tracks.map((t, i) => [t.id, i]));

  const aiClips = project.clips.filter(
    (c) =>
      (c.type === 'video' || c.type === 'image') &&
      visibleTrackIds.has(c.trackId) &&
      c.chromaKey.aiBackgroundRemoval &&
      c.mediaId &&
      assetUrls.has(c.mediaId)
  );

  // Use deterministic export segmentation sampling (up to export fps, capped at 24fps for smooth memory)
  const exportSegFps = aiClips.length > 0 ? Math.min(fps, 24) : 0;

  try {
    clearExportAlphaCache();

    // Phase 1: Precompute AI Segmentation & Alpha Matting sequentially with Temporal Consistency
    if (aiClips.length > 0 && exportSegFps > 0) {
      await getMediaPipeSegmenter();
      let totalSteps = 0;
      for (const clip of aiClips) {
        totalSteps += clip.type === 'image' ? 1 : Math.max(1, Math.ceil(clip.duration * exportSegFps) + 1);
      }
      let completedSteps = 0;

      for (const clip of aiClips) {
        if (signal.aborted) throw new Error('Export cancelled by user.');
        const url = assetUrls.get(clip.mediaId!)!;
        const matteOpts: MatteOptions = {
          threshold: clip.chromaKey.segmentationThreshold ?? 0.45,
          edgeRefinement: clip.chromaKey.edgeRefinement ?? 68,
          feather: clip.chromaKey.feather ?? 18,
          smoothness: clip.chromaKey.bgSmoothness ?? 45,
          spillRemoval: clip.chromaKey.spillRemoval ?? 62,
          edgeShift: clip.chromaKey.edgeShift ?? 0,
          brushStrokes: clip.chromaKey.brushStrokes ?? [],
        };

        if (clip.type === 'image') {
          let img = getOrLoadImage(url);
          if (!img) {
            img = await new Promise<HTMLImageElement>((resolve, reject) => {
              const el = new Image();
              el.crossOrigin = 'anonymous';
              el.onload = () => resolve(el);
              el.onerror = () => reject(new Error('Failed to load clip image for export.'));
              el.src = url;
            });
          }
          const segW = Math.min(960, Math.max(256, width));
          const segH = Math.max(144, Math.round((segW / Math.max(1, img.naturalWidth)) * img.naturalHeight));
          await precomputeExportAlphaMask(`${clip.id}@0`, img, segW, segH, matteOpts);
          completedSteps++;
          onProgress({
            phase: 'matting',
            percent: Math.round((completedSteps / totalSteps) * 45),
            currentFrame: completedSteps,
            totalFrames: totalSteps,
            message: `AI Alpha Matting (${completedSteps}/${totalSteps})...`,
          });
        } else if (clip.type === 'video') {
          const vid = getOrLoadVideo(url);
          if (vid.readyState < 2) {
            await seekVideoToTime(vid, clip.trimStart);
          }
          const segW = Math.min(854, Math.max(256, width));
          const segH = Math.max(144, Math.round((segW / Math.max(1, vid.videoWidth || 16)) * (vid.videoHeight || 9)));
          const stepCount = Math.max(1, Math.ceil(clip.duration * exportSegFps));

          for (let f = 0; f <= stepCount; f++) {
            if (signal.aborted) throw new Error('Export cancelled by user.');
            const localTime = Math.min(clip.duration, f / exportSegFps);
            const mediaDur = vid.duration || clip.sourceDuration || 10;
            let targetSourceTime: number;
            if (clip.freezeFrame) {
              targetSourceTime = clip.freezeSourceTime ?? clip.trimStart;
            } else if (clip.reversed) {
              targetSourceTime = Math.max(0, Math.min(mediaDur - 0.05, clip.trimStart + (clip.duration - localTime) * clip.speed));
            } else {
              targetSourceTime = Math.max(0, Math.min(mediaDur - 0.05, clip.trimStart + localTime * clip.speed));
            }

            await seekVideoToTime(vid, targetSourceTime);
            const exportKey = `${clip.id}@${Math.round(localTime * exportSegFps)}`;
            await precomputeExportAlphaMask(exportKey, vid, segW, segH, matteOpts, `export_${clip.id}`);

            completedSteps++;
            onProgress({
              phase: 'matting',
              percent: Math.round((completedSteps / totalSteps) * 45),
              currentFrame: completedSteps,
              totalFrames: totalSteps,
              message: `AI Alpha Matting · Frame ${completedSteps}/${totalSteps}`,
            });
            // Yield so UI never freezes
            await new Promise((r) => window.setTimeout(r, 0));
          }
        }
      }
    }

    // Phase 2: Real-Time Composite Encoding + Audio Mix
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: true })!;

    const videoStream = canvas.captureStream(fps);
    const audioCtx = getSharedAudioContext();
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }
    const audioDest = audioCtx.createMediaStreamDestination();
    const combinedStream = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...audioDest.stream.getAudioTracks(),
    ]);

    const wantsAlpha = Boolean(settings.transparentAlpha);
    const preferredMimeTypes = wantsAlpha
      ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8,opus', 'video/webm']
      : settings.format === 'mp4' || settings.format === 'mov'
      ? [
          'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
          'video/mp4',
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm',
        ]
      : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

    const mimeType =
      preferredMimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

    const recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: settings.bitrateMbps * 1_000_000,
    });

    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const audioScheduler = new TimelineAudioScheduler();
    const stopPromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      recorder.onerror = () => reject(new Error('MediaRecorder encoding error.'));
    });

    recorder.start(250);
    await audioScheduler.startFrom(0, project.clips, mutedTrackIds, assetUrls, audioDest);

    const startWall = performance.now();
    const basePct = aiClips.length > 0 ? 45 : 0;
    const renderSpanPct = aiClips.length > 0 ? 47 : 92;

    await new Promise<void>((resolve, reject) => {
      const tick = () => {
        if (signal.aborted) {
          audioScheduler.stopAll();
          if (recorder.state !== 'inactive') recorder.stop();
          reject(new Error('Export cancelled by user.'));
          return;
        }

        const elapsed = (performance.now() - startWall) / 1000;
        const currentFrame = Math.min(totalFrames, Math.floor(elapsed * fps));

        renderCompositeFrame(ctx, {
          currentTime: elapsed,
          isPlaying: true,
          width,
          height,
          clips: project.clips,
          visibleTrackIds,
          trackOrder,
          assetUrls,
          preserveAlpha: wantsAlpha,
          exportSegFps: exportSegFps || undefined,
        });

        onProgress({
          phase: 'rendering',
          percent: Math.min(92, basePct + Math.round((elapsed / totalDuration) * renderSpanPct)),
          currentFrame,
          totalFrames,
          message: `Rendering ${width}x${height} @ ${fps}fps${wantsAlpha ? ' (Alpha)' : ''} (${elapsed.toFixed(1)}s / ${totalDuration.toFixed(1)}s)`,
        });

        if (elapsed >= totalDuration) {
          audioScheduler.stopAll();
          if (recorder.state !== 'inactive') recorder.stop();
          resolve();
        } else {
          requestAnimationFrame(tick);
        }
      };
      requestAnimationFrame(tick);
    });

    const rawBlob = await stopPromise;
    const safeBaseName = (project.name || 'pro-video-export')
      .replace(/[^a-zA-Z0-9_\-\u0600-\u06FF ]/g, '_')
      .trim();

    if (!wantsAlpha && (settings.format === 'mp4' || settings.format === 'mov') && !mimeType.includes('mp4')) {
      onProgress({
        phase: 'transcoding',
        percent: 93,
        currentFrame: totalFrames,
        totalFrames,
        message: `Transcoding ${settings.format.toUpperCase()} (${settings.codec.toUpperCase()} + AAC)...`,
      });
      const transcoded = await tryTranscodeWithFFmpeg(rawBlob, settings, (pct) => {
        onProgress({
          phase: 'transcoding',
          percent: 92 + Math.round(pct * 0.08),
          currentFrame: totalFrames,
          totalFrames,
          message: `Transcoding ${settings.format.toUpperCase()}: ${pct}%`,
        });
      });

      if (transcoded) {
        onProgress({
          phase: 'done',
          percent: 100,
          currentFrame: totalFrames,
          totalFrames,
          message: 'Export complete',
        });
        return {
          blob: transcoded.blob,
          url: URL.createObjectURL(transcoded.blob),
          filename: `${safeBaseName}.${transcoded.ext}`,
          actualMimeType: transcoded.mime,
          usedFFmpeg: true,
        };
      }
    }

    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
    onProgress({
      phase: 'done',
      percent: 100,
      currentFrame: totalFrames,
      totalFrames,
      message: 'Export complete',
    });

    return {
      blob: rawBlob,
      url: URL.createObjectURL(rawBlob),
      filename: `${safeBaseName}${wantsAlpha ? '_alpha' : ''}.${ext}`,
      actualMimeType: mimeType,
      usedFFmpeg: false,
    };
  } finally {
    clearExportAlphaCache();
  }
}
