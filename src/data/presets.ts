import { ClipEffects, MediaAsset, TextStyle, TransitionConfig } from '../types/editor';

export const SAMPLE_MEDIA_ASSETS: MediaAsset[] = [
  {
    id: 'sample_alpine',
    name: 'Alpine Sunrise.jpg',
    type: 'image',
    url: '/src/assets/images/sample_alpine_sunrise_1797338844043.jpg',
    thumbnailUrl: '/src/assets/images/sample_alpine_sunrise_1797338844043.jpg',
    mimeType: 'image/jpeg',
    duration: 5,
    width: 1920,
    height: 1080,
    size: 420000,
    isSample: true,
    folder: 'Samples',
  },
  {
    id: 'sample_urban',
    name: 'Urban Rain Night.jpg',
    type: 'image',
    url: '/src/assets/images/sample_urban_night_1797338845532.jpg',
    thumbnailUrl: '/src/assets/images/sample_urban_night_1797338845532.jpg',
    mimeType: 'image/jpeg',
    duration: 5,
    width: 1920,
    height: 1080,
    size: 460000,
    isSample: true,
    folder: 'Samples',
  },
  {
    id: 'sample_lens',
    name: 'Cinema Lens Macro.jpg',
    type: 'image',
    url: '/src/assets/images/sample_studio_craft_1797338846999.jpg',
    thumbnailUrl: '/src/assets/images/sample_studio_craft_1797338846999.jpg',
    mimeType: 'image/jpeg',
    duration: 5,
    width: 1920,
    height: 1080,
    size: 380000,
    isSample: true,
    folder: 'Samples',
  },
];

export interface EffectPreset {
  id: string;
  name: string;
  nameAr: string;
  category: 'effect' | 'filter';
  patch: Partial<ClipEffects>;
  description: string;
}

export const EFFECT_PRESETS: EffectPreset[] = [
  {
    id: 'blur',
    name: 'Soft Blur',
    nameAr: 'تمويه ناعم',
    category: 'effect',
    patch: { blur: 6 },
    description: 'Smooth directional optical softness',
  },
  {
    id: 'gaussian',
    name: 'Gaussian Blur',
    nameAr: 'تمويه غاوسي',
    category: 'effect',
    patch: { gaussianBlur: 12 },
    description: 'Deep background depth blur',
  },
  {
    id: 'glow',
    name: 'Halation Glow',
    nameAr: 'توهج سينمائي',
    category: 'effect',
    patch: { glow: 55 },
    description: 'Soft highlight bloom',
  },
  {
    id: 'glitch',
    name: 'RGB Glitch',
    nameAr: 'تشويش رقمي',
    category: 'effect',
    patch: { glitch: 65 },
    description: 'Chromatic split & scanlines',
  },
  {
    id: 'cinematic',
    name: 'Cinematic Widescreen',
    nameAr: 'إطار سينمائي',
    category: 'effect',
    patch: { cinematic: 80, contrast: 15, saturation: 10 },
    description: '2.39:1 letterbox with filmic contrast',
  },
  {
    id: 'vhs',
    name: 'VHS Tape',
    nameAr: 'شريط VHS',
    category: 'effect',
    patch: { vhs: 70, filmGrain: 35, saturation: -12 },
    description: 'Analog tracking lines & chroma bleed',
  },
  {
    id: 'vintage',
    name: 'Vintage 16mm',
    nameAr: 'كلاسيكي قديم',
    category: 'effect',
    patch: { vintage: 75, temperature: 25, contrast: 10 },
    description: 'Warm nostalgic emulsion tone',
  },
  {
    id: 'grain',
    name: 'Film Grain',
    nameAr: 'تحبيب الفيلم',
    category: 'effect',
    patch: { filmGrain: 55 },
    description: 'Organic 35mm silver halide texture',
  },
  {
    id: 'motion_blur',
    name: 'Motion Blur',
    nameAr: 'ضبابية الحركة',
    category: 'effect',
    patch: { motionBlur: 55 },
    description: 'Directional shutter smear',
  },
  {
    id: 'filter_bw',
    name: 'Black & White',
    nameAr: 'أبيض وأسود',
    category: 'filter',
    patch: { saturation: -100, contrast: 18, brightness: 0 },
    description: 'Clean monochrome grayscale look',
  },
  {
    id: 'filter_warm',
    name: 'Warm Filter',
    nameAr: 'فلتر دافئ',
    category: 'filter',
    patch: { temperature: 38, saturation: 12, brightness: 4 },
    description: 'Warm amber daylight cast',
  },
  {
    id: 'filter_cool',
    name: 'Cool Filter',
    nameAr: 'فلتر بارد',
    category: 'filter',
    patch: { temperature: -36, saturation: -8, contrast: 8 },
    description: 'Crisp cool blue tones',
  },
  {
    id: 'filter_cinematic_grade',
    name: 'Cinematic Color Grade',
    nameAr: 'تدرج ألوان سينمائي',
    category: 'filter',
    patch: { contrast: 22, saturation: 14, temperature: 14, brightness: -4, cinematic: 45 },
    description: 'Balanced cinema contrast & dynamic range',
  },
  {
    id: 'filter_noir',
    name: 'Monochrome Noir',
    nameAr: 'نوار درامي',
    category: 'filter',
    patch: { saturation: -100, contrast: 36, brightness: -8, filmGrain: 25 },
    description: 'High-contrast B&W cinema look',
  },
  {
    id: 'filter_golden',
    name: 'Golden Hour',
    nameAr: 'الساعة الذهبية',
    category: 'filter',
    patch: { temperature: 42, saturation: 18, brightness: 6, glow: 20 },
    description: 'Warm sunset highlights',
  },
];

export const TRANSITION_PRESETS: {
  id: TransitionConfig['type'];
  name: string;
  nameAr: string;
  duration: number;
}[] = [
  { id: 'none', name: 'Cut (None)', nameAr: 'قطع مباشر', duration: 0 },
  { id: 'fade', name: 'Fade In', nameAr: 'تلاشي للداخل', duration: 0.6 },
  { id: 'crossfade', name: 'Cross Dissolve', nameAr: 'تلاشي متقاطع', duration: 0.6 },
  { id: 'slideLeft', name: 'Slide Left', nameAr: 'انزلاق لليسار', duration: 0.5 },
  { id: 'slideRight', name: 'Slide Right', nameAr: 'انزلاق لليمين', duration: 0.5 },
  { id: 'pushLeft', name: 'Push Left', nameAr: 'دفع لليسار', duration: 0.55 },
  { id: 'pushRight', name: 'Push Right', nameAr: 'دفع لليمين', duration: 0.55 },
  { id: 'zoomIn', name: 'Zoom In', nameAr: 'تقريب', duration: 0.45 },
  { id: 'zoomOut', name: 'Zoom Out', nameAr: 'تبعيد', duration: 0.45 },
  { id: 'wipe', name: 'Linear Wipe', nameAr: 'مسح خطي', duration: 0.55 },
  { id: 'blur', name: 'Blur Transition', nameAr: 'انتقال تمويهي', duration: 0.65 },
  { id: 'flash', name: 'White Flash', nameAr: 'وميض أبيض', duration: 0.35 },
];

export interface TextPreset {
  id: string;
  name: string;
  nameAr: string;
  style: TextStyle;
}

export const TEXT_PRESETS: TextPreset[] = [
  {
    id: 'cinematic_title',
    name: 'Cinematic Title',
    nameAr: 'عنوان سينمائي',
    style: {
      text: 'PRO VIDEO STUDIO',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 64,
      fontWeight: 700,
      color: '#FFFFFF',
      align: 'center',
      backgroundColor: '#000000',
      backgroundOpacity: 0,
      outlineColor: '#000000',
      outlineWidth: 0,
      shadowBlur: 18,
      shadowColor: 'rgba(0,0,0,0.85)',
      glowColor: '#8B5CF6',
      glowBlur: 0,
      animation: 'fadeIn',
      rtl: false,
    },
  },
  {
    id: 'arabic_headline',
    name: 'Arabic Headline (Cairo)',
    nameAr: 'عنوان عربي (Cairo)',
    style: {
      text: 'إنتاج سينمائي احترافي',
      fontFamily: 'Cairo',
      fontSize: 64,
      fontWeight: 700,
      color: '#FFFFFF',
      align: 'center',
      backgroundColor: '#1A1033',
      backgroundOpacity: 0.7,
      outlineColor: '#000000',
      outlineWidth: 0,
      shadowBlur: 12,
      shadowColor: 'rgba(0,0,0,0.7)',
      glowColor: '#A855F7',
      glowBlur: 0,
      animation: 'slideUp',
      rtl: true,
    },
  },
  {
    id: 'lower_third',
    name: 'Broadcast Lower Third',
    nameAr: 'شريط تعريفي سفلي',
    style: {
      text: 'Director Cut · Scene 01',
      fontFamily: 'DM Sans',
      fontSize: 36,
      fontWeight: 600,
      color: '#F8FAFC',
      align: 'left',
      backgroundColor: '#1E1633',
      backgroundOpacity: 0.85,
      outlineColor: '#8B5CF6',
      outlineWidth: 0,
      shadowBlur: 8,
      shadowColor: 'rgba(0,0,0,0.6)',
      glowColor: '#8B5CF6',
      glowBlur: 0,
      animation: 'slideUp',
      rtl: false,
    },
  },
  {
    id: 'neon_accent',
    name: 'Studio Glow Title',
    nameAr: 'نص متوهج',
    style: {
      text: 'NEXT CHAPTER',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 58,
      fontWeight: 800,
      color: '#DDD6FE',
      align: 'center',
      backgroundColor: '#000000',
      backgroundOpacity: 0,
      outlineColor: '#6D28D9',
      outlineWidth: 2,
      shadowBlur: 0,
      shadowColor: '#000000',
      glowColor: '#8B5CF6',
      glowBlur: 24,
      animation: 'pop',
      rtl: false,
    },
  },
  {
    id: 'subtitle_clean',
    name: 'Clean Subtitle Box',
    nameAr: 'ترجمة سفلية واضحة',
    style: {
      text: 'Subtitle text appears here',
      fontFamily: 'Cairo',
      fontSize: 34,
      fontWeight: 600,
      color: '#FFFFFF',
      align: 'center',
      backgroundColor: '#000000',
      backgroundOpacity: 0.72,
      outlineColor: '#000000',
      outlineWidth: 2,
      shadowBlur: 4,
      shadowColor: 'rgba(0,0,0,0.9)',
      glowColor: '#000000',
      glowBlur: 0,
      animation: 'none',
      rtl: false,
    },
  },
];

export interface StickerDef {
  id: string;
  label: string;
  labelAr: string;
  color: string;
  shape: 'rec' | 'frame' | 'arrow' | 'star' | 'play' | 'subscribe' | 'lowerbar' | 'timecode';
}

export const STICKER_PRESETS: StickerDef[] = [
  { id: 'rec_badge', label: 'REC Indicator', labelAr: 'مؤشر تسجيل', color: '#EF4444', shape: 'rec' },
  { id: 'viewfinder', label: 'Camera Viewfinder', labelAr: 'إطار كاميرا', color: '#F8FAFC', shape: 'frame' },
  { id: 'arrow_right', label: 'Focus Arrow', labelAr: 'سهم تركيز', color: '#8B5CF6', shape: 'arrow' },
  { id: 'star_burst', label: 'Highlight Star', labelAr: 'نجمة تمييز', color: '#F59E0B', shape: 'star' },
  { id: 'play_badge', label: 'Play Emblem', labelAr: 'رمز تشغيل', color: '#10B981', shape: 'play' },
  { id: 'subscribe_tag', label: 'Follow Callout', labelAr: 'دعوة متابعة', color: '#EF4444', shape: 'subscribe' },
  { id: 'lower_bar', label: 'Accent Rule', labelAr: 'شريط سفلي', color: '#A855F7', shape: 'lowerbar' },
  { id: 'time_stamp', label: 'Film Marker', labelAr: 'علامة فيلم', color: '#E2E8F0', shape: 'timecode' },
];

export interface SuggestedBackground {
  id: string;
  name: string;
  nameAr: string;
  kind: 'gradient' | 'image';
  colors?: [string, string];
  radial?: boolean;
  sampleAssetId?: string;
  previewUrl?: string;
}

export const SUGGESTED_BACKGROUNDS: SuggestedBackground[] = [
  {
    id: 'royal_violet',
    name: 'Royal Violet Studio',
    nameAr: 'استوديو بنفسجي ملكي',
    kind: 'gradient',
    colors: ['#5B21B6', '#120A24'],
    radial: true,
  },
  {
    id: 'velvet_plum',
    name: 'Velvet Plum Glow',
    nameAr: 'توهج أرجواني مخملي',
    kind: 'gradient',
    colors: ['#9333EA', '#1E1035'],
  },
  {
    id: 'midnight_studio',
    name: 'Midnight Studio',
    nameAr: 'استوديو منتصف الليل',
    kind: 'gradient',
    colors: ['#312E81', '#090714'],
    radial: true,
  },
  {
    id: 'sunset_magenta',
    name: 'Sunset Horizon',
    nameAr: 'أفق الغروب',
    kind: 'gradient',
    colors: ['#C026D3', '#F59E0B'],
  },
  {
    id: 'emerald_depth',
    name: 'Emerald Studio',
    nameAr: 'استوديو زمردي',
    kind: 'gradient',
    colors: ['#0F766E', '#0B132B'],
    radial: true,
  },
  {
    id: 'clean_gallery',
    name: 'Clean Light Studio',
    nameAr: 'استوديو أبيض ناعم',
    kind: 'gradient',
    colors: ['#F8FAFC', '#CBD5E1'],
  },
  {
    id: 'sample_alpine_bg',
    name: 'Alpine Sunrise',
    nameAr: 'شروق جبال الألب',
    kind: 'image',
    sampleAssetId: 'sample_alpine',
    previewUrl: '/src/assets/images/sample_alpine_sunrise_1797338844043.jpg',
  },
  {
    id: 'sample_urban_bg',
    name: 'Urban Rain Night',
    nameAr: 'مدينة ليلية ممطرة',
    kind: 'image',
    sampleAssetId: 'sample_urban',
    previewUrl: '/src/assets/images/sample_urban_night_1797338845532.jpg',
  },
  {
    id: 'sample_lens_bg',
    name: 'Cinema Lens Studio',
    nameAr: 'استوديو العدسة السينمائية',
    kind: 'image',
    sampleAssetId: 'sample_lens',
    previewUrl: '/src/assets/images/sample_studio_craft_1797338846999.jpg',
  },
];

