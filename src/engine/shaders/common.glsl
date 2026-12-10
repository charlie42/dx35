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

/**
 * Maps output top-down UV [0,1]^2 through crop, inverse 3D homography, radial lens
 * distortion, flips, and quarter-turn orientation into raw source texture top-down UV.
 * Returns raw UV and writes `inBounds` in [0, 1] (0 outside valid source image).
 */
vec2 mapGeometryUv(
  vec2 outUv,
  vec4 cropRect,
  mat3 invMat,
  vec2 normSize,
  float lensK1,
  int rot90,
  vec2 flipMask,
  out float inBounds
) {
  vec2 rectUv = cropRect.xy + outUv * cropRect.zw;
  vec2 rSensor = (rectUv - 0.5) * normSize;
  vec3 proj = invMat * vec3(rSensor, 1.0);
  if (proj.z <= 1e-4) {
    inBounds = 0.0;
    return vec2(0.5);
  }
  vec2 p = proj.xy / proj.z;
  if (abs(lensK1) > 1e-5) {
    float r2 = dot(p, p) * 2.0;
    // Strictly monotonic for both pincushion (k1 > 0) and barrel (k1 < 0) without corner fold-over
    p *= lensK1 >= 0.0 ? (1.0 + lensK1 * r2) : inversesqrt(1.0 - 2.0 * lensK1 * r2);
  }
  vec2 oriUv = p / max(normSize, vec2(1e-4)) + 0.5;
  float inside =
    step(0.0, oriUv.x) * step(oriUv.x, 1.0) *
    step(0.0, oriUv.y) * step(oriUv.y, 1.0);
  inBounds = inside;

  vec2 clampedOri = clamp(oriUv, 0.0, 1.0);
  float fu = flipMask.x > 0.5 ? 1.0 - clampedOri.x : clampedOri.x;
  float fv = flipMask.y > 0.5 ? 1.0 - clampedOri.y : clampedOri.y;

  if (rot90 == 1) return vec2(fv, 1.0 - fu);
  if (rot90 == 2) return vec2(1.0 - fu, 1.0 - fv);
  if (rot90 == 3) return vec2(1.0 - fv, fu);
  return vec2(fu, fv);
}
