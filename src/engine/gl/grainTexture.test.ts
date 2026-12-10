import { describe, expect, it } from 'vitest';
import {
  buildFilmGrainMipPyramid,
  GRAIN_MIP_TARGET_STD,
  GRAIN_PACK_HALF_SPAN,
  GRAIN_PACK_RANGE,
  GRAIN_PACK_ZERO,
  GRAIN_TILE_SIZE,
} from './grainTexture';

function unpackChannel(rgba: Uint8Array, channel: number): Float64Array {
  const count = rgba.length / 4;
  const out = new Float64Array(count);
  const scale = GRAIN_PACK_RANGE / GRAIN_PACK_HALF_SPAN;
  for (let i = 0; i < count; i++) {
    out[i] = (rgba[i * 4 + channel] - GRAIN_PACK_ZERO) * scale;
  }
  return out;
}

function stats(vals: Float64Array) {
  const n = vals.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += vals[i];
  const mean = sum / n;

  let m2 = 0;
  let m3 = 0;
  for (let i = 0; i < n; i++) {
    const d = vals[i] - mean;
    const d2 = d * d;
    m2 += d2;
    m3 += d2 * d;
  }
  const std = Math.sqrt(m2 / n);
  const skew = std > 1e-9 ? m3 / n / (std * std * std) : 0;
  return { mean, std, skew };
}

function correlation(a: Float64Array, b: Float64Array): number {
  const sa = stats(a);
  const sb = stats(b);
  let cov = 0;
  for (let i = 0; i < a.length; i++) {
    cov += (a[i] - sa.mean) * (b[i] - sb.mean);
  }
  return cov / a.length / (sa.std * sb.std);
}

function lag1Autocorrelation(vals: Float64Array, size: number): number {
  const s = stats(vals);
  let acc = 0;
  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const a = vals[row + x] - s.mean;
      const b = vals[row + ((x + 1) & (size - 1))] - s.mean;
      acc += a * b;
    }
  }
  return acc / vals.length / (s.std * s.std);
}

describe('Physical film grain mipmap generator', () => {
  const pyramid = buildFilmGrainMipPyramid(GRAIN_TILE_SIZE);

  it('produces a complete power-of-two mipmap chain down to 1x1 and validates tile size', () => {
    expect(pyramid.map((m) => m.size)).toEqual([512, 256, 128, 64, 32, 16, 8, 4, 2, 1]);
    for (const mip of pyramid) {
      expect(mip.data.length).toBe(mip.size * mip.size * 4);
    }
    expect(() => buildFilmGrainMipPyramid(300)).toThrow(RangeError);
    expect(() => buildFilmGrainMipPyramid(2)).toThrow(RangeError);
  });

  it('maintains symmetric RGBA8 packing, exact zero-mean, calibrated std, and non-checkerboard mips', () => {
    // Active mip levels 0..7 (512..4)
    for (let lvl = 0; lvl <= 7; lvl++) {
      const mip = pyramid[lvl];
      const targetStd = GRAIN_MIP_TARGET_STD[lvl];

      // Every packed byte stays inside [1..255] symmetric around exact zero 128
      let minByte = 255;
      for (let i = 0; i < mip.data.length; i++) {
        if (mip.data[i] < minByte) minByte = mip.data[i];
      }
      expect(minByte).toBeGreaterThanOrEqual(1);

      for (let ch = 0; ch < 4; ch++) {
        const vals = unpackChannel(mip.data, ch);
        const s = stats(vals);
        expect(Math.abs(s.mean)).toBeLessThan(0.02);
        if (lvl <= 4) {
          expect(s.std).toBeGreaterThan(targetStd * 0.94);
          expect(s.std).toBeLessThan(targetStd * 1.04);
          expect(Math.abs(s.skew)).toBeLessThan(0.24);
          // Per-mip high-pass prevents anti-correlated checkerboard mip cancellation
          expect(lag1Autocorrelation(vals, mip.size)).toBeGreaterThan(lvl <= 3 ? -0.05 : -0.1);
        } else {
          expect(s.std).toBeGreaterThan(targetStd * 0.7);
          expect(s.std).toBeLessThan(targetStd * 1.25);
        }
      }
    }

    // Smallest levels (<4px) pack exact neutral center 128 -> 0.0
    for (const mip of pyramid.filter((m) => m.size < 4)) {
      for (let i = 0; i < mip.data.length; i++) {
        expect(mip.data[i]).toBe(GRAIN_PACK_ZERO);
      }
    }
  });

  it('keeps all 4 emulsion channels mutually independent on L0 and L1 (zero luminance-chroma bias)', () => {
    for (const lvl of [0, 1]) {
      const chs = [0, 1, 2, 3].map((c) => unpackChannel(pyramid[lvl].data, c));
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
          expect(Math.abs(correlation(chs[i], chs[j]))).toBeLessThan(0.04);
        }
      }
    }
  });

  it('wraps seamlessly across both horizontal and vertical periodic tile edges', () => {
    const size = pyramid[0].size;
    const mid = size >> 1;
    for (let ch = 0; ch < 4; ch++) {
      const vals = unpackChannel(pyramid[0].data, ch);
      let hInteriorSq = 0;
      let hSeamSq = 0;
      let vInteriorSq = 0;
      let vSeamSq = 0;
      for (let i = 0; i < size; i++) {
        const row = i * size;
        const hdSeam = vals[row + size - 1] - vals[row];
        const hdInt = vals[row + mid] - vals[row + mid + 1];
        hSeamSq += hdSeam * hdSeam;
        hInteriorSq += hdInt * hdInt;

        const vdSeam = vals[(size - 1) * size + i] - vals[i];
        const vdInt = vals[mid * size + i] - vals[(mid + 1) * size + i];
        vSeamSq += vdSeam * vdSeam;
        vInteriorSq += vdInt * vdInt;
      }
      const hRatio = hSeamSq / Math.max(hInteriorSq, 1e-8);
      const vRatio = vSeamSq / Math.max(vInteriorSq, 1e-8);
      expect(hRatio).toBeGreaterThan(0.75);
      expect(hRatio).toBeLessThan(1.3);
      expect(vRatio).toBeGreaterThan(0.75);
      expect(vRatio).toBeLessThan(1.3);
    }
  });

  it('is strictly deterministic across repeated builds', () => {
    const second = buildFilmGrainMipPyramid(GRAIN_TILE_SIZE);
    expect(pyramid[0].data.subarray(0, 128)).toEqual(second[0].data.subarray(0, 128));
    expect(pyramid[2].data.subarray(0, 128)).toEqual(second[2].data.subarray(0, 128));
  });
});
