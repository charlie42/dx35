import { SMART_LOOKS, type SmartLookMeta } from '../engine/adaptiveLooks';
import { FILM_STOCKS } from '../engine/filmStocks';
import {
  type EditState,
  type FilmStockId,
  HSL_BAND_META,
  type HslBandKey,
  type SmartLookId,
} from '../types/editor';

export type StudioMode = 'presets' | 'adjust';

export const STUDIO_MODES: { id: StudioMode; label: string; keyHint: string }[] = [
  { id: 'presets', label: 'Presets', keyHint: '1' },
  { id: 'adjust', label: 'Adjust', keyHint: '2' },
];

/** Editorial 1-click adaptive looks (zero overlap with 35mm film stocks) */
export const EDITORIAL_LOOK_IDS: SmartLookId[] = [
  'original',
  'restore_dim',
  'dense_natural',
  'soft_editorial',
  'cereal_pop',
  'matte_lowkey',
];

export const EDITORIAL_LOOKS: SmartLookMeta[] = EDITORIAL_LOOK_IDS.map(
  (id) => SMART_LOOKS.find((l) => l.id === id)!
);

export const LOOK_TILE_STYLE: Partial<Record<SmartLookId, { bg: string; isOriginal?: boolean }>> = {
  original: { bg: '#000000', isOriginal: true },
  restore_dim: { bg: '#5a5248' },
  dense_natural: { bg: '#2c5c3e' },
  soft_editorial: { bg: '#7d6e5a' },
  cereal_pop: { bg: '#9e3329' },
  matte_lowkey: { bg: '#223142' },
};

export const FILM_TILE_STYLE: Record<FilmStockId, { bg: string; isBW?: boolean; isRaw?: boolean }> =
  {
    none: { bg: '#000000', isRaw: true },
    portra400: { bg: '#9c6b42' },
    portra160: { bg: '#8f6f54' },
    gold200: { bg: '#9c7822' },
    kodachrome64: { bg: '#993326' },
    superia400: { bg: '#266944' },
    pro400h: { bg: '#326e5e' },
    provia100f: { bg: '#27548a' },
    cinestill800t: { bg: '#8c2c2b' },
    fomapan400: { bg: '#000000', isBW: true },
    trix400: { bg: '#000000', isBW: true },
    hp5: { bg: '#000000', isBW: true },
    delta3200: { bg: '#000000', isBW: true },
  };

export type AdjustToolId =
  | 'exposure'
  | 'density'
  | 'contrast'
  | 'highlights'
  | 'shadows'
  | 'temperature'
  | 'tint'
  | 'whiteCeiling'
  | 'blackFloor'
  | 'clarity'
  | 'saturation'
  | 'vibrance'
  | 'skinTone'
  | 'splitTone'
  | 'hsl'
  | 'light'
  | 'grain'
  | 'halation'
  | 'softness'
  | 'purity'
  | 'dim'
  | 'dimChroma'
  | 'greyBalance'
  | 'vignette';

export type SplitZone = 'shadowTone' | 'midtoneTone' | 'highlightTone';
export type SplitAxis = 'amount' | 'hue';
export type HslAxis = 'hue' | 'sat' | 'density';
export type LightParam = 'exposure' | 'radius' | 'angle';
export type GrainParam = 'grain' | 'grainSize' | 'grainClump';
export type HalationParam = 'halation' | 'halationThreshold';
export type FilmParamId = 'filmStrength' | 'filmCharacter' | 'filmWarmth' | 'lutStrength';
export type PresetControlSource = 'film' | 'look';

export const SPLIT_ZONES: { id: SplitZone; label: string }[] = [
  { id: 'shadowTone', label: 'Shadows' },
  { id: 'midtoneTone', label: 'Midtones' },
  { id: 'highlightTone', label: 'Highlights' },
];

export const SPLIT_AXES: SplitAxis[] = ['amount', 'hue'];

export const SPLIT_CYCLE_ORDER: { zone: SplitZone; axis: SplitAxis }[] = [
  { zone: 'shadowTone', axis: 'amount' },
  { zone: 'shadowTone', axis: 'hue' },
  { zone: 'midtoneTone', axis: 'amount' },
  { zone: 'midtoneTone', axis: 'hue' },
  { zone: 'highlightTone', axis: 'amount' },
  { zone: 'highlightTone', axis: 'hue' },
];

export const HSL_AXES: { id: HslAxis; label: string; shortLabel: string }[] = [
  { id: 'hue', label: 'Hue', shortLabel: 'Hue' },
  { id: 'sat', label: 'Saturation', shortLabel: 'Sat' },
  { id: 'density', label: 'Density', shortLabel: 'Density' },
];

export const GRAIN_PARAMS: { id: GrainParam; label: string }[] = [
  { id: 'grain', label: 'Amount' },
  { id: 'grainSize', label: 'Size' },
  { id: 'grainClump', label: 'Clump' },
];

export const HALATION_PARAMS: { id: HalationParam; label: string }[] = [
  { id: 'halation', label: 'Amount' },
  { id: 'halationThreshold', label: 'Threshold' },
];

export interface AdjustToolMeta {
  id: AdjustToolId;
  label: string;
  isModified: (s: EditState) => boolean;
  badgeText?: (s: EditState) => string | null;
}

export interface ActiveControlSpec {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  keyStep: number;
  fineStep: number;
  defaultValue: number;
  hueSpectrum?: boolean;
  format?: (v: number) => string;
  apply: (prev: EditState, value: number) => EditState;
}

export interface StudioFocusState {
  mode: StudioMode;
  presetControl: PresetControlSource;
  adjustTool: AdjustToolId;
  splitZone: SplitZone;
  splitAxis: SplitAxis;
  hslBand: HslBandKey;
  hslAxis: HslAxis;
  lightParam: LightParam;
  grainParam: GrainParam;
  halationParam: HalationParam;
  filmParam: FilmParamId;
}

export function createInitialFocusState(): StudioFocusState {
  return {
    mode: 'presets',
    presetControl: 'film',
    adjustTool: 'exposure',
    splitZone: 'shadowTone',
    splitAxis: 'amount',
    hslBand: 'green',
    hslAxis: 'density',
    lightParam: 'exposure',
    grainParam: 'grain',
    halationParam: 'halation',
    filmParam: 'filmStrength',
  };
}

function withCustomLook(prev: EditState, patch: Partial<EditState>): EditState {
  return {
    ...prev,
    ...patch,
    activeLook: prev.activeLook === 'original' ? 'custom' : prev.activeLook,
  };
}

function isDimEnabled(dim: EditState['restoreDim']): boolean {
  return Math.abs(dim.b - 1.0) > 0.002 || Math.abs(dim.k - 1.0) > 0.005 || dim.balance > 0.005;
}

function formatSignedPct(v: number): string {
  return `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
}

function formatUnsignedInt(v: number): string {
  return `${Math.round(v * 100)}`;
}

function formatPct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

function formatEv(v: number): string {
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}

type NumericEditKey = {
  [K in keyof EditState]: EditState[K] extends number ? K : never;
}[keyof EditState];

interface SimpleControlDef {
  id: AdjustToolId;
  tileLabel: string;
  controlLabel?: string;
  field: NumericEditKey;
  min: number;
  max: number;
  step: number;
  keyStep: number;
  fineStep: number;
  defaultValue: number;
  threshold: number;
  format?: (v: number) => string;
  badgeFormat?: (v: number) => string;
}

const SIMPLE_CONTROLS: SimpleControlDef[] = [
  {
    id: 'exposure',
    tileLabel: 'Exposure',
    field: 'exposure',
    min: -2.5,
    max: 2.5,
    step: 0.02,
    keyStep: 0.1,
    fineStep: 0.02,
    defaultValue: 0,
    threshold: 0.01,
    format: formatEv,
    badgeFormat: formatEv,
  },
  {
    id: 'density',
    tileLabel: 'Density',
    field: 'density',
    min: -1,
    max: 1,
    step: 0.01,
    keyStep: 0.05,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    badgeFormat: formatSignedPct,
  },
  {
    id: 'contrast',
    tileLabel: 'Contrast',
    field: 'contrast',
    min: -1,
    max: 1,
    step: 0.01,
    keyStep: 0.05,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    badgeFormat: formatSignedPct,
  },
  {
    id: 'highlights',
    tileLabel: 'Highlights',
    field: 'highlights',
    min: -1,
    max: 1,
    step: 0.01,
    keyStep: 0.05,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    badgeFormat: formatSignedPct,
  },
  {
    id: 'shadows',
    tileLabel: 'Shadows',
    field: 'shadows',
    min: -1,
    max: 1,
    step: 0.01,
    keyStep: 0.05,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    badgeFormat: formatSignedPct,
  },
  {
    id: 'temperature',
    tileLabel: 'Temp',
    controlLabel: 'Temperature',
    field: 'temperature',
    min: -1,
    max: 1,
    step: 0.01,
    keyStep: 0.04,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    badgeFormat: formatSignedPct,
  },
  {
    id: 'tint',
    tileLabel: 'Tint',
    field: 'tint',
    min: -1,
    max: 1,
    step: 0.01,
    keyStep: 0.04,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    badgeFormat: formatSignedPct,
  },
  {
    id: 'whiteCeiling',
    tileLabel: 'Ceiling',
    controlLabel: 'White Ceiling',
    field: 'whiteCeiling',
    min: 0.72,
    max: 1.0,
    step: 0.005,
    keyStep: 0.015,
    fineStep: 0.005,
    defaultValue: 1.0,
    threshold: 0.003,
    format: formatPct,
    badgeFormat: formatPct,
  },
  {
    id: 'blackFloor',
    tileLabel: 'Fade',
    controlLabel: 'Matte Fade',
    field: 'blackFloor',
    min: 0,
    max: 0.14,
    step: 0.002,
    keyStep: 0.008,
    fineStep: 0.002,
    defaultValue: 0,
    threshold: 0.001,
    format: formatPct,
    badgeFormat: formatPct,
  },
  {
    id: 'clarity',
    tileLabel: 'Clarity',
    field: 'clarity',
    min: -1,
    max: 1,
    step: 0.01,
    keyStep: 0.05,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    badgeFormat: formatSignedPct,
  },
  {
    id: 'saturation',
    tileLabel: 'Saturation',
    field: 'saturation',
    min: -1,
    max: 1,
    step: 0.01,
    keyStep: 0.05,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    badgeFormat: formatSignedPct,
  },
  {
    id: 'vibrance',
    tileLabel: 'Vibrance',
    field: 'vibrance',
    min: -1,
    max: 1,
    step: 0.01,
    keyStep: 0.05,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    badgeFormat: formatSignedPct,
  },
  {
    id: 'skinTone',
    tileLabel: 'Skin',
    controlLabel: 'Skin Tone',
    field: 'skinTone',
    min: -1,
    max: 1,
    step: 0.01,
    keyStep: 0.05,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    badgeFormat: formatSignedPct,
  },
  {
    id: 'softness',
    tileLabel: 'Softness',
    field: 'emulsionSoftness',
    min: 0,
    max: 1,
    step: 0.01,
    keyStep: 0.05,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    format: formatUnsignedInt,
    badgeFormat: formatUnsignedInt,
  },
  {
    id: 'purity',
    tileLabel: 'Purity',
    controlLabel: 'Color Purity',
    field: 'colorPurity',
    min: 0,
    max: 1,
    step: 0.01,
    keyStep: 0.05,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    format: formatUnsignedInt,
    badgeFormat: formatUnsignedInt,
  },
  {
    id: 'vignette',
    tileLabel: 'Vignette',
    field: 'vignette',
    min: 0,
    max: 1,
    step: 0.01,
    keyStep: 0.05,
    fineStep: 0.01,
    defaultValue: 0,
    threshold: 0.005,
    format: formatUnsignedInt,
    badgeFormat: formatUnsignedInt,
  },
];

const SIMPLE_BY_ID = new Map<AdjustToolId, SimpleControlDef>(
  SIMPLE_CONTROLS.map((def) => [def.id, def])
);

function simpleToolMeta(id: AdjustToolId): AdjustToolMeta {
  const def = SIMPLE_BY_ID.get(id)!;
  return {
    id: def.id,
    label: def.tileLabel,
    isModified: (s) => Math.abs(s[def.field] - def.defaultValue) > def.threshold,
    badgeText: (s) =>
      Math.abs(s[def.field] - def.defaultValue) > def.threshold
        ? (def.badgeFormat?.(s[def.field]) ?? null)
        : null,
  };
}

/** Ordered list of all 24 Adjust grid tools (8 rows × 3 columns). */
export const ADJUST_TOOLS: AdjustToolMeta[] = [
  simpleToolMeta('exposure'),
  simpleToolMeta('density'),
  simpleToolMeta('contrast'),
  simpleToolMeta('highlights'),
  simpleToolMeta('shadows'),
  simpleToolMeta('temperature'),
  simpleToolMeta('tint'),
  simpleToolMeta('whiteCeiling'),
  simpleToolMeta('blackFloor'),
  simpleToolMeta('clarity'),
  simpleToolMeta('saturation'),
  simpleToolMeta('vibrance'),
  simpleToolMeta('skinTone'),
  {
    id: 'splitTone',
    label: 'Split Tone',
    isModified: (s) =>
      s.shadowTone.amount > 0.01 || s.midtoneTone.amount > 0.01 || s.highlightTone.amount > 0.01,
  },
  {
    id: 'hsl',
    label: 'HSL',
    isModified: (s) =>
      Object.values(s.hsl).some(
        (b) => Math.abs(b.hue) > 0.01 || Math.abs(b.sat) > 0.01 || Math.abs(b.density) > 0.01
      ),
  },
  {
    id: 'light',
    label: 'Light',
    isModified: (s) => s.lightShape.enabled,
    badgeText: (s) => (s.lightShape.enabled ? 'ON' : null),
  },
  {
    id: 'grain',
    label: 'Grain',
    isModified: (s) => s.grain > 0.005,
    badgeText: (s) => (s.grain > 0.005 ? formatUnsignedInt(s.grain) : null),
  },
  {
    id: 'halation',
    label: 'Halation',
    isModified: (s) => s.halation > 0.005,
    badgeText: (s) => (s.halation > 0.005 ? formatUnsignedInt(s.halation) : null),
  },
  simpleToolMeta('softness'),
  simpleToolMeta('purity'),
  {
    id: 'dim',
    label: 'Dim',
    isModified: (s) => Math.abs(s.restoreDim.b - 1.0) > 0.002,
    badgeText: (s) =>
      Math.abs(s.restoreDim.b - 1.0) > 0.002 ? `×${s.restoreDim.b.toFixed(2)}` : null,
  },
  {
    id: 'dimChroma',
    label: 'Dim Chroma',
    isModified: (s) => Math.abs(s.restoreDim.k - 1.0) > 0.005,
    badgeText: (s) => (Math.abs(s.restoreDim.k - 1.0) > 0.005 ? formatPct(s.restoreDim.k) : null),
  },
  {
    id: 'greyBalance',
    label: 'Grey Bal',
    isModified: (s) => s.restoreDim.balance > 0.005,
    badgeText: (s) => (s.restoreDim.balance > 0.005 ? formatPct(s.restoreDim.balance) : null),
  },
  simpleToolMeta('vignette'),
];

export function getAvailableFilmParams(state: EditState): { id: FilmParamId; label: string }[] {
  const list: { id: FilmParamId; label: string }[] = [];
  if (state.filmStock !== 'none') {
    list.push({ id: 'filmStrength', label: 'Strength' });
    list.push({ id: 'filmCharacter', label: 'Push / Pull' });
    list.push({ id: 'filmWarmth', label: 'Warmth' });
  }
  if (state.lutName) {
    list.push({ id: 'lutStrength', label: 'LUT' });
  }
  return list;
}

function resolveLookStrengthControl(state: EditState): ActiveControlSpec | null {
  if (state.activeLook === 'original') return null;
  return {
    label: 'Strength',
    value: state.lookStrength,
    min: 0,
    max: 1,
    step: 0.01,
    keyStep: 0.05,
    fineStep: 0.01,
    defaultValue: 1,
    format: formatPct,
    apply: (prev, lookStrength) => ({ ...prev, lookStrength }),
  };
}

function resolvePresetControl(state: EditState, focus: StudioFocusState): ActiveControlSpec | null {
  if (focus.presetControl !== 'film') {
    return resolveLookStrengthControl(state);
  }

  const available = getAvailableFilmParams(state);
  if (available.length === 0) {
    return resolveLookStrengthControl(state);
  }

  const paramId = available.some((p) => p.id === focus.filmParam)
    ? focus.filmParam
    : available[0].id;

  switch (paramId) {
    case 'filmStrength':
      return {
        label: 'Strength',
        value: state.filmStrength,
        min: 0,
        max: 1,
        step: 0.01,
        keyStep: 0.05,
        fineStep: 0.01,
        defaultValue: FILM_STOCKS[state.filmStock].isBW ? 1.0 : 0.85,
        format: formatPct,
        apply: (prev, filmStrength) => withCustomLook(prev, { filmStrength }),
      };
    case 'filmCharacter':
      return {
        label: 'Push / Pull',
        value: state.filmCharacter,
        min: -1,
        max: 1,
        step: 0.01,
        keyStep: 0.05,
        fineStep: 0.01,
        defaultValue: 0,
        apply: (prev, filmCharacter) => withCustomLook(prev, { filmCharacter }),
      };
    case 'filmWarmth':
      return {
        label: 'Warmth',
        value: state.filmWarmth,
        min: -1,
        max: 1,
        step: 0.01,
        keyStep: 0.05,
        fineStep: 0.01,
        defaultValue: 0,
        apply: (prev, filmWarmth) => withCustomLook(prev, { filmWarmth }),
      };
    case 'lutStrength':
      return {
        label: 'LUT',
        value: state.lutStrength,
        min: 0,
        max: 1,
        step: 0.01,
        keyStep: 0.05,
        fineStep: 0.01,
        defaultValue: 0.85,
        format: formatPct,
        apply: (prev, lutStrength) => withCustomLook(prev, { lutStrength }),
      };
  }
}

function resolveSimpleAdjustControl(state: EditState, def: SimpleControlDef): ActiveControlSpec {
  return {
    label: def.controlLabel ?? def.tileLabel,
    value: state[def.field],
    min: def.min,
    max: def.max,
    step: def.step,
    keyStep: def.keyStep,
    fineStep: def.fineStep,
    defaultValue: def.defaultValue,
    format: def.format,
    apply: (prev, value) => withCustomLook(prev, { [def.field]: value }),
  };
}

function resolveDimControl(
  state: EditState,
  key: 'b' | 'k' | 'balance',
  spec: Omit<ActiveControlSpec, 'value' | 'apply'>
): ActiveControlSpec {
  return {
    ...spec,
    value: state.restoreDim[key],
    apply: (prev, val) => {
      const nextDim = { ...prev.restoreDim, [key]: val };
      nextDim.enabled = isDimEnabled(nextDim);
      return withCustomLook(prev, { restoreDim: nextDim });
    },
  };
}

export function resolveActiveControl(
  state: EditState,
  focus: StudioFocusState
): ActiveControlSpec | null {
  if (focus.mode === 'presets') {
    return resolvePresetControl(state, focus);
  }

  const simple = SIMPLE_BY_ID.get(focus.adjustTool);
  if (simple) {
    return resolveSimpleAdjustControl(state, simple);
  }

  switch (focus.adjustTool) {
    case 'splitTone': {
      const zoneLabel = SPLIT_ZONES.find((z) => z.id === focus.splitZone)?.label ?? 'Shadows';
      const current = state[focus.splitZone];
      if (focus.splitAxis === 'hue') {
        return {
          label: `${zoneLabel} Hue`,
          value: current.hue,
          min: 0,
          max: 360,
          step: 1,
          keyStep: 10,
          fineStep: 2,
          defaultValue: focus.splitZone === 'shadowTone' ? 215 : 40,
          hueSpectrum: true,
          format: (v) => `${Math.round(v)}°`,
          apply: (prev, hue) =>
            withCustomLook(prev, { [focus.splitZone]: { ...prev[focus.splitZone], hue } }),
        };
      }
      return {
        label: `${zoneLabel} Amount`,
        value: current.amount,
        min: 0,
        max: 0.85,
        step: 0.01,
        keyStep: 0.05,
        fineStep: 0.01,
        defaultValue: 0,
        format: formatUnsignedInt,
        apply: (prev, amount) =>
          withCustomLook(prev, { [focus.splitZone]: { ...prev[focus.splitZone], amount } }),
      };
    }

    case 'hsl': {
      const bandMeta = HSL_BAND_META[focus.hslBand];
      const bandVal = state.hsl[focus.hslBand];
      const axisMeta = HSL_AXES.find((a) => a.id === focus.hslAxis)!;
      return {
        label: `${bandMeta.label} ${axisMeta.shortLabel}`,
        value: bandVal[focus.hslAxis],
        min: -1,
        max: 1,
        step: 0.01,
        keyStep: 0.05,
        fineStep: 0.01,
        defaultValue: 0,
        apply: (prev, val) =>
          withCustomLook(prev, {
            hsl: {
              ...prev.hsl,
              [focus.hslBand]: { ...prev.hsl[focus.hslBand], [focus.hslAxis]: val },
            },
          }),
      };
    }

    case 'light': {
      if (!state.lightShape.enabled) return null;
      if (focus.lightParam === 'radius') {
        return {
          label: state.lightShape.type === 'linear' ? 'Feather' : 'Radius',
          value: state.lightShape.radius,
          min: 0.12,
          max: 1.1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0.55,
          format: formatPct,
          apply: (prev, radius) =>
            withCustomLook(prev, { lightShape: { ...prev.lightShape, radius } }),
        };
      }
      if (focus.lightParam === 'angle' && state.lightShape.type === 'linear') {
        return {
          label: 'Angle',
          value: (state.lightShape.angle * 180) / Math.PI,
          min: -180,
          max: 180,
          step: 1,
          keyStep: 8,
          fineStep: 1,
          defaultValue: -34,
          format: (v) => `${Math.round(v)}°`,
          apply: (prev, deg) =>
            withCustomLook(prev, {
              lightShape: { ...prev.lightShape, angle: (deg * Math.PI) / 180 },
            }),
        };
      }
      return {
        label: 'Light EV',
        value: state.lightShape.exposure,
        min: -2.0,
        max: 2.0,
        step: 0.02,
        keyStep: 0.1,
        fineStep: 0.02,
        defaultValue: -0.65,
        format: formatEv,
        apply: (prev, exposure) =>
          withCustomLook(prev, { lightShape: { ...prev.lightShape, exposure } }),
      };
    }

    case 'grain':
      if (focus.grainParam === 'grainSize') {
        return {
          label: 'Grain Size',
          value: state.grainSize,
          min: 0.6,
          max: 4.0,
          step: 0.05,
          keyStep: 0.15,
          fineStep: 0.05,
          defaultValue: 1.0,
          format: (v) => `${v.toFixed(1)}×`,
          apply: (prev, grainSize) => withCustomLook(prev, { grainSize }),
        };
      }
      if (focus.grainParam === 'grainClump') {
        return {
          label: 'Grain Clump',
          value: state.grainClump,
          min: 0,
          max: 1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0.3,
          format: formatUnsignedInt,
          apply: (prev, grainClump) => withCustomLook(prev, { grainClump }),
        };
      }
      return {
        label: 'Grain',
        value: state.grain,
        min: 0,
        max: 1,
        step: 0.01,
        keyStep: 0.05,
        fineStep: 0.01,
        defaultValue: 0,
        format: formatUnsignedInt,
        apply: (prev, grain) => withCustomLook(prev, { grain }),
      };

    case 'halation':
      if (focus.halationParam === 'halationThreshold') {
        return {
          label: 'Threshold',
          value: state.halationThreshold,
          min: 0.55,
          max: 0.95,
          step: 0.01,
          keyStep: 0.03,
          fineStep: 0.01,
          defaultValue: 0.78,
          format: formatPct,
          apply: (prev, halationThreshold) => withCustomLook(prev, { halationThreshold }),
        };
      }
      return {
        label: 'Halation',
        value: state.halation,
        min: 0,
        max: 1,
        step: 0.01,
        keyStep: 0.05,
        fineStep: 0.01,
        defaultValue: 0,
        format: formatUnsignedInt,
        apply: (prev, halation) => withCustomLook(prev, { halation }),
      };

    case 'dim':
      return resolveDimControl(state, 'b', {
        label: 'Dim',
        min: 0.5,
        max: 1.0,
        step: 0.01,
        keyStep: 0.02,
        fineStep: 0.01,
        defaultValue: 1.0,
        format: (v) => `×${v.toFixed(2)}`,
      });

    case 'dimChroma':
      return resolveDimControl(state, 'k', {
        label: 'Dim Chroma',
        min: 0,
        max: 1,
        step: 0.01,
        keyStep: 0.05,
        fineStep: 0.01,
        defaultValue: 1.0,
        format: formatPct,
      });

    case 'greyBalance':
      return resolveDimControl(state, 'balance', {
        label: 'Grey Balance',
        min: 0,
        max: 1,
        step: 0.01,
        keyStep: 0.05,
        fineStep: 0.01,
        defaultValue: 0,
        format: formatPct,
      });
  }

  return null;
}
