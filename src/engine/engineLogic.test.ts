import { describe, expect, it } from 'vitest';
import {
  ADJUST_TOOLS,
  EDITORIAL_LOOK_IDS,
  getAvailableFilmParams,
  resolveActiveControl,
  type StudioFocusState,
} from '../config/controls';
import { createDefaultEditState, type ImageStats } from '../types/editor';
import { buildAdaptiveLook, buildMatchReferenceState } from './adaptiveLooks';
import { FILM_STOCK_LIST, getFilmStockPhysicsDefaults } from './filmStocks';
import { computeWbFromSrgbPatch } from './imageAnalysis';
import type { DimSolution } from './restoreDim';

const MOCK_STATS: ImageStats = {
  width: 1200,
  height: 800,
  p01: 0.04,
  p05: 0.12,
  p50: 0.52,
  p95: 0.89,
  p99: 0.96,
  meanSat: 0.28,
  p90Sat: 0.62,
  shadowBias: [-0.01, 0.0, 0.01],
  highlightBias: [0.01, 0.0, -0.01],
  neutralCastTemp: 0.08,
  neutralCastTint: -0.04,
  oklabMean: [0.58, 0.01, 0.03],
  hdrFlatness: 0.55,
  hueEnergy: {
    red: 0.2,
    orange: 0.7,
    yellow: 0.4,
    green: 1.0,
    aqua: 0.1,
    blue: 0.5,
    purple: 0.05,
    magenta: 0.02,
  },
};

const MOCK_DIM: DimSolution = {
  enabled: true,
  gains: [1.05, 1.0, 0.95],
  rawGains: [1.1, 1.0, 0.9],
  balance: 0.5,
  k: 0.82,
  b: 0.8,
  share: 0.4,
  greyChroma: 6.2,
};

describe('Film stock physics defaults', () => {
  it('returns neutral physics for none or zero scale', () => {
    expect(getFilmStockPhysicsDefaults('none', 1)).toEqual({
      grain: 0,
      grainSize: 1.0,
      grainClump: 0.3,
      halation: 0,
      emulsionSoftness: 0,
      colorPurity: 0,
    });
    expect(getFilmStockPhysicsDefaults('portra400', 0)).toEqual(
      getFilmStockPhysicsDefaults('none', 1)
    );
  });

  it('scales stock physics linearly for active stocks', () => {
    const full = getFilmStockPhysicsDefaults('cinestill800t', 1);
    const half = getFilmStockPhysicsDefaults('cinestill800t', 0.5);
    expect(full.grain).toBeGreaterThan(half.grain);
    expect(full.halation).toBeGreaterThan(half.halation);
    expect(FILM_STOCK_LIST.length).toBe(13);
  });
});

describe('Adaptive looks and Match Reference', () => {
  it('builds every editorial smart look cleanly', () => {
    for (const lookId of EDITORIAL_LOOK_IDS) {
      const state = buildAdaptiveLook(lookId, MOCK_STATS, MOCK_DIM);
      expect(state.activeLook).toBe(lookId);
      expect(state.restoreDim.rawGains).toEqual(MOCK_DIM.rawGains);
    }

    const dimState = buildAdaptiveLook('restore_dim', MOCK_STATS, MOCK_DIM);
    expect(dimState.restoreDim.enabled).toBe(true);
    expect(dimState.restoreDim.b).toBe(0.8);
    expect(dimState.restoreDim.k).toBe(0.82);
  });

  it('builds a valid Match Reference edit state', () => {
    const refStats: ImageStats = {
      ...MOCK_STATS,
      p50: 0.34,
      p99: 0.84,
      meanSat: 0.16,
      p90Sat: 0.48,
    };
    const matched = buildMatchReferenceState(MOCK_STATS, refStats);
    expect(matched.activeLook).toBe('reference');
    expect(matched.exposure).toBeLessThan(0);
    expect(matched.whiteCeiling).toBeLessThan(0.95);
    expect(matched.filmStock).toBe('portra160');
  });
});

describe('White balance inverse math', () => {
  it('returns near-zero adjustments for a neutral grey patch', () => {
    const { temperature, tint } = computeWbFromSrgbPatch(128, 128, 128);
    expect(temperature).toBeCloseTo(0, 4);
    expect(tint).toBeCloseTo(0, 4);
  });

  it('cools down a warm-cast patch and warms a cool-cast patch', () => {
    expect(computeWbFromSrgbPatch(180, 140, 100).temperature).toBeLessThan(0);
    expect(computeWbFromSrgbPatch(100, 140, 180).temperature).toBeGreaterThan(0);
  });
});

describe('Studio controls resolution', () => {
  const baseFocus: StudioFocusState = {
    mode: 'adjust',
    presetControl: 'film',
    adjustTool: 'exposure',
    cropParam: 'rotate',
    splitZone: 'shadowTone',
    splitAxis: 'amount',
    hslBand: 'green',
    hslAxis: 'density',
    lightParam: 'exposure',
    grainParam: 'grain',
    halationParam: 'halation',
    filmParam: 'filmStrength',
  };

  it('resolves a control for every adjust tool and applies updates cleanly', () => {
    const state = createDefaultEditState();
    state.lightShape.enabled = true;

    expect(ADJUST_TOOLS).toHaveLength(24);

    for (const tool of ADJUST_TOOLS) {
      const spec = resolveActiveControl(state, { ...baseFocus, adjustTool: tool.id });
      expect(spec, `missing spec for ${tool.id}`).not.toBeNull();
      const targetVal = spec!.max !== spec!.defaultValue ? spec!.max : spec!.min;
      const updated = spec!.apply(state, targetVal);
      expect(updated.activeLook).toBe('custom');
      expect(tool.isModified(updated)).toBe(true);
    }
  });

  it('returns null for light tool when lightShape is disabled', () => {
    const state = createDefaultEditState();
    const spec = resolveActiveControl(state, { ...baseFocus, adjustTool: 'light' });
    expect(spec).toBeNull();
  });

  it('lists film and LUT params dynamically', () => {
    const state = createDefaultEditState();
    expect(getAvailableFilmParams(state)).toEqual([]);

    state.filmStock = 'portra400';
    expect(getAvailableFilmParams(state).map((p) => p.id)).toEqual([
      'filmStrength',
      'filmCharacter',
      'filmWarmth',
    ]);

    state.lutName = 'Custom';
    expect(getAvailableFilmParams(state).map((p) => p.id)).toEqual([
      'filmStrength',
      'filmCharacter',
      'filmWarmth',
      'lutStrength',
    ]);
  });
});
