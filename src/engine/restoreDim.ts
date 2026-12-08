/**
 * Exact client-side port of the `/restore` `dim` rule from `/home/charlie/repos/Upscaler`:
 *   - scripts/research/ceilings.mjs  (DIM = { t: 0.55, dim: 0.80, capC: 18 }, BALANCE = 0.5)
 *   - scripts/research/grey-balance.mjs (greyCast at 200px, NEUTRAL_SHARE = 0.2, LO = 30, HI = 225)
 *   - scripts/research/desaturate.mjs   (hueStats, WINDOW = 60, FLOOR = 12, HI = 0.9, LO = 0.55)
 *   - scripts/research/dimming.mjs      (COLLECTION_DIM = 0.8, luma, clamp, applied)
 */

export interface DimRule {
  t: number;
  dim: number;
  capC: number;
  capL?: number;
}

export interface DimSolution {
  enabled: boolean;
  gains: [number, number, number];
  k: number;
  b: number;
  share: number;
  greyChroma: number | null;
}

export const BALANCE = 0.5;
export const CAST_AT = 200;
export const PROBE = 180;
export const COLLECTION_DIM = 0.8;

export const DIM_RULE: DimRule = { t: 0.55, dim: COLLECTION_DIM, capC: 18 };
export const CEIL_RULE: DimRule = { ...DIM_RULE, capL: 65 };

const FLOOR = 12;
const WINDOW = 60;
const HI_SHARE = 0.9;
const LO_SHARE = 0.55;

const NEUTRAL_SHARE = 0.2;
const GREY_LO = 30;
const GREY_HI = 225;

const clamp255 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);
const luma = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function hueOf(r: number, g: number, b: number, c: number, mx: number): number {
  let h: number;
  if (mx === r) h = ((g - b) / c + 6) % 6;
  else if (mx === g) h = (b - r) / c + 2;
  else h = (r - g) / c + 4;
  return h * 60;
}

function reduce(data: Uint8Array, width: number, height: number, outW: number): {
  pixels: Uint8Array;
  width: number;
  height: number;
} {
  const w = Math.max(1, Math.min(outW, width));
  const h = Math.max(1, Math.round((height * w) / width));
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * width + xx) * 3;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          n++;
        }
      }
      const o = (y * w + x) * 3;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
    }
  }
  return { pixels: out, width: w, height: h };
}

function greyCast(data: Uint8Array): { gain: [number, number, number]; chroma: number } | null {
  const px = data.length / 3;
  const ch = new Float64Array(px);
  for (let i = 0, n = 0; i < data.length; i += 3, n++) {
    ch[n] = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
  }

  const sorted = Float64Array.from(ch).sort();
  const cut = sorted[Math.floor(sorted.length * NEUTRAL_SHARE)];

  let n = 0;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  for (let i = 0, j = 0; i < data.length; i += 3, j++) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const L = luma(r, g, b);
    if (ch[j] > cut || L < GREY_LO || L > GREY_HI) continue;
    n++;
    sr += r;
    sg += g;
    sb += b;
  }
  if (n < px * 0.02) return null;

  const mr = sr / n;
  const mg = sg / n;
  const mb = sb / n;
  const target = (mr + mg + mb) / 3;
  const raw: [number, number, number] = [
    target / Math.max(1, mr),
    target / Math.max(1, mg),
    target / Math.max(1, mb),
  ];
  const top = Math.max(raw[0], raw[1], raw[2]);

  return {
    chroma: Math.round(Math.max(mr, mg, mb) - Math.min(mr, mg, mb)),
    gain: [
      Number((raw[0] / top).toFixed(3)),
      Number((raw[1] / top).toFixed(3)),
      Number((raw[2] / top).toFixed(3)),
    ],
  };
}

function gainsAt(gain: [number, number, number], strength: number): [number, number, number] {
  return [
    1 + (gain[0] - 1) * strength,
    1 + (gain[1] - 1) * strength,
    1 + (gain[2] - 1) * strength,
  ];
}

function applied(data: Uint8Array, factors: [number, number, number]): Uint8Array {
  const [kr, kg, kb] = factors;
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 3) {
    out[i] = clamp255(data[i] * kr);
    out[i + 1] = clamp255(data[i + 1] * kg);
    out[i + 2] = clamp255(data[i + 2] * kb);
  }
  return out;
}

function hueShare(data: Uint8Array): number {
  const bins = new Float64Array(360);
  let mass = 0;
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const mx = Math.max(r, g, b);
    const c = mx - Math.min(r, g, b);
    if (c < FLOOR) continue;
    bins[Math.round(hueOf(r, g, b, c, mx)) % 360] += c;
    mass += c;
  }
  if (!mass) return 1;
  let sum = 0;
  for (let d = 0; d < WINDOW; d++) sum += bins[d];
  let best = sum;
  for (let d = 0; d < 360; d++) {
    sum += bins[(d + WINDOW) % 360] - bins[d];
    if (sum > best) best = sum;
  }
  return Number((best / mass).toFixed(3));
}

function polychromy(share: number): number {
  return share >= HI_SHARE ? 0 : share <= LO_SHARE ? 1 : (HI_SHARE - share) / (HI_SHARE - LO_SHARE);
}

function measure(px: Uint8Array, k: number, b: number): { rgb: [number, number, number]; chroma: number } {
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let sc = 0;
  let n = 0;
  for (let i = 0; i < px.length; i += 3) {
    const l = luma(px[i], px[i + 1], px[i + 2]);
    const r = clamp255((l + (px[i] - l) * k) * b);
    const g = clamp255((l + (px[i + 1] - l) * k) * b);
    const bl = clamp255((l + (px[i + 2] - l) * k) * b);
    sr += r;
    sg += g;
    sb += bl;
    sc += Math.max(r, g, bl) - Math.min(r, g, bl);
    n++;
  }
  return { rgb: [sr / n, sg / n, sb / n], chroma: sc / n };
}

/**
 * Solves the exact `/restore` `dim` (or `ceil`) parameters for a source image.
 */
export function solveRestoreDim(
  source: HTMLImageElement | HTMLCanvasElement,
  rule: DimRule = DIM_RULE
): DimSolution {
  // Draw onto a 400px-wide canvas so box-averaging down to 200px & 180px matches server/browser precisely and fast
  const maxW = Math.min(400, source.width);
  const w = Math.max(1, maxW);
  const h = Math.max(1, Math.round((source.height * w) / source.width));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;

  const rgb = new Uint8Array((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i];
    rgb[j + 1] = rgba[i + 1];
    rgb[j + 2] = rgba[i + 2];
  }

  const cast = greyCast(reduce(rgb, w, h, CAST_AT).pixels);
  const gains: [number, number, number] = cast ? gainsAt(cast.gain, BALANCE) : [1, 1, 1];
  const balanced = applied(rgb, gains);
  const probe = reduce(balanced, w, h, PROBE).pixels;

  const share = hueShare(probe);
  const kBase = 1 - (rule.t ?? 0) * polychromy(share);
  let k = kBase;
  let b = rule.dim ?? 1;

  for (let pass = 0; pass < 3; pass++) {
    if (rule.capC) {
      const chroma = measure(probe, kBase, 1).chroma * b;
      k = chroma <= rule.capC ? kBase : (kBase * rule.capC) / Math.max(chroma, 0.001);
    }
    if (rule.capL) {
      const l = luma(...measure(probe, k, 1).rgb);
      b = Math.min(rule.dim ?? 1, rule.capL / Math.max(l, 0.001));
    }
  }

  return {
    enabled: true,
    gains,
    k: Number(k.toFixed(3)),
    b: Number(b.toFixed(3)),
    share,
    greyChroma: cast ? cast.chroma : null,
  };
}
