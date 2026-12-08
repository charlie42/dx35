import { FILM_STOCKS } from '../engine/filmStocks';
import type { EditState, HslBandKey } from '../types/editor';
import { HSL_BAND_META } from '../types/editor';

export type StudioMode = 'looks' | 'adjust' | 'film' | 'recipes';

export const STUDIO_MODES: { id: StudioMode; label: string; keyHint: string }[] = [
  { id: 'looks', label: 'Looks', keyHint: '1' },
  { id: 'adjust', label: 'Adjust', keyHint: '2' },
  { id: 'film', label: 'Film', keyHint: '3' },
  { id: 'recipes', label: 'Recipes', keyHint: '4' },
];

export type AdjustToolId =
  | 'exposure'
  | 'density'
  | 'contrast'
  | 'highlights'
  | 'shadows'
  | 'wb'
  | 'whiteCeiling'
  | 'blackFloor'
  | 'clarity'
  | 'saturation'
  | 'vibrance'
  | 'skinTone'
  | 'splitTone'
  | 'hsl'
  | 'light'
  | 'vignette';

export type WbParam = 'temperature' | 'tint';
export type SplitZone = 'shadowTone' | 'midtoneTone' | 'highlightTone';
export type SplitAxis = 'amount' | 'hue';
export type HslAxis = 'hue' | 'sat' | 'density';
export type LightParam = 'exposure' | 'radius' | 'angle';
export type FilmParamId =
  | 'filmStrength'
  | 'filmCharacter'
  | 'filmWarmth'
  | 'grain'
  | 'grainSize'
  | 'halation'
  | 'halationThreshold'
  | 'lutStrength';

export interface AdjustToolMeta {
  id: AdjustToolId;
  label: string;
  isModified: (s: EditState) => boolean;
  badgeText?: (s: EditState) => string | null;
}

export const ADJUST_TOOLS: AdjustToolMeta[] = [
  {
    id: 'exposure',
    label: 'Exposure',
    isModified: (s) => Math.abs(s.exposure) > 0.01,
    badgeText: (s) =>
      Math.abs(s.exposure) > 0.01 ? `${s.exposure > 0 ? '+' : ''}${s.exposure.toFixed(1)}` : null,
  },
  {
    id: 'density',
    label: 'Density',
    isModified: (s) => Math.abs(s.density) > 0.005,
    badgeText: (s) =>
      Math.abs(s.density) > 0.005 ? `${s.density > 0 ? '+' : ''}${Math.round(s.density * 100)}` : null,
  },
  {
    id: 'contrast',
    label: 'Contrast',
    isModified: (s) => Math.abs(s.contrast) > 0.005,
    badgeText: (s) =>
      Math.abs(s.contrast) > 0.005 ? `${s.contrast > 0 ? '+' : ''}${Math.round(s.contrast * 100)}` : null,
  },
  {
    id: 'highlights',
    label: 'Highlights',
    isModified: (s) => Math.abs(s.highlights) > 0.005,
    badgeText: (s) =>
      Math.abs(s.highlights) > 0.005 ? `${s.highlights > 0 ? '+' : ''}${Math.round(s.highlights * 100)}` : null,
  },
  {
    id: 'shadows',
    label: 'Shadows',
    isModified: (s) => Math.abs(s.shadows) > 0.005,
    badgeText: (s) =>
      Math.abs(s.shadows) > 0.005 ? `${s.shadows > 0 ? '+' : ''}${Math.round(s.shadows * 100)}` : null,
  },
  {
    id: 'wb',
    label: 'White Bal',
    isModified: (s) => Math.abs(s.temperature) > 0.005 || Math.abs(s.tint) > 0.005,
  },
  {
    id: 'whiteCeiling',
    label: 'Ceiling',
    isModified: (s) => Math.abs(s.whiteCeiling - 1.0) > 0.003,
    badgeText: (s) =>
      Math.abs(s.whiteCeiling - 1.0) > 0.003 ? `${Math.round(s.whiteCeiling * 100)}%` : null,
  },
  {
    id: 'blackFloor',
    label: 'Fade',
    isModified: (s) => s.blackFloor > 0.001,
    badgeText: (s) => (s.blackFloor > 0.001 ? `${Math.round(s.blackFloor * 100)}%` : null),
  },
  {
    id: 'clarity',
    label: 'Clarity',
    isModified: (s) => Math.abs(s.clarity) > 0.005,
    badgeText: (s) =>
      Math.abs(s.clarity) > 0.005 ? `${s.clarity > 0 ? '+' : ''}${Math.round(s.clarity * 100)}` : null,
  },
  {
    id: 'saturation',
    label: 'Saturation',
    isModified: (s) => Math.abs(s.saturation) > 0.005,
    badgeText: (s) =>
      Math.abs(s.saturation) > 0.005 ? `${s.saturation > 0 ? '+' : ''}${Math.round(s.saturation * 100)}` : null,
  },
  {
    id: 'vibrance',
    label: 'Vibrance',
    isModified: (s) => Math.abs(s.vibrance) > 0.005,
    badgeText: (s) =>
      Math.abs(s.vibrance) > 0.005 ? `${s.vibrance > 0 ? '+' : ''}${Math.round(s.vibrance * 100)}` : null,
  },
  {
    id: 'skinTone',
    label: 'Skin',
    isModified: (s) => Math.abs(s.skinTone) > 0.005,
    badgeText: (s) =>
      Math.abs(s.skinTone) > 0.005 ? `${s.skinTone > 0 ? '+' : ''}${Math.round(s.skinTone * 100)}` : null,
  },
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
    id: 'vignette',
    label: 'Vignette',
    isModified: (s) => s.vignette > 0.005,
    badgeText: (s) => (s.vignette > 0.005 ? `${Math.round(s.vignette * 100)}` : null),
  },
];

export interface ActiveControlSpec {
  label: string;
  hint?: string;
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
  adjustTool: AdjustToolId;
  wbParam: WbParam;
  splitZone: SplitZone;
  splitAxis: SplitAxis;
  hslBand: HslBandKey;
  hslAxis: HslAxis;
  lightParam: LightParam;
  filmParam: FilmParamId;
}

export function getAvailableFilmParams(state: EditState): { id: FilmParamId; label: string }[] {
  const list: { id: FilmParamId; label: string }[] = [];
  if (state.filmStock !== 'none') {
    list.push({ id: 'filmStrength', label: 'Strength' });
    list.push({ id: 'filmCharacter', label: 'Push / Pull' });
    list.push({ id: 'filmWarmth', label: 'Warmth' });
  }
  list.push({ id: 'grain', label: 'Grain' });
  if (state.grain > 0.01) {
    list.push({ id: 'grainSize', label: 'Grain Size' });
  }
  list.push({ id: 'halation', label: 'Halation' });
  if (state.halation > 0.01) {
    list.push({ id: 'halationThreshold', label: 'Threshold' });
  }
  if (state.lutName) {
    list.push({ id: 'lutStrength', label: 'LUT' });
  }
  return list;
}

function withCustomLook(prev: EditState, patch: Partial<EditState>): EditState {
  return {
    ...prev,
    ...patch,
    activeLook: prev.activeLook === 'original' ? 'custom' : prev.activeLook,
  };
}

export function resolveActiveControl(
  state: EditState,
  focus: StudioFocusState
): ActiveControlSpec | null {
  if (focus.mode === 'looks' || focus.mode === 'recipes') {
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
      format: (v) => `${Math.round(v * 100)}%`,
      apply: (prev, lookStrength) => ({ ...prev, lookStrength }),
    };
  }

  if (focus.mode === 'film') {
    const available = getAvailableFilmParams(state);
    const paramId = available.some((p) => p.id === focus.filmParam)
      ? focus.filmParam
      : available[0]?.id ?? 'grain';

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
          format: (v) => `${Math.round(v * 100)}%`,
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
      case 'grain':
        return {
          label: 'Grain',
          value: state.grain,
          min: 0,
          max: 1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0,
          format: (v) => `${Math.round(v * 100)}`,
          apply: (prev, grain) => withCustomLook(prev, { grain }),
        };
      case 'grainSize':
        return {
          label: 'Grain Size',
          value: state.grainSize,
          min: 0.6,
          max: 4.0,
          step: 0.05,
          keyStep: 0.15,
          fineStep: 0.05,
          defaultValue: 1.15,
          format: (v) => `${v.toFixed(1)}×`,
          apply: (prev, grainSize) => withCustomLook(prev, { grainSize }),
        };
      case 'halation':
        return {
          label: 'Halation',
          value: state.halation,
          min: 0,
          max: 1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0,
          format: (v) => `${Math.round(v * 100)}`,
          apply: (prev, halation) => withCustomLook(prev, { halation }),
        };
      case 'halationThreshold':
        return {
          label: 'Threshold',
          value: state.halationThreshold,
          min: 0.55,
          max: 0.95,
          step: 0.01,
          keyStep: 0.03,
          fineStep: 0.01,
          defaultValue: 0.78,
          format: (v) => `${Math.round(v * 100)}%`,
          apply: (prev, halationThreshold) => withCustomLook(prev, { halationThreshold }),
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
          format: (v) => `${Math.round(v * 100)}%`,
          apply: (prev, lutStrength) => withCustomLook(prev, { lutStrength }),
        };
    }
  }

  if (focus.mode === 'adjust') {
    switch (focus.adjustTool) {
      case 'exposure':
        return {
          label: 'Exposure',
          value: state.exposure,
          min: -2.5,
          max: 2.5,
          step: 0.02,
          keyStep: 0.1,
          fineStep: 0.02,
          defaultValue: 0,
          format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`,
          apply: (prev, exposure) => withCustomLook(prev, { exposure }),
        };
      case 'density':
        return {
          label: 'Density',
          value: state.density,
          min: -1,
          max: 1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0,
          apply: (prev, density) => withCustomLook(prev, { density }),
        };
      case 'contrast':
        return {
          label: 'Contrast',
          value: state.contrast,
          min: -1,
          max: 1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0,
          apply: (prev, contrast) => withCustomLook(prev, { contrast }),
        };
      case 'highlights':
        return {
          label: 'Highlights',
          value: state.highlights,
          min: -1,
          max: 1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0,
          apply: (prev, highlights) => withCustomLook(prev, { highlights }),
        };
      case 'shadows':
        return {
          label: 'Shadows',
          value: state.shadows,
          min: -1,
          max: 1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0,
          apply: (prev, shadows) => withCustomLook(prev, { shadows }),
        };
      case 'wb':
        if (focus.wbParam === 'temperature') {
          return {
            label: 'Temperature',
            hint: 'Cool blue to warm amber balance',
            value: state.temperature,
            min: -1,
            max: 1,
            step: 0.01,
            keyStep: 0.04,
            fineStep: 0.01,
            defaultValue: 0,
            apply: (prev, temperature) => withCustomLook(prev, { temperature }),
          };
        }
        return {
          label: 'Tint',
          hint: 'Green to magenta balance',
          value: state.tint,
          min: -1,
          max: 1,
          step: 0.01,
          keyStep: 0.04,
          fineStep: 0.01,
          defaultValue: 0,
          apply: (prev, tint) => withCustomLook(prev, { tint }),
        };
      case 'whiteCeiling':
        return {
          label: 'White Ceiling',
          hint: 'Pulls peak whites smoothly down to calm paper-white',
          value: state.whiteCeiling,
          min: 0.72,
          max: 1.0,
          step: 0.005,
          keyStep: 0.015,
          fineStep: 0.005,
          defaultValue: 1.0,
          format: (v) => `${Math.round(v * 100)}%`,
          apply: (prev, whiteCeiling) => withCustomLook(prev, { whiteCeiling }),
        };
      case 'blackFloor':
        return {
          label: 'Matte Fade',
          hint: 'Velvety matte ink lift in deep blacks',
          value: state.blackFloor,
          min: 0,
          max: 0.14,
          step: 0.002,
          keyStep: 0.008,
          fineStep: 0.002,
          defaultValue: 0,
          format: (v) => `${Math.round(v * 100)}%`,
          apply: (prev, blackFloor) => withCustomLook(prev, { blackFloor }),
        };
      case 'clarity':
        return {
          label: 'Clarity',
          hint: 'Local midtone micro-contrast without HDR halos',
          value: state.clarity,
          min: -1,
          max: 1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0,
          apply: (prev, clarity) => withCustomLook(prev, { clarity }),
        };
      case 'saturation':
        return {
          label: 'Saturation',
          value: state.saturation,
          min: -1,
          max: 1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0,
          apply: (prev, saturation) => withCustomLook(prev, { saturation }),
        };
      case 'vibrance':
        return {
          label: 'Vibrance',
          value: state.vibrance,
          min: -1,
          max: 1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0,
          apply: (prev, vibrance) => withCustomLook(prev, { vibrance }),
        };
      case 'skinTone':
        return {
          label: 'Skin Tone',
          value: state.skinTone,
          min: -1,
          max: 1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0,
          apply: (prev, skinTone) => withCustomLook(prev, { skinTone }),
        };
      case 'splitTone': {
        const zoneLabel =
          focus.splitZone === 'shadowTone'
            ? 'Shadows'
            : focus.splitZone === 'midtoneTone'
              ? 'Midtones'
              : 'Highlights';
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
              withCustomLook(prev, {
                [focus.splitZone]: { ...prev[focus.splitZone], hue },
              }),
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
          format: (v) => `${Math.round(v * 100)}`,
          apply: (prev, amount) =>
            withCustomLook(prev, {
              [focus.splitZone]: { ...prev[focus.splitZone], amount },
            }),
        };
      }
      case 'hsl': {
        const bandMeta = HSL_BAND_META[focus.hslBand];
        const bandVal = state.hsl[focus.hslBand];
        const axisLabel =
          focus.hslAxis === 'hue'
            ? 'Hue'
            : focus.hslAxis === 'sat'
              ? 'Sat'
              : 'Density';
        return {
          label: `${bandMeta.label} ${axisLabel}`,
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
            format: (v) => `${Math.round(v * 100)}%`,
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
          format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`,
          apply: (prev, exposure) =>
            withCustomLook(prev, { lightShape: { ...prev.lightShape, exposure } }),
        };
      }
      case 'vignette':
        return {
          label: 'Vignette',
          value: state.vignette,
          min: 0,
          max: 1,
          step: 0.01,
          keyStep: 0.05,
          fineStep: 0.01,
          defaultValue: 0,
          format: (v) => `${Math.round(v * 100)}`,
          apply: (prev, vignette) => withCustomLook(prev, { vignette }),
        };
    }
  }

  return null;
}
