import {
  cloneGeometryState,
  createDefaultGeometryState,
  type GeometryState,
  sanitizeGeometryState,
} from './geometry';

export * from './geometry';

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
  | 'matte_lowkey'
  | 'cereal_pop';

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
  hue: number; // -1 to +1 (maps to roughly +/- 25 deg)
  sat: number; // -1 to +1
  density: number; // -1 to +1 (+darkens/deepens hue like subtractive dye, -lightens)
}

export interface ColorWheelValue {
  hue: number; // 0 to 360 degrees
  amount: number; // 0 to 1
}

export interface LightShape {
  enabled: boolean;
  type: 'linear' | 'radial';
  x: number; // 0 to 1 (center or start)
  y: number; // 0 to 1
  angle: number; // radians (for linear)
  radius: number; // 0.15 to 1.2 (for radial) or softness (for linear)
  exposure: number; // -2.0 to +2.0 EV
  invert: boolean;
}

export interface EditState {
  // Active smart look & master blend
  activeLook: SmartLookId | 'custom' | 'reference';
  lookStrength: number; // 0 to 1

  // Film emulation (Film X style)
  filmStock: FilmStockId;
  filmStrength: number; // 0 to 1
  filmCharacter: number; // -1 to +1 (push/pull non-linear exposure response)
  filmWarmth: number; // -1 to +1 (scanner/lamp balance)

  // Light & Tone
  exposure: number; // -2.5 to +2.5 EV
  contrast: number; // -1 to +1
  highlights: number; // -1 to +1
  shadows: number; // -1 to +1
  whiteCeiling: number; // 0.72 to 1.0 (editorial highlight ceiling / paper white)
  blackFloor: number; // 0.0 to 0.14 (matte ink toe lift / fade)
  clarity: number; // -1 to +1 (local midtone micro-contrast)

  // Color
  temperature: number; // -1 to +1
  tint: number; // -1 to +1
  density: number; // -1 to +1 (subtractive color density)
  saturation: number; // -1 to +1
  vibrance: number; // -1 to +1
  skinTone: number; // -1 to +1

  // 3-Way Color Balance
  shadowTone: ColorWheelValue;
  midtoneTone: ColorWheelValue;
  highlightTone: ColorWheelValue;

  // 8-band HSL + Density
  hsl: Record<HslBandKey, HslBandValue>;

  // Film Optics
  halation: number; // 0 to 1
  halationThreshold: number; // 0.55 to 0.95
  grain: number; // 0 to 1
  grainSize: number; // 0.6 to 4.0
  grainClump: number; // 0 to 1 (multi-crystal clumping & high-ISO edge breakup)
  emulsionSoftness: number; // 0 to 1 (per-layer optical gelatin MTF scatter)
  colorPurity: number; // 0 to 1 (chemical DIR coupler inter-image inhibition)
  vignette: number; // 0 to 1

  // Light Shaping
  lightShape: LightShape;

  // Exact `/restore` `dim` treatment from Upscaler (grey balance 0.5 -> polychromy/capC=18 -> ×0.80)
  restoreDim: {
    enabled: boolean;
    gains: [number, number, number];
    rawGains: [number, number, number];
    balance: number; // 0 to 1 (0.5 matches exact /restore dim)
    k: number; // 0 to 1 (chroma-capped saturation multiplier)
    b: number; // 0.5 to 1.0 (dim brightness multiplier, default 0.80)
  };

  // Custom 3D .cube LUT
  lutName: string | null;
  lutStrength: number; // 0 to 1

  // Perspective & Crop geometry
  geometry: GeometryState;
}

export interface Lut3D {
  name: string;
  size: number;
  data: Float32Array; // size^3 * 3 RGB floats
  domainMin?: [number, number, number];
  domainMax?: [number, number, number];
}

export interface ImageStats {
  width: number;
  height: number;
  // Luminance percentiles (0..1)
  p01: number;
  p05: number;
  p50: number;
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

export const HSL_BAND_META: Record<
  HslBandKey,
  { label: string; swatch: string; centerHue: number }
> = {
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
    midtoneTone: { hue: 40, amount: 0 },
    highlightTone: { hue: 40, amount: 0 },

    hsl: createDefaultHsl(),

    halation: 0,
    halationThreshold: 0.78,
    grain: 0,
    grainSize: 1.0,
    grainClump: 0.3,
    emulsionSoftness: 0,
    colorPurity: 0,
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
      rawGains: [1, 1, 1],
      balance: 0,
      k: 1,
      b: 1,
    },

    lutName: null,
    lutStrength: 0.85,

    geometry: createDefaultGeometryState(),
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
      rawGains: [...s.restoreDim.rawGains] as [number, number, number],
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
    geometry: cloneGeometryState(s.geometry),
  };
}

const VALID_FILM_STOCKS: ReadonlySet<string> = new Set<FilmStockId>([
  'none',
  'portra400',
  'portra160',
  'gold200',
  'cinestill800t',
  'kodachrome64',
  'superia400',
  'pro400h',
  'provia100f',
  'fomapan400',
  'trix400',
  'hp5',
  'delta3200',
]);

const VALID_ACTIVE_LOOKS: ReadonlySet<string> = new Set<EditState['activeLook']>([
  'original',
  'restore_dim',
  'dense_natural',
  'soft_editorial',
  'matte_lowkey',
  'cereal_pop',
  'custom',
  'reference',
]);

function finiteNum(val: unknown, fallback: number, min?: number, max?: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  let out = val;
  if (min !== undefined && out < min) out = min;
  if (max !== undefined && out > max) out = max;
  return out;
}

function sanitizeColorWheel(raw: unknown, fallback: ColorWheelValue): ColorWheelValue {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const obj = raw as Record<string, unknown>;
  return {
    hue: finiteNum(obj.hue, fallback.hue, 0, 360),
    amount: finiteNum(obj.amount, fallback.amount, 0, 1),
  };
}

/**
 * Safely merges any raw or legacy serialized state onto a fresh EditState so
 * older localStorage recipes can never crash the app or leave missing fields.
 */
export function sanitizeEditState(raw: unknown): EditState {
  const base = createDefaultEditState();
  if (!raw || typeof raw !== 'object') return base;
  const src = raw as Record<string, unknown>;

  const filmStock =
    typeof src.filmStock === 'string' && VALID_FILM_STOCKS.has(src.filmStock)
      ? (src.filmStock as FilmStockId)
      : base.filmStock;

  const activeLook =
    typeof src.activeLook === 'string' && VALID_ACTIVE_LOOKS.has(src.activeLook)
      ? (src.activeLook as EditState['activeLook'])
      : 'custom';

  const rawLight =
    src.lightShape && typeof src.lightShape === 'object'
      ? (src.lightShape as Record<string, unknown>)
      : {};
  const lightShape: LightShape = {
    enabled: Boolean(rawLight.enabled),
    type: rawLight.type === 'radial' ? 'radial' : 'linear',
    x: finiteNum(rawLight.x, base.lightShape.x, 0, 1),
    y: finiteNum(rawLight.y, base.lightShape.y, 0, 1),
    angle: finiteNum(rawLight.angle, base.lightShape.angle, -Math.PI, Math.PI),
    radius: finiteNum(rawLight.radius, base.lightShape.radius, 0.12, 1.2),
    exposure: finiteNum(rawLight.exposure, base.lightShape.exposure, -2, 2),
    invert: Boolean(rawLight.invert),
  };

  const rawDim =
    src.restoreDim && typeof src.restoreDim === 'object'
      ? (src.restoreDim as Record<string, unknown>)
      : {};
  const rawGainsArr = Array.isArray(rawDim.gains) ? rawDim.gains : [];
  const legacyGains: [number, number, number] = [
    finiteNum(rawGainsArr[0], 1, 0.2, 4),
    finiteNum(rawGainsArr[1], 1, 0.2, 4),
    finiteNum(rawGainsArr[2], 1, 0.2, 4),
  ];
  const rawCastArr = Array.isArray(rawDim.rawGains) ? rawDim.rawGains : null;
  const rawGains: [number, number, number] = rawCastArr
    ? [
        finiteNum(rawCastArr[0], 1, 0.2, 4),
        finiteNum(rawCastArr[1], 1, 0.2, 4),
        finiteNum(rawCastArr[2], 1, 0.2, 4),
      ]
    : [
        Math.max(0.2, Math.min(4, 1 + (legacyGains[0] - 1) * 2)),
        Math.max(0.2, Math.min(4, 1 + (legacyGains[1] - 1) * 2)),
        Math.max(0.2, Math.min(4, 1 + (legacyGains[2] - 1) * 2)),
      ];
  const legacyEnabled = Boolean(rawDim.enabled);
  const rawBalance =
    typeof rawDim.balance === 'number' && Number.isFinite(rawDim.balance)
      ? finiteNum(rawDim.balance, 0, 0, 1)
      : legacyEnabled
        ? 0.5
        : 0;
  const rawK =
    legacyEnabled || typeof rawDim.balance === 'number' ? finiteNum(rawDim.k, 1, 0, 2) : 1;
  const rawB =
    legacyEnabled || typeof rawDim.balance === 'number' ? finiteNum(rawDim.b, 1, 0.1, 2) : 1;
  const isDimActive =
    Math.abs(rawB - 1) > 0.002 || Math.abs(rawK - 1) > 0.005 || rawBalance > 0.005;
  const restoreDim: EditState['restoreDim'] = {
    enabled: isDimActive,
    gains: legacyGains,
    rawGains,
    balance: rawBalance,
    k: rawK,
    b: rawB,
  };

  const rawHsl = src.hsl && typeof src.hsl === 'object' ? (src.hsl as Record<string, unknown>) : {};
  const hsl = createDefaultHsl();
  for (const band of HSL_BAND_ORDER) {
    const rawBand = rawHsl[band];
    if (rawBand && typeof rawBand === 'object') {
      const b = rawBand as Record<string, unknown>;
      hsl[band] = {
        hue: finiteNum(b.hue, 0, -1, 1),
        sat: finiteNum(b.sat, 0, -1, 1),
        density: finiteNum(b.density, 0, -1, 1),
      };
    }
  }

  return {
    activeLook,
    lookStrength: finiteNum(src.lookStrength, base.lookStrength, 0, 1),

    filmStock,
    filmStrength: finiteNum(src.filmStrength, base.filmStrength, 0, 1),
    filmCharacter: finiteNum(src.filmCharacter, base.filmCharacter, -1, 1),
    filmWarmth: finiteNum(src.filmWarmth, base.filmWarmth, -1, 1),

    exposure: finiteNum(src.exposure, base.exposure, -2.5, 2.5),
    contrast: finiteNum(src.contrast, base.contrast, -1, 1),
    highlights: finiteNum(src.highlights, base.highlights, -1, 1),
    shadows: finiteNum(src.shadows, base.shadows, -1, 1),
    whiteCeiling: finiteNum(src.whiteCeiling, base.whiteCeiling, 0.72, 1.0),
    blackFloor: finiteNum(src.blackFloor, base.blackFloor, 0, 0.14),
    clarity: finiteNum(src.clarity, base.clarity, -1, 1),

    temperature: finiteNum(src.temperature, base.temperature, -1, 1),
    tint: finiteNum(src.tint, base.tint, -1, 1),
    density: finiteNum(src.density, base.density, -1, 1),
    saturation: finiteNum(src.saturation, base.saturation, -1, 1),
    vibrance: finiteNum(src.vibrance, base.vibrance, -1, 1),
    skinTone: finiteNum(src.skinTone, base.skinTone, -1, 1),

    shadowTone: sanitizeColorWheel(src.shadowTone, base.shadowTone),
    midtoneTone: sanitizeColorWheel(src.midtoneTone, base.midtoneTone),
    highlightTone: sanitizeColorWheel(src.highlightTone, base.highlightTone),

    hsl,

    halation: finiteNum(src.halation, base.halation, 0, 1),
    halationThreshold: finiteNum(src.halationThreshold, base.halationThreshold, 0.55, 0.95),
    grain: finiteNum(src.grain, base.grain, 0, 1),
    grainSize: finiteNum(src.grainSize, base.grainSize, 0.6, 4.0),
    grainClump: finiteNum(src.grainClump, base.grainClump, 0, 1),
    emulsionSoftness: finiteNum(src.emulsionSoftness, base.emulsionSoftness, 0, 1),
    colorPurity: finiteNum(src.colorPurity, base.colorPurity, 0, 1),
    vignette: finiteNum(src.vignette, base.vignette, 0, 1),

    lightShape,
    restoreDim,

    lutName: typeof src.lutName === 'string' && src.lutName.trim() ? src.lutName : null,
    lutStrength: finiteNum(src.lutStrength, base.lutStrength, 0, 1),

    geometry: sanitizeGeometryState(src.geometry),
  };
}
