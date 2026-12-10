import { cacheUniforms } from './program';

export const EXTRACT_UNIFORM_NAMES = [
  'uImage',
  'uImageSize',
  'uHalationThreshold',
  'uExposure',
  'uHighlights',
  'uShadows',
  'uTemp',
  'uTint',
  'uDimEnabled',
  'uDimGains',
  'uDimK',
  'uDimB',
  'uShapeEnabled',
  'uShapeType',
  'uShapeCenter',
  'uShapeAngle',
  'uShapeRadius',
  'uShapeExposure',
  'uShapeInvert',
  'uExtractLumaWeights',
  'uBlurRgbScale',
  'uCropRect',
  'uGeoInvMat',
  'uGeoNormSize',
  'uGeoDistortion',
  'uGeoRotate90',
  'uGeoFlip',
] as const;

export const BLUR_UNIFORM_NAMES = ['uTex', 'uDir'] as const;

export const MAIN_UNIFORM_NAMES = [
  'uImage',
  'uBlurNear',
  'uLut',
  'uFilmLut',
  'uBlurWide',
  'uGrainTex',
  'uBlurRgbInvScale',
  'uHasLut',
  'uLutIsBW',
  'uLutStrength',
  'uLutSize',
  'uLutDomainMin',
  'uLutDomainMax',
  'uHasFilmLut',
  'uFilmLutSize',
  'uResolution',
  'uImageSize',
  'uRawImageSize',
  'uShowOriginal',
  'uShowUnwarpedOriginal',
  'uSplitX',
  'uLookStrength',
  'uCropRect',
  'uGeoInvMat',
  'uGeoNormSize',
  'uGeoDistortion',
  'uGeoRotate90',
  'uGeoFlip',
  'uDimEnabled',
  'uDimGains',
  'uDimK',
  'uDimB',
  'uExposure',
  'uContrast',
  'uHighlights',
  'uShadows',
  'uWhiteCeiling',
  'uBlackFloor',
  'uClarity',
  'uTemp',
  'uTint',
  'uDensity',
  'uSaturation',
  'uVibrance',
  'uSkinTone',
  'uShadowTint',
  'uMidtoneTint',
  'uHighlightTint',
  'uFilmStrength',
  'uFilmCharacter',
  'uFilmWarmth',
  'uFilmIsBW',
  'uFilmIsSlide',
  'uFilmBwWeights',
  'uExtractLumaWeights',
  'uFilmGrainClump',
  'uFilmMtf',
  'uFilmDirStrength',
  'uFilmHalationTint',
  'uHalation',
  'uGrain',
  'uGrainSize',
  'uVignette',
  'uShapeEnabled',
  'uShapeType',
  'uShapeCenter',
  'uShapeAngle',
  'uShapeRadius',
  'uShapeExposure',
  'uShapeInvert',
] as const;

export type ExtractUniforms = Record<
  (typeof EXTRACT_UNIFORM_NAMES)[number],
  WebGLUniformLocation | null
>;
export type BlurUniforms = Record<(typeof BLUR_UNIFORM_NAMES)[number], WebGLUniformLocation | null>;
export type MainUniforms = Record<
  (typeof MAIN_UNIFORM_NAMES)[number],
  WebGLUniformLocation | null
> & {
  uHsl: WebGLUniformLocation | null;
};

export function getExtractUniforms(
  gl: WebGL2RenderingContext,
  program: WebGLProgram
): ExtractUniforms {
  return cacheUniforms(gl, program, EXTRACT_UNIFORM_NAMES);
}

export function getBlurUniforms(gl: WebGL2RenderingContext, program: WebGLProgram): BlurUniforms {
  return cacheUniforms(gl, program, BLUR_UNIFORM_NAMES);
}

export function getMainUniforms(gl: WebGL2RenderingContext, program: WebGLProgram): MainUniforms {
  return {
    ...cacheUniforms(gl, program, MAIN_UNIFORM_NAMES),
    uHsl: gl.getUniformLocation(program, 'uHsl[0]') ?? gl.getUniformLocation(program, 'uHsl'),
  };
}

export function wheelToRgbBias(hueDeg: number, amount: number): [number, number, number] {
  if (amount <= 1e-4) return [0, 0, 0];
  const rad = (hueDeg * Math.PI) / 180;
  const r = Math.cos(rad);
  const g = Math.cos(rad - (2 * Math.PI) / 3);
  const b = Math.cos(rad + (2 * Math.PI) / 3);
  return [r * amount, g * amount, b * amount];
}
