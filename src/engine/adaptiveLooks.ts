import {
  createDefaultEditState,
  HSL_BAND_ORDER,
  type EditState,
  type ImageStats,
  type SmartLookId,
} from '../types/editor';
import type { DimSolution } from './restoreDim';

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export interface SmartLookMeta {
  id: SmartLookId;
  code: string;
  name: string;
  subtitle: string;
  swatch: [string, string];
  adaptive: boolean;
}

export const SMART_LOOKS: SmartLookMeta[] = [
  {
    id: 'original',
    code: '00',
    name: 'Original',
    subtitle: 'Unedited source photo',
    swatch: ['#52525b', '#27272a'],
    adaptive: false,
  },
  {
    id: 'restore_dim',
    code: 'DM',
    name: 'Restore Dim',
    subtitle: 'Exact /restore dim: grey balance 0.5, chroma cap 18, ×0.80',
    swatch: ['#6e6b64', '#262524'],
    adaptive: true,
  },
  {
    id: 'dense_natural',
    code: 'DN',
    name: 'Dense Natural',
    subtitle: 'Anti-HDR depth, clean whites, subtractive film density',
    swatch: ['#3f7a53', '#1c1d1f'],
    adaptive: true,
  },
  {
    id: 'soft_editorial',
    code: 'SE',
    name: 'Soft Editorial',
    subtitle: 'Pulled white ceiling, slate shadows, warm highlights',
    swatch: ['#d6c7a9', '#4c5b69'],
    adaptive: true,
  },
  {
    id: 'cereal_pop',
    code: 'PR',
    name: 'Primary Pop',
    subtitle: 'Crisp whites, rich darks, juicy Eggleston primaries',
    swatch: ['#c9483b', '#2c4c7a'],
    adaptive: true,
  },
  {
    id: 'kodachrome_slide',
    code: 'K64',
    name: 'Kodachrome',
    subtitle: 'Archival slide contrast, earthy ochres, deep skies',
    swatch: ['#b86432', '#26384d'],
    adaptive: true,
  },
  {
    id: 'matte_lowkey',
    code: 'MK',
    name: 'Matte Low-Key',
    subtitle: 'Velvety ink shadows, low-key mood, cream highlights',
    swatch: ['#e0bfa0', '#1f2838'],
    adaptive: true,
  },
  {
    id: 'portra_warm',
    code: 'KP4',
    name: 'Portra 400',
    subtitle: 'Luminous skin roll-off, pastel greens, gentle warmth',
    swatch: ['#dfa472', '#5b7269'],
    adaptive: true,
  },
  {
    id: 'fuji_crisp',
    code: 'FS4',
    name: 'Fuji Emerald',
    subtitle: 'Signature deep greens, cool shadows, crisp snap',
    swatch: ['#3d8f66', '#2b3e42'],
    adaptive: true,
  },
  {
    id: 'cinestill_night',
    code: 'CS8',
    name: 'CineStill 800T',
    subtitle: 'Tungsten cinema shadows with red-orange halation',
    swatch: ['#d9534f', '#1c3a4f'],
    adaptive: true,
  },
  {
    id: 'fomapan_400',
    code: 'F40',
    name: 'Fomapan 400',
    subtitle: 'Czech cubic-grain B&W, inky shadows, soft highlight glow',
    swatch: ['#c4c4b8', '#141414'],
    adaptive: true,
  },
  {
    id: 'mono_editorial',
    code: 'TX4',
    name: 'Tri-X Mono',
    subtitle: 'Punchy silver halide black & white with tight grain',
    swatch: ['#d4d4d8', '#18181b'],
    adaptive: true,
  },
  {
    id: 'pushed_3200',
    code: 'P32',
    name: 'Pushed 3200+',
    subtitle: 'Gigantic ISO 6400 popcorn silver grain (Delta 3200 / Provoke)',
    swatch: ['#71717a', '#09090b'],
    adaptive: true,
  },
];

/**
 * Helper: solves how much EV shift moves current median brightness toward targetMedian
 * without blowing out highlights or crushing already-dark photos.
 */
function solveAdaptiveExposure(stats: ImageStats, targetMedian: number, maxEvDown = -0.9, maxEvUp = 0.7): number {
  const cur = clamp(stats.p50, 0.08, 0.88);
  const rawEv = Math.log2(targetMedian / cur) * 0.58;
  // Protect bright highlights if we want to brighten
  const hiHeadroom = stats.p95 > 0.88 ? Math.min(0.25, (1 - stats.p95) * 2) : maxEvUp;
  return clamp(rawEv, maxEvDown, Math.min(maxEvUp, hiHeadroom));
}

/**
 * Helper: gently mutes minority/noisy secondary hues while deepening top 2 hero hues.
 */
function applyPaletteRestraint(state: EditState, stats: ImageStats, restraintStrength: number, heroDensity: number): void {
  const ranked = [...HSL_BAND_ORDER].sort((a, b) => stats.hueEnergy[b] - stats.hueEnergy[a]);
  const heroes = new Set(ranked.slice(0, 2));

  for (const band of HSL_BAND_ORDER) {
    const energy = stats.hueEnergy[band];
    if (heroes.has(band) && energy > 0.35) {
      state.hsl[band].density = clamp(heroDensity, -0.5, 0.65);
      state.hsl[band].sat = clamp(heroDensity * 0.18, -0.3, 0.25);
    } else if (energy > 0.05) {
      // Quietly dial back secondary color clutter
      state.hsl[band].sat = clamp(-restraintStrength * (1 - energy * 0.5), -0.55, 0);
    }
  }
}

/**
 * Builds an adaptive, image-aware EditState for a 1-click Smart Look.
 */
export function buildAdaptiveLook(
  lookId: SmartLookId,
  stats: ImageStats | null,
  dimSolution?: DimSolution | null
): EditState {
  const state = createDefaultEditState();
  state.activeLook = lookId;

  if (lookId === 'original') {
    return state;
  }

  if (lookId === 'restore_dim') {
    state.restoreDim = dimSolution
      ? {
          enabled: true,
          gains: [...dimSolution.gains] as [number, number, number],
          k: dimSolution.k,
          b: dimSolution.b,
        }
      : {
          enabled: true,
          gains: [1, 1, 1],
          k: 0.75,
          b: 0.8,
        };
    return state;
  }

  // Fallback synthetic stats if called before image load
  const s: ImageStats = stats ?? {
    width: 1000,
    height: 1000,
    p01: 0.04,
    p05: 0.10,
    p25: 0.28,
    p50: 0.45,
    p75: 0.65,
    p95: 0.88,
    p99: 0.96,
    meanSat: 0.32,
    p90Sat: 0.58,
    shadowBias: [0, 0, 0],
    highlightBias: [0, 0, 0],
    neutralCastTemp: 0,
    neutralCastTint: 0,
    oklabMean: [0.5, 0, 0],
    oklabStd: [0.2, 0.05, 0.05],
    hdrFlatness: 0.4,
    hueEnergy: {
      red: 0.5, orange: 0.6, yellow: 0.4, green: 0.4, aqua: 0.2, blue: 0.5, purple: 0.1, magenta: 0.1,
    },
  };

  // Conservative auto-WB cleanup (removes muddy casts without nuking intentional warmth)
  const cleanTemp = clamp(-s.neutralCastTemp * 0.52, -0.34, 0.34);
  const cleanTint = clamp(-s.neutralCastTint * 0.55, -0.24, 0.24);
  // Anti-HDR shadow anchoring scales dynamically with how flat/lifted the source image is
  const antiHdrShadows = clamp(-0.18 - s.hdrFlatness * 0.42, -0.62, -0.10);

  switch (lookId) {
    case 'dense_natural': {
      state.filmStock = 'provia100f';
      state.filmStrength = 0.38;
      state.filmCharacter = 0.12;
      state.temperature = cleanTemp;
      state.tint = cleanTint;
      state.exposure = solveAdaptiveExposure(s, 0.35, -0.65, 0.45);
      state.shadows = antiHdrShadows;
      state.highlights = s.p95 > 0.88 ? -0.22 : -0.08;
      state.contrast = clamp(0.14 + s.hdrFlatness * 0.20, 0.10, 0.36);
      state.whiteCeiling = 0.96;
      state.blackFloor = 0.008;
      state.clarity = 0.18;
      state.density = clamp(0.42 - Math.max(0, s.meanSat - 0.42) * 0.45, 0.22, 0.52);
      state.saturation = -0.05;
      state.shadowTone = { hue: 215, amount: 0.14 };
      state.highlightTone = { hue: 40, amount: 0.12 };
      state.grain = 0.12;
      state.vignette = 0.14;
      break;
    }

    case 'soft_editorial': {
      state.filmStock = 'portra160';
      state.filmStrength = 0.55;
      state.filmCharacter = -0.10;
      state.temperature = cleanTemp * 0.85;
      state.tint = cleanTint * 0.85;
      state.exposure = solveAdaptiveExposure(s, 0.33, -0.75, 0.35);
      state.shadows = clamp(antiHdrShadows * 0.85, -0.5, -0.08);
      state.highlights = -0.32;
      state.contrast = clamp(0.08 + s.hdrFlatness * 0.14, 0.05, 0.25);
      state.whiteCeiling = 0.84;
      state.blackFloor = 0.026;
      state.clarity = 0.06;
      state.density = 0.30;
      state.saturation = -0.18;
      state.shadowTone = { hue: 210, amount: 0.26 };
      state.highlightTone = { hue: 42, amount: 0.24 };
      applyPaletteRestraint(state, s, 0.26, 0.24);
      state.grain = 0.18;
      state.vignette = 0.18;
      break;
    }

    case 'cereal_pop': {
      state.filmStock = 'provia100f';
      state.filmStrength = 0.48;
      state.filmCharacter = 0.22;
      state.temperature = clamp(-s.neutralCastTemp * 0.68, -0.42, 0.42);
      state.tint = clamp(-s.neutralCastTint * 0.65, -0.28, 0.28);
      state.exposure = solveAdaptiveExposure(s, 0.34, -0.60, 0.45);
      state.shadows = clamp(antiHdrShadows * 1.05, -0.65, -0.16);
      state.highlights = -0.10;
      state.contrast = clamp(0.22 + s.hdrFlatness * 0.22, 0.16, 0.44);
      state.whiteCeiling = 0.98;
      state.blackFloor = 0.0;
      state.clarity = 0.24;
      state.density = 0.54;
      state.vibrance = 0.14;
      state.saturation = -0.04;
      state.highlightTone = { hue: 42, amount: 0.10 };
      state.shadowTone = { hue: 220, amount: 0.10 };
      // Eggleston-style rich primaries
      state.hsl.red.density = 0.26;
      state.hsl.green.density = 0.28;
      state.hsl.blue.density = 0.32;
      state.hsl.orange.density = 0.20;
      state.grain = 0.14;
      state.vignette = 0.18;
      break;
    }

    case 'kodachrome_slide': {
      state.filmStock = 'kodachrome64';
      state.filmStrength = 0.88;
      state.filmCharacter = 0.0;
      state.filmWarmth = 0.0;
      state.temperature = cleanTemp * 0.55;
      state.tint = cleanTint * 0.6;
      state.exposure = solveAdaptiveExposure(s, 0.36, -0.55, 0.35);
      state.shadows = clamp(-s.hdrFlatness * 0.28, -0.30, 0);
      state.contrast = clamp(s.hdrFlatness * 0.14, 0, 0.16);
      state.whiteCeiling = 0.98;
      state.blackFloor = 0.0;
      state.clarity = 0.06;
      state.density = 0.16;
      state.grain = 0.14;
      state.vignette = 0.10;
      break;
    }

    case 'matte_lowkey': {
      state.filmStock = 'portra400';
      state.filmStrength = 0.55;
      state.filmCharacter = 0.0;
      state.temperature = cleanTemp * 0.55;
      state.tint = cleanTint * 0.55;
      state.exposure = solveAdaptiveExposure(s, 0.28, -0.85, 0.25);
      state.shadows = clamp(antiHdrShadows * 0.75, -0.48, -0.10);
      state.highlights = -0.25;
      state.contrast = 0.10;
      state.whiteCeiling = 0.86;
      state.blackFloor = 0.048;
      state.clarity = 0.06;
      state.density = 0.28;
      state.saturation = -0.14;
      state.shadowTone = { hue: 222, amount: 0.28 };
      state.highlightTone = { hue: 36, amount: 0.26 };
      applyPaletteRestraint(state, s, 0.28, 0.22);
      state.grain = 0.18;
      state.vignette = 0.18;
      break;
    }

    case 'portra_warm': {
      state.filmStock = 'portra400';
      state.filmStrength = 0.92;
      state.filmCharacter = 0.0;
      state.filmWarmth = 0.04;
      state.temperature = cleanTemp * 0.55;
      state.tint = cleanTint * 0.55;
      state.exposure = solveAdaptiveExposure(s, 0.42, -0.35, 0.45);
      state.shadows = clamp(-s.hdrFlatness * 0.22, -0.24, 0.0);
      state.highlights = -0.10;
      state.contrast = 0.0;
      state.whiteCeiling = 0.98;
      state.blackFloor = 0.0;
      state.density = 0.08;
      state.skinTone = 0.06;
      state.halation = 0.06;
      state.grain = 0.16;
      state.vignette = 0.08;
      break;
    }

    case 'fuji_crisp': {
      state.filmStock = 'superia400';
      state.filmStrength = 0.92;
      state.filmCharacter = 0.0;
      state.filmWarmth = 0.0;
      state.temperature = cleanTemp * 0.65;
      state.tint = cleanTint * 0.65;
      state.exposure = solveAdaptiveExposure(s, 0.38, -0.45, 0.40);
      state.shadows = clamp(-s.hdrFlatness * 0.25, -0.28, 0.0);
      state.highlights = -0.06;
      state.contrast = 0.04;
      state.whiteCeiling = 0.98;
      state.blackFloor = 0.0;
      state.clarity = 0.05;
      state.density = 0.12;
      state.grain = 0.20;
      state.vignette = 0.08;
      break;
    }

    case 'cinestill_night': {
      state.filmStock = 'cinestill800t';
      state.filmStrength = 0.95;
      state.filmCharacter = 0.08;
      state.filmWarmth = 0.0;
      state.temperature = cleanTemp * 0.35;
      state.tint = cleanTint * 0.45;
      state.exposure = solveAdaptiveExposure(s, 0.33, -0.60, 0.40);
      state.shadows = clamp(-s.hdrFlatness * 0.28, -0.30, 0.0);
      state.highlights = -0.06;
      state.contrast = 0.06;
      state.whiteCeiling = 0.98;
      state.blackFloor = 0.0;
      state.density = 0.12;
      state.halation = 0.46;
      state.halationThreshold = 0.72;
      state.grain = 0.26;
      state.vignette = 0.14;
      break;
    }

    case 'fomapan_400': {
      // Let the real digitized Foma Bohemia H&D Curve 2 & spectral LUT do the work!
      // Zero harsh digital Clarity or stacked extra contrast.
      state.filmStock = 'fomapan400';
      state.filmStrength = 1.0;
      state.filmCharacter = 0.0;
      state.filmWarmth = 0.0;
      state.exposure = solveAdaptiveExposure(s, 0.38, -0.45, 0.45);
      // Only gentle anti-HDR shadow correction if source is flat phone HDR
      state.shadows = clamp(-s.hdrFlatness * 0.24, -0.26, 0.0);
      state.highlights = -0.04;
      state.contrast = 0.02;
      state.whiteCeiling = 0.98;
      state.blackFloor = 0.0;
      // Slightly soft classic European lens/emulsion acutance (zero digital HDR crunch)
      state.clarity = -0.04;
      // Subtle Fomapan silver highlight bloom + crisp RMS 17.5 35mm grain
      state.halation = 0.14;
      state.halationThreshold = 0.76;
      state.grain = 0.42;
      state.grainSize = 1.05;
      state.vignette = 0.08;
      break;
    }

    case 'mono_editorial': {
      state.filmStock = 'trix400';
      state.filmStrength = 1.0;
      state.filmCharacter = 0.05;
      state.exposure = solveAdaptiveExposure(s, 0.37, -0.50, 0.45);
      state.shadows = clamp(-s.hdrFlatness * 0.28, -0.30, 0.0);
      state.highlights = -0.05;
      state.contrast = 0.06;
      state.whiteCeiling = 0.98;
      state.blackFloor = 0.0;
      state.clarity = 0.04;
      state.grain = 0.36;
      state.grainSize = 1.0;
      state.vignette = 0.10;
      break;
    }

    case 'pushed_3200': {
      // Daido Moriyama / Ilford Delta 3200 pushed to 6400+ look:
      // Steeper pushed midtones, dusty pushed base-fog floor, soft subject acutance,
      // thick-emulsion silver highlight glow, and gigantic crisp popcorn grain clumps!
      state.filmStock = 'delta3200';
      state.filmStrength = 1.0;
      state.filmCharacter = 0.32;
      state.exposure = solveAdaptiveExposure(s, 0.35, -0.55, 0.45);
      state.shadows = clamp(-0.18 - s.hdrFlatness * 0.30, -0.48, -0.10);
      state.highlights = 0.06;
      state.contrast = 0.14;
      state.whiteCeiling = 0.94;
      // Subtle lifted dusty charcoal base fog typical of pushing 3200 film 2-3 stops
      state.blackFloor = 0.028;
      // Slight optical softness on fine digital edges so edges break up naturally into the giant grain
      state.clarity = -0.14;
      state.halation = 0.24;
      state.halationThreshold = 0.72;
      // Gigantic pushed 3200/6400 silver clumps
      state.grain = 0.92;
      state.grainSize = 2.65;
      state.vignette = 0.18;
      break;
    }
  }

  return state;
}

/**
 * Converts a zero-sum RGB bias vector [r, g, b] into a ColorWheelValue { hue, amount }.
 */
function rgbBiasToWheel(bias: [number, number, number], gain: number): { hue: number; amount: number } {
  const [r, g, b] = bias;
  // Project onto the same 120-deg RGB wheel basis used in wheelToRgbBias
  const x = r - 0.5 * g - 0.5 * b;
  const y = 0.8660254 * (g - b);
  const mag = Math.hypot(x, y);
  if (mag < 0.004) return { hue: 215, amount: 0 };
  let hue = (Math.atan2(y, x) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  return {
    hue: Math.round(hue),
    amount: clamp(mag * gain, 0, 0.75),
  };
}

/**
 * Match Reference: transfers tonal key, black floor, white ceiling, dynamic contrast,
 * shadow/highlight color split, and subtractive density from any reference photo
 * onto the target photo using OKLab + percentile statistics.
 */
export function buildMatchReferenceState(target: ImageStats, ref: ImageStats): EditState {
  const state = createDefaultEditState();
  state.activeLook = 'reference';

  // 1. Match tonal key (exposure)
  state.exposure = solveAdaptiveExposure(target, clamp(ref.p50, 0.20, 0.60), -1.1, 0.85);

  // 2. Match highlight ceiling & matte black floor directly from reference percentiles
  state.whiteCeiling = clamp(ref.p99 > 0.94 ? 0.98 : ref.p99 + 0.03, 0.75, 1.0);
  state.blackFloor = clamp(ref.p01 > 0.035 ? ref.p01 * 0.82 : 0.0, 0.0, 0.11);

  // 3. Match tonal contrast / spread
  const refSpread = Math.max(0.25, ref.p95 - ref.p05);
  const tgtSpread = Math.max(0.25, target.p95 - target.p05);
  const spreadRatio = refSpread / tgtSpread;
  state.contrast = clamp((spreadRatio - 1) * 0.55 + (ref.p05 < 0.06 ? 0.12 : 0), -0.35, 0.55);

  // Anchor shadows if reference has deeper darks than target
  const shadowDiff = ref.p05 - target.p05;
  state.shadows = clamp(shadowDiff * 2.8, -0.65, 0.45);
  const hiDiff = ref.p95 - target.p95;
  state.highlights = clamp(hiDiff * 1.4, -0.45, 0.35);

  // 4. Match shadow & highlight color split (3-way balance)
  state.shadowTone = rgbBiasToWheel(ref.shadowBias, 7.5);
  state.highlightTone = rgbBiasToWheel(ref.highlightBias, 5.2);

  // 5. Gentle overall warmth/tint match in OKLab (a = green/magenta, b = blue/yellow)
  const dB = ref.oklabMean[2] - target.oklabMean[2];
  const dA = ref.oklabMean[1] - target.oklabMean[1];
  state.temperature = clamp(dB * 2.4 - target.neutralCastTemp * 0.25, -0.45, 0.45);
  state.tint = clamp(dA * 2.2 - target.neutralCastTint * 0.25, -0.30, 0.30);

  // 6. Match color density vs palette restraint
  const satGap = ref.p90Sat - ref.meanSat; // High gap = restrained neutral canvas + bold accents (like cereal/bonsai/champagne!)
  const satRatio = (ref.meanSat + 0.08) / (target.meanSat + 0.08);
  state.saturation = clamp((satRatio - 1) * 0.55, -0.55, 0.35);
  state.density = clamp(0.20 + satGap * 0.72, 0.08, 0.62);

  if (ref.meanSat < 0.26) {
    applyPaletteRestraint(state, target, 0.28, 0.22);
  }

  // Subtle organic texture if reference looks low-key or filmic
  state.clarity = ref.p99 > 0.90 && ref.p05 < 0.09 ? 0.16 : 0.08;
  state.grain = 0.15;
  state.vignette = 0.14;

  // Pick subtle film base matching reference mood
  if (ref.meanSat < 0.06) {
    state.filmStock = 'trix400';
    state.filmStrength = 0.95;
  } else if (ref.p99 < 0.86) {
    state.filmStock = 'portra160';
    state.filmStrength = 0.35;
  } else {
    state.filmStock = 'provia100f';
    state.filmStrength = 0.32;
  }

  return state;
}
