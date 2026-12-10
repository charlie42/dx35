export interface RenderTarget {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

/**
 * Dual-scale aspect-preserving FBO ping-pong pyramid for physical halation & clarity:
 * - Near (512px long edge): tight inner emulsion scatter + local luma
 * - Wide (160px long edge): broad outer film-base reflection halo + wide luma
 */
export const BLUR_NEAR_LONG = 512;
export const BLUR_WIDE_LONG = 160;
export const BLUR_RGBA8_MAX_HDR = 6.0;

export class BlurPyramid {
  private gl: WebGL2RenderingContext;
  private useHalfFloatFbo = false;

  public nearA: RenderTarget | null = null;
  public nearB: RenderTarget | null = null;
  public nearW = 0;
  public nearH = 0;

  public wideA: RenderTarget | null = null;
  public wideB: RenderTarget | null = null;
  public wideW = 0;
  public wideH = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
  }

  public detectCapabilities(): void {
    const extFloat = this.gl.getExtension('EXT_color_buffer_float');
    const extHalfFloat = this.gl.getExtension('EXT_color_buffer_half_float');
    this.useHalfFloatFbo = Boolean(extFloat || extHalfFloat);
  }

  public isReady(): boolean {
    return Boolean(this.nearA && this.nearB && this.wideA && this.wideB);
  }

  /** RGB packing scale for extract pass (1.0 on RGBA16F; 1/6 on RGBA8 fallback to preserve HDR halation). */
  public getRgbScale(): number {
    return this.useHalfFloatFbo ? 1.0 : 1.0 / BLUR_RGBA8_MAX_HDR;
  }

  public ensureSize(imgW: number, imgH: number): void {
    const aspect = imgW / Math.max(1, imgH);
    const nearLong = BLUR_NEAR_LONG;
    const wideLong = BLUR_WIDE_LONG;
    const nearW = aspect >= 1 ? nearLong : Math.max(64, Math.round(nearLong * aspect));
    const nearH = aspect >= 1 ? Math.max(64, Math.round(nearLong / aspect)) : nearLong;
    const wideW = aspect >= 1 ? wideLong : Math.max(32, Math.round(wideLong * aspect));
    const wideH = aspect >= 1 ? Math.max(32, Math.round(wideLong / aspect)) : wideLong;

    if (
      this.nearW === nearW &&
      this.nearH === nearH &&
      this.wideW === wideW &&
      this.wideH === wideH &&
      this.isReady()
    ) {
      return;
    }

    this.dispose();

    this.nearA = this.createRenderTarget(nearW, nearH);
    this.nearB = this.createRenderTarget(nearW, nearH);
    this.nearW = nearW;
    this.nearH = nearH;

    this.wideA = this.createRenderTarget(wideW, wideH);
    this.wideB = this.createRenderTarget(wideW, wideH);
    this.wideW = wideW;
    this.wideH = wideH;

    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
  }

  public resetHandles(): void {
    this.nearA = null;
    this.nearB = null;
    this.wideA = null;
    this.wideB = null;
    this.nearW = 0;
    this.nearH = 0;
    this.wideW = 0;
    this.wideH = 0;
  }

  public dispose(): void {
    this.deleteRenderTarget(this.nearA);
    this.deleteRenderTarget(this.nearB);
    this.deleteRenderTarget(this.wideA);
    this.deleteRenderTarget(this.wideB);
    this.resetHandles();
  }

  private createRenderTarget(w: number, h: number): RenderTarget {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    if (this.useHalfFloatFbo) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }

    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    if (
      this.useHalfFloatFbo &&
      gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
    ) {
      this.useHalfFloatFbo = false;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }

    return { tex, fbo };
  }

  private deleteRenderTarget(rt: RenderTarget | null): void {
    if (!rt) return;
    this.gl.deleteFramebuffer(rt.fbo);
    this.gl.deleteTexture(rt.tex);
  }
}
