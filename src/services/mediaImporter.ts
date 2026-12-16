import { decodeMediaAudio, extractWaveformPeaks } from './audioEngine';
import { saveMediaBlob } from './indexedDb';
import { MediaAsset, MediaType } from '../types/editor';

export function detectMediaType(file: File): MediaType | null {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('audio/')) return 'audio';
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (['mp4', 'mov', 'webm', 'mkv', 'm4v'].includes(ext)) return 'video';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(ext)) return 'image';
  if (['mp3', 'wav', 'aac', 'm4a', 'ogg', 'flac'].includes(ext)) return 'audio';
  return null;
}

async function probeVideoFile(
  url: string
): Promise<{ duration: number; width: number; height: number; thumbnailUrl?: string }> {
  return new Promise((resolve) => {
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    vid.muted = true;
    vid.src = url;
    vid.onloadeddata = () => {
      vid.currentTime = Math.min(0.5, (vid.duration || 1) * 0.25);
    };
    vid.onseeked = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = Math.round((320 / (vid.videoWidth || 16)) * (vid.videoHeight || 9));
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(vid, 0, 0, canvas.width, canvas.height);
      const thumbnailUrl = canvas.toDataURL('image/jpeg', 0.72);
      resolve({
        duration: Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 5,
        width: vid.videoWidth || 1920,
        height: vid.videoHeight || 1080,
        thumbnailUrl,
      });
    };
    vid.onerror = () => {
      resolve({ duration: 5, width: 1920, height: 1080 });
    };
  });
}

async function probeImageFile(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.src = url;
    img.onload = () => resolve({ width: img.naturalWidth || 1920, height: img.naturalHeight || 1080 });
    img.onerror = () => resolve({ width: 1920, height: 1080 });
  });
}

export async function importMediaFile(file: File): Promise<MediaAsset | null> {
  const mediaType = detectMediaType(file);
  if (!mediaType) return null;

  const id = `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const blobId = `blob_${id}`;
  const url = URL.createObjectURL(file);

  let duration = 5;
  let width = 1920;
  let height = 1080;
  let thumbnailUrl: string | undefined;
  let waveform: number[] | undefined;

  if (mediaType === 'video') {
    const info = await probeVideoFile(url);
    duration = info.duration;
    width = info.width;
    height = info.height;
    thumbnailUrl = info.thumbnailUrl;
    // Attempt waveform extraction for audio track
    const audioBuf = await decodeMediaAudio(id, url);
    if (audioBuf) {
      waveform = extractWaveformPeaks(audioBuf, 100);
    }
  } else if (mediaType === 'image') {
    const info = await probeImageFile(url);
    width = info.width;
    height = info.height;
    thumbnailUrl = url;
    duration = 5;
  } else if (mediaType === 'audio') {
    const audioBuf = await decodeMediaAudio(id, url);
    if (audioBuf) {
      duration = audioBuf.duration;
      waveform = extractWaveformPeaks(audioBuf, 120);
    } else {
      duration = 10;
    }
    width = 0;
    height = 0;
  }

  await saveMediaBlob({
    id: blobId,
    name: file.name,
    mimeType: file.type || `${mediaType}/*`,
    blob: file,
    waveform,
    thumbnailUrl,
    duration,
    width,
    height,
    createdAt: Date.now(),
  });

  return {
    id,
    name: file.name,
    type: mediaType,
    url,
    mimeType: file.type || `${mediaType}/*`,
    duration,
    width,
    height,
    size: file.size,
    thumbnailUrl,
    waveform,
    fileBlobId: blobId,
    folder: 'Imported',
  };
}
