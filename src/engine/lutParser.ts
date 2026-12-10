import type { Lut3D } from '../types/editor';

/**
 * Parses standard Adobe/Iridas .cube 3D LUT files (17^3, 33^3, 65^3, etc.)
 * into a tightly packed RGB Float32Array suitable for WebGL2 TEXTURE_3D.
 */
export function parseCubeLut(text: string, fallbackName = 'Custom LUT'): Lut3D {
  const lines = text.split(/\r?\n/);
  let size = 0;
  let title = fallbackName;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    if (line.startsWith('TITLE')) {
      const match = line.match(/TITLE\s+"?([^"]+)"?/i);
      if (match?.[1]) title = match[1].trim();
      continue;
    }

    if (line.startsWith('LUT_3D_SIZE')) {
      const parts = line.split(/\s+/);
      size = parseInt(parts[1], 10);
      continue;
    }

    if (line.startsWith('LUT_1D_SIZE')) {
      throw new Error('1D .cube LUTs are not supported yet — please use a 3D .cube LUT.');
    }

    if (line.startsWith('DOMAIN_MIN')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length === 3 && parts.every(Number.isFinite)) {
        domainMin = [parts[0], parts[1], parts[2]];
      }
      continue;
    }

    if (line.startsWith('DOMAIN_MAX')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length === 3 && parts.every(Number.isFinite)) {
        domainMax = [parts[0], parts[1], parts[2]];
      }
      continue;
    }

    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      const r = Number(parts[0]);
      const g = Number(parts[1]);
      const b = Number(parts[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        values.push(r, g, b);
      }
    }
  }

  if (!size || size < 2 || size > 129) {
    throw new Error('Invalid or missing LUT_3D_SIZE in .cube file.');
  }

  const expected = size * size * size * 3;
  if (values.length < expected) {
    throw new Error(
      `Expected ${expected / 3} RGB entries for ${size}³ LUT, got ${values.length / 3}.`
    );
  }

  // Store raw float LUT entries and preserve input DOMAIN_MIN / DOMAIN_MAX
  // (per Adobe .cube spec, domain bounds map input coordinates, not output values).
  const data = new Float32Array(expected);
  for (let i = 0; i < expected; i++) {
    data[i] = values[i];
  }

  return { name: title, size, data, domainMin, domainMax };
}

/**
 * Parses RawTherapee / G'MIC HaldCLUT PNG images (square N x N where N = L^3, e.g. 512x512 -> 64^3)
 * and resamples cleanly into a 33^3 or 64^3 WebGL2 TEXTURE_3D Lut3D.
 */
export async function parseHaldClutPng(file: File): Promise<Lut3D> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode HaldCLUT PNG image.'));
      el.src = url;
    });

    if (img.width !== img.height) {
      throw new Error(
        'HaldCLUT PNG must be square (e.g. 512×512 for Level 8 or 1728×1728 for Level 12).'
      );
    }

    const level = Math.round(Math.cbrt(img.width));
    if (level * level * level !== img.width || level < 4 || level > 16) {
      throw new Error(
        `Unsupported HaldCLUT dimensions ${img.width}×${img.height}. Expected L³×L³ (e.g. 512×512).`
      );
    }

    const cubeSize = level * level; // e.g., level 8 -> 64^3
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, img.width, img.height).data;

    // Downsample >64^3 (e.g. 144^3) to 64^3 with smooth trilinear interpolation
    const outSize = Math.min(cubeSize, 64);
    const data = new Float32Array(outSize * outSize * outSize * 3);
    const strideB = cubeSize * cubeSize;

    const sampleChannel = (rIdx: number, gIdx: number, bIdx: number, ch: number): number =>
      pixels[(bIdx * strideB + gIdx * cubeSize + rIdx) * 4 + ch] / 255;

    for (let b = 0; b < outSize; b++) {
      const fb = (b / (outSize - 1)) * (cubeSize - 1);
      const b0 = Math.floor(fb);
      const b1 = Math.min(cubeSize - 1, b0 + 1);
      const tb = fb - b0;

      for (let g = 0; g < outSize; g++) {
        const fg = (g / (outSize - 1)) * (cubeSize - 1);
        const g0 = Math.floor(fg);
        const g1 = Math.min(cubeSize - 1, g0 + 1);
        const tg = fg - g0;

        for (let r = 0; r < outSize; r++) {
          const fr = (r / (outSize - 1)) * (cubeSize - 1);
          const r0 = Math.floor(fr);
          const r1 = Math.min(cubeSize - 1, r0 + 1);
          const tr = fr - r0;

          const dstIdx = (b * outSize * outSize + g * outSize + r) * 3;
          if (outSize === cubeSize) {
            const srcIdx = (b * strideB + g * cubeSize + r) * 4;
            data[dstIdx] = pixels[srcIdx] / 255;
            data[dstIdx + 1] = pixels[srcIdx + 1] / 255;
            data[dstIdx + 2] = pixels[srcIdx + 2] / 255;
          } else {
            for (let ch = 0; ch < 3; ch++) {
              const c000 = sampleChannel(r0, g0, b0, ch);
              const c100 = sampleChannel(r1, g0, b0, ch);
              const c010 = sampleChannel(r0, g1, b0, ch);
              const c110 = sampleChannel(r1, g1, b0, ch);
              const c001 = sampleChannel(r0, g0, b1, ch);
              const c101 = sampleChannel(r1, g0, b1, ch);
              const c011 = sampleChannel(r0, g1, b1, ch);
              const c111 = sampleChannel(r1, g1, b1, ch);

              const c00 = c000 + (c100 - c000) * tr;
              const c10 = c010 + (c110 - c010) * tr;
              const c01 = c001 + (c101 - c001) * tr;
              const c11 = c011 + (c111 - c011) * tr;

              const c0 = c00 + (c10 - c00) * tg;
              const c1 = c01 + (c11 - c01) * tg;

              data[dstIdx + ch] = c0 + (c1 - c0) * tb;
            }
          }
        }
      }
    }

    return {
      name: file.name.replace(/\.png$/i, ''),
      size: outSize,
      data,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Loads one of our pre-baked 33x33x33 RGB8 binary datasheet LUTs from /luts/<stock>.bin.
 */
const bakedLutCache = new Map<string, Promise<Lut3D>>();

export function loadBakedFilmLut(stockId: string): Promise<Lut3D> {
  const existing = bakedLutCache.get(stockId);
  if (existing) return existing;

  const promise = (async () => {
    const baseUrl = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    const res = await fetch(`${baseUrl}luts/${stockId}.bin`);
    if (!res.ok) throw new Error(`Failed to fetch film LUT ${stockId}.bin (${res.status})`);
    const buf = new Uint8Array(await res.arrayBuffer());
    const size = 33;
    const expected = size * size * size * 3;
    if (buf.length !== expected) {
      throw new Error(
        `Invalid baked LUT size for ${stockId}: got ${buf.length}, expected ${expected}`
      );
    }
    const data = new Float32Array(expected);
    for (let i = 0; i < expected; i++) {
      data[i] = buf[i] / 255;
    }
    return { name: stockId, size, data };
  })().catch((err) => {
    bakedLutCache.delete(stockId);
    throw err;
  });

  bakedLutCache.set(stockId, promise);
  return promise;
}
