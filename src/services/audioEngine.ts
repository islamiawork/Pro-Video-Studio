import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';
import { AudioConfig, TimelineClip } from '../types/editor';

let sharedAudioCtx: AudioContext | null = null;
const decodedAudioCache = new Map<string, AudioBuffer>();

export function getSharedAudioContext(): AudioContext {
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioContext();
  }
  return sharedAudioCtx;
}

export async function decodeMediaAudio(assetId: string, url: string): Promise<AudioBuffer | null> {
  if (decodedAudioCache.has(assetId)) {
    return decodedAudioCache.get(assetId)!;
  }
  try {
    const ctx = getSharedAudioContext();
    const response = await fetch(url);
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    decodedAudioCache.set(assetId, audioBuffer);
    return audioBuffer;
  } catch {
    return null;
  }
}

export function extractWaveformPeaks(buffer: AudioBuffer, bars = 120): number[] {
  const channelData = buffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(channelData.length / bars));
  const peaks: number[] = [];
  for (let i = 0; i < bars; i++) {
    const start = i * blockSize;
    let max = 0;
    for (
      let j = 0;
      j < blockSize && start + j < channelData.length;
      j += Math.max(1, Math.floor(blockSize / 32))
    ) {
      const v = Math.abs(channelData[start + j]);
      if (v > max) max = v;
    }
    peaks.push(Math.min(1, max));
  }
  return peaks;
}

/** Computes real peak normalization multiplier targeting -1 dBFS (0.891) */
export function computeNormalizationGain(buffer: AudioBuffer, targetPeak = 0.89): number {
  let maxPeak = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i += 8) {
      const abs = Math.abs(data[i]);
      if (abs > maxPeak) maxPeak = abs;
    }
  }
  if (maxPeak < 0.001) return 1;
  return Math.min(6, Math.max(0.25, targetPeak / maxPeak));
}

export interface SilenceSegment {
  start: number;
  end: number;
  duration: number;
}

export function detectSilenceSegments(
  buffer: AudioBuffer,
  threshold = 0.025,
  minSilenceSec = 0.45
): SilenceSegment[] {
  const data = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  const windowSamples = Math.max(1, Math.floor(sampleRate * 0.05));
  const segments: SilenceSegment[] = [];
  let silenceStart: number | null = null;

  for (let i = 0; i < data.length; i += windowSamples) {
    let rms = 0;
    const count = Math.min(windowSamples, data.length - i);
    for (let j = 0; j < count; j++) {
      rms += data[i + j] * data[i + j];
    }
    rms = Math.sqrt(rms / count);
    const timeSec = i / sampleRate;

    if (rms < threshold) {
      if (silenceStart === null) silenceStart = timeSec;
    } else if (silenceStart !== null) {
      const dur = timeSec - silenceStart;
      if (dur >= minSilenceSec) {
        segments.push({ start: silenceStart, end: timeSec, duration: dur });
      }
      silenceStart = null;
    }
  }

  if (silenceStart !== null) {
    const end = buffer.duration;
    const dur = end - silenceStart;
    if (dur >= minSilenceSec) {
      segments.push({ start: silenceStart, end, duration: dur });
    }
  }
  return segments;
}

/** Renders an enhanced AudioBuffer offline using real Web Audio filters, compression, normalization & fades */
export async function renderEnhancedAudioBuffer(
  buffer: AudioBuffer,
  config: AudioConfig
): Promise<AudioBuffer> {
  const offline = new OfflineAudioContext(
    buffer.numberOfChannels,
    buffer.length,
    buffer.sampleRate
  );
  const source = offline.createBufferSource();
  source.buffer = buffer;

  let tail: AudioNode = source;

  if (config.noiseReduction) {
    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 95;
    const lp = offline.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 11500;
    tail.connect(hp);
    hp.connect(lp);
    tail = lp;
  }

  if (config.voiceEnhance) {
    const presence = offline.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3100;
    presence.Q.value = 1.1;
    presence.gain.value = 5.5;
    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 3.5;
    tail.connect(presence);
    presence.connect(comp);
    tail = comp;
  }

  const normMult = config.normalize ? computeNormalizationGain(buffer) : 1;
  const targetGain = Math.max(0, Math.min(4, config.volume * normMult));

  const gainNode = offline.createGain();
  const dur = buffer.duration;
  const fadeIn = Math.min(config.fadeIn, dur * 0.45);
  const fadeOut = Math.min(config.fadeOut, dur * 0.45);

  if (fadeIn > 0.02) {
    gainNode.gain.setValueAtTime(0.001, 0);
    gainNode.gain.linearRampToValueAtTime(targetGain, fadeIn);
  } else {
    gainNode.gain.setValueAtTime(targetGain, 0);
  }

  if (fadeOut > 0.02) {
    gainNode.gain.setValueAtTime(targetGain, Math.max(0, dur - fadeOut));
    gainNode.gain.linearRampToValueAtTime(0.001, dur);
  }

  tail.connect(gainNode);
  gainNode.connect(offline.destination);
  source.start(0);
  return offline.startRendering();
}

export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length * numChannels * 2;
  const arrayBuffer = new ArrayBuffer(44 + length);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + length, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, length, true);

  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

let audioFfmpeg: FFmpeg | null = null;

export async function exportProcessedAudio(
  buffer: AudioBuffer,
  config: AudioConfig,
  format: 'wav' | 'mp3'
): Promise<{ blob: Blob; ext: 'wav' | 'mp3'; note?: string }> {
  const processed = await renderEnhancedAudioBuffer(buffer, config);
  const wavBlob = audioBufferToWavBlob(processed);

  if (format === 'wav') {
    return { blob: wavBlob, ext: 'wav' };
  }

  try {
    if (!audioFfmpeg) audioFfmpeg = new FFmpeg();
    if (!audioFfmpeg.loaded) await audioFfmpeg.load();
    await audioFfmpeg.writeFile('in.wav', await fetchFile(wavBlob));
    await audioFfmpeg.exec(['-i', 'in.wav', '-codec:a', 'libmp3lame', '-b:a', '192k', 'out.mp3']);
    const data = await audioFfmpeg.readFile('out.mp3');
    const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new TextEncoder().encode(String(data));
    return { blob: new Blob([bytes], { type: 'audio/mpeg' }), ext: 'mp3' };
  } catch {
    return {
      blob: wavBlob,
      ext: 'wav',
      note: 'MP3 encoder WASM unavailable in this sandbox; exported lossless WAV instead.',
    };
  }
}

/** Live A/B preview player for testing enhanced audio settings before applying */
export class AudioPreviewPlayer {
  private source: AudioBufferSourceNode | null = null;

  stop() {
    if (this.source) {
      try {
        this.source.stop();
        this.source.disconnect();
      } catch {
        // Ignore
      }
      this.source = null;
    }
  }

  async playPreview(
    buffer: AudioBuffer,
    config: AudioConfig,
    offsetSec = 0,
    onEnded?: () => void
  ) {
    this.stop();
    const ctx = getSharedAudioContext();
    if (ctx.state === 'suspended') await ctx.resume();

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    let tail: AudioNode = source;

    if (config.noiseReduction) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 95;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 11500;
      tail.connect(hp);
      hp.connect(lp);
      tail = lp;
    }

    if (config.voiceEnhance) {
      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 3100;
      presence.Q.value = 1.1;
      presence.gain.value = 5.5;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.ratio.value = 3.5;
      tail.connect(presence);
      presence.connect(comp);
      tail = comp;
    }

    const normMult = config.normalize ? computeNormalizationGain(buffer) : 1;
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(4, config.volume * normMult));

    tail.connect(gain);
    gain.connect(ctx.destination);

    source.onended = () => {
      if (this.source === source) this.source = null;
      onEnded?.();
    };
    this.source = source;
    source.start(0, Math.max(0, Math.min(buffer.duration - 0.1, offsetSec)), 12);
  }
}

/** Manages synchronized real-time Web Audio playback for all timeline audio & unmuted video clips */
export class TimelineAudioScheduler {
  private activeNodes = new Map<string, { source: AudioBufferSourceNode; gain: GainNode }>();

  stopAll() {
    this.activeNodes.forEach(({ source }) => {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Already stopped
      }
    });
    this.activeNodes.clear();
  }

  async startFrom(
    currentTime: number,
    clips: TimelineClip[],
    mutedTrackIds: Set<string>,
    assetUrls: Map<string, string>,
    destination?: AudioNode
  ) {
    this.stopAll();
    const ctx = getSharedAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const targetNode = destination ?? ctx.destination;

    for (const clip of clips) {
      if ((clip.type !== 'audio' && clip.type !== 'video') || !clip.mediaId) continue;
      if (clip.audio.muted || mutedTrackIds.has(clip.trackId)) continue;
      const clipEnd = clip.startTime + clip.duration;
      if (clipEnd <= currentTime) continue;

      const url = assetUrls.get(clip.mediaId);
      if (!url) continue;
      const buffer = await decodeMediaAudio(clip.mediaId, url);
      if (!buffer) continue;

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = Math.max(0.25, Math.min(4, clip.speed));

      let chainTail: AudioNode = source;

      if (clip.audio.noiseReduction) {
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 95;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 11500;
        chainTail.connect(hp);
        hp.connect(lp);
        chainTail = lp;
      }

      if (clip.audio.voiceEnhance) {
        const presence = ctx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.value = 3100;
        presence.Q.value = 1.1;
        presence.gain.value = 5.5;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -20;
        comp.ratio.value = 3.5;
        chainTail.connect(presence);
        presence.connect(comp);
        chainTail = comp;
      }

      const normMult = clip.audio.normalize ? computeNormalizationGain(buffer) : 1;
      const gainNode = ctx.createGain();
      const baseVol = Math.max(0, Math.min(4, clip.audio.volume * normMult));
      const now = ctx.currentTime;
      const startDelay = Math.max(0, clip.startTime - currentTime);
      const offsetInClip = Math.max(0, currentTime - clip.startTime);
      const sourceOffset = Math.min(
        Math.max(0, buffer.duration - 0.05),
        clip.trimStart + offsetInClip * clip.speed
      );
      const playDuration = Math.max(0.05, clip.duration - offsetInClip);

      const fadeIn = Math.min(clip.audio.fadeIn, playDuration * 0.45);
      const fadeOut = Math.min(clip.audio.fadeOut, playDuration * 0.45);
      const startAt = now + startDelay;
      const endAt = startAt + playDuration;

      if (fadeIn > 0.02 && offsetInClip < fadeIn) {
        gainNode.gain.setValueAtTime(0.001, startAt);
        gainNode.gain.linearRampToValueAtTime(baseVol, startAt + (fadeIn - offsetInClip));
      } else {
        gainNode.gain.setValueAtTime(baseVol, startAt);
      }

      if (fadeOut > 0.02) {
        gainNode.gain.setValueAtTime(baseVol, Math.max(startAt, endAt - fadeOut));
        gainNode.gain.linearRampToValueAtTime(0.001, endAt);
      }

      chainTail.connect(gainNode);
      gainNode.connect(targetNode);

      try {
        source.start(startAt, sourceOffset, playDuration * clip.speed);
        this.activeNodes.set(clip.id, { source, gain: gainNode });
      } catch {
        // Ignore out-of-range offsets
      }
    }
  }
}

export async function base64ToBlob(base64: string, mimeType: string): Promise<Blob> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
