import { describe, expect, it } from 'vitest';
import {
  GRAIN_PACK_HALF_SPAN,
  GRAIN_PACK_RANGE,
  GRAIN_PACK_ZERO,
  GRAIN_TILE_SIZE,
} from '../gl/grainTexture';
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
    for (const frag of [EXTRACT_FRAGMENT, BLUR_FRAGMENT, MAIN_FRAGMENT]) {
      expect(frag).toContain('precision highp sampler2D;');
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

  it('applies DIR coupler inhibition as a delta on unclamped logE with headroom attenuation', () => {
    expect(MAIN_FRAGMENT).toContain('vec3 delta = inhibited - diff;');
    expect(MAIN_FRAGMENT).toContain('vec3 outLog = logE + delta * mask;');
    expect(MAIN_FRAGMENT).toContain('vec3 posHeadroom = 1.0 - smoothstep(0.65, 1.0');
  });

  it('keeps grain shader constants synchronized with grainTexture.ts and clamps tanh inputs', () => {
    expect(MAIN_FRAGMENT).toContain('uniform sampler2D uGrainTex;');
    expect(MAIN_FRAGMENT).toContain('textureLod(uGrainTex');
    expect(MAIN_FRAGMENT).toContain(`vec4(${GRAIN_PACK_ZERO}.0 / 255.0)`);
    expect(MAIN_FRAGMENT).toContain(`(${GRAIN_PACK_RANGE} * 255.0 / ${GRAIN_PACK_HALF_SPAN}.0)`);
    expect(MAIN_FRAGMENT).toContain(`repeats * ${GRAIN_TILE_SIZE}.0`);
    expect(MAIN_FRAGMENT).toContain('clamp(grainDelta / safeM, vec3(-12.0), vec3(12.0))');
    expect(MAIN_FRAGMENT).toContain('mix(min(lin, vec3(1.0)), vec3(1.0), desat)');
    expect(MAIN_FRAGMENT).not.toContain('poissonCrystalLayer');
  });
});
