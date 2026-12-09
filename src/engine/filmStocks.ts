import type { FilmStockId } from '../types/editor';

export interface FilmStockProfile {
  id: FilmStockId;
  code: string;
  name: string;
  description: string;

  // Whether a baked 33^3 datasheet LUT exists at /luts/<id>.bin
  hasBakedLut: boolean;

  // Positive slide transparency vs negative film (changes grain & shadow/highlight distribution)
  isSlide: boolean;

  // Natural halation intensity & spectral scatter tint (R, G, B linear weights)
  baseHalation: number;
  halationTint: [number, number, number];

  // Calibrated RMS-based grain amount, natural 35mm crystal scale & clumpiness
  baseGrain: number;
  baseGrainSize: number;
  grainClump: number;

  // Optical gelatin MTF softness (0 = razor digital, 1 = thick vintage emulsion scatter)
  mtfSoftness: number;

  // Chemical DIR coupler inter-image inhibition strength (color negative/slide purity & micro-acutance)
  dirStrength: number;

  // Monochrome flag + datasheet-integrated spectral weights (used for halation & grain coupling)
  isBW: boolean;
  bwWeights: [number, number, number];
}

export const FILM_STOCKS: Record<FilmStockId, FilmStockProfile> = {
  none: {
    id: 'none',
    code: 'RAW',
    name: 'Neutral',
    description: 'Clean linear base with no film stock emulation',
    hasBakedLut: false,
    isSlide: false,
    baseHalation: 0.0,
    halationTint: [1.0, 0.28, 0.05],
    baseGrain: 0.0,
    baseGrainSize: 1.0,
    grainClump: 0.3,
    mtfSoftness: 0.0,
    dirStrength: 0.0,
    isBW: false,
    bwWeights: [0.3, 0.59, 0.11],
  },
  portra400: {
    id: 'portra400',
    code: 'KP4',
    name: 'Portra 400',
    description: 'Real spectral Kodak Portra 400 printed on Portra Endura RA-4 paper',
    hasBakedLut: true,
    isSlide: false,
    baseHalation: 0.1,
    halationTint: [1.0, 0.3, 0.06],
    baseGrain: 0.24,
    baseGrainSize: 1.02,
    grainClump: 0.3,
    mtfSoftness: 0.24,
    dirStrength: 0.38,
    isBW: false,
    bwWeights: [0.3, 0.59, 0.11],
  },
  portra160: {
    id: 'portra160',
    code: 'KP1',
    name: 'Portra 160',
    description: 'Fine-grain Portra 160 printed on Portra Endura — airy editorial latitude',
    hasBakedLut: true,
    isSlide: false,
    baseHalation: 0.05,
    halationTint: [1.0, 0.32, 0.07],
    baseGrain: 0.15,
    baseGrainSize: 0.82,
    grainClump: 0.18,
    mtfSoftness: 0.16,
    dirStrength: 0.32,
    isBW: false,
    bwWeights: [0.3, 0.59, 0.11],
  },
  gold200: {
    id: 'gold200',
    code: 'KG2',
    name: 'Gold 200',
    description: 'Classic Kodak Gold 200 printed on Endura Premier — rich warm highlights',
    hasBakedLut: true,
    isSlide: false,
    baseHalation: 0.12,
    halationTint: [1.0, 0.34, 0.05],
    baseGrain: 0.3,
    baseGrainSize: 1.12,
    grainClump: 0.44,
    mtfSoftness: 0.3,
    dirStrength: 0.42,
    isBW: false,
    bwWeights: [0.3, 0.59, 0.11],
  },
  kodachrome64: {
    id: 'kodachrome64',
    code: 'K64',
    name: 'Kodachrome 64',
    description: 'Digitized Kodachrome 64 positive transparency dyes & archival warmth',
    hasBakedLut: true,
    isSlide: true,
    baseHalation: 0.06,
    halationTint: [1.0, 0.24, 0.04],
    baseGrain: 0.18,
    baseGrainSize: 0.86,
    grainClump: 0.24,
    mtfSoftness: 0.14,
    dirStrength: 0.48,
    isBW: false,
    bwWeights: [0.3, 0.59, 0.11],
  },
  superia400: {
    id: 'superia400',
    code: 'FS4',
    name: 'Superia 400',
    description: 'Real Fujifilm Superia X-Tra 400 printed on Crystal Archive RA-4 paper',
    hasBakedLut: true,
    isSlide: false,
    baseHalation: 0.08,
    halationTint: [1.0, 0.26, 0.05],
    baseGrain: 0.28,
    baseGrainSize: 1.08,
    grainClump: 0.4,
    mtfSoftness: 0.26,
    dirStrength: 0.36,
    isBW: false,
    bwWeights: [0.3, 0.59, 0.11],
  },
  pro400h: {
    id: 'pro400h',
    code: 'F4H',
    name: 'Pro 400H',
    description: 'Beloved Fuji Pro 400H 4th-cyan-layer pastel greens & soft editorial tones',
    hasBakedLut: true,
    isSlide: false,
    baseHalation: 0.07,
    halationTint: [1.0, 0.3, 0.07],
    baseGrain: 0.22,
    baseGrainSize: 0.96,
    grainClump: 0.28,
    mtfSoftness: 0.22,
    dirStrength: 0.34,
    isBW: false,
    bwWeights: [0.3, 0.59, 0.11],
  },
  provia100f: {
    id: 'provia100f',
    code: 'FP1',
    name: 'Provia 100F',
    description: 'Razor-clean Fujichrome Provia 100F daylight transparency slide film',
    hasBakedLut: true,
    isSlide: true,
    baseHalation: 0.03,
    halationTint: [1.0, 0.28, 0.06],
    baseGrain: 0.13,
    baseGrainSize: 0.76,
    grainClump: 0.16,
    mtfSoftness: 0.1,
    dirStrength: 0.4,
    isBW: false,
    bwWeights: [0.3, 0.59, 0.11],
  },
  cinestill800t: {
    id: 'cinestill800t',
    code: 'CS8',
    name: 'CineStill 800T',
    description: 'Vision3 500T tungsten cinema stock with iconic remjet-removed red halation',
    hasBakedLut: true,
    isSlide: false,
    baseHalation: 0.62,
    halationTint: [1.0, 0.19, 0.02],
    baseGrain: 0.34,
    baseGrainSize: 1.18,
    grainClump: 0.5,
    mtfSoftness: 0.32,
    dirStrength: 0.44,
    isBW: false,
    bwWeights: [0.3, 0.59, 0.11],
  },
  fomapan400: {
    id: 'fomapan400',
    code: 'F40',
    name: 'Fomapan 400',
    description:
      'Digitized Fomapan 400 Action H&D & spectral sensitivity (42% red-peak), crisp RMS 17.5 grain & silver glow',
    hasBakedLut: true,
    isSlide: false,
    baseHalation: 0.28,
    halationTint: [1.0, 0.99, 0.96],
    baseGrain: 0.48,
    baseGrainSize: 1.26,
    grainClump: 0.74,
    mtfSoftness: 0.42,
    dirStrength: 0.0,
    isBW: true,
    bwWeights: [0.416, 0.376, 0.208],
  },
  trix400: {
    id: 'trix400',
    code: 'TX4',
    name: 'Tri-X 400',
    description: 'Classic Kodak Tri-X 400 panchromatic curve with crisp photojournalist grain',
    hasBakedLut: true,
    isSlide: false,
    baseHalation: 0.08,
    halationTint: [1.0, 0.995, 0.98],
    baseGrain: 0.44,
    baseGrainSize: 1.18,
    grainClump: 0.64,
    mtfSoftness: 0.28,
    dirStrength: 0.0,
    isBW: true,
    bwWeights: [0.276, 0.407, 0.317],
  },
  hp5: {
    id: 'hp5',
    code: 'HP5',
    name: 'Ilford HP5+',
    description: 'Wide-latitude Ilford HP5+ with open shadows and smooth silver gray midtones',
    hasBakedLut: true,
    isSlide: false,
    baseHalation: 0.05,
    halationTint: [1.0, 0.995, 0.985],
    baseGrain: 0.36,
    baseGrainSize: 1.1,
    grainClump: 0.48,
    mtfSoftness: 0.24,
    dirStrength: 0.0,
    isBW: true,
    bwWeights: [0.244, 0.414, 0.342],
  },
  delta3200: {
    id: 'delta3200',
    code: 'P32',
    name: 'Delta 3200+',
    description:
      'Ultra-high-ISO pushed B&W — gigantic crunchy silver clumps, gritty contrast & Provoke-era glow',
    hasBakedLut: true,
    isSlide: false,
    baseHalation: 0.32,
    halationTint: [1.0, 0.985, 0.95],
    baseGrain: 0.68,
    baseGrainSize: 1.55,
    grainClump: 0.88,
    mtfSoftness: 0.44,
    dirStrength: 0.0,
    isBW: true,
    bwWeights: [0.276, 0.405, 0.319],
  },
};

export const FILM_STOCK_LIST: FilmStockProfile[] = Object.values(FILM_STOCKS);

export interface FilmStockPhysicsDefaults {
  grain: number;
  grainSize: number;
  grainClump: number;
  halation: number;
  emulsionSoftness: number;
  colorPurity: number;
}

/**
 * Returns the Adjust-slider defaults representing a film stock's native physical optics & grain.
 * Writing these directly into EditState makes stock grain/halation/softness/purity visible
 * and individually tweakable (including down to 0) inside the Adjust tab.
 */
export function getFilmStockPhysicsDefaults(
  stockId: FilmStockId,
  scale = 1
): FilmStockPhysicsDefaults {
  const stock = FILM_STOCKS[stockId];
  if (stockId === 'none' || scale <= 0) {
    return {
      grain: 0,
      grainSize: 1.0,
      grainClump: 0.3,
      halation: 0,
      emulsionSoftness: 0,
      colorPurity: 0,
    };
  }
  const s = Math.min(1, Math.max(0, scale));
  return {
    grain: Number((stock.baseGrain * s).toFixed(2)),
    grainSize: Number((1.0 + (stock.baseGrainSize - 1.0) * s).toFixed(2)),
    grainClump: Number((0.3 + (stock.grainClump - 0.3) * s).toFixed(2)),
    halation: Number((stock.baseHalation * 0.72 * s).toFixed(2)),
    emulsionSoftness: Number((stock.mtfSoftness * s).toFixed(2)),
    colorPurity: Number((stock.dirStrength * s).toFixed(2)),
  };
}
