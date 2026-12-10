/**
 * Deterministic, physically synthesized 35mm film emulsion grain texture pyramid.
 *
 * Generates a seamlessly tileable 512x512 RGBA8 texture (with custom float-normalized
 * mipmaps) packing four mutually independent, zero-mean, band-passed emulsion fields:
 *   - R: Crisp silver-halide micro-grain (tight optical PSF, zero low-freq mottle)
 *   - G: Independent crisp micro-grain (aperiodic layering + Cr dye-cloud chroma)
 *   - B: Translucent C-41 dye-cloud grain (softer PSF for creamy color negative clouds)
 *   - A: Irregular organic silver-halide micro-clumps (clustered grit, zero round blobs)
 *
 * Custom float-normalized mip levels preserve consistent grain energy and 8-bit dynamic
 * range across 4K export, 2x inspection zoom, and Fit preview while eliminating aliasing.
 */

export const GRAIN_TILE_SIZE = 512;
export const GRAIN_PACK_RANGE = 3.8;
// Exact symmetric integer center at 128 in RGBA8 ([1..255] maps symmetrically to [-GRAIN_PACK_RANGE, +GRAIN_PACK_RANGE])
export const GRAIN_PACK_ZERO = 128;
export const GRAIN_PACK_HALF_SPAN = 127;

// Controlled physical variance rolloff per mip level (levels 0..9 for 512..1).
// With per-mip high-pass stripping (positive lag-1 autocorrelation), these targets
// preserve tight Fit-preview-to-4K-export parity and roll off cleanly on tiny thumbnails.
export const GRAIN_MIP_TARGET_STD = [
  1.0, 1.0, 0.94, 0.78, 0.56, 0.34, 0.16, 0.06, 0.0, 0.0,
] as const;

export interface GrainMipLevel {
  size: number;
  data: Uint8Array;
}

const GRAIN_SEED = 0x350400a7;

let cachedPyramid: GrainMipLevel[] | null = null;

/** Fast deterministic PRNG (Mulberry32). */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fills a Float32Array with zero-mean, unit-variance Gaussian or compound-Poisson samples. */
function fillEmulsionNoise(out: Float32Array, rand: () => number, poissonDensity: number): void {
  const len = out.length;
  const skewCoeff = poissonDensity > 0 ? -1 / (6 * Math.sqrt(poissonDensity)) : 0;

  let i = 0;
  while (i < len) {
    const u1 = Math.max(1e-7, rand());
    const u2 = rand();
    const r = Math.sqrt(-2 * Math.log(u1));
    const theta = 2 * Math.PI * u2;
    const z0 = r * Math.cos(theta);
    const z1 = r * Math.sin(theta);

    if (skewCoeff !== 0) {
      // 2nd-order Cornish-Fisher expansion of negative-density compound Poisson shot noise:
      // matches exact mean (0), variance (~1), and natural crystal density skewness without loops.
      out[i] = z0 + skewCoeff * (z0 * z0 - 1);
      if (i + 1 < len) {
        out[i + 1] = z1 + skewCoeff * (z1 * z1 - 1);
      }
    } else {
      out[i] = z0;
      if (i + 1 < len) {
        out[i + 1] = z1;
      }
    }
    i += 2;
  }
}

/** Exact periodic 2D separable Gaussian blur on a power-of-two NxN buffer. */
function periodicGaussianBlur(
  src: Float32Array,
  tmp: Float32Array,
  dst: Float32Array,
  size: number,
  sigma: number
): void {
  if (sigma < 0.05) {
    dst.set(src);
    return;
  }
  const mask = size - 1;
  const radius = Math.max(1, Math.ceil(sigma * 2.8));
  const weights = new Float32Array(radius + 1);
  let sum = 1;
  weights[0] = 1;
  const inv2s2 = 1 / (2 * sigma * sigma);
  for (let d = 1; d <= radius; d++) {
    const w = Math.exp(-d * d * inv2s2);
    weights[d] = w;
    sum += 2 * w;
  }
  const invSum = 1 / sum;
  for (let d = 0; d <= radius; d++) {
    weights[d] *= invSum;
  }

  // Horizontal pass
  const w0 = weights[0];
  for (let y = 0; y < size; y++) {
    const row = y * size;
    for (let x = 0; x < size; x++) {
      let acc = src[row + x] * w0;
      for (let d = 1; d <= radius; d++) {
        acc += (src[row + ((x - d) & mask)] + src[row + ((x + d) & mask)]) * weights[d];
      }
      tmp[row + x] = acc;
    }
  }

  // Vertical pass
  for (let y = 0; y < size; y++) {
    const outRow = y * size;
    for (let x = 0; x < size; x++) {
      let acc = tmp[outRow + x] * w0;
      for (let d = 1; d <= radius; d++) {
        acc += (tmp[((y - d) & mask) * size + x] + tmp[((y + d) & mask) * size + x]) * weights[d];
      }
      dst[outRow + x] = acc;
    }
  }
}

/** Normalizes a buffer in place to exact zero mean and unit standard deviation. */
function normalizeZeroMeanUnitVar(buf: Float32Array): void {
  const len = buf.length;
  let sum = 0;
  for (let i = 0; i < len; i++) sum += buf[i];
  const mean = sum / len;

  let varSum = 0;
  for (let i = 0; i < len; i++) {
    const v = buf[i] - mean;
    buf[i] = v;
    varSum += v * v;
  }
  const invStd = 1 / (Math.sqrt(varSum / len) + 1e-12);
  for (let i = 0; i < len; i++) {
    buf[i] *= invStd;
  }
}

interface ChannelSpec {
  sigmaLo: number;
  sigmaHi: number;
  unsharp: number;
  poissonDensity: number;
  clumpBoost: number;
}

/**
 * Synthesizes a pre-high-pass emulsion channel (low-frequency macro mottle is stripped
 * per mip level during pyramid construction so downsampled mips stay smooth rather than
 * amplifying checkerboard aliasing residuals).
 */
function synthesizeBaseChannel(
  size: number,
  rand: () => number,
  spec: ChannelSpec,
  scratchA: Float32Array,
  scratchB: Float32Array,
  scratchC: Float32Array
): Float32Array {
  const count = size * size;
  const out = new Float32Array(count);

  fillEmulsionNoise(scratchA, rand, spec.poissonDensity);
  periodicGaussianBlur(scratchA, scratchB, out, size, spec.sigmaLo);

  if (spec.clumpBoost > 0) {
    // Organic irregular crystal clustering envelope (tight scale, zero macro clouds)
    fillEmulsionNoise(scratchA, rand, 0);
    periodicGaussianBlur(scratchA, scratchB, scratchC, size, spec.sigmaLo * 2.2);
    periodicGaussianBlur(scratchA, scratchB, scratchA, size, spec.sigmaHi * 1.1);
    for (let i = 0; i < count; i++) {
      scratchC[i] -= scratchA[i];
    }
    normalizeZeroMeanUnitVar(scratchC);
    for (let i = 0; i < count; i++) {
      out[i] *= 1 + spec.clumpBoost * Math.tanh(scratchC[i] * 0.75);
    }
  }

  if (spec.unsharp > 0) {
    // Subtle silver-halide micro-acutance
    periodicGaussianBlur(out, scratchB, scratchC, size, spec.sigmaLo * 2.0);
    for (let i = 0; i < count; i++) {
      out[i] += (out[i] - scratchC[i]) * spec.unsharp;
    }
  }

  normalizeZeroMeanUnitVar(out);
  return out;
}

function stripLowFreqCopy(
  src: Float32Array,
  size: number,
  sigmaHi: number,
  tmp: Float32Array,
  low: Float32Array
): Float32Array {
  const count = size * size;
  const out = new Float32Array(count);
  if (sigmaHi > 0 && size >= 16) {
    periodicGaussianBlur(src, tmp, low, size, sigmaHi);
    for (let i = 0; i < count; i++) {
      out[i] = src[i] - low[i];
    }
  } else {
    out.set(src);
  }
  return out;
}

function downsample2x(src: Float32Array, srcSize: number): Float32Array {
  const dstSize = srcSize >> 1;
  const dst = new Float32Array(dstSize * dstSize);
  for (let y = 0; y < dstSize; y++) {
    const r0 = y * 2 * srcSize;
    const r1 = (y * 2 + 1) * srcSize;
    const outRow = y * dstSize;
    for (let x = 0; x < dstSize; x++) {
      const x0 = x * 2;
      dst[outRow + x] = 0.25 * (src[r0 + x0] + src[r0 + x0 + 1] + src[r1 + x0] + src[r1 + x0 + 1]);
    }
  }
  return dst;
}

function packMipRgba8(
  channels: [Float32Array, Float32Array, Float32Array, Float32Array],
  size: number,
  targetStd: number
): Uint8Array {
  const count = size * size;
  const rgba = new Uint8Array(count * 4);
  const packScale = GRAIN_PACK_HALF_SPAN / GRAIN_PACK_RANGE;

  if (targetStd <= 1e-4 || size < 4) {
    rgba.fill(GRAIN_PACK_ZERO);
    return rgba;
  }

  const scales = [0, 0, 0, 0];
  const means = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) {
    const ch = channels[c];
    let sum = 0;
    for (let i = 0; i < count; i++) sum += ch[i];
    const mean = sum / count;
    means[c] = mean;
    let varSum = 0;
    for (let i = 0; i < count; i++) {
      const d = ch[i] - mean;
      varSum += d * d;
    }
    const std = Math.sqrt(varSum / count);
    scales[c] = std > 1e-8 ? targetStd / std : 0;
  }

  for (let i = 0; i < count; i++) {
    const base = i * 4;
    for (let c = 0; c < 4; c++) {
      const v = (channels[c][i] - means[c]) * scales[c];
      const q = Math.round(GRAIN_PACK_ZERO + v * packScale);
      rgba[base + c] = Math.max(1, Math.min(255, q));
    }
  }
  return rgba;
}

/**
 * Builds the complete deterministic 512x512 -> 1x1 custom-normalized RGBA8 grain mipmap pyramid.
 */
export function buildFilmGrainMipPyramid(
  size = GRAIN_TILE_SIZE,
  seed = GRAIN_SEED
): GrainMipLevel[] {
  if (size < 4 || (size & (size - 1)) !== 0) {
    throw new RangeError(`Grain tile size must be a power of two >= 4 (got ${size})`);
  }

  const rand = createRng(seed);
  const count = size * size;
  const scratchA = new Float32Array(count);
  const scratchB = new Float32Array(count);
  const scratchC = new Float32Array(count);

  const specs: [ChannelSpec, ChannelSpec, ChannelSpec, ChannelSpec] = [
    { sigmaLo: 0.58, sigmaHi: 2.6, unsharp: 0.25, poissonDensity: 16.0, clumpBoost: 0.0 },
    { sigmaLo: 0.64, sigmaHi: 2.8, unsharp: 0.18, poissonDensity: 18.0, clumpBoost: 0.0 },
    { sigmaLo: 0.92, sigmaHi: 3.4, unsharp: 0.0, poissonDensity: 0.0, clumpBoost: 0.0 },
    { sigmaLo: 0.98, sigmaHi: 3.2, unsharp: 0.28, poissonDensity: 9.0, clumpBoost: 0.38 },
  ];

  let cur: [Float32Array, Float32Array, Float32Array, Float32Array] = [
    synthesizeBaseChannel(size, rand, specs[0], scratchA, scratchB, scratchC),
    synthesizeBaseChannel(size, rand, specs[1], scratchA, scratchB, scratchC),
    synthesizeBaseChannel(size, rand, specs[2], scratchA, scratchB, scratchC),
    synthesizeBaseChannel(size, rand, specs[3], scratchA, scratchB, scratchC),
  ];

  const levels: GrainMipLevel[] = [];
  let curSize = size;
  let lvl = 0;

  while (curSize >= 1) {
    const targetStd = GRAIN_MIP_TARGET_STD[Math.min(lvl, GRAIN_MIP_TARGET_STD.length - 1)];
    const mipChannels: [Float32Array, Float32Array, Float32Array, Float32Array] = [
      stripLowFreqCopy(cur[0], curSize, specs[0].sigmaHi, scratchB, scratchC),
      stripLowFreqCopy(cur[1], curSize, specs[1].sigmaHi, scratchB, scratchC),
      stripLowFreqCopy(cur[2], curSize, specs[2].sigmaHi, scratchB, scratchC),
      stripLowFreqCopy(cur[3], curSize, specs[3].sigmaHi, scratchB, scratchC),
    ];
    levels.push({
      size: curSize,
      data: packMipRgba8(mipChannels, curSize, targetStd),
    });
    if (curSize === 1) break;
    cur = [
      downsample2x(cur[0], curSize),
      downsample2x(cur[1], curSize),
      downsample2x(cur[2], curSize),
      downsample2x(cur[3], curSize),
    ];
    curSize >>= 1;
    lvl++;
  }

  return levels;
}

/** Returns the cached default 512x512 grain mip pyramid (generated at most once per page load). */
export function getCachedFilmGrainPyramid(): GrainMipLevel[] {
  if (!cachedPyramid) {
    cachedPyramid = buildFilmGrainMipPyramid();
  }
  return cachedPyramid;
}

/** Uploads the custom-mipmapped seamless film grain texture to WebGL2. */
export function createFilmGrainTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) {
    throw new Error('Failed to create film grain texture');
  }
  const levels = getCachedFilmGrainPyramid();

  gl.activeTexture(gl.TEXTURE5);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, levels.length - 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  for (let level = 0; level < levels.length; level++) {
    const mip = levels[level];
    gl.texImage2D(
      gl.TEXTURE_2D,
      level,
      gl.RGBA8,
      mip.size,
      mip.size,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      mip.data
    );
  }

  return tex;
}
