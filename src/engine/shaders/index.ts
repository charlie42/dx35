import blurFragRaw from './blur.frag.glsl?raw';
import commonGlsl from './common.glsl?raw';
import extractFragRaw from './extract.frag.glsl?raw';
import fullscreenVertRaw from './fullscreen.vert.glsl?raw';
import mainFragRaw from './main.frag.glsl?raw';

function assembleShader(source: string): string {
  return source.replace('// @include common', commonGlsl);
}

export const VERTEX_SHADER = fullscreenVertRaw;
export const EXTRACT_FRAGMENT = assembleShader(extractFragRaw);
export const BLUR_FRAGMENT = blurFragRaw;
export const MAIN_FRAGMENT = assembleShader(mainFragRaw);
