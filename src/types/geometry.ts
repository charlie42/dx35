export type CropAspectId = 'free' | 'original' | '1:1' | '4:5' | '3:2' | '4:3' | '16:9';

export type AutoPerspectiveMode = 'auto' | 'level' | 'vertical' | 'full';

export type PerspectiveEngineId = 'hybrid' | 'classical' | 'ai';

export interface CropRect {
  x: number; // left edge in [0, 1] of rectified image frame
  y: number; // top edge in [0, 1]
  w: number; // width in (0, 1]
  h: number; // height in (0, 1]
}

export interface GuidedLine {
  id: string;
  orientation: 'vertical' | 'horizontal';
  x1: number; // normalized [0, 1] in oriented source image space (top-down)
  y1: number;
  x2: number;
  y2: number;
}

export interface GeometryState {
  // 3D camera rectification angles (degrees)
  rotate: number; // roll [-45, +45]
  vertical: number; // pitch / vertical keystone [-35, +35]
  horizontal: number; // yaw / horizontal keystone [-35, +35]
  // Artistic & optical calibration parameters
  aspect: number; // aspect ratio compensation [-0.5, +0.5]
  focalNorm: number; // f / max(W, H) [0.45, 3.2], default 1.15 (~40mm eq)
  lensDistortion: number; // radial k1 barrel/pincushion [-0.45, +0.45]
  // Discrete orientation
  rotate90: 0 | 1 | 2 | 3; // clockwise quarter-turns
  flipH: boolean;
  flipV: boolean;
  // Crop frame in rectified space
  constrainCrop: boolean;
  cropAspect: CropAspectId;
  cropAspectInverted: boolean; // swaps portrait/landscape for fixed aspect ratios
  hasCustomCrop: boolean; // true once user manually drags crop box (tracked in undo history)
  crop: CropRect;
  // Guided Upright user lines (in oriented source coords)
  guidedLines: GuidedLine[];
}

export const CROP_ASPECT_OPTIONS: { id: CropAspectId; label: string; ratio: number | null }[] = [
  { id: 'free', label: 'Free', ratio: null },
  { id: 'original', label: 'Orig', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

export const DEFAULT_FOCAL_NORM = 1.15;

export function createDefaultCropRect(): CropRect {
  return { x: 0, y: 0, w: 1, h: 1 };
}

export function createDefaultGeometryState(): GeometryState {
  return {
    rotate: 0,
    vertical: 0,
    horizontal: 0,
    aspect: 0,
    focalNorm: DEFAULT_FOCAL_NORM,
    lensDistortion: 0,
    rotate90: 0,
    flipH: false,
    flipV: false,
    constrainCrop: true,
    cropAspect: 'free',
    cropAspectInverted: false,
    hasCustomCrop: false,
    crop: createDefaultCropRect(),
    guidedLines: [],
  };
}

export function cloneGeometryState(g: GeometryState): GeometryState {
  return {
    ...g,
    crop: { ...g.crop },
    guidedLines: g.guidedLines.map((line) => ({ ...line })),
  };
}

const VALID_CROP_ASPECTS: ReadonlySet<string> = new Set<CropAspectId>([
  'free',
  'original',
  '1:1',
  '4:5',
  '3:2',
  '4:3',
  '16:9',
]);

function clampFinite(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

export function sanitizeCropRect(raw: unknown): CropRect {
  if (!raw || typeof raw !== 'object') return createDefaultCropRect();
  const obj = raw as Record<string, unknown>;
  const x = clampFinite(obj.x, 0, 0, 0.95);
  const y = clampFinite(obj.y, 0, 0, 0.95);
  const w = clampFinite(obj.w, 1 - x, 0.05, 1 - x);
  const h = clampFinite(obj.h, 1 - y, 0.05, 1 - y);
  return { x, y, w, h };
}

export function sanitizeGeometryState(raw: unknown): GeometryState {
  const base = createDefaultGeometryState();
  if (!raw || typeof raw !== 'object') return base;
  const src = raw as Record<string, unknown>;

  const rawRot90 = typeof src.rotate90 === 'number' ? Math.round(src.rotate90) % 4 : 0;
  const rotate90 = (((rawRot90 % 4) + 4) % 4) as 0 | 1 | 2 | 3;

  const cropAspect =
    typeof src.cropAspect === 'string' && VALID_CROP_ASPECTS.has(src.cropAspect)
      ? (src.cropAspect as CropAspectId)
      : 'free';

  const guidedLines: GuidedLine[] = [];
  if (Array.isArray(src.guidedLines)) {
    for (const item of src.guidedLines.slice(0, 4)) {
      if (!item || typeof item !== 'object') continue;
      const l = item as Record<string, unknown>;
      const id = typeof l.id === 'string' && l.id ? l.id : `gl-${guidedLines.length}`;
      const orientation = l.orientation === 'horizontal' ? 'horizontal' : 'vertical';
      guidedLines.push({
        id,
        orientation,
        x1: clampFinite(l.x1, 0.25, 0, 1),
        y1: clampFinite(l.y1, 0.25, 0, 1),
        x2: clampFinite(l.x2, 0.25, 0, 1),
        y2: clampFinite(l.y2, 0.75, 0, 1),
      });
    }
  }

  return {
    rotate: clampFinite(src.rotate, base.rotate, -45, 45),
    vertical: clampFinite(src.vertical, base.vertical, -35, 35),
    horizontal: clampFinite(src.horizontal, base.horizontal, -35, 35),
    aspect: clampFinite(src.aspect, base.aspect, -0.5, 0.5),
    focalNorm: clampFinite(src.focalNorm, base.focalNorm, 0.45, 3.2),
    lensDistortion: clampFinite(src.lensDistortion, base.lensDistortion, -0.45, 0.45),
    rotate90,
    flipH: Boolean(src.flipH),
    flipV: Boolean(src.flipV),
    constrainCrop: src.constrainCrop === undefined ? true : Boolean(src.constrainCrop),
    cropAspect,
    cropAspectInverted: Boolean(src.cropAspectInverted),
    hasCustomCrop: Boolean(src.hasCustomCrop),
    crop: sanitizeCropRect(src.crop),
    guidedLines,
  };
}

export function isPerspectiveModified(g: GeometryState): boolean {
  return (
    Math.abs(g.rotate) > 0.02 ||
    Math.abs(g.vertical) > 0.02 ||
    Math.abs(g.horizontal) > 0.02 ||
    Math.abs(g.aspect) > 0.005 ||
    Math.abs(g.lensDistortion) > 0.004 ||
    g.guidedLines.length > 0
  );
}

export function isCropModified(g: GeometryState): boolean {
  return (
    Math.abs(g.crop.x) > 0.002 ||
    Math.abs(g.crop.y) > 0.002 ||
    Math.abs(g.crop.w - 1) > 0.002 ||
    Math.abs(g.crop.h - 1) > 0.002 ||
    g.rotate90 !== 0 ||
    g.flipH ||
    g.flipV
  );
}

export function isGeometryModified(g: GeometryState): boolean {
  return isPerspectiveModified(g) || isCropModified(g);
}

/** Convert normalized focal length f/max(W,H) to approximate 35mm full-frame equivalent mm. */
export function focalNormTo35mmEq(focalNorm: number): number {
  return Math.round(focalNorm * 36);
}
