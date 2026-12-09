import { describe, expect, it } from 'vitest';
import {
  cloneEditState,
  createDefaultEditState,
  HSL_BAND_ORDER,
  sanitizeEditState,
} from './editor';

describe('EditState helpers', () => {
  it('creates a neutral default state', () => {
    const state = createDefaultEditState();
    expect(state.activeLook).toBe('original');
    expect(state.filmStock).toBe('none');
    expect(state.exposure).toBe(0);
    expect(state.whiteCeiling).toBe(1.0);
    expect(state.blackFloor).toBe(0);
    expect(state.restoreDim.enabled).toBe(false);
    expect(state.lutName).toBeNull();
    for (const band of HSL_BAND_ORDER) {
      expect(state.hsl[band]).toEqual({ hue: 0, sat: 0, density: 0 });
    }
  });

  it('deep-clones nested state without shared references', () => {
    const original = createDefaultEditState();
    const cloned = cloneEditState(original);

    cloned.shadowTone.hue = 120;
    cloned.lightShape.enabled = true;
    cloned.restoreDim.gains[0] = 1.5;
    cloned.restoreDim.rawGains[2] = 0.8;
    cloned.hsl.green.density = 0.4;

    expect(original.shadowTone.hue).toBe(215);
    expect(original.lightShape.enabled).toBe(false);
    expect(original.restoreDim.gains[0]).toBe(1);
    expect(original.restoreDim.rawGains[2]).toBe(1);
    expect(original.hsl.green.density).toBe(0);
  });

  it('sanitizes malformed/legacy serialized state and clamps out-of-range values', () => {
    const sanitized = sanitizeEditState({
      activeLook: 'nonexistent',
      filmStock: 'unknown_stock',
      exposure: 99,
      contrast: -99,
      whiteCeiling: 0.2,
      blackFloor: 1.5,
      grainSize: 20,
      shadowTone: { hue: 500, amount: -2 },
      hsl: {
        green: { hue: 5, sat: -5, density: Number.NaN },
      },
      lightShape: {
        enabled: true,
        type: 'radial',
        x: 2,
        y: -1,
        radius: 0.01,
        exposure: 10,
      },
      restoreDim: {
        enabled: true,
        gains: [1.1, 1.0, 0.9],
        k: 0.7,
        b: 0.8,
      },
      lutName: '   ',
    });

    expect(sanitized.activeLook).toBe('custom');
    expect(sanitized.filmStock).toBe('none');
    expect(sanitized.exposure).toBe(2.5);
    expect(sanitized.contrast).toBe(-1);
    expect(sanitized.whiteCeiling).toBe(0.72);
    expect(sanitized.blackFloor).toBe(0.14);
    expect(sanitized.grainSize).toBe(4.0);
    expect(sanitized.shadowTone).toEqual({ hue: 360, amount: 0 });
    expect(sanitized.hsl.green).toEqual({ hue: 1, sat: -1, density: 0 });
    expect(sanitized.lightShape.type).toBe('radial');
    expect(sanitized.lightShape.x).toBe(1);
    expect(sanitized.lightShape.y).toBe(0);
    expect(sanitized.lightShape.radius).toBe(0.12);
    expect(sanitized.lightShape.exposure).toBe(2);
    expect(sanitized.restoreDim.enabled).toBe(true);
    expect(sanitized.restoreDim.balance).toBe(0.5);
    expect(sanitized.restoreDim.rawGains[0]).toBeCloseTo(1.2, 5);
    expect(sanitized.restoreDim.rawGains[2]).toBeCloseTo(0.8, 5);
    expect(sanitized.lutName).toBeNull();
  });

  it('falls back to defaults for non-object inputs', () => {
    expect(sanitizeEditState(null)).toEqual(createDefaultEditState());
    expect(sanitizeEditState('bad')).toEqual(createDefaultEditState());
  });
});
