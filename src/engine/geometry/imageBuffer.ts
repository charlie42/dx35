import type { GeometryState } from '../../types/geometry';
import { getOrientedDimensions } from './transform';

export interface GrayImageBuffer {
  data: Float32Array; // luminance [0..1], row-major top-down
  width: number;
  height: number;
}

export interface GeoCalibInputTensor {
  data: Float32Array; // NCHW (1, 3, height, width) RGB in [0, 1]
  width: number; // multiple of 32
  height: number; // multiple of 32
}

/**
 * Draws an image source onto a 2D canvas with discrete orientation (rotate90, flipH, flipV)
 * applied so downstream geometry analysis matches the oriented frame seen by the user.
 */
function drawOrientedToCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  rotate90: 0 | 1 | 2 | 3,
  flipH: boolean,
  flipV: boolean,
  targetW: number,
  targetH: number
): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for geometry analysis.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.save();
  ctx.translate(targetW * 0.5, targetH * 0.5);
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  ctx.rotate((rotate90 * Math.PI) / 2);

  // When rotated 90 or 270 degrees, source width draws along canvas height and vice versa
  const drawW = rotate90 === 1 || rotate90 === 3 ? targetH : targetW;
  const drawH = rotate90 === 1 || rotate90 === 3 ? targetW : targetH;
  ctx.drawImage(source, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
  ctx.restore();

  return ctx;
}

/**
 * Extracts a downscaled grayscale luminance buffer (long edge <= maxLongEdge) in oriented coordinates.
 * Used by both Classical LSD auto-perspective and Guided Upright edge snapping.
 */
export function extractOrientedGrayBuffer(
  source: HTMLImageElement | HTMLCanvasElement,
  g: Pick<GeometryState, 'rotate90' | 'flipH' | 'flipV'>,
  maxLongEdge = 480
): GrayImageBuffer {
  const { width: ow, height: oh } = getOrientedDimensions(source.width, source.height, g.rotate90);
  const scale = Math.min(1, maxLongEdge / Math.max(ow, oh, 1));
  const width = Math.max(32, Math.round(ow * scale));
  const height = Math.max(32, Math.round(oh * scale));

  const ctx = drawOrientedToCanvas(source, g.rotate90, g.flipH, g.flipV, width, height);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const data = new Float32Array(width * height);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    data[i] = (0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) / 255;
  }
  return { data, width, height };
}

/**
 * Preprocesses an image to match GeoCalib's exact ONNX input contract:
 * short side resized to 320px, both edges rounded to multiples of 32,
 * float32 NCHW RGB in [0, 1].
 */
export function extractGeoCalibInput(
  source: HTMLImageElement | HTMLCanvasElement,
  g: Pick<GeometryState, 'rotate90' | 'flipH' | 'flipV'>,
  shortSide = 320
): GeoCalibInputTensor {
  const { width: ow, height: oh } = getOrientedDimensions(source.width, source.height, g.rotate90);
  const minEdge = Math.max(1, Math.min(ow, oh));
  const maxEdge = Math.max(1, Math.max(ow, oh));
  // Scale uniformly so panoramas (>3:1) never squash anisotropically when capping long edge at 960px
  const scale = Math.min(shortSide / minEdge, 960 / maxEdge);

  const round32 = (v: number) => Math.max(64, Math.min(960, Math.round(v / 32) * 32));
  const width = round32(ow * scale);
  const height = round32(oh * scale);

  const ctx = drawOrientedToCanvas(source, g.rotate90, g.flipH, g.flipV, width, height);
  const rgba = ctx.getImageData(0, 0, width, height).data;

  const hw = width * height;
  const data = new Float32Array(3 * hw);
  for (let i = 0, p = 0; i < hw; i++, p += 4) {
    data[i] = rgba[p] / 255;
    data[hw + i] = rgba[p + 1] / 255;
    data[2 * hw + i] = rgba[p + 2] / 255;
  }

  return { data, width, height };
}
