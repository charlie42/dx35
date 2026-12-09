import type { Lut3D } from '../../types/editor';

export type ImageSource = (HTMLImageElement | HTMLCanvasElement) & {
  width: number;
  height: number;
};

export function createIdentityLut3D(gl: WebGL2RenderingContext): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_3D, tex);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const data = new Uint8Array([
    0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 255, 255, 0, 255, 0, 0, 255, 255, 255, 0, 255,
    255, 0, 255, 255, 255, 255, 255, 255, 255,
  ]);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 2, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return tex;
}

export function uploadLut3DTexture(
  gl: WebGL2RenderingContext,
  lut: Lut3D,
  unit: number,
  preferHalfFloat: boolean
): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.activeTexture(unit);
  gl.bindTexture(gl.TEXTURE_3D, tex);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const count = lut.size * lut.size * lut.size;

  if (preferHalfFloat) {
    // Clear any pre-existing GL error before testing RGBA16F upload
    gl.getError();
    const rgbaFloat = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      rgbaFloat[i * 4] = lut.data[i * 3];
      rgbaFloat[i * 4 + 1] = lut.data[i * 3 + 1];
      rgbaFloat[i * 4 + 2] = lut.data[i * 3 + 2];
      rgbaFloat[i * 4 + 3] = 1.0;
    }
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA16F,
      lut.size,
      lut.size,
      lut.size,
      0,
      gl.RGBA,
      gl.FLOAT,
      rgbaFloat
    );
    if (gl.getError() === gl.NO_ERROR) {
      return tex;
    }
  }

  const rgba = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    rgba[i * 4] = Math.round(Math.min(1, Math.max(0, lut.data[i * 3])) * 255);
    rgba[i * 4 + 1] = Math.round(Math.min(1, Math.max(0, lut.data[i * 3 + 1])) * 255);
    rgba[i * 4 + 2] = Math.round(Math.min(1, Math.max(0, lut.data[i * 3 + 2])) * 255);
    rgba[i * 4 + 3] = 255;
  }

  gl.texImage3D(
    gl.TEXTURE_3D,
    0,
    gl.RGBA8,
    lut.size,
    lut.size,
    lut.size,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    rgba
  );
  return tex;
}

export function uploadImageTexture(
  gl: WebGL2RenderingContext,
  source: ImageSource
): { tex: WebGLTexture; width: number; height: number } {
  const maxTex = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096;
  let uploadSource: HTMLImageElement | HTMLCanvasElement = source;
  let w = source.width;
  let h = source.height;

  if (w > maxTex || h > maxTex) {
    const scale = maxTex / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
    const resized = document.createElement('canvas');
    resized.width = w;
    resized.height = h;
    const ctx = resized.getContext('2d')!;
    ctx.drawImage(source, 0, 0, w, h);
    uploadSource = resized;
  }

  const tex = gl.createTexture();
  if (!tex) throw new Error('Failed to create image texture');
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, uploadSource);
  gl.generateMipmap(gl.TEXTURE_2D);

  return { tex, width: w, height: h };
}
