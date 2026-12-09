import { type EditState, type FilmStockId, HSL_BAND_ORDER, type Lut3D } from '../types/editor';
import { FILM_STOCKS } from './filmStocks';
import { BlurPyramid } from './gl/blurPyramid';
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
  private lutTex: WebGLTexture | null = null;
  private lutSize = 2;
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
    this.lutTex = null;
    this.filmLutTex = null;
    this.pyramid.resetHandles();

    this.initGpuResources();
    if (this.lastSource) this.setImage(this.lastSource);
    if (this.lastCustomLut) this.setLut(this.lastCustomLut);
    if (this.lastFilmLut) this.setFilmLut(this.lastFilmLut.lut, this.lastFilmLut.stockId);
    if (this.lastRenderState) {
      this.render(this.lastRenderState, this.lastShowOriginal);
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
      this.lutDomainMin = [0, 0, 0];
      this.lutDomainMax = [1, 1, 1];
    }
    if (!lut) return;
    this.lutTex = uploadLut3DTexture(gl, lut, gl.TEXTURE2, true);
    this.lutSize = lut.size;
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

  private deriveRenderParams(state: EditState, showOriginal: boolean): DerivedRenderParams {
    const stock = FILM_STOCKS[state.filmStock];
    const hasFilm =
      state.filmStock !== 'none' &&
      this.filmLutTex !== null &&
      this.filmLutStockId === state.filmStock;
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

  private runBlurPyramidPasses(state: EditState, params: DerivedRenderParams): void {
    const gl = this.gl;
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
    gl.uniform2f(el.uImageSize, this.imgWidth, this.imgHeight);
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
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 2A: Tight inner emulsion scatter blur (Near pyramid)
    gl.useProgram(this.blurProg);
    const bl = this.blurLoc;
    gl.uniform1i(bl.uTex, 0);

    for (let pass = 0; pass < 2; pass++) {
      const stride = 0.85 + pass * 0.65;
      gl.bindFramebuffer(gl.FRAMEBUFFER, nearB.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, nearA.tex);
      gl.uniform2f(bl.uDir, stride / nearW, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, nearA.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, nearB.tex);
      gl.uniform2f(bl.uDir, 0.0, stride / nearH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Pass 2B: Downsample Near -> Wide & run broad outer film-base halo blur
    gl.viewport(0, 0, wideW, wideH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, wideB.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, nearA.tex);
    gl.uniform2f(bl.uDir, 1.15 / wideW, 0.0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, wideA.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, wideB.tex);
    gl.uniform2f(bl.uDir, 0.0, 1.15 / wideH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    for (let pass = 0; pass < 2; pass++) {
      const stride = 1.45 + pass * 1.15;
      gl.bindFramebuffer(gl.FRAMEBUFFER, wideB.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, wideA.tex);
      gl.uniform2f(bl.uDir, stride / wideW, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, wideA.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, wideB.tex);
      gl.uniform2f(bl.uDir, 0.0, stride / wideH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  public render(
    state: EditState,
    showOriginal = false,
    targetWidth?: number,
    targetHeight?: number
  ): void {
    this.lastRenderState = state;
    this.lastShowOriginal = showOriginal;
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

    const params = this.deriveRenderParams(state, showOriginal);
    gl.bindVertexArray(this.vao);

    if (params.needsBlurPyramids) {
      this.runBlurPyramidPasses(state, params);
    }

    // Pass 3: Main Physical Film Emulation & Grading Shader
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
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

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_3D, params.hasFilm ? this.filmLutTex : this.dummyLutTex);
    gl.uniform1i(ml.uFilmLut, 3);
    gl.uniform1i(ml.uHasFilmLut, params.hasFilm ? 1 : 0);
    gl.uniform1f(ml.uFilmLutSize, params.hasFilm ? this.filmLutSize : 2);

    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.pyramid.wideA!.tex);
    gl.uniform1i(ml.uBlurWide, 4);

    gl.uniform2f(ml.uResolution, drawW, drawH);
    gl.uniform2f(ml.uImageSize, this.imgWidth, this.imgHeight);
    gl.uniform1i(ml.uShowOriginal, showOriginal ? 1 : 0);
    gl.uniform1f(ml.uLookStrength, state.lookStrength);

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

  public exportBlob(
    state: EditState,
    mimeType: 'image/png' | 'image/jpeg' = 'image/jpeg',
    quality = 0.95
  ): Promise<Blob> {
    if (this.contextLost) {
      return Promise.reject(new Error('WebGL context is currently lost.'));
    }
    const gl = this.gl;
    const maxTex = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096;
    const maxRb = (gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number) || maxTex;
    const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | null;
    const maxDim = maxViewport
      ? Math.min(maxTex, maxRb, maxViewport[0], maxViewport[1])
      : Math.min(maxTex, maxRb);
    const scale = Math.min(1, maxDim / Math.max(this.imgWidth, this.imgHeight));
    const exportW = Math.max(1, Math.round(this.imgWidth * scale));
    const exportH = Math.max(1, Math.round(this.imgHeight * scale));

    const prevW = this.canvas.width;
    const prevH = this.canvas.height;
    const prevState = this.lastRenderState ?? state;
    const prevShowOriginal = this.lastShowOriginal;

    // Render full-res frame, synchronously snapshot to an offscreen 2D canvas sized to the
    // actual allocated WebGL drawing buffer, and immediately restore the live preview canvas.
    this.render(state, false, exportW, exportH);
    const actualW = gl.drawingBufferWidth;
    const actualH = gl.drawingBufferHeight;
    if (actualW <= 0 || actualH <= 0) {
      this.render(prevState, prevShowOriginal, prevW, prevH);
      return Promise.reject(new Error('WebGL drawing buffer allocation failed.'));
    }

    const offscreen = document.createElement('canvas');
    offscreen.width = actualW;
    offscreen.height = actualH;
    const ctx = offscreen.getContext('2d');
    if (!ctx) {
      this.render(prevState, prevShowOriginal, prevW, prevH);
      return Promise.reject(new Error('Failed to create export canvas.'));
    }
    ctx.drawImage(this.canvas, 0, 0, actualW, actualH);
    this.render(prevState, prevShowOriginal, prevW, prevH);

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
    if (this.lutTex) gl.deleteTexture(this.lutTex);
    if (this.filmLutTex) gl.deleteTexture(this.filmLutTex);
    this.pyramid.dispose();
    if (this.vao) gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.extractProg);
    gl.deleteProgram(this.blurProg);
    gl.deleteProgram(this.mainProg);
  }
}
