#version 300 es
precision highp float;

/**
 * Pass 2: 9-tap separable Gaussian blur used for both tight inner scatter (blurNear)
 * and wide outer film-base reflection halo (blurWide).
 */

in vec2 vUv;

uniform sampler2D uTex;
uniform vec2 uDir;

out vec4 fragColor;

void main() {
  const float w[5] = float[](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
  vec4 acc = texture(uTex, vUv) * w[0];
  for (int i = 1; i < 5; i++) {
    vec2 off = uDir * float(i) * 1.65;
    acc += texture(uTex, vUv + off) * w[i];
    acc += texture(uTex, vUv - off) * w[i];
  }
  fragColor = acc;
}
