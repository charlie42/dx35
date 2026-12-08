export type FilmStockId =
  | 'none'
  | 'portra400'
  | 'portra160'
  | 'gold200'
  | 'cinestill800t'
  | 'kodachrome64'
  | 'superia400'
  | 'pro400h'
  | 'provia100f'
  | 'fomapan400'
  | 'trix400'
  | 'hp5'
  | 'delta3200';

export type SmartLookId =
  | 'original'
  | 'restore_dim'
  | 'dense_natural'
  | 'soft_editorial'
  | 'kodachrome_slide'
  | 'matte_lowkey'
  | 'cereal_pop'
  | 'portra_warm'
  | 'cinestill_night'
  | 'fuji_crisp'
  | 'fomapan_400'
  | 'mono_editorial'
  | 'pushed_3200';

export type HslBandKey =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'aqua'
  | 'blue'
  | 'purple'
  | 'magenta';

export interface HslBandValue {
  hue: number;     // -1 to +1 (maps to roughly +/- 25 deg)
  sat: number;     // -1 to +1
  density: number; // -1 to +1 (+darkens/deepens hue like subtractive dye, -lightens)
}

export interface ColorWheelValue {
  hue: number;    // 0 to 360 degrees
  amount: number; // 0 to 1
}

export interface LightShape {
  enabled: boolean;
  type: 'linear' | 'radial';
  x: number;        // 0 to 1 (center or start)
  y: number;        // 0 to 1
  angle: number;    // radians (for linear)
  radius: number;   // 0.15 to 1.2 (for radial) or softness (for linear)
  exposure: number; // -2.0 to +2.0 EV
  invert: boolean;
}

export interface EditState {
  // Active smart look & master blend
  activeLook: SmartLookId | 'custom' | 'reference';
  lookStrength: number; // 0 to 1

  // Film emulation (Film X style)
  filmStock: FilmStockId;
  filmStrength: number;  // 0 to 1
  filmCharacter: number; // -1 to +1 (push/pull non-linear exposure response)
  filmWarmth: number;    // -1 to +1 (scanner/lamp balance)

  // Light & Tone
  exposure: number;      // -2.5 to +2.5 EV
  contrast: number;      // -1 to +1
  highlights: number;    // -1 to +1
  shadows: number;       // -1 to +1
  whiteCeiling: number;  // 0.72 to 1.0 (editorial highlight ceiling / paper white)
  blackFloor: number;    // 0.0 to 0.14 (matte ink toe lift / fade)
  clarity: number;       // -1 to +1 (local midtone micro-contrast)

  // Color
  temperature: number;   // -1 to +1
  tint: number;          // -1 to +1
  density: number;       // -1 to +1 (subtractive color density)
  saturation: number;    // -1 to +1
  vibrance: number;      // -1 to +1
  skinTone: number;      // -1 to +1

  // 3-Way Color Balance
  shadowTone: ColorWheelValue;
  midtoneTone: ColorWheelValue;
  highlightTone: ColorWheelValue;

  // 8-band HSL + Density
  hsl: Record<HslBandKey, HslBandValue>;

  // Film Optics
  halation: number;          // 0 to 1
  halationThreshold: number; // 0.55 to 0.95
  grain: number;             // 0 to 1
  grainSize: number;         // 0.5 to 2.5
  vignette: number;          // 0 to 1

  // Light Shaping
  lightShape: LightShape;

  // Exact `/restore` `dim` treatment from Upscaler (grey balance 0.5 -> polychromy/capC=18 -> ×0.80)
  restoreDim: {
    enabled: boolean;
    gains: [number, number, number];
    k: number;
    b: number;
  };

  // Custom 3D .cube LUT
  lutName: string | null;
  lutStrength: number; // 0 to 1
}

export interface Lut3D {
  name: string;
  size: number;
  data: Float32Array; // size^3 * 3 RGB floats in [0,1]
}

export interface ImageStats {
  width: number;
  height: number;
  // Luminance percentiles (0..1)
  p01: number;
  p05: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
  p99: number;
  // Saturation stats
  meanSat: number;
  p90Sat: number;
  // Shadow & highlight RGB tints (channel - mean)
  shadowBias: [number, number, number];
  highlightBias: [number, number, number];
  // Estimated neutral-pixel color cast (R-G, B-G roughly)
  neutralCastTemp: number; // +warm cast, -cool cast
  neutralCastTint: number; // +magenta cast, -green cast
  // OKLab stats for Match Reference
  oklabMean: [number, number, number];
  oklabStd: [number, number, number];
  // Dynamic range flatness indicator (0 = punchy, 1 = very flat HDR)
  hdrFlatness: number;
  // 8-band hue presence (0..1 relative energy per hue band)
  hueEnergy: Record<HslBandKey, number>;
}

export interface SavedRecipe {
  id: string;
  name: string;
  createdAt: number;
  state: EditState;
}

export const HSL_BAND_ORDER: HslBandKey[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'aqua',
  'blue',
  'purple',
  'magenta',
];

export const HSL_BAND_META: Record<HslBandKey, { label: string; swatch: string; centerHue: number }> = {
  red: { label: 'Red', swatch: '#d94848', centerHue: 0 },
  orange: { label: 'Orange', swatch: '#e0823d', centerHue: 30 },
  yellow: { label: 'Yellow', swatch: '#d9be48', centerHue: 60 },
  green: { label: 'Green', swatch: '#4da35c', centerHue: 120 },
  aqua: { label: 'Aqua', swatch: '#44a8a8', centerHue: 180 },
  blue: { label: 'Blue', swatch: '#4678cc', centerHue: 230 },
  purple: { label: 'Purple', swatch: '#8a5cc9', centerHue: 275 },
  magenta: { label: 'Magenta', swatch: '#c95696', centerHue: 320 },
};

export function createDefaultHsl(): Record<HslBandKey, HslBandValue> {
  return {
    red: { hue: 0, sat: 0, density: 0 },
    orange: { hue: 0, sat: 0, density: 0 },
    yellow: { hue: 0, sat: 0, density: 0 },
    green: { hue: 0, sat: 0, density: 0 },
    aqua: { hue: 0, sat: 0, density: 0 },
    blue: { hue: 0, sat: 0, density: 0 },
    purple: { hue: 0, sat: 0, density: 0 },
    magenta: { hue: 0, sat: 0, density: 0 },
  };
}

export function createDefaultEditState(): EditState {
  return {
    activeLook: 'original',
    lookStrength: 1.0,

    filmStock: 'none',
    filmStrength: 0.85,
    filmCharacter: 0,
    filmWarmth: 0,

    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whiteCeiling: 1.0,
    blackFloor: 0.0,
    clarity: 0,

    temperature: 0,
    tint: 0,
    density: 0,
    saturation: 0,
    vibrance: 0,
    skinTone: 0,

    shadowTone: { hue: 215, amount: 0 },
    midtoneTone: { hue: 38, amount: 0 },
    highlightTone: { hue: 40, amount: 0 },

    hsl: createDefaultHsl(),

    halation: 0,
    halationThreshold: 0.78,
    grain: 0,
    grainSize: 1.15,
    vignette: 0,

    lightShape: {
      enabled: false,
      type: 'linear',
      x: 0.5,
      y: 0.5,
      angle: -0.6,
      radius: 0.55,
      exposure: -0.65,
      invert: false,
    },

    restoreDim: {
      enabled: false,
      gains: [1, 1, 1],
      k: 1,
      b: 1,
    },

    lutName: null,
    lutStrength: 0.85,
  };
}

export function cloneEditState(s: EditState): EditState {
  return {
    ...s,
    shadowTone: { ...s.shadowTone },
    midtoneTone: { ...s.midtoneTone },
    highlightTone: { ...s.highlightTone },
    lightShape: { ...s.lightShape },
    restoreDim: {
      ...s.restoreDim,
      gains: [...s.restoreDim.gains] as [number, number, number],
    },
    hsl: {
      red: { ...s.hsl.red },
      orange: { ...s.hsl.orange },
      yellow: { ...s.hsl.yellow },
      green: { ...s.hsl.green },
      aqua: { ...s.hsl.aqua },
      blue: { ...s.hsl.blue },
      purple: { ...s.hsl.purple },
      magenta: { ...s.hsl.magenta },
    },
  };
}
