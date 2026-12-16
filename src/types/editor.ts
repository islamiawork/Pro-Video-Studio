export type Language = 'en' | 'ar';

export type MediaType = 'video' | 'image' | 'audio';

export type TrackType = 'video' | 'overlay' | 'text' | 'audio';

export type SidebarTab =
  | 'media'
  | 'bgRemoval'
  | 'audio'
  | 'text'
  | 'stickers'
  | 'effects'
  | 'transitions'
  | 'filters'
  | 'captions'
  | 'ai';

export type InspectorTab = 'transform' | 'effects' | 'color' | 'audio' | 'text' | 'keyframes';

export interface MediaAsset {
  id: string;
  name: string;
  type: MediaType;
  url: string;
  mimeType: string;
  duration: number;
  width: number;
  height: number;
  size: number;
  folder?: string;
  thumbnailUrl?: string;
  waveform?: number[];
  isSample?: boolean;
  fileBlobId?: string;
}

export interface Keyframe {
  id: string;
  time: number; // seconds relative to clip start
  property: 'x' | 'y' | 'scale' | 'rotation' | 'opacity';
  value: number;
  easing: 'linear' | 'easeInOut';
}

export interface ClipEffects {
  blur: number; // 0..20
  gaussianBlur: number; // 0..30
  glow: number; // 0..100
  glitch: number; // 0..100
  cinematic: number; // 0..100
  vhs: number; // 0..100
  vintage: number; // 0..100
  filmGrain: number; // 0..100
  motionBlur: number; // 0..100
  brightness: number; // -100..100
  contrast: number; // -100..100
  saturation: number; // -100..100
  temperature: number; // -100..100
}

export interface BrushStroke {
  mode: 'restore' | 'remove';
  radius: number; // normalized 0.008..0.12
  points: { x: number; y: number }[]; // normalized 0..1
}

export interface ChromaKeyConfig {
  enabled: boolean;
  color: string;
  similarity: number; // 0..100
  smoothness: number; // 0..100
  aiBackgroundRemoval?: boolean;
  segmentationThreshold?: number; // 0.1..0.9
  bgReplaceType?: 'transparent' | 'color' | 'gradient' | 'image' | 'video';
  bgReplaceColor?: string;
  bgReplaceGradientId?: string;
  bgReplaceImageId?: string;
  bgReplaceVideoId?: string;
  edgeRefinement?: number; // 0..100
  feather?: number; // 0..100
  bgSmoothness?: number; // 0..100
  spillRemoval?: number; // 0..100
  edgeShift?: number; // -50..50
  bgBlur?: number; // 0..100
  brushStrokes?: BrushStroke[];
}

export interface MaskConfig {
  type: 'none' | 'rectangle' | 'circle' | 'vignette';
  feather: number; // 0..100
  scale: number; // 10..150
  x: number; // -50..50
  y: number; // -50..50
}

export interface TextStyle {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  color: string;
  align: 'left' | 'center' | 'right';
  backgroundColor: string;
  backgroundOpacity: number;
  outlineColor: string;
  outlineWidth: number;
  shadowBlur: number;
  shadowColor: string;
  glowColor: string;
  glowBlur: number;
  animation: 'none' | 'fadeIn' | 'slideUp' | 'typewriter' | 'pop';
  rtl: boolean;
}

export interface AudioConfig {
  volume: number; // 0..2
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  noiseReduction: boolean;
  voiceEnhance: boolean;
  normalize?: boolean;
  normalizedGain?: number;
  muted: boolean;
}

export interface TransitionConfig {
  type:
    | 'none'
    | 'fade'
    | 'crossfade'
    | 'slideLeft'
    | 'slideRight'
    | 'pushLeft'
    | 'pushRight'
    | 'zoomIn'
    | 'zoomOut'
    | 'wipe'
    | 'blur'
    | 'flash';
  duration: number; // seconds
}

export interface CropConfig {
  top: number; // 0..45 %
  right: number;
  bottom: number;
  left: number;
}

export type OverlayAnimationType =
  | 'none'
  | 'zoomIn'
  | 'zoomOut'
  | 'slideLeft'
  | 'slideRight'
  | 'slideUp'
  | 'slideDown';

export interface TimelineClip {
  id: string;
  trackId: string;
  mediaId?: string;
  type: 'video' | 'image' | 'audio' | 'text' | 'sticker' | 'caption';
  name: string;
  startTime: number; // timeline position in seconds
  duration: number; // visible duration on timeline in seconds
  trimStart: number; // offset inside source media
  trimEnd: number; // remaining source end offset
  sourceDuration: number;
  speed: number; // 0.25..4
  reversed: boolean;
  freezeFrame?: boolean;
  freezeSourceTime?: number;
  x: number; // -100..100 % offset from center
  y: number; // -100..100 % offset from center
  scale: number; // 0.1..4
  rotation: number; // -180..180 deg
  opacity: number; // 0..1
  crop: CropConfig;
  flipH: boolean;
  flipV: boolean;
  stabilization: number; // 0..100
  borderWidth?: number; // 0..24 px
  borderColor?: string;
  borderRadius?: number; // 0..100 px
  shadowBlur?: number; // 0..50 px
  shadowColor?: string;
  fadeInSec?: number; // 0..3 s
  fadeOutSec?: number; // 0..3 s
  overlayAnimation?: OverlayAnimationType;
  effects: ClipEffects;
  filterPreset: string;
  chromaKey: ChromaKeyConfig;
  mask: MaskConfig;
  textStyle?: TextStyle;
  stickerId?: string;
  audio: AudioConfig;
  transitionIn: TransitionConfig;
  keyframes: Keyframe[];
}

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  locked: boolean;
  visible: boolean;
  muted: boolean;
  height: number;
}

export interface MediaReference {
  id: string;
  name: string;
  type: MediaType;
  mimeType: string;
  duration: number;
  width: number;
  height: number;
  size: number;
  isSample?: boolean;
  sampleUrl?: string;
  fileBlobId?: string;
  folder?: string;
}

export interface EditorProject {
  id: string;
  name: string;
  resolutionWidth: number;
  resolutionHeight: number;
  fps: number;
  duration: number;
  tracks: Track[];
  clips: TimelineClip[];
  mediaRefs: MediaReference[];
  createdAt: number;
  updatedAt: number;
}

export interface ExportSettings {
  format: 'mp4' | 'mov' | 'webm';
  resolution: 'original' | '480p' | '720p' | '1080p' | '2k' | '4k';
  fps: 24 | 25 | 30 | 50 | 60;
  codec: 'h264' | 'h265';
  quality: 'draft' | 'standard' | 'high' | 'master';
  bitrateMbps: number;
  audioCodec: 'aac' | 'opus';
  transparentAlpha?: boolean;
}

export function createDefaultEffects(): ClipEffects {
  return {
    blur: 0,
    gaussianBlur: 0,
    glow: 0,
    glitch: 0,
    cinematic: 0,
    vhs: 0,
    vintage: 0,
    filmGrain: 0,
    motionBlur: 0,
    brightness: 0,
    contrast: 0,
    saturation: 0,
    temperature: 0,
  };
}

export function createDefaultClipBase(
  overrides: Partial<TimelineClip> & Pick<TimelineClip, 'id' | 'trackId' | 'type' | 'name' | 'startTime' | 'duration'>
): TimelineClip {
  return {
    sourceDuration: overrides.duration,
    trimStart: 0,
    trimEnd: 0,
    speed: 1,
    reversed: false,
    x: 0,
    y: 0,
    scale: 1,
    rotation: 0,
    opacity: 1,
    crop: { top: 0, right: 0, bottom: 0, left: 0 },
    flipH: false,
    flipV: false,
    stabilization: 0,
    borderWidth: 0,
    borderColor: '#FFFFFF',
    borderRadius: 0,
    shadowBlur: 0,
    shadowColor: 'rgba(0,0,0,0.75)',
    fadeInSec: 0,
    fadeOutSec: 0,
    overlayAnimation: 'none',
    effects: createDefaultEffects(),
    filterPreset: 'none',
    chromaKey: {
      enabled: false,
      color: '#00b140',
      similarity: 32,
      smoothness: 18,
      aiBackgroundRemoval: true,
      segmentationThreshold: 0.45,
      bgReplaceType: 'transparent',
      bgReplaceColor: '#1E1038',
      bgReplaceGradientId: 'royal_violet',
      edgeRefinement: 68,
      feather: 18,
      bgSmoothness: 45,
      spillRemoval: 62,
      edgeShift: 0,
      bgBlur: 0,
      brushStrokes: [],
    },
    mask: {
      type: 'none',
      feather: 15,
      scale: 85,
      x: 0,
      y: 0,
    },
    audio: {
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      noiseReduction: false,
      voiceEnhance: false,
      normalize: false,
      normalizedGain: 1,
      muted: false,
    },
    transitionIn: {
      type: 'none',
      duration: 0.6,
    },
    keyframes: [],
    ...overrides,
  };
}
