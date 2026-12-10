#version 300 es
precision highp float;
precision highp sampler2D;

/**
 * Pass 2: Exact hardware-bilinear 5-tap (9-tap equivalent) separable Gaussian blur
 * used for both tight inner scatter (blurNear) and wide outer film-base halo (blurWide).
 * Strictly monotone impulse response with zero concentric ringing.
 */

in vec2 vUv;

uniform sampler2D uTex;
uniform vec2 uDir;

out vec4 fragColor;

void main() {
  const float offsets[3] = float[](0.0, 1.3846153846, 3.2307692308);
  const float weights[3] = float[](0.2270270270, 0.3162162162, 0.0702702703);

  vec4 acc = texture(uTex, vUv) * weights[0];
  for (int i = 1; i < 3; i++) {
    vec2 off = uDir * offsets[i];
    acc += texture(uTex, vUv + off) * weights[i];
    acc += texture(uTex, vUv - off) * weights[i];
  }
  fragColor = acc;
}
