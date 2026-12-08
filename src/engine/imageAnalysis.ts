import { HSL_BAND_ORDER, type HslBandKey, type ImageStats } from '../types/editor';

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearSrgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l_ = Math.cbrt(Math.max(0, l));
  const m_ = Math.cbrt(Math.max(0, m));
  const s_ = Math.cbrt(Math.max(0, s));
  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

function rgbToHueDeg(r: number, g: number, b: number): { h: number; s: number } {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  if (d < 1e-5 || mx < 1e-5) return { h: 0, s: 0 };
  let h = 0;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: d / mx };
}

function hueToBand(hDeg: number): HslBandKey {
  if (hDeg < 16 || hDeg >= 340) return 'red';
  if (hDeg < 45) return 'orange';
  if (hDeg < 82) return 'yellow';
  if (hDeg < 152) return 'green';
  if (hDeg < 204) return 'aqua';
  if (hDeg < 254) return 'blue';
  if (hDeg < 296) return 'purple';
  return 'magenta';
}

function percentileFromSorted(sorted: Float32Array, p: number): number {
  const idx = clamp(Math.floor(p * (sorted.length - 1)), 0, sorted.length - 1);
  return sorted[idx];
}

/**
 * Fast client-side tonal, color-cast, OKLab, and hue-distribution analysis.
 */
export function analyzeImage(source: HTMLImageElement | HTMLCanvasElement | ImageBitmap): ImageStats {
  const srcW = source.width;
  const srcH = source.height;
  const maxDim = 220;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(16, Math.round(srcW * scale));
  const h = Math.max(16, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not initialize 2D analysis canvas');
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const count = w * h;
  const lums = new Float32Array(count);
  const sats = new Float32Array(count);

  let satSum = 0;
  let okLSum = 0;
  let okASum = 0;
  let okBSum = 0;
  const okL = new Float32Array(count);
  const okA = new Float32Array(count);
  const okB = new Float32Array(count);

  // Neutral-candidate accumulators (specular & low-sat mid/high pixels)
  let neuR = 0;
  let neuG = 0;
  let neuB = 0;
  let neuW = 0;

  const hueAccum: Record<HslBandKey, number> = {
    red: 0,
    orange: 0,
    yellow: 0,
    green: 0,
    aqua: 0,
    blue: 0,
    purple: 0,
    magenta: 0,
  };

  for (let i = 0; i < count; i++) {
    const r = data[i * 4] / 255;
    const g = data[i * 4 + 1] / 255;
    const b = data[i * 4 + 2] / 255;

    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const { h: hDeg, s } = rgbToHueDeg(r, g, b);

    lums[i] = lum;
    sats[i] = s;
    satSum += s;

    const linR = srgbToLinear(r);
    const linG = srgbToLinear(g);
    const linB = srgbToLinear(b);
    const [L, A, B] = linearSrgbToOklab(linR, linG, linB);
    okL[i] = L;
    okA[i] = A;
    okB[i] = B;
    okLSum += L;
    okASum += A;
    okBSum += B;

    // Near-neutral candidates for conservative white-balance estimation
    if (lum > 0.18 && lum < 0.95 && s < 0.24) {
      const weight = (1 - s / 0.24) * (0.35 + 0.65 * lum);
      neuR += linR * weight;
      neuG += linG * weight;
      neuB += linB * weight;
      neuW += weight;
    }

    if (s > 0.14 && lum > 0.06 && lum < 0.95) {
      const band = hueToBand(hDeg);
      hueAccum[band] += s;
    }
  }

  const sortedLums = new Float32Array(lums).sort();
  const sortedSats = new Float32Array(sats).sort();

  const p01 = percentileFromSorted(sortedLums, 0.01);
  const p05 = percentileFromSorted(sortedLums, 0.05);
  const p25 = percentileFromSorted(sortedLums, 0.25);
  const p50 = percentileFromSorted(sortedLums, 0.50);
  const p75 = percentileFromSorted(sortedLums, 0.75);
  const p95 = percentileFromSorted(sortedLums, 0.95);
  const p99 = percentileFromSorted(sortedLums, 0.99);

  // Shadow (bottom 18%) & Highlight (top 18%) RGB tint biases
  const shThresh = percentileFromSorted(sortedLums, 0.18);
  const hiThresh = percentileFromSorted(sortedLums, 0.82);

  let shR = 0, shG = 0, shB = 0, shN = 0;
  let hiR = 0, hiG = 0, hiB = 0, hiN = 0;

  for (let i = 0; i < count; i++) {
    const lum = lums[i];
    if (lum <= shThresh) {
      shR += data[i * 4] / 255;
      shG += data[i * 4 + 1] / 255;
      shB += data[i * 4 + 2] / 255;
      shN++;
    } else if (lum >= hiThresh) {
      hiR += data[i * 4] / 255;
      hiG += data[i * 4 + 1] / 255;
      hiB += data[i * 4 + 2] / 255;
      hiN++;
    }
  }

  const shMean = shN > 0 ? [shR / shN, shG / shN, shB / shN] : [0, 0, 0];
  const shAvg = (shMean[0] + shMean[1] + shMean[2]) / 3;
  const shadowBias: [number, number, number] = [
    shMean[0] - shAvg,
    shMean[1] - shAvg,
    shMean[2] - shAvg,
  ];

  const hiMean = hiN > 0 ? [hiR / hiN, hiG / hiN, hiB / hiN] : [0, 0, 0];
  const hiAvg = (hiMean[0] + hiMean[1] + hiMean[2]) / 3;
  const highlightBias: [number, number, number] = [
    hiMean[0] - hiAvg,
    hiMean[1] - hiAvg,
    hiMean[2] - hiAvg,
  ];

  // Estimated neutral cast (how warm/cool and green/magenta near-neutral pixels currently are)
  let neutralCastTemp = 0;
  let neutralCastTint = 0;
  if (neuW > count * 0.015) {
    const rN = Math.max(neuR / neuW, 1e-4);
    const gN = Math.max(neuG / neuW, 1e-4);
    const bN = Math.max(neuB / neuW, 1e-4);
    // Exact inverse of shader WB gains
    neutralCastTemp = clamp(Math.log2(rN / bN) / 0.84, -0.75, 0.75);
    neutralCastTint = clamp(-Math.log2(gN / Math.sqrt(rN * bN)) / 0.4, -0.6, 0.6);
  }

  // OKLab stats
  const meanL = okLSum / count;
  const meanA = okASum / count;
  const meanB = okBSum / count;
  let varL = 0, varA = 0, varB = 0;
  for (let i = 0; i < count; i++) {
    varL += (okL[i] - meanL) ** 2;
    varA += (okA[i] - meanA) ** 2;
    varB += (okB[i] - meanB) ** 2;
  }

  // Normalize hue energy
  let maxHue = 1e-4;
  for (const k of HSL_BAND_ORDER) {
    if (hueAccum[k] > maxHue) maxHue = hueAccum[k];
  }
  const hueEnergy = {} as Record<HslBandKey, number>;
  for (const k of HSL_BAND_ORDER) {
    hueEnergy[k] = hueAccum[k] / maxHue;
  }

  // Smartphone HDR flatness indicator: high black floor + bright compressed midtones
  const liftedShadows = clamp((p05 - 0.06) / 0.14, 0, 1);
  const brightMids = clamp((p50 - 0.38) / 0.22, 0, 1);
  const hdrFlatness = clamp(liftedShadows * 0.55 + brightMids * 0.45, 0, 1);

  return {
    width: srcW,
    height: srcH,
    p01,
    p05,
    p25,
    p50,
    p75,
    p95,
    p99,
    meanSat: satSum / count,
    p90Sat: percentileFromSorted(sortedSats, 0.9),
    shadowBias,
    highlightBias,
    neutralCastTemp,
    neutralCastTint,
    oklabMean: [meanL, meanA, meanB],
    oklabStd: [Math.sqrt(varL / count), Math.sqrt(varA / count), Math.sqrt(varB / count)],
    hdrFlatness,
    hueEnergy,
  };
}

/**
 * Computes exact (temperature, tint) parameters to neutralize a clicked sRGB patch.
 * Exact closed-form inverse of applyWhiteBalance() in webglEngine.ts.
 */
export function computeWbFromSrgbPatch(r255: number, g255: number, b255: number): {
  temperature: number;
  tint: number;
} {
  const r = Math.max(srgbToLinear(clamp(r255 / 255, 0.004, 1)), 1e-4);
  const g = Math.max(srgbToLinear(clamp(g255 / 255, 0.004, 1)), 1e-4);
  const b = Math.max(srgbToLinear(clamp(b255 / 255, 0.004, 1)), 1e-4);

  const temperature = clamp(-Math.log2(r / b) / 0.84, -1, 1);
  const tint = clamp(Math.log2(g / Math.sqrt(r * b)) / 0.4, -1, 1);
  return { temperature, tint };
}

/**
 * Samples a 5x5 average sRGB patch from an image at normalized UV (0..1, top-left origin).
 */
export function sampleSourcePatch(
  source: HTMLImageElement | HTMLCanvasElement,
  u: number,
  v: number
): [number, number, number] {
  const canvas = document.createElement('canvas');
  canvas.width = 7;
  canvas.height = 7;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [128, 128, 128];

  const px = clamp(Math.round(u * source.width) - 3, 0, Math.max(0, source.width - 7));
  const py = clamp(Math.round(v * source.height) - 3, 0, Math.max(0, source.height - 7));
  const sw = Math.min(7, source.width - px);
  const sh = Math.min(7, source.height - py);
  ctx.drawImage(source, px, py, sw, sh, 0, 0, 7, 7);
  const data = ctx.getImageData(0, 0, 7, 7).data;
  let r = 0, g = 0, b = 0;
  const n = 49;
  for (let i = 0; i < data.length; i += 4) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  return [r / n, g / n, b / n];
}
