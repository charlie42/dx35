#version 300 es
precision highp float;
precision highp sampler2D;
precision highp sampler3D;

in vec2 vUv;
uniform sampler2D uImage;
uniform sampler2D uBlurNear;   // Tight inner emulsion/base scatter + graded local luma (unit 1)
uniform sampler3D uLut;        // User custom .cube or HaldCLUT 3D LUT (unit 2)
uniform sampler3D uFilmLut;    // Built-in datasheet-baked 33^3 spectral film LUT (unit 3)
uniform sampler2D uBlurWide;   // Broad outer halation halo + wide graded luma (unit 4)
uniform sampler2D uGrainTex;   // Synthesized 512^2 custom-mipmapped 4-channel physical emulsion grain (unit 5)
uniform float uBlurRgbInvScale;

uniform int uHasLut;
uniform int uLutIsBW;
uniform float uLutStrength;
uniform float uLutSize;
uniform vec3 uLutDomainMin;
uniform vec3 uLutDomainMax;

uniform int uHasFilmLut;
uniform float uFilmLutSize;

uniform vec2 uResolution;
uniform vec2 uImageSize;
uniform vec2 uRawImageSize;
uniform int uShowOriginal;
uniform int uShowUnwarpedOriginal;
uniform float uSplitX;
uniform float uLookStrength;

// Geometry & Crop
uniform vec4 uCropRect;
uniform mat3 uGeoInvMat;
uniform vec2 uGeoNormSize;
uniform float uGeoDistortion;
uniform int uGeoRotate90;
uniform vec2 uGeoFlip;

// Exact /restore dim treatment uniforms
uniform int uDimEnabled;
uniform vec3 uDimGains;
uniform float uDimK;
uniform float uDimB;

// Light & Tone
uniform float uExposure;
uniform float uContrast;
uniform float uHighlights;
uniform float uShadows;
uniform float uWhiteCeiling;
uniform float uBlackFloor;
uniform float uClarity;

// Color
uniform float uTemp;
uniform float uTint;
uniform float uDensity;
uniform float uSaturation;
uniform float uVibrance;
uniform float uSkinTone;

// 3-way color balance
uniform vec3 uShadowTint;
uniform vec3 uMidtoneTint;
uniform vec3 uHighlightTint;

// 8-band HSL + Density
uniform vec3 uHsl[8];

// Film emulation physics
uniform float uFilmStrength;
uniform float uFilmCharacter;
uniform float uFilmWarmth;
uniform int uFilmIsBW;
uniform int uFilmIsSlide;
uniform vec3 uFilmBwWeights;
uniform vec3 uExtractLumaWeights;
uniform float uFilmGrainClump;
uniform float uFilmMtf;
uniform float uFilmDirStrength;
uniform vec3 uFilmHalationTint;

// Optics
uniform float uHalation;
uniform float uGrain;
uniform float uGrainSize;
uniform float uVignette;

// Light shaping
uniform int uShapeEnabled;
uniform int uShapeType;
uniform vec2 uShapeCenter;
uniform float uShapeAngle;
uniform float uShapeRadius;
uniform float uShapeExposure;
uniform int uShapeInvert;

out vec4 fragColor;

// @include common

vec3 linearSrgbToOklab(vec3 c) {
  float l = 0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b;
  float m = 0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b;
  float s = 0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b;

  float l_ = safePow(l, 1.0 / 3.0);
  float m_ = safePow(m, 1.0 / 3.0);
  float s_ = safePow(s, 1.0 / 3.0);

  return vec3(
    0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
  );
}

vec3 oklabToLinearSrgb(vec3 lab) {
  float l_ = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m_ = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s_ = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;

  float l = l_ * l_ * l_;
  float m = m_ * m_ * m_;
  float s = s_ * s_ * s_;

  return vec3(
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

vec3 rgbToHsl(vec3 c) {
  float mx = max(max(c.r, c.g), c.b);
  float mn = min(min(c.r, c.g), c.b);
  float l = 0.5 * (mx + mn);
  float d = mx - mn;
  float h = 0.0;
  float s = 0.0;
  if (d > 1e-5) {
    float denom = max(1.0 - abs(2.0 * l - 1.0), 1e-5);
    s = d / denom;
    if (mx == c.r) h = mod((c.g - c.b) / d, 6.0);
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h /= 6.0;
    if (h < 0.0) h += 1.0;
  }
  return vec3(h, clamp(s, 0.0, 1.0), clamp(l, 0.0, 1.0));
}

float hue2rgb(float p, float q, float t) {
  if (t < 0.0) t += 1.0;
  if (t > 1.0) t -= 1.0;
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}

vec3 hslToRgb(vec3 hsl) {
  float h = fract(hsl.x);
  float s = clamp(hsl.y, 0.0, 1.0);
  float l = clamp(hsl.z, 0.0, 1.0);
  if (s < 1e-5) return vec3(l);
  float q = l < 0.5 ? l * (1.0 + s) : l + s - l * s;
  float p = 2.0 * l - q;
  return vec3(
    hue2rgb(p, q, h + 1.0 / 3.0),
    hue2rgb(p, q, h),
    hue2rgb(p, q, h - 1.0 / 3.0)
  );
}

vec3 applySubtractiveDensity(vec3 lin, float amount) {
  if (abs(amount) < 1e-4) return lin;
  vec3 lab = linearSrgbToOklab(max(lin, vec3(0.0)));
  float chroma = length(lab.yz);
  float chromaFactor = 1.0 + amount * 0.42 * (1.0 - smoothstep(0.18, 0.34, chroma));
  lab.yz *= max(chromaFactor, 0.0);
  float midWeight = smoothstep(0.06, 0.35, lab.x) * (1.0 - smoothstep(0.78, 0.99, lab.x));
  lab.x -= amount * chroma * 0.38 * midWeight;
  lab.x = clamp(lab.x, 0.0, 1.0);
  vec3 rgb = oklabToLinearSrgb(lab);
  // Constant-hue gamut clamp along the neutral lightness axis so saturated hues
  // deepen cleanly without per-channel negative-clipping hue rotation.
  float lumAnchor = clamp(lab.x * lab.x * lab.x, 0.0, 1.0);
  float minCh = min(rgb.r, min(rgb.g, rgb.b));
  if (minCh < 0.0) {
    float tLo = lumAnchor / max(lumAnchor - minCh, 1e-6);
    rgb = mix(vec3(lumAnchor), rgb, clamp(tLo, 0.0, 1.0));
  }
  float maxCh = max(rgb.r, max(rgb.g, rgb.b));
  if (maxCh > 1.0 && lumAnchor < 1.0) {
    float tHi = (1.0 - lumAnchor) / max(maxCh - lumAnchor, 1e-6);
    rgb = mix(vec3(lumAnchor), rgb, clamp(tHi, 0.0, 1.0));
  }
  return clamp(rgb, 0.0, 1.0);
}

/**
 * Chemical DIR Coupler inter-image inhibition in flare-limited log-exposure space.
 * Developing a dense dye layer releases chemical inhibitors into adjacent layers,
 * producing cleaner, deeper analog primaries without clipping saturated hues or shifting neutrals.
 */
vec3 applyDirCouplers(vec3 lin, float dirStrength) {
  if (dirStrength < 1e-4) return lin;
  const float flareFloor = 0.015;
  vec3 safeLin = max(lin, vec3(0.0)) + vec3(flareFloor);
  vec3 logE = log2(safeLin);
  float meanLog = (logE.r + logE.g + logE.b) / 3.0;
  vec3 diff = clamp(logE - vec3(meanLog), vec3(-2.5), vec3(2.5));

  // Zero-sum negative off-diagonal chemical inhibition matrix (preserves neutrals exactly)
  float k = dirStrength * 0.16;
  vec3 inhibited = vec3(
    diff.r * (1.0 + k * 0.95) - diff.g * (k * 0.62) - diff.b * (k * 0.33),
    diff.g * (1.0 + k * 0.85) - diff.r * (k * 0.48) - diff.b * (k * 0.37),
    diff.b * (1.0 + k * 0.90) - diff.g * (k * 0.56) - diff.r * (k * 0.34)
  );

  // Taper off gently in deep shadows and specular highlights so toe/shoulder stay organic.
  // Also attenuate positive per-channel deltas near 1.0 so saturated primaries deepen by
  // suppressing contaminating channels rather than overflowing > 1.0 into pastel desaturation.
  float lum = luma(max(lin, vec3(0.0)));
  float mask = smoothstep(0.015, 0.14, lum) * (1.0 - smoothstep(0.68, 1.35, lum));
  vec3 delta = inhibited - diff;
  vec3 posHeadroom = 1.0 - smoothstep(0.65, 1.0, max(lin, vec3(0.0)));
  delta *= mix(vec3(1.0), posHeadroom, step(vec3(0.0), delta));
  vec3 outLog = logE + delta * mask;
  return max(exp2(outLog) - vec3(flareFloor), vec3(0.0));
}

/**
 * Strictly monotonic HDR peak convergence: exact identity on [0, 1]^3; smoothly rolls off
 * >1.0 linear values toward creamy white without pulling <=1.0 channels downward.
 */
vec3 convergeHdrPeaks(vec3 lin) {
  float peak = max(lin.r, max(lin.g, lin.b));
  if (peak <= 1.0) return lin;
  float overflow = peak - 1.0;
  float desat = overflow / (overflow + 1.25);
  return mix(min(lin, vec3(1.0)), vec3(1.0), desat);
}

/**
 * Smooth hyperbolic film shoulder:
 * - Exact identity on [0, 1] when no film stock is active (00 Original is bit-exact).
 * - Smoothly blends shoulder compression with film strength so there is no pop at strength > 0.
 */
vec3 applyFilmicShoulder(vec3 lin, float strength, int hasFilmLut) {
  float s = clamp(strength, 0.0, 1.0);
  if (hasFilmLut == 0 || s <= 1e-4) {
    return convergeHdrPeaks(lin);
  }
  float knee = mix(1.0, 0.94, s);
  vec3 excess = max(lin - vec3(knee), vec3(0.0));
  float headroom = 0.45;
  vec3 compressed = vec3(knee) + excess / (1.0 + excess / headroom);
  vec3 shouldered = mix(lin, compressed, s);
  vec3 outLin = mix(lin, shouldered, step(vec3(knee), lin));
  return convergeHdrPeaks(outLin);
}

vec3 applyHslBands(vec3 srgb) {
  vec3 cl = clamp(srgb, 0.0, 1.0);
  float mx = max(cl.r, max(cl.g, cl.b));
  float mn = min(cl.r, min(cl.g, cl.b));
  float chroma = mx - mn;
  if (chroma < 0.01) return srgb;

  vec3 hsl = rgbToHsl(cl);

  const float centers[8] = float[](
    0.0 / 360.0, 30.0 / 360.0, 60.0 / 360.0, 120.0 / 360.0,
    180.0 / 360.0, 230.0 / 360.0, 275.0 / 360.0, 320.0 / 360.0
  );
  const float widths[8] = float[](
    34.0 / 360.0, 32.0 / 360.0, 52.0 / 360.0, 64.0 / 360.0,
    54.0 / 360.0, 52.0 / 360.0, 48.0 / 360.0, 44.0 / 360.0
  );

  float dHue = 0.0;
  float dSat = 0.0;
  float dDen = 0.0;
  float wSum = 0.0;

  for (int i = 0; i < 8; i++) {
    float dist = abs(hsl.x - centers[i]);
    dist = min(dist, 1.0 - dist);
    float w = 1.0 - smoothstep(0.0, widths[i], dist);
    dHue += uHsl[i].x * w;
    dSat += uHsl[i].y * w;
    dDen += uHsl[i].z * w;
    wSum += w;
  }

  // Normalize overlapping band sums so adjacent bands never overshoot past 100%
  float wNorm = 1.0 / max(wSum, 1.0);
  dHue *= wNorm;
  dSat *= wNorm;
  dDen *= wNorm;

  if (abs(uSkinTone) > 1e-4) {
    float skinDist = abs(hsl.x - (24.0 / 360.0));
    skinDist = min(skinDist, 1.0 - skinDist);
    float sw = 1.0 - smoothstep(0.0, 28.0 / 360.0, skinDist);
    sw *= smoothstep(0.12, 0.45, hsl.z) * (1.0 - smoothstep(0.80, 0.96, hsl.z));
    dHue += uSkinTone * 0.14 * sw;
    dDen -= uSkinTone * 0.08 * sw;
  }

  // Gate on perceptual chroma (max - min) rather than HSL saturation so 1-LSB dark
  // shadow noise and near-white highlights never trigger full-strength HSL shifts.
  float satMask = smoothstep(0.012, 0.085, chroma);
  hsl.x = fract(hsl.x + dHue * (24.0 / 360.0) * satMask);
  hsl.y = clamp(hsl.y * (1.0 + dSat * 0.85 * satMask), 0.0, 1.0);
  float lumScale = 1.0 - dDen * 0.28 * satMask * (1.0 - smoothstep(0.82, 0.99, hsl.z));
  hsl.z = clamp(hsl.z * lumScale, 0.0, 1.0);

  return hslToRgb(hsl);
}

// Unpacks symmetric RGBA8 grain texture ([1..255] centered at exact 128/255 -> [-3.8, +3.8])
vec4 sampleGrainTile(vec2 uv, float lod) {
  return (textureLod(uGrainTex, uv, lod) - vec4(128.0 / 255.0)) * (3.8 * 255.0 / 127.0);
}

/**
 * Filmic tonal grain envelope per channel:
 * - Negative film (printed on paper): peaks in midtones (~0.38), organic shadow grain,
 *   graceful highlight rolloff, zero lift on pure black or mud on specular white.
 * - Slide transparency (positive): peaks deeper in denser lower-midtones (~0.27)
 *   with crystal-clean highlight transparency.
 */
vec3 filmGrainEnvelope(vec3 c, float slideMix, float highIsoBoost) {
  vec3 x = clamp(c, 0.0, 1.0);
  float negShPow = mix(0.62, 0.54, highIsoBoost);
  float negHiPow = mix(1.02, 0.96, highIsoBoost);
  float shPow = mix(negShPow, 0.55, slideMix);
  float hiPow = mix(negHiPow, 1.50, slideMix);
  float peakX = shPow / (shPow + hiPow);
  float peakVal = safePow(peakX, shPow) * safePow(1.0 - peakX, hiPow);
  return clamp(safePow3(x, vec3(shPow)) * safePow3(1.0 - x, vec3(hiPow)) / max(peakVal, 1e-4), 0.0, 1.0);
}

/**
 * Physically calibrated 3-layer aperiodic 35mm emulsion grain.
 * Combines 3 irrationally rotated & scaled layers (+13.7 deg @ 1.0x, +51.0 deg @ 0.618x,
 * -10.0 deg @ 1.414x) from a custom-mipmapped 4-channel emulsion texture so no layer aligns
 * with the pixel grid, with orthogonal zero-luma Rec.709 Cb/Cr C-41 dye-cloud chrominance.
 */
vec3 evaluateFilmGrain(
  vec2 frameUv35,
  float pxPerFrameUnit,
  float grainSize,
  float clump,
  float highIsoBoost,
  float bwMix,
  float chromaEnable,
  float slideMix
) {
  // All three layers rotated off-axis to eliminate pixel-grid resonance & plaid moire
  const mat2 rot13 = mat2(0.9715, 0.2368, -0.2368, 0.9715);   // +13.7 deg
  const mat2 rot37 = mat2(0.7955, 0.6060, -0.6060, 0.7955);   // +37.3 deg
  const mat2 rotN23 = mat2(0.9157, -0.4019, 0.4019, 0.9157);  // -23.7 deg

  float repeats = 7.2 / max(grainSize, 0.45);
  float texelsPerPx = (repeats * 512.0) / max(pxPerFrameUnit, 1.0);

  vec2 uv1 = rot13 * (frameUv35 * repeats);
  vec2 uv2 = (rot37 * uv1) * 0.618034 + vec2(0.371, 0.619);
  vec2 uv3 = (rotN23 * uv1) * 1.414214 + vec2(0.713, 0.289);

  float lod1 = max(0.0, log2(max(texelsPerPx, 1e-4)) - 0.10);
  float lod2 = max(0.0, log2(max(texelsPerPx * 0.618034, 1e-4)) - 0.10);
  float lod3 = max(0.0, log2(max(texelsPerPx * 1.414214, 1e-4)) - 0.10);

  vec4 s1 = sampleGrainTile(uv1, lod1);
  vec4 s2 = sampleGrainTile(uv2, lod2);
  vec4 s3 = sampleGrainTile(uv3, lod3);

  // L2-normalized per-scale emulsion character (crisp silver vs creamy C-41 dye clouds)
  float wFbA = mix(0.68, 1.0, bwMix);
  float wFbB = 0.32 * (1.0 - bwMix);
  float fineBody = (s1.r * wFbA + s1.b * wFbB) * inversesqrt(wFbA * wFbA + wFbB * wFbB);

  float wMbA = mix(0.76, 1.0, bwMix);
  float wMbB = 0.24 * (1.0 - bwMix);
  float microBite = (s3.g * wMbA + s3.r * wMbB) * inversesqrt(wMbA * wMbA + wMbB * wMbB);

  float wCbA = mix(0.70, 1.0, bwMix);
  float wCbB = 0.30 * (1.0 - bwMix);
  float clumpBody = (s2.a * wCbA + s2.b * wCbB) * inversesqrt(wCbA * wCbA + wCbB * wCbB);

  // Constant-energy multi-scale composition controlled by Clump slider
  float wPrimary = 0.72 - 0.12 * clump;
  float wClump = 0.14 + 0.62 * clump;
  float wMicro = 0.44 - 0.08 * clump;
  float lumGrain = (fineBody * wPrimary + clumpBody * wClump + microBite * wMicro)
    * inversesqrt(wPrimary * wPrimary + wClump * wClump + wMicro * wMicro);

  // Organic silver-halide micro-bunching at higher clump / pushed high-ISO (zero-mean & chroma-unbiased)
  float clusterAmt = clump * mix(0.18, 0.38, bwMix) + highIsoBoost * 0.12;
  if (clusterAmt > 1e-4) {
    float clusterCarrier = mix(s2.r * s2.g, s2.g, bwMix);
    float localCluster = 1.0 + clusterAmt * tanh(clusterCarrier * 0.85);
    lumGrain *= mix(1.0, localCluster, 0.26);
  }

  if (chromaEnable <= 1e-4) {
    return vec3(lumGrain);
  }

  // Orthogonal zero-luma Rec.709 Cb (Yellow-Blue) & Cr (Red-Cyan) dye clouds from
  // strictly independent channels (s1.g, s1.a, s2.r, s2.g, s3.b, s3.a) -> zero color-luma bias
  float cbField = (s2.r * 0.72 + s1.a * 0.52 + s3.b * 0.22) * inversesqrt(0.72 * 0.72 + 0.52 * 0.52 + 0.22 * 0.22);
  float crField = (s1.g * 0.66 + s2.g * 0.58 + s3.a * 0.24) * inversesqrt(0.66 * 0.66 + 0.58 * 0.58 + 0.24 * 0.24);

  // Calibrated C-41 vs Slide dye-cloud chroma: subtle organic warm/cool pastel texture, never RGB confetti
  float baseChroma = mix(mix(0.32, 0.40, clump), 0.24, slideMix) * chromaEnable;
  float cbAmp = baseChroma * 0.60;
  float crAmp = baseChroma * 0.46;

  return vec3(
    lumGrain + crField * (crAmp * 1.5748),
    lumGrain + cbField * (cbAmp * -0.1873) + crField * (crAmp * -0.4681),
    lumGrain + cbField * (cbAmp * 1.8556)
  );
}

/**
 * Resolution-invariant per-channel optical emulsion PSF (Modulation Transfer Function):
 * Samples mip-matched footprints in linear light so scatter stays smooth and continuous
 * without detached 4-tap ghosting or gamma-space edge darkening from Fit through 24MP Export.
 */
vec3 sampleOpticalEmulsion(sampler2D img, vec2 uv, vec2 imgSize, float mtf, float bwMix) {
  vec3 center = texture(img, uv).rgb;
  if (mtf < 0.01) return center;

  float longEdge = max(imgSize.x, imgSize.y);
  vec2 invSize = 1.0 / max(imgSize, vec2(1.0));
  float pxScale = longEdge / 1600.0;
  float rBase = 0.55 + mtf * 1.35;

  // Smoothly blend B&W achromatic PSF with C-41 layered R/G/B gelatin scatter radii
  float rR = mix(rBase * 1.35, rBase, bwMix) * pxScale;
  float rG = mix(rBase * 0.85, rBase, bwMix) * pxScale;
  float rB = mix(rBase * 0.45, rBase, bwMix) * pxScale;

  float lodR = max(0.0, log2(max(rR * 0.75, 1.0)));
  float lodG = max(0.0, log2(max(rG * 0.75, 1.0)));
  float lodB = max(0.0, log2(max(rB * 0.75, 1.0)));

  vec2 oR = invSize * rR;
  vec2 oG = invSize * rG;
  vec2 oB = invSize * rB;

  vec3 cLin = srgbToLinear(center);

  float rBlur = (
    srgbToLinear(textureLod(img, clamp(uv + vec2( oR.x,  oR.y), 0.0, 1.0), lodR).rgb).r +
    srgbToLinear(textureLod(img, clamp(uv + vec2(-oR.x,  oR.y), 0.0, 1.0), lodR).rgb).r +
    srgbToLinear(textureLod(img, clamp(uv + vec2( oR.x, -oR.y), 0.0, 1.0), lodR).rgb).r +
    srgbToLinear(textureLod(img, clamp(uv + vec2(-oR.x, -oR.y), 0.0, 1.0), lodR).rgb).r
  ) * 0.25;

  float gBlur = (
    srgbToLinear(textureLod(img, clamp(uv + vec2( oG.x,  oG.y), 0.0, 1.0), lodG).rgb).g +
    srgbToLinear(textureLod(img, clamp(uv + vec2(-oG.x,  oG.y), 0.0, 1.0), lodG).rgb).g +
    srgbToLinear(textureLod(img, clamp(uv + vec2( oG.x, -oG.y), 0.0, 1.0), lodG).rgb).g +
    srgbToLinear(textureLod(img, clamp(uv + vec2(-oG.x, -oG.y), 0.0, 1.0), lodG).rgb).g
  ) * 0.25;

  float bBlur = (
    srgbToLinear(textureLod(img, clamp(uv + vec2( oB.x,  oB.y), 0.0, 1.0), lodB).rgb).b +
    srgbToLinear(textureLod(img, clamp(uv + vec2(-oB.x,  oB.y), 0.0, 1.0), lodB).rgb).b +
    srgbToLinear(textureLod(img, clamp(uv + vec2( oB.x, -oB.y), 0.0, 1.0), lodB).rgb).b +
    srgbToLinear(textureLod(img, clamp(uv + vec2(-oB.x, -oB.y), 0.0, 1.0), lodB).rgb).b
  ) * 0.25;

  float bwBlend = clamp(mtf * 0.58, 0.0, 0.52);
  vec3 outLin = vec3(
    mix(cLin.r, rBlur, mix(clamp(mtf * 0.62, 0.0, 0.56), bwBlend, bwMix)),
    mix(cLin.g, gBlur, mix(clamp(mtf * 0.44, 0.0, 0.42), bwBlend, bwMix)),
    mix(cLin.b, bBlur, mix(clamp(mtf * 0.26, 0.0, 0.26), bwBlend, bwMix))
  );
  return linearToSrgb(outLin);
}

vec3 sampleLut3D(sampler3D lut, float size, vec3 srgb) {
  float scale = (size - 1.0) / max(size, 1.0);
  float offset = 0.5 / max(size, 1.0);
  vec3 coord = clamp(srgb, 0.0, 1.0) * scale + offset;
  return texture(lut, coord).rgb;
}

void main() {
  vec2 imgUv = vec2(vUv.x, 1.0 - vUv.y);

  // When comparing original inside Crop mode, show the unwarped oriented frame so perspective fixes compare cleanly
  if (uShowOriginal == 1 && uShowUnwarpedOriginal == 1) {
    float origInBounds = 1.0;
    vec2 origRawUv = mapGeometryUv(
      imgUv,
      vec4(0.0, 0.0, 1.0, 1.0),
      mat3(1.0),
      uGeoNormSize,
      0.0,
      uGeoRotate90,
      uGeoFlip,
      origInBounds
    );
    fragColor = vec4(texture(uImage, origRawUv).rgb, 1.0);
    return;
  }

  float inBounds = 1.0;
  vec2 rawUv = mapGeometryUv(
    imgUv,
    uCropRect,
    uGeoInvMat,
    uGeoNormSize,
    uGeoDistortion,
    uGeoRotate90,
    uGeoFlip,
    inBounds
  );
  if (inBounds < 0.5) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec3 rawOrigSrgb = texture(uImage, rawUv).rgb;

  if (uShowOriginal == 1 || (uSplitX >= 0.0 && vUv.x < uSplitX)) {
    fragColor = vec4(rawOrigSrgb, 1.0);
    return;
  }

  vec2 rectUv = uCropRect.xy + imgUv * uCropRect.zw;
  float stockBwMix = uFilmIsBW == 1 ? clamp(uFilmStrength, 0.0, 1.0) : 0.0;
  float slideMix = uFilmIsSlide == 1 ? clamp(uFilmStrength, 0.0, 1.0) : 0.0;

  float clump = clamp(uFilmGrainClump, 0.0, 1.0);
  float sizeFactor = smoothstep(1.05, 2.15, uGrainSize);
  float clumpFactor = smoothstep(0.45, 0.95, clump);
  float highIsoBoost =
    smoothstep(0.28, 0.85, uGrain) *
    clamp(sizeFactor * 0.70 + clumpFactor * 0.55, 0.0, 1.0);

  // Per-layer optical emulsion MTF scatter (sampled in raw texture space using uRawImageSize)
  float effectiveMtf = clamp(uFilmMtf + highIsoBoost * 0.08 * uGrain, 0.0, 1.0);
  vec3 sampledSrgb = sampleOpticalEmulsion(uImage, rawUv, uRawImageSize, effectiveMtf, stockBwMix);

  // Exact /restore dim pre-pass (grey-anchor WB -> polychromy/capC desat -> x0.80 dim)
  vec3 workingSrgb = sampledSrgb;
  if (uDimEnabled == 1) {
    vec3 bal = clamp(workingSrgb * uDimGains, 0.0, 1.0);
    float dl = luma(bal);
    workingSrgb = clamp((dl + (bal - dl) * uDimK) * uDimB, 0.0, 1.0);
  }

  // 1. Linearize
  vec3 lin = srgbToLinear(workingSrgb);

  // 2. White Balance
  lin = applyWhiteBalance(lin, uTemp, uTint);

  // 3. Light Shaping mask (anchored in rectified image space so Crop mode & graded view align)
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

  // 4. Exposure
  lin *= exp2(uExposure + shapeEv);

  // 5. Perceptual Highlights & Shadows (blended with peak channel so bright blues/reds respond accurately)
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

  // Save tone-matched pre-shoulder luminance (exact match to EXTRACT_FRAGMENT alpha)
  float gradedPreL = dot(linearToSrgb(clamp(lin, 0.0, 1.0)), uExtractLumaWeights);

  // Sample dual-scale blur buffers anchored to the full rectified frame (crop-mode invariant)
  vec4 blurNear = vec4(0.0, 0.0, 0.0, gradedPreL);
  vec4 blurWide = vec4(0.0, 0.0, 0.0, gradedPreL);
  if (uHalation > 1e-4 || abs(uClarity) > 1e-4 || (uHasFilmLut == 1 && uFilmStrength > 0.25)) {
    vec2 blurUv = vec2(rectUv.x, 1.0 - rectUv.y);
    blurNear = texture(uBlurNear, blurUv);
    blurWide = texture(uBlurWide, blurUv);
    blurNear.rgb *= uBlurRgbInvScale;
    blurWide.rgb *= uBlurRgbInvScale;
  }

  // 5b. Pre-emulsion Physical Halation (tight hot core re-exposes linear emulsion BEFORE shoulder)
  vec3 innerHaloEnergy = vec3(0.0);
  vec3 outerHaloEnergy = vec3(0.0);
  if (uHalation > 1e-4) {
    float nearBw = dot(blurNear.rgb, uFilmBwWeights);
    float wideBw = dot(blurWide.rgb, uFilmBwWeights);
    vec3 bwInner = vec3(nearBw) * uFilmHalationTint;
    vec3 bwOuter = vec3(wideBw) * uFilmHalationTint;

    float nearEnergy = blurNear.r * 0.62 + blurNear.g * 0.30 + blurNear.b * 0.08;
    float wideEnergy = blurWide.r * 0.72 + blurWide.g * 0.22 + blurWide.b * 0.06;
    vec3 innerTint = mix(uFilmHalationTint, vec3(1.0, 0.44, 0.05), 0.35);
    vec3 outerTint = uFilmHalationTint * vec3(1.0, 0.48, 0.22);
    vec3 colInner = innerTint * nearEnergy;
    vec3 colOuter = outerTint * wideEnergy;

    innerHaloEnergy = mix(colInner, bwInner, stockBwMix);
    outerHaloEnergy = mix(colOuter, bwOuter, stockBwMix);
    lin += (innerHaloEnergy * mix(0.44, 0.42, stockBwMix) + outerHaloEnergy * mix(0.20, 0.24, stockBwMix)) * uHalation;
  }

  // 5c. Chemical DIR Coupler Color Purity (runs before print shoulder so lin stays cleanly converged)
  float effDirStrength = uFilmDirStrength * (1.0 - stockBwMix);
  if (effDirStrength > 1e-4) {
    lin = applyDirCouplers(lin, effDirStrength);
  }

  // 5d. Smooth Filmic Shoulder (exact identity on [0,1] when no film stock active)
  lin = applyFilmicShoulder(lin, uFilmStrength, uHasFilmLut);

  // 6. Real Datasheet Spectral Film Emulation Pipeline (33^3 Spectral 3D LUT)
  if (uHasFilmLut == 1 && uFilmStrength > 1e-4) {
    vec3 preLin = lin;

    // Zero-DC-offset Mackie/Eberhard chemical edge adjacency in midtones (smooth ramp above 0.25)
    float mackieWeight = smoothstep(0.25, 0.45, uFilmStrength) * uFilmStrength;
    if (mackieWeight > 1e-4) {
      float edge = gradedPreL - blurNear.a;
      float adjMask = smoothstep(0.08, 0.35, gradedPreL) * (1.0 - smoothstep(0.68, 0.94, gradedPreL));
      float adjGain = exp2(clamp(edge * 0.32 * mackieWeight * adjMask, -0.18, 0.18));
      preLin *= adjGain;
    }

    if (abs(uFilmWarmth) > 1e-4 && stockBwMix < 0.999) {
      float colWarmth = uFilmWarmth * (1.0 - stockBwMix);
      preLin = applyWhiteBalance(preLin, colWarmth * 0.42, colWarmth * -0.04);
    }
    if (abs(uFilmCharacter) > 1e-4) {
      float pushGamma = max(1.0 + uFilmCharacter * 0.26, 0.55);
      preLin = 0.184 * safePow3(max(preLin / 0.184, vec3(1e-6)), vec3(pushGamma));
    }

    vec3 preSrgb = linearToSrgb(convergeHdrPeaks(preLin));
    vec3 filmSrgb = sampleLut3D(uFilmLut, uFilmLutSize, preSrgb);

    if (stockBwMix > 1e-4 && abs(uFilmWarmth) > 1e-4) {
      float bwWarmth = uFilmWarmth * stockBwMix;
      vec3 paperTint = vec3(
        1.0 + bwWarmth * 0.055,
        1.0 + bwWarmth * 0.018,
        1.0 - bwWarmth * 0.065
      );
      filmSrgb = clamp(filmSrgb * paperTint, 0.0, 1.0);
    }

    lin = mix(lin, srgbToLinear(filmSrgb), uFilmStrength);
  }

  // 6b. Post-LUT Linear Halation Reinforcement (preserves pure crimson-red halo on tungsten stocks
  //     with a clean toe gate so faint tails never veil shadows, and runs BEFORE whiteCeiling)
  if (uHalation > 1e-4) {
    vec3 rawPost = (innerHaloEnergy * 0.46 + outerHaloEnergy * 0.54) * uHalation;
    float postPeak = max(rawPost.r, max(rawPost.g, rawPost.b));
    float toeGate = smoothstep(0.004, 0.045, postPeak);
    lin = convergeHdrPeaks(lin + rawPost * toeGate);
  }

  // 7. Subtractive Color Density (perceptual OKLab, fades continuously into B&W stocks)
  float effDensity = uDensity * (1.0 - stockBwMix);
  if (abs(effDensity) > 1e-4) {
    lin = applySubtractiveDensity(lin, effDensity);
  }

  // 8. Convert to sRGB
  vec3 col = linearToSrgb(clamp(lin, 0.0, 1.0));

  // Clarity (zero-DC-offset local detail using tone-matched graded luminance)
  if (abs(uClarity) > 1e-4) {
    float curL = luma(col);
    float blurL = mix(blurNear.a, blurWide.a, 0.55);
    float detail = gradedPreL - blurL;
    float midWeight = smoothstep(0.05, 0.30, curL) * (1.0 - smoothstep(0.75, 0.98, curL));
    col = clamp(col + detail * uClarity * 0.65 * midWeight, 0.0, 1.0);
  }

  // 9. Vibrance & Global Saturation (-100 reaches exact 0.0 monochrome)
  if (abs(uVibrance) > 1e-4 || abs(uSaturation) > 1e-4) {
    float lum = luma(col);
    float mx = max(max(col.r, col.g), col.b);
    float mn = min(min(col.r, col.g), col.b);
    float sat = mx > 1e-4 ? (mx - mn) / mx : 0.0;
    float vibScale = 1.0 + uVibrance * 0.55 * (1.0 - sat);
    float satScale = uSaturation < 0.0 ? (1.0 + uSaturation) : (1.0 + uSaturation * 0.85);
    col = clamp(mix(vec3(lum), col, max(vibScale * satScale, 0.0)), 0.0, 1.0);
  }

  // 10. 8-Band Selective HSL + Per-Hue Density
  col = applyHslBands(col);

  // 11. 3-Way Color Balance (toe/shoulder tapered so pure black & specular white stay neutral)
  {
    float l = luma(col);
    float shW = safePow(1.0 - smoothstep(0.0, 0.58, l), 1.6) * smoothstep(0.0, 0.05, l);
    float hiW = safePow(smoothstep(0.38, 1.0, l), 1.6) * (1.0 - smoothstep(0.96, 1.0, l));
    float midW = max(1.0 - shW - hiW, 0.0) * smoothstep(0.0, 0.04, l) * (1.0 - smoothstep(0.96, 1.0, l));
    col += uShadowTint * shW * 0.16;
    col += uMidtoneTint * midW * 0.12;
    col += uHighlightTint * hiW * 0.16;
    col = clamp(col, 0.0, 1.0);
  }

  // 12. Filmic Contrast S-Curve + White Ceiling + Matte Black Floor
  if (abs(uContrast) > 1e-4) {
    float k = max(1.0 + uContrast * 0.55, 0.25);
    float pivot = 0.44;
    vec3 below = pivot * safePow3(col / pivot, vec3(k));
    vec3 above = 1.0 - (1.0 - pivot) * safePow3((1.0 - col) / (1.0 - pivot), vec3(k));
    col = mix(below, above, step(pivot, col));
  }

  {
    float floorVal = clamp(uBlackFloor, 0.0, 0.18);
    float ceilVal = clamp(uWhiteCeiling, 0.68, 1.0);
    col = floorVal + col * (ceilVal - floorVal);
  }

  // 13. Custom User 3D .cube / HaldCLUT LUT (with Adobe .cube input DOMAIN_MIN/MAX normalization)
  if (uHasLut == 1 && uLutStrength > 1e-4) {
    vec3 domainSpan = max(uLutDomainMax - uLutDomainMin, vec3(1e-5));
    vec3 lutInput = clamp((col - uLutDomainMin) / domainSpan, 0.0, 1.0);
    vec3 lutCol = clamp(sampleLut3D(uLut, uLutSize, lutInput), 0.0, 1.0);
    col = mix(col, lutCol, uLutStrength);
  }

  // 14. Natural Optical Lens Vignette (anchored to rectified 35mm frame for Crop-mode parity,
  //     and applied before grain so vignette gradients dither naturally into the emulsion)
  if (uVignette > 1e-4) {
    float halfDiag = length(uGeoNormSize * 0.5);
    vec2 d = ((rectUv - 0.5) * uGeoNormSize) / max(halfDiag, 1e-4);
    float r2 = dot(d, d);
    float cos4 = 1.0 / ((1.0 + r2 * 0.72) * (1.0 + r2 * 0.72));
    float vigLin = mix(1.0, cos4, uVignette * 0.92);
    col = linearToSrgb(srgbToLinear(col) * vigLin);
  }

  // 15. Physical 35mm Multi-Layer Emulsion Grain (aperiodic custom-mipmapped silver-halide & C-41 dye clouds)
  if (uGrain > 1e-4) {
    // Anchor grain physically to the rectified 35mm full negative frame so Fit, Zoom, Crop, and Export match 1:1
    vec2 frameUv35 = rectUv * uGeoNormSize;
    float pxPerFrameUnit = max(
      uResolution.x / max(uCropRect.z * uGeoNormSize.x, 1e-4),
      uResolution.y / max(uCropRect.w * uGeoNormSize.y, 1e-4)
    );

    float satColor = smoothstep(-0.99, -0.82, uSaturation);
    float dimColor = uDimEnabled == 1 ? smoothstep(0.01, 0.18, uDimK) : 1.0;
    float colorRetained = satColor * dimColor;
    float lutBwMix = (uHasLut == 1 && uLutIsBW == 1) ? clamp(uLutStrength, 0.0, 1.0) : 0.0;
    float bwMix = max(max(stockBwMix, lutBwMix), 1.0 - colorRetained);
    float chromaEnable = (1.0 - stockBwMix) * (1.0 - lutBwMix) * colorRetained;

    vec3 grainVec = evaluateFilmGrain(
      frameUv35,
      pxPerFrameUnit,
      uGrainSize,
      clump,
      highIsoBoost,
      bwMix,
      chromaEnable,
      slideMix
    );

    float l = luma(col);
    vec3 lumaEnv = filmGrainEnvelope(vec3(l), slideMix, highIsoBoost);
    vec3 chanEnv = filmGrainEnvelope(col, slideMix, highIsoBoost);
    vec3 env = mix(lumaEnv, chanEnv, 0.35 * (1.0 - bwMix));

    float shapedGrain = safePow(uGrain, 0.92) / (1.0 + uGrain * 0.18);
    float baseAmp = mix(0.105, 0.118, bwMix);
    vec3 grainDelta = grainVec * (shapedGrain * baseAmp) * env;

    // Exact odd-function soft bounding inside (0, 1): clamped ratio avoids exp() NaN overflow on ANGLE/GLES
    vec3 m = min(col, 1.0 - col);
    vec3 safeM = max(m, vec3(1e-4));
    vec3 ratio = clamp(grainDelta / safeM, vec3(-12.0), vec3(12.0));
    vec3 safeDelta = mix(vec3(0.0), safeM * tanh(ratio), step(vec3(1e-4), m));
    col = clamp(col + safeDelta, 0.0, 1.0);
  }

  col = mix(rawOrigSrgb, clamp(col, 0.0, 1.0), clamp(uLookStrength, 0.0, 1.0));
  fragColor = vec4(col, 1.0);
}
