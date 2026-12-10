import { type EditState, type FilmStockId, HSL_BAND_ORDER, type Lut3D } from '../types/editor';
import { FILM_STOCKS } from './filmStocks';
import {
  buildGeometryTransform,
  type GeometryTransform,
  getOutputDimensions,
} from './geometry/transform';
import { BLUR_NEAR_LONG, BLUR_WIDE_LONG, BlurPyramid } from './gl/blurPyramid';
import { createFilmGrainTexture } from './gl/grainTexture';
import { createProgram } from './gl/program';
import {
  createIdentityLut3D,
  type ImageSource,
  uploadImageTexture,
  uploadLut3DTexture,
} from './gl/textures';
import {
  type BlurUniforms,
  type ExtractUniforms,
  getBlurUniforms,
  getExtractUniforms,
  getMainUniforms,
  type MainUniforms,
  wheelToRgbBias,
} from './gl/uniforms';
import { BLUR_FRAGMENT, EXTRACT_FRAGMENT, MAIN_FRAGMENT, VERTEX_SHADER } from './shaders';

export interface WebGLEngineCallbacks {
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

interface DerivedRenderParams {
  stock: (typeof FILM_STOCKS)[FilmStockId];
  hasFilm: boolean;
  effectiveFilmStrength: number;
  isBW: boolean;
  isSlide: boolean;
  effectiveClump: number;
  halationTint: [number, number, number];
  extractLumaWeights: [number, number, number];
  totalHalation: number;
  totalGrain: number;
  effectiveGrainSize: number;
  dimActive: boolean;
  dimGains: [number, number, number];
  needsBlurPyramids: boolean;
}

export class WebGLPhotoEngine {
  private gl: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private callbacks: WebGLEngineCallbacks;
  private contextLost = false;

  private vao: WebGLVertexArrayObject | null = null;
  private extractProg!: WebGLProgram;
  private blurProg!: WebGLProgram;
  private mainProg!: WebGLProgram;
  private extractLoc!: ExtractUniforms;
  private blurLoc!: BlurUniforms;
  private mainLoc!: MainUniforms;

  private pyramid: BlurPyramid;

  private imageTex: WebGLTexture | null = null;
  private dummyLutTex: WebGLTexture | null = null;
  private grainTex: WebGLTexture | null = null;
  private lutTex: WebGLTexture | null = null;
  private lutSize = 2;
  private lutIsBW = false;
  private lutDomainMin: [number, number, number] = [0, 0, 0];
  private lutDomainMax: [number, number, number] = [1, 1, 1];

  private filmLutTex: WebGLTexture | null = null;
  private filmLutSize = 2;
  private filmLutStockId: FilmStockId | null = null;

  // Saved CPU references for seamless recovery after webglcontextrestored
  private lastSource: ImageSource | null = null;
  private lastCustomLut: Lut3D | null = null;
  private lastFilmLut: { lut: Lut3D; stockId: FilmStockId } | null = null;
  private lastRenderState: EditState | null = null;
  private lastShowOriginal = false;
  private lastSplitX = -1;
  private lastApplyCrop = true;
  private lastShowUnwarpedOriginal = false;

  // Preallocated buffer for 8-band HSL uniform upload
  private readonly hslFlat = new Float32Array(8 * 3);

  private imgWidth = 1;
  private imgHeight = 1;

  private readonly handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.callbacks.onContextLost?.();
  };

  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    this.imageTex = null;
    this.dummyLutTex = null;
    this.grainTex = null;
    this.lutTex = null;
    this.filmLutTex = null;
    this.pyramid.resetHandles();

    this.initGpuResources();
    if (this.lastSource) this.setImage(this.lastSource);
    if (this.lastCustomLut) this.setLut(this.lastCustomLut);
    if (this.lastFilmLut) this.setFilmLut(this.lastFilmLut.lut, this.lastFilmLut.stockId);
    if (this.lastRenderState) {
      this.render(
        this.lastRenderState,
        this.lastShowOriginal,
        undefined,
        undefined,
        this.lastSplitX,
        this.lastApplyCrop,
        this.lastShowUnwarpedOriginal
      );
    }
    this.callbacks.onContextRestored?.();
  };

  constructor(canvas: HTMLCanvasElement, callbacks: WebGLEngineCallbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
      premultipliedAlpha: false,
    });
    if (!gl) {
      throw new Error('WebGL2 is required for real-time film emulation.');
    }
    this.gl = gl;
    this.pyramid = new BlurPyramid(gl);

    this.initGpuResources();
    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  private initGpuResources(): void {
    const gl = this.gl;
    this.pyramid.detectCapabilities();
    this.vao = gl.createVertexArray();
    this.extractProg = createProgram(gl, VERTEX_SHADER, EXTRACT_FRAGMENT);
    this.blurProg = createProgram(gl, VERTEX_SHADER, BLUR_FRAGMENT);
    this.mainProg = createProgram(gl, VERTEX_SHADER, MAIN_FRAGMENT);
    this.extractLoc = getExtractUniforms(gl, this.extractProg);
    this.blurLoc = getBlurUniforms(gl, this.blurProg);
    this.mainLoc = getMainUniforms(gl, this.mainProg);
    this.dummyLutTex = createIdentityLut3D(gl);
    this.grainTex = createFilmGrainTexture(gl);
  }

  public getImageSize(): { width: number; height: number } {
    return { width: this.imgWidth, height: this.imgHeight };
  }

  public getMaxRenderDim(): number {
    if (this.contextLost) return 4096;
    const gl = this.gl;
    const maxTex = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096;
    const maxRb = (gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number) || maxTex;
    const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | null;
    return maxViewport
      ? Math.min(maxTex, maxRb, maxViewport[0], maxViewport[1])
      : Math.min(maxTex, maxRb);
  }

  public setImage(source: ImageSource): void {
    this.lastSource = source;
    if (this.contextLost) return;
    const gl = this.gl;
    if (this.imageTex) gl.deleteTexture(this.imageTex);

    const { tex, width, height } = uploadImageTexture(gl, source);
    this.imageTex = tex;
    this.imgWidth = width;
    this.imgHeight = height;
    this.pyramid.ensureSize(width, height);
  }

  public setLut(lut: Lut3D | null): void {
    this.lastCustomLut = lut;
    if (this.contextLost) return;
    const gl = this.gl;
    if (this.lutTex) {
      gl.deleteTexture(this.lutTex);
      this.lutTex = null;
      this.lutSize = 2;
      this.lutIsBW = false;
      this.lutDomainMin = [0, 0, 0];
      this.lutDomainMax = [1, 1, 1];
    }
    if (!lut) return;
    this.lutTex = uploadLut3DTexture(gl, lut, gl.TEXTURE2, true);
    this.lutSize = lut.size;
    // Detect monochrome custom LUTs so C-41 chroma grain disables cleanly on B&W LUTs
    let maxSpread = 0;
    const data = lut.data;
    for (let i = 0; i < data.length; i += 3) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      if (spread > maxSpread) {
        maxSpread = spread;
        if (maxSpread >= 0.015) break;
      }
    }
    this.lutIsBW = maxSpread < 0.015;
    this.lutDomainMin = lut.domainMin ? [...lut.domainMin] : [0, 0, 0];
    this.lutDomainMax = lut.domainMax ? [...lut.domainMax] : [1, 1, 1];
  }

  public setFilmLut(lut: Lut3D | null, stockId: FilmStockId | null = null): void {
    this.lastFilmLut = lut && stockId ? { lut, stockId } : null;
    if (this.contextLost) return;
    const gl = this.gl;
    if (this.filmLutTex) {
      gl.deleteTexture(this.filmLutTex);
      this.filmLutTex = null;
      this.filmLutSize = 2;
      this.filmLutStockId = null;
    }
    if (!lut || !stockId) return;
    this.filmLutTex = uploadLut3DTexture(gl, lut, gl.TEXTURE3, false);
    this.filmLutSize = lut.size;
    this.filmLutStockId = stockId;
  }

  private deriveRenderParams(
    state: EditState,
    showOriginal: boolean,
    filmLutOverride?: { tex: WebGLTexture; size: number; stockId: FilmStockId } | null
  ): DerivedRenderParams {
    const stock = FILM_STOCKS[state.filmStock];
    const activeFilmTex = filmLutOverride ? filmLutOverride.tex : this.filmLutTex;
    const activeFilmStockId = filmLutOverride ? filmLutOverride.stockId : this.filmLutStockId;
    const hasFilm =
      state.filmStock !== 'none' && activeFilmTex !== null && activeFilmStockId === state.filmStock;
    const effectiveFilmStrength = hasFilm ? state.filmStrength : 0;
    const filmActive = hasFilm && effectiveFilmStrength > 1e-4;

    const isBW = filmActive && stock.isBW;
    const isSlide = filmActive && stock.isSlide;
    const effectiveClump = Math.min(1.0, Math.max(0.0, state.grainClump));

    const neutralHalationTint: [number, number, number] = [1.0, 0.28, 0.05];
    const halationTint: [number, number, number] = [
      neutralHalationTint[0] +
        (stock.halationTint[0] - neutralHalationTint[0]) * effectiveFilmStrength,
      neutralHalationTint[1] +
        (stock.halationTint[1] - neutralHalationTint[1]) * effectiveFilmStrength,
      neutralHalationTint[2] +
        (stock.halationTint[2] - neutralHalationTint[2]) * effectiveFilmStrength,
    ];

    const extractLumaWeights: [number, number, number] = [
      isBW ? 0.2126 + (stock.bwWeights[0] - 0.2126) * effectiveFilmStrength : 0.2126,
      isBW ? 0.7152 + (stock.bwWeights[1] - 0.7152) * effectiveFilmStrength : 0.7152,
      isBW ? 0.0722 + (stock.bwWeights[2] - 0.0722) * effectiveFilmStrength : 0.0722,
    ];

    const totalHalation = Math.min(1.0, Math.max(0.0, state.halation));
    const totalGrain = Math.min(1.0, Math.max(0.0, state.grain));
    const effectiveGrainSize = Math.min(4.5, Math.max(0.5, state.grainSize));

    const dimBalance = Math.min(1.0, Math.max(0.0, state.restoreDim.balance));
    const dimActive =
      Math.abs(state.restoreDim.b - 1.0) > 0.002 ||
      Math.abs(state.restoreDim.k - 1.0) > 0.005 ||
      dimBalance > 0.005;
    const dimGains: [number, number, number] = [
      1 + (state.restoreDim.rawGains[0] - 1) * dimBalance,
      1 + (state.restoreDim.rawGains[1] - 1) * dimBalance,
      1 + (state.restoreDim.rawGains[2] - 1) * dimBalance,
    ];

    const needsBlurPyramids =
      !showOriginal &&
      (totalHalation > 1e-4 ||
        Math.abs(state.clarity) > 1e-4 ||
        (hasFilm && effectiveFilmStrength > 0.25));

    return {
      stock,
      hasFilm,
      effectiveFilmStrength,
      isBW,
      isSlide,
      effectiveClump,
      halationTint,
      extractLumaWeights,
      totalHalation,
      totalGrain,
      effectiveGrainSize,
      dimActive,
      dimGains,
      needsBlurPyramids,
    };
  }

  private runBlurPyramidPasses(
    state: EditState,
    params: DerivedRenderParams,
    geo: GeometryTransform
  ): void {
    const gl = this.gl;
    // Always anchor blur pyramids to the full rectified oriented frame so Halation, Clarity,
    // and Mackie adjacency stay scale-invariant across Crop mode and off-crop highlights scatter inward.
    this.pyramid.ensureSize(geo.orientedWidth, geo.orientedHeight);
    const { nearA, nearB, wideA, wideB, nearW, nearH, wideW, wideH } = this.pyramid;
    if (!nearA || !nearB || !wideA || !wideB || !this.imageTex) return;

    // Pass 1: Extract graded linear highlights & tone-matched luminance into Near buffer
    const el = this.extractLoc;
    gl.bindFramebuffer(gl.FRAMEBUFFER, nearA.fbo);
    gl.viewport(0, 0, nearW, nearH);
    gl.useProgram(this.extractProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.uniform1i(el.uImage, 0);
    gl.uniform2f(el.uImageSize, geo.orientedWidth, geo.orientedHeight);
    gl.uniform4f(el.uCropRect, 0, 0, 1, 1);
    gl.uniformMatrix3fv(el.uGeoInvMat, false, geo.invColMajor);
    gl.uniform2f(el.uGeoNormSize, geo.normW, geo.normH);
    gl.uniform1f(el.uGeoDistortion, geo.lensDistortion);
    gl.uniform1i(el.uGeoRotate90, geo.rotate90);
    gl.uniform2f(el.uGeoFlip, geo.flipH ? 1 : 0, geo.flipV ? 1 : 0);
    gl.uniform1f(el.uHalationThreshold, state.halationThreshold);
    gl.uniform1f(el.uExposure, state.exposure);
    gl.uniform1f(el.uHighlights, state.highlights);
    gl.uniform1f(el.uShadows, state.shadows);
    gl.uniform1f(el.uTemp, state.temperature);
    gl.uniform1f(el.uTint, state.tint);

    gl.uniform1i(el.uDimEnabled, params.dimActive ? 1 : 0);
    gl.uniform3f(el.uDimGains, params.dimGains[0], params.dimGains[1], params.dimGains[2]);
    gl.uniform1f(el.uDimK, state.restoreDim.k);
    gl.uniform1f(el.uDimB, state.restoreDim.b);

    gl.uniform1i(el.uShapeEnabled, state.lightShape.enabled ? 1 : 0);
    gl.uniform1i(el.uShapeType, state.lightShape.type === 'radial' ? 1 : 0);
    gl.uniform2f(el.uShapeCenter, state.lightShape.x, state.lightShape.y);
    gl.uniform1f(el.uShapeAngle, state.lightShape.angle);
    gl.uniform1f(el.uShapeRadius, state.lightShape.radius);
    gl.uniform1f(el.uShapeExposure, state.lightShape.exposure);
    gl.uniform1i(el.uShapeInvert, state.lightShape.invert ? 1 : 0);
    gl.uniform3f(
      el.uExtractLumaWeights,
      params.extractLumaWeights[0],
      params.extractLumaWeights[1],
      params.extractLumaWeights[2]
    );
    gl.uniform1f(el.uBlurRgbScale, this.pyramid.getRgbScale());
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 2A: Tight inner emulsion scatter blur (Near pyramid, isotropic UV step, zero ringing)
    gl.useProgram(this.blurProg);
    const bl = this.blurLoc;
    gl.uniform1i(bl.uTex, 0);

    const nearStepX = 1.0 / Math.max(BLUR_NEAR_LONG * geo.normW, 1);
    const nearStepY = 1.0 / Math.max(BLUR_NEAR_LONG * geo.normH, 1);
    for (let pass = 0; pass < 3; pass++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, nearB.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, nearA.tex);
      gl.uniform2f(bl.uDir, nearStepX, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, nearA.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, nearB.tex);
      gl.uniform2f(bl.uDir, 0.0, nearStepY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Pass 2B: Downsample Near -> Wide & run broad outer film-base halo blur (monotone 5-tap)
    const wideStepX = 1.0 / Math.max(BLUR_WIDE_LONG * geo.normW, 1);
    const wideStepY = 1.0 / Math.max(BLUR_WIDE_LONG * geo.normH, 1);
    gl.viewport(0, 0, wideW, wideH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, wideB.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, nearA.tex);
    gl.uniform2f(bl.uDir, wideStepX, 0.0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, wideA.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, wideB.tex);
    gl.uniform2f(bl.uDir, 0.0, wideStepY);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    for (let pass = 0; pass < 3; pass++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, wideB.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, wideA.tex);
      gl.uniform2f(bl.uDir, wideStepX, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, wideA.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, wideB.tex);
      gl.uniform2f(bl.uDir, 0.0, wideStepY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  private drawToTarget(
    state: EditState,
    fbo: WebGLFramebuffer | null,
    drawW: number,
    drawH: number,
    showOriginal: boolean,
    splitX: number,
    applyCrop = true,
    showUnwarpedOriginal = false,
    filmLutOverride?: { tex: WebGLTexture; size: number; stockId: FilmStockId } | null
  ): void {
    const gl = this.gl;
    const params = this.deriveRenderParams(state, showOriginal, filmLutOverride);
    const geo = buildGeometryTransform(state.geometry, this.imgWidth, this.imgHeight);
    const cropRect: [number, number, number, number] = applyCrop
      ? [state.geometry.crop.x, state.geometry.crop.y, state.geometry.crop.w, state.geometry.crop.h]
      : [0, 0, 1, 1];
    const effDims = getOutputDimensions(this.imgWidth, this.imgHeight, state.geometry, applyCrop);
    gl.bindVertexArray(this.vao);

    if (params.needsBlurPyramids) {
      this.runBlurPyramidPasses(state, params, geo);
    }

    // Pass 3: Main Physical Film Emulation & Grading Shader
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, drawW, drawH);
    gl.useProgram(this.mainProg);
    const ml = this.mainLoc;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.uniform1i(ml.uImage, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.pyramid.nearA!.tex);
    gl.uniform1i(ml.uBlurNear, 1);

    const hasLut = Boolean(this.lutTex && state.lutName);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, hasLut ? this.lutTex : this.dummyLutTex);
    gl.uniform1i(ml.uLut, 2);
    gl.uniform1i(ml.uHasLut, hasLut ? 1 : 0);
    gl.uniform1i(ml.uLutIsBW, hasLut && this.lutIsBW ? 1 : 0);
    gl.uniform1f(ml.uLutStrength, hasLut ? state.lutStrength : 0);
    gl.uniform1f(ml.uLutSize, hasLut ? this.lutSize : 2);
    gl.uniform3f(
      ml.uLutDomainMin,
      this.lutDomainMin[0],
      this.lutDomainMin[1],
      this.lutDomainMin[2]
    );
    gl.uniform3f(
      ml.uLutDomainMax,
      this.lutDomainMax[0],
      this.lutDomainMax[1],
      this.lutDomainMax[2]
    );

    const boundFilmTex = filmLutOverride ? filmLutOverride.tex : this.filmLutTex;
    const boundFilmSize = filmLutOverride ? filmLutOverride.size : this.filmLutSize;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_3D, params.hasFilm ? boundFilmTex : this.dummyLutTex);
    gl.uniform1i(ml.uFilmLut, 3);
    gl.uniform1i(ml.uHasFilmLut, params.hasFilm ? 1 : 0);
    gl.uniform1f(ml.uFilmLutSize, params.hasFilm ? boundFilmSize : 2);

    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.pyramid.wideA!.tex);
    gl.uniform1i(ml.uBlurWide, 4);

    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.grainTex);
    gl.uniform1i(ml.uGrainTex, 5);
    gl.uniform1f(ml.uBlurRgbInvScale, 1.0 / this.pyramid.getRgbScale());

    gl.uniform2f(ml.uResolution, drawW, drawH);
    gl.uniform2f(ml.uImageSize, effDims.width, effDims.height);
    gl.uniform2f(ml.uRawImageSize, this.imgWidth, this.imgHeight);
    gl.uniform1i(ml.uShowOriginal, showOriginal ? 1 : 0);
    gl.uniform1i(ml.uShowUnwarpedOriginal, showUnwarpedOriginal ? 1 : 0);
    gl.uniform1f(ml.uSplitX, splitX);
    gl.uniform1f(ml.uLookStrength, state.lookStrength);

    gl.uniform4f(ml.uCropRect, cropRect[0], cropRect[1], cropRect[2], cropRect[3]);
    gl.uniformMatrix3fv(ml.uGeoInvMat, false, geo.invColMajor);
    gl.uniform2f(ml.uGeoNormSize, geo.normW, geo.normH);
    gl.uniform1f(ml.uGeoDistortion, geo.lensDistortion);
    gl.uniform1i(ml.uGeoRotate90, geo.rotate90);
    gl.uniform2f(ml.uGeoFlip, geo.flipH ? 1 : 0, geo.flipV ? 1 : 0);

    gl.uniform1i(ml.uDimEnabled, params.dimActive ? 1 : 0);
    gl.uniform3f(ml.uDimGains, params.dimGains[0], params.dimGains[1], params.dimGains[2]);
    gl.uniform1f(ml.uDimK, state.restoreDim.k);
    gl.uniform1f(ml.uDimB, state.restoreDim.b);

    gl.uniform1f(ml.uExposure, state.exposure);
    gl.uniform1f(ml.uContrast, state.contrast);
    gl.uniform1f(ml.uHighlights, state.highlights);
    gl.uniform1f(ml.uShadows, state.shadows);
    gl.uniform1f(ml.uWhiteCeiling, state.whiteCeiling);
    gl.uniform1f(ml.uBlackFloor, state.blackFloor);
    gl.uniform1f(ml.uClarity, state.clarity);

    gl.uniform1f(ml.uTemp, state.temperature);
    gl.uniform1f(ml.uTint, state.tint);
    gl.uniform1f(ml.uDensity, state.density);
    gl.uniform1f(ml.uSaturation, state.saturation);
    gl.uniform1f(ml.uVibrance, state.vibrance);
    gl.uniform1f(ml.uSkinTone, state.skinTone);

    const shBias = wheelToRgbBias(state.shadowTone.hue, state.shadowTone.amount);
    const midBias = wheelToRgbBias(state.midtoneTone.hue, state.midtoneTone.amount);
    const hiBias = wheelToRgbBias(state.highlightTone.hue, state.highlightTone.amount);
    gl.uniform3f(ml.uShadowTint, shBias[0], shBias[1], shBias[2]);
    gl.uniform3f(ml.uMidtoneTint, midBias[0], midBias[1], midBias[2]);
    gl.uniform3f(ml.uHighlightTint, hiBias[0], hiBias[1], hiBias[2]);

    for (let idx = 0; idx < HSL_BAND_ORDER.length; idx++) {
      const band = state.hsl[HSL_BAND_ORDER[idx]];
      this.hslFlat[idx * 3] = band.hue;
      this.hslFlat[idx * 3 + 1] = band.sat;
      this.hslFlat[idx * 3 + 2] = band.density;
    }
    if (ml.uHsl) gl.uniform3fv(ml.uHsl, this.hslFlat);

    gl.uniform1f(ml.uFilmStrength, params.effectiveFilmStrength);
    gl.uniform1f(ml.uFilmCharacter, state.filmCharacter);
    gl.uniform1f(ml.uFilmWarmth, state.filmWarmth);
    gl.uniform1i(ml.uFilmIsBW, params.isBW ? 1 : 0);
    gl.uniform1i(ml.uFilmIsSlide, params.isSlide ? 1 : 0);
    gl.uniform3f(
      ml.uFilmBwWeights,
      params.stock.bwWeights[0],
      params.stock.bwWeights[1],
      params.stock.bwWeights[2]
    );
    gl.uniform3f(
      ml.uExtractLumaWeights,
      params.extractLumaWeights[0],
      params.extractLumaWeights[1],
      params.extractLumaWeights[2]
    );
    gl.uniform1f(ml.uFilmGrainClump, params.effectiveClump);
    gl.uniform1f(ml.uFilmMtf, Math.min(1.0, Math.max(0.0, state.emulsionSoftness)));
    gl.uniform1f(ml.uFilmDirStrength, Math.min(1.0, Math.max(0.0, state.colorPurity)));
    gl.uniform3f(
      ml.uFilmHalationTint,
      params.halationTint[0],
      params.halationTint[1],
      params.halationTint[2]
    );

    gl.uniform1f(ml.uHalation, params.totalHalation);
    gl.uniform1f(ml.uGrain, params.totalGrain);
    gl.uniform1f(ml.uGrainSize, params.effectiveGrainSize);
    gl.uniform1f(ml.uVignette, state.vignette);

    gl.uniform1i(ml.uShapeEnabled, state.lightShape.enabled ? 1 : 0);
    gl.uniform1i(ml.uShapeType, state.lightShape.type === 'radial' ? 1 : 0);
    gl.uniform2f(ml.uShapeCenter, state.lightShape.x, state.lightShape.y);
    gl.uniform1f(ml.uShapeAngle, state.lightShape.angle);
    gl.uniform1f(ml.uShapeRadius, state.lightShape.radius);
    gl.uniform1f(ml.uShapeExposure, state.lightShape.exposure);
    gl.uniform1i(ml.uShapeInvert, state.lightShape.invert ? 1 : 0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  public render(
    state: EditState,
    showOriginal = false,
    targetWidth?: number,
    targetHeight?: number,
    splitX = -1,
    applyCrop = true,
    showUnwarpedOriginal = false
  ): void {
    this.lastRenderState = state;
    this.lastShowOriginal = showOriginal;
    this.lastSplitX = splitX;
    this.lastApplyCrop = applyCrop;
    this.lastShowUnwarpedOriginal = showUnwarpedOriginal;
    if (this.contextLost || !this.imageTex || !this.pyramid.isReady()) {
      return;
    }

    const gl = this.gl;
    const outW = targetWidth ?? this.canvas.width;
    const outH = targetHeight ?? this.canvas.height;
    if (this.canvas.width !== outW || this.canvas.height !== outH) {
      this.canvas.width = outW;
      this.canvas.height = outH;
    }

    // Use the actual allocated WebGL drawing buffer dimensions so browser-side buffer clamps
    // never render a cropped bottom-left slice.
    const drawW = gl.drawingBufferWidth;
    const drawH = gl.drawingBufferHeight;
    if (drawW <= 0 || drawH <= 0) return;

    this.drawToTarget(
      state,
      null,
      drawW,
      drawH,
      showOriginal,
      splitX,
      applyCrop,
      showUnwarpedOriginal
    );
  }

  /**
   * Renders a small graded preview thumbnail into an offscreen FBO without resizing or
   * disturbing the live preview canvas.
   */
  public renderThumbnailDataUrl(
    state: EditState,
    filmLut: Lut3D | null = null,
    maxDim = 160
  ): string | null {
    if (this.contextLost || !this.imageTex || !this.pyramid.isReady()) return null;

    const gl = this.gl;
    const thumbDims = getOutputDimensions(this.imgWidth, this.imgHeight, state.geometry, true);
    const scale = Math.min(1, maxDim / Math.max(thumbDims.width, thumbDims.height));
    const w = Math.max(2, Math.round(thumbDims.width * scale));
    const h = Math.max(2, Math.round(thumbDims.height * scale));

    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) return null;

    let tempFilmTex: WebGLTexture | null = null;
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        return null;
      }

      let filmOverride: { tex: WebGLTexture; size: number; stockId: FilmStockId } | null = null;
      if (filmLut && state.filmStock !== 'none') {
        tempFilmTex = uploadLut3DTexture(gl, filmLut, gl.TEXTURE3, false);
        filmOverride = { tex: tempFilmTex, size: filmLut.size, stockId: state.filmStock };
      }

      this.drawToTarget(state, fbo, w, h, false, -1, true, false, filmOverride);

      const pixels = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      const outCanvas = document.createElement('canvas');
      outCanvas.width = w;
      outCanvas.height = h;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) return null;

      // WebGL readPixels is bottom-up; flip rows cleanly into 2D ImageData
      const imgData = ctx.createImageData(w, h);
      const rowBytes = w * 4;
      for (let y = 0; y < h; y++) {
        const srcRow = (h - 1 - y) * rowBytes;
        const dstRow = y * rowBytes;
        imgData.data.set(pixels.subarray(srcRow, srcRow + rowBytes), dstRow);
      }
      ctx.putImageData(imgData, 0, 0);
      return outCanvas.toDataURL('image/jpeg', 0.82);
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (tempFilmTex) gl.deleteTexture(tempFilmTex);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
    }
  }

  public exportBlob(
    state: EditState,
    mimeType: 'image/png' | 'image/jpeg' = 'image/jpeg',
    quality = 0.95,
    filmLut: Lut3D | null = null
  ): Promise<Blob> {
    if (this.contextLost) {
      return Promise.reject(new Error('WebGL context is currently lost.'));
    }
    if (!this.imageTex || !this.pyramid.isReady()) {
      return Promise.reject(new Error('No photo is loaded for export.'));
    }
    const gl = this.gl;
    const maxDim = this.getMaxRenderDim();
    const outDims = getOutputDimensions(this.imgWidth, this.imgHeight, state.geometry, true);
    const scale = Math.min(1, maxDim / Math.max(outDims.width, outDims.height));
    const exportW = Math.max(1, Math.round(outDims.width * scale));
    const exportH = Math.max(1, Math.round(outDims.height * scale));

    const prevW = this.canvas.width;
    const prevH = this.canvas.height;
    const prevState = this.lastRenderState ?? state;
    const prevShowOriginal = this.lastShowOriginal;
    const prevSplitX = this.lastSplitX;
    const prevApplyCrop = this.lastApplyCrop;
    const prevShowUnwarped = this.lastShowUnwarpedOriginal;

    let tempFilmTex: WebGLTexture | null = null;
    const offscreen = document.createElement('canvas');
    try {
      let filmOverride: { tex: WebGLTexture; size: number; stockId: FilmStockId } | null = null;
      if (filmLut && state.filmStock !== 'none') {
        tempFilmTex = uploadLut3DTexture(gl, filmLut, gl.TEXTURE3, false);
        filmOverride = { tex: tempFilmTex, size: filmLut.size, stockId: state.filmStock };
      }

      // Render full-res frame, synchronously snapshot to an offscreen 2D canvas sized to the
      // actual allocated WebGL drawing buffer, and restore live preview cleanly in finally.
      if (this.canvas.width !== exportW || this.canvas.height !== exportH) {
        this.canvas.width = exportW;
        this.canvas.height = exportH;
      }
      const actualW = gl.drawingBufferWidth;
      const actualH = gl.drawingBufferHeight;
      if (actualW <= 0 || actualH <= 0) {
        return Promise.reject(new Error('WebGL drawing buffer allocation failed.'));
      }

      this.drawToTarget(state, null, actualW, actualH, false, -1, true, false, filmOverride);

      offscreen.width = actualW;
      offscreen.height = actualH;
      const ctx = offscreen.getContext('2d');
      if (!ctx) {
        return Promise.reject(new Error('Failed to create export canvas.'));
      }
      ctx.drawImage(this.canvas, 0, 0, actualW, actualH);
    } finally {
      if (tempFilmTex) gl.deleteTexture(tempFilmTex);
      this.render(
        prevState,
        prevShowOriginal,
        prevW,
        prevH,
        prevSplitX,
        prevApplyCrop,
        prevShowUnwarped
      );
    }

    return new Promise((resolve, reject) => {
      offscreen.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Failed to encode exported image.'));
        },
        mimeType,
        quality
      );
    });
  }

  public dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored, false);
    if (this.contextLost) return;
    const gl = this.gl;
    if (this.imageTex) gl.deleteTexture(this.imageTex);
    if (this.dummyLutTex) gl.deleteTexture(this.dummyLutTex);
    if (this.grainTex) gl.deleteTexture(this.grainTex);
    if (this.lutTex) gl.deleteTexture(this.lutTex);
    if (this.filmLutTex) gl.deleteTexture(this.filmLutTex);
    this.pyramid.dispose();
    if (this.vao) gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.extractProg);
    gl.deleteProgram(this.blurProg);
    gl.deleteProgram(this.mainProg);
  }
}
