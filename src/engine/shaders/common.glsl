// Shared linear/sRGB transfer and white-balance helpers included by extract & main passes.

float safePow(float x, float y) {
  return pow(max(x, 1e-6), y);
}

vec3 safePow3(vec3 x, vec3 y) {
  return pow(max(x, vec3(1e-6)), y);
}

vec3 srgbToLinear(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  return mix(cl / 12.92, safePow3((cl + 0.055) / 1.055, vec3(2.4)), step(0.04045, cl));
}

vec3 linearToSrgb(vec3 c) {
  vec3 cl = max(c, vec3(0.0));
  return mix(cl * 12.92, 1.055 * safePow3(cl, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, cl));
}

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 applyWhiteBalance(vec3 lin, float temp, float tint) {
  float rGain = exp2(temp * 0.42 + tint * 0.16);
  float gGain = exp2(-tint * 0.24);
  float bGain = exp2(-temp * 0.42 + tint * 0.16);
  vec3 balanced = lin * vec3(rGain, gGain, bGain);
  float lBefore = luma(lin) + 1e-5;
  float lAfter = luma(balanced) + 1e-5;
  return balanced * mix(1.0, lBefore / lAfter, 0.65);
}
