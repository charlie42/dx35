#version 300 es
precision highp float;
precision highp sampler2D;

/**
 * Pass 1: Applies the exact pre-shoulder grading pipeline (Restore Dim, WB, Light Shaping,
 * Exposure, perceptual Shadows/Highlights) to extract true specular energy for physical
 * dual-scale halation AND tone-matched local luminance in alpha for zero-DC-offset
 * Mackie adjacency & Clarity.
 */

in vec2 vUv;

uniform sampler2D uImage;
uniform vec2 uImageSize;
uniform float uHalationThreshold;
uniform float uExposure;
uniform float uHighlights;
uniform float uShadows;
uniform float uTemp;
uniform float uTint;

uniform int uDimEnabled;
uniform vec3 uDimGains;
uniform float uDimK;
uniform float uDimB;

uniform int uShapeEnabled;
uniform int uShapeType;
uniform vec2 uShapeCenter;
uniform float uShapeAngle;
uniform float uShapeRadius;
uniform float uShapeExposure;
uniform int uShapeInvert;

uniform vec3 uExtractLumaWeights;
uniform float uBlurRgbScale;

// Geometry & Crop
uniform vec4 uCropRect;
uniform mat3 uGeoInvMat;
uniform vec2 uGeoNormSize;
uniform float uGeoDistortion;
uniform int uGeoRotate90;
uniform vec2 uGeoFlip;

out vec4 fragColor;

// @include common

void main() {
  vec2 outImgUv = vec2(vUv.x, 1.0 - vUv.y);
  float inBounds = 1.0;
  vec2 rawUv = mapGeometryUv(
    outImgUv,
    uCropRect,
    uGeoInvMat,
    uGeoNormSize,
    uGeoDistortion,
    uGeoRotate90,
    uGeoFlip,
    inBounds
  );
  vec2 imgUv = outImgUv;
  // mapGeometryUv edge-clamps rawUv inside [0, 1]^2, so out-of-bounds pixels inherit
  // matching edge luminance in alpha (preventing glowing Clarity/Mackie border halos
  // on rotated or keystone-warped frames) while halation RGB is gated cleanly by inBounds.
  vec3 workingSrgb = texture(uImage, rawUv).rgb;

  if (uDimEnabled == 1) {
    vec3 bal = clamp(workingSrgb * uDimGains, 0.0, 1.0);
    float dl = luma(bal);
    workingSrgb = clamp((dl + (bal - dl) * uDimK) * uDimB, 0.0, 1.0);
  }

  vec3 lin = srgbToLinear(workingSrgb);
  lin = applyWhiteBalance(lin, uTemp, uTint);

  float shapeEv = 0.0;
  if (uShapeEnabled == 1) {
    float mask = 0.0;
    vec2 shapeUv = uCropRect.xy + imgUv * uCropRect.zw;
    vec2 aspect = vec2(uGeoNormSize.x / max(uGeoNormSize.y, 1e-4), 1.0);
    vec2 d = (shapeUv - uShapeCenter) * aspect;
    if (uShapeType == 0) {
      vec2 dir = vec2(cos(uShapeAngle), sin(uShapeAngle));
      float proj = dot(d, dir);
      mask = smoothstep(-uShapeRadius, uShapeRadius, proj);
    } else {
      float dist = length(d);
      mask = 1.0 - smoothstep(0.0, max(uShapeRadius, 0.08), dist);
    }
    if (uShapeInvert == 1) mask = 1.0 - mask;
    shapeEv = uShapeExposure * mask;
  }

  lin *= exp2(uExposure + shapeEv);

  float linLum = max(luma(lin), 0.0);
  float maxCh = max(lin.r, max(lin.g, lin.b));
  float pHi = safePow(max(linLum, maxCh * 0.82), 1.0 / 2.2);
  float pSh = safePow(mix(linLum, maxCh, 0.30), 1.0 / 2.2);
  if (abs(uHighlights) > 1e-4) {
    float hiMask = smoothstep(0.45, 0.96, pHi);
    lin *= exp2(uHighlights * 0.95 * hiMask);
  }
  if (abs(uShadows) > 1e-4) {
    float shMask = safePow(1.0 - clamp(pSh, 0.0, 1.0), 2.4);
    lin *= exp2(uShadows * 1.10 * shMask);
  }

  float gradedLum = luma(lin);
  float peak = max(gradedLum, max(lin.r, max(lin.g, lin.b)) * 0.90);
  float threshLin = pow(clamp(uHalationThreshold, 0.45, 0.96), 2.2);
  float excess = max(peak - threshLin, 0.0) / max(1.0 - threshLin, 0.08);
  float weight = smoothstep(0.0, 1.0, excess) * (0.35 + 1.15 * min(excess, 2.5));
  vec3 bright = min(lin * weight, vec3(6.0)) * inBounds * uBlurRgbScale;

  // Tone-matched perceptual luminance for zero-DC-offset Mackie adjacency & Clarity
  float extractL = dot(linearToSrgb(clamp(lin, 0.0, 1.0)), uExtractLumaWeights);
  fragColor = vec4(bright, clamp(extractL, 0.0, 1.0));
}
