import { describe, expect, it } from 'vitest';
import {
  BLUR_UNIFORM_NAMES,
  EXTRACT_UNIFORM_NAMES,
  MAIN_UNIFORM_NAMES,
  wheelToRgbBias,
} from '../gl/uniforms';
import { BLUR_FRAGMENT, EXTRACT_FRAGMENT, MAIN_FRAGMENT, VERTEX_SHADER } from './index';

describe('GLSL shader assembly and uniform contracts', () => {
  it('starts every shader with #version 300 es on line 1 and resolves includes', () => {
    for (const src of [VERTEX_SHADER, EXTRACT_FRAGMENT, BLUR_FRAGMENT, MAIN_FRAGMENT]) {
      expect(src.startsWith('#version 300 es')).toBe(true);
      expect(src).not.toContain('@include');
    }
    expect(EXTRACT_FRAGMENT).toContain('vec3 applyWhiteBalance');
    expect(MAIN_FRAGMENT).toContain('vec3 applyWhiteBalance');
  });

  it('declares every cached uniform name in its matching fragment shader', () => {
    for (const name of EXTRACT_UNIFORM_NAMES) {
      expect(EXTRACT_FRAGMENT, `missing ${name} in extract shader`).toMatch(
        new RegExp(`uniform\\s+\\w+\\s+${name}\\b`)
      );
    }
    for (const name of BLUR_UNIFORM_NAMES) {
      expect(BLUR_FRAGMENT, `missing ${name} in blur shader`).toMatch(
        new RegExp(`uniform\\s+\\w+\\s+${name}\\b`)
      );
    }
    for (const name of MAIN_UNIFORM_NAMES) {
      expect(MAIN_FRAGMENT, `missing ${name} in main shader`).toMatch(
        new RegExp(`uniform\\s+\\w+\\s+${name}\\b`)
      );
    }
    expect(MAIN_FRAGMENT).toMatch(/uniform\s+vec3\s+uHsl\[8\]/);
  });

  it('computes neutral RGB bias for zero wheel amount', () => {
    expect(wheelToRgbBias(215, 0)).toEqual([0, 0, 0]);
    const [r, g, b] = wheelToRgbBias(0, 0.5);
    expect(r).toBeCloseTo(0.5, 5);
    expect(g).toBeCloseTo(-0.25, 5);
    expect(b).toBeCloseTo(-0.25, 5);
  });

  it('applies DIR coupler inhibition as a delta on unclamped logE', () => {
    expect(MAIN_FRAGMENT).toContain('vec3 delta = inhibited - diff;');
    expect(MAIN_FRAGMENT).toContain('vec3 outLog = logE + delta * mask;');
  });
});
