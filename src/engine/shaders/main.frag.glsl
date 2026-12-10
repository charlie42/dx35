#version 300 es
precision highp float;
precision highp sampler3D;

in vec2 vUv;
uniform sampler2D uImage;
uniform sampler2D uBlurNear;   // Tight inner emulsion/base scatter + graded local luma (unit 1)
uniform sampler3D uLut;        // User custom .cube or HaldCLUT 3D LUT (unit 2)
uniform sampler3D uFilmLut;    // Built-in datasheet-baked 33^3 spectral film LUT (unit 3)
uniform sampler2D uBlurWide;   // Broad outer halation halo + wide graded luma (unit 4)

uniform int uHasLut;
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
  return max(oklabToLinearSrgb(lab), vec3(0.0));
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
  // Apply only the bounded inhibition delta onto unclamped logE so saturated colors never collapse
  // or jump discontinuously when dirStrength crosses 1e-4 or mask reaches 0.
  float lum = luma(max(lin, vec3(0.0)));
  float mask = smoothstep(0.015, 0.14, lum) * (1.0 - smoothstep(0.68, 1.35, lum));
  vec3 delta = inhibited - diff;
  vec3 outLog = logE + delta * mask;
  return max(exp2(outLog) - vec3(flareFloor), vec3(0.0));
}

/**
 * Smooth HDR peak convergence: exact identity on [0, 1]^3; smoothly rolls off >1.0 linear
 * values toward creamy white so pushed highlights & halation never hard-clip into neon patches.
 */
vec3 convergeHdrPeaks(vec3 lin) {
  float peak = max(lin.r, max(lin.g, lin.b));
  if (peak <= 1.0) return lin;
  float overflow = peak - 1.0;
  float desat = overflow / (overflow + 1.25);
  return mix(lin / peak, vec3(1.0), desat);
}

/**
 * Smooth hyperbolic film shoulder:
 * - Exact identity on [0, 1] when no film stock is active (00 Original is bit-exact).
 * - When a baked datasheet LUT is active, uses a high pre-LUT knee (0.94..1.0) so normal
 *   [0, 1] highlights reach the datasheet's native H&D shoulder while +EV pushes roll off smoothly.
 */
vec3 applyFilmicShoulder(vec3 lin, float strength, int hasFilmLut) {
  if (hasFilmLut == 0 || strength <= 1e-4) {
    return convergeHdrPeaks(lin);
  }
  float knee = mix(1.0, 0.94, clamp(strength, 0.0, 1.0));
  vec3 excess = max(lin - vec3(knee), vec3(0.0));
  float headroom = 0.45;
  vec3 compressed = vec3(knee) + excess / (1.0 + excess / headroom);
  vec3 outLin = mix(lin, compressed, step(vec3(knee), lin));
  return convergeHdrPeaks(outLin);
}

vec3 applyHslBands(vec3 srgb) {
  vec3 hsl = rgbToHsl(clamp(srgb, 0.0, 1.0));
  if (hsl.y < 0.015) return srgb;

  const float centers[8] = float[](
    0.0 / 360.0, 30.0 / 360.0, 60.0 / 360.0, 120.0 / 360.0,
    180.0 / 360.0, 230.0 / 360.0, 275.0 / 360.0, 320.0 / 360.0
  );
  const float widths[8] = float[](
    34.0 / 360.0, 32.0 / 360.0, 42.0 / 360.0, 58.0 / 360.0,
    52.0 / 360.0, 50.0 / 360.0, 45.0 / 360.0, 42.0 / 360.0
  );

  float dHue = 0.0;
  float dSat = 0.0;
  float dDen = 0.0;

  for (int i = 0; i < 8; i++) {
    float dist = abs(hsl.x - centers[i]);
    dist = min(dist, 1.0 - dist);
    float w = 1.0 - smoothstep(0.0, widths[i], dist);
    w = w * w * (3.0 - 2.0 * w);
    dHue += uHsl[i].x * w;
    dSat += uHsl[i].y * w;
    dDen += uHsl[i].z * w;
  }

  if (abs(uSkinTone) > 1e-4) {
    float skinDist = abs(hsl.x - (24.0 / 360.0));
    skinDist = min(skinDist, 1.0 - skinDist);
    float sw = 1.0 - smoothstep(0.0, 28.0 / 360.0, skinDist);
    sw *= smoothstep(0.12, 0.45, hsl.z) * (1.0 - smoothstep(0.80, 0.96, hsl.z));
    dHue += uSkinTone * 0.14 * sw;
    dDen -= uSkinTone * 0.08 * sw;
  }

  float satMask = smoothstep(0.03, 0.18, hsl.y);
  hsl.x = fract(hsl.x + dHue * (24.0 / 360.0) * satMask);
  hsl.y = clamp(hsl.y * (1.0 + dSat * 0.85), 0.0, 1.0);
  float lumScale = 1.0 - dDen * 0.28 * satMask * (1.0 - smoothstep(0.82, 0.99, hsl.z));
  hsl.z = clamp(hsl.z * lumScale, 0.0, 1.0);

  return hslToRgb(hsl);
}

// High-quality 2D/1D hashes for discrete Poisson/Boolean silver-halide crystal simulation
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

/**
 * Spatial Poisson Boolean crystal layer (Newson-Delon-Gousseau inspired).
 * Analytically zero-mean centered across all softness values so neither B&W nor C-41 R/G/B
 * dye clouds introduce luminance darkening or color-cast drift.
 * Returns (zeroMeanOpticalDensity, nearestCrystalOffsetX, nearestCrystalOffsetY).
 */
vec3 poissonCrystalLayer(vec2 p, float softness, float seed) {
  vec2 cell = floor(p);
  vec2 f = fract(p);

  float sClamped = clamp(softness, 0.0, 1.0);
  float alpha = mix(0.42, 0.08, sClamped);

  float trans = 1.0;
  float minDist = 10.0;
  vec2 nearestOff = vec2(0.0);

  for (int oy = -1; oy <= 1; oy++) {
    for (int ox = -1; ox <= 1; ox++) {
      vec2 g = vec2(float(ox), float(oy));
      vec2 id = cell + g;

      // Poisson-like occupancy: 18% empty, 57% single crystal, 25% clustered doublet (lambda = 1.07)
      float occ = hash12(id + vec2(seed * 11.3, 53.7));
      if (occ < 0.18) continue;

      int count = occ > 0.75 ? 2 : 1;
      for (int k = 0; k < 2; k++) {
        if (k >= count) break;
        float ks = seed + float(k) * 19.7;
        vec2 rnd = hash22(id + vec2(ks * 17.3, ks * 31.7));
        vec2 center = g + 0.06 + rnd * 0.88;
        vec2 diff = center - f;

        float angle = hash12(id + vec2(ks * 5.1, 11.9)) * 6.283185;
        float ca = cos(angle);
        float sa = sin(angle);
        vec2 rdiff = vec2(ca * diff.x - sa * diff.y, (sa * diff.x + ca * diff.y) * 1.32);
        float d = length(rdiff);

        if (d < minDist) {
          minDist = d;
          nearestOff = diff;
        }

        float rSize = mix(0.26, 0.62, hash12(id + vec2(43.1 + ks, 9.2)));
        float inner = rSize * alpha;
        float cov = 1.0 - smoothstep(inner, rSize, d);
        float opacity = mix(0.24, 0.66, hash12(id + vec2(13.7, 71.3 + ks)));
        trans *= (1.0 - cov * opacity);
      }
    }
  }

  // Exact analytical Campbell-theorem mean E[1 - trans] for lambda = 1.07, aspect = 1.32,
  // rSize ~ U(0.26, 0.62), opacity ~ U(0.24, 0.66), smoothstep disk integral C(alpha) = 0.3 + 0.4a + 0.3a^2.
  // Negated so dense crystals darken (-) and clear gaps lighten (+) with E[density] = 0.
  float covFactor = 0.3 + 0.4 * alpha + 0.3 * alpha * alpha;
  float expectedMean = 1.0 - exp(-0.23423 * covFactor);
  float density = expectedMean - (1.0 - trans);
  return vec3(density * 2.25, nearestOff.x, nearestOff.y);
}

/**
 * 3-population physical silver-halide / C-41 dye-cloud grain generator
 * rotated at irrational angles (0 deg, +37 deg, -23 deg) for completely organic film texture.
 */
vec3 physicalFilmGrain(vec2 uv35mm, float clump, float softness, float highIsoBoost) {
  const mat2 rot37 = mat2(0.7986, -0.6018, 0.6018, 0.7986);
  const mat2 rotN23 = mat2(0.9205, 0.3907, -0.3907, 0.9205);

  vec3 pop1 = poissonCrystalLayer(uv35mm, softness, 1.0);

  float pop2Weight = mix(0.26, 0.56, clamp(clump * 0.65 + highIsoBoost * 0.50, 0.0, 1.0));
  vec3 pop2 = poissonCrystalLayer(
    (rot37 * uv35mm) * mix(0.58, 0.46, highIsoBoost) + vec2(19.3, 47.1),
    softness * 0.88,
    7.0
  );

  vec3 pop3 = poissonCrystalLayer(
    (rotN23 * uv35mm) * 1.48 + vec2(83.2, 17.9),
    min(softness * 1.05, 1.0),
    13.0
  );

  float combined =
    pop1.x * (0.68 - pop2Weight * 0.25) +
    pop2.x * pop2Weight +
    pop3.x * (0.28 - highIsoBoost * 0.08);

  if (highIsoBoost > 1e-4) {
    // Organic clustered high-ISO grain without harsh 1-bit salt-and-pepper clipping
    float clumped = tanh(combined * 1.15) * 0.92;
    combined = mix(combined, clumped, highIsoBoost * 0.55);
  }

  vec2 jitter = mix(pop1.yz, pop2.yz, highIsoBoost * 0.45);
  return vec3(combined, jitter);
}

/**
 * Resolution-invariant per-channel optical emulsion PSF (Modulation Transfer Function):
 * Normalized to a 35mm reference long edge (1600px) so MTF scatter matches across all
 * image resolutions and orientations.
 */
vec3 sampleOpticalEmulsion(sampler2D img, vec2 uv, vec2 imgSize, float mtf, int isBW) {
  vec3 center = texture(img, uv).rgb;
  if (mtf < 0.01) return center;

  float longEdge = max(imgSize.x, imgSize.y);
  vec2 refPx = vec2(1.0 / 1600.0) * (longEdge / max(imgSize, vec2(1.0)));
  float rBase = 0.55 + mtf * 1.35;

  if (isBW == 1) {
    vec2 o = refPx * rBase;
    vec3 blur = (
      texture(img, clamp(uv + vec2( o.x,  o.y), 0.0, 1.0)).rgb +
      texture(img, clamp(uv + vec2(-o.x,  o.y), 0.0, 1.0)).rgb +
      texture(img, clamp(uv + vec2( o.x, -o.y), 0.0, 1.0)).rgb +
      texture(img, clamp(uv + vec2(-o.x, -o.y), 0.0, 1.0)).rgb
    ) * 0.25;
    return mix(center, blur, clamp(mtf * 0.58, 0.0, 0.52));
  }

  vec2 oR = refPx * (rBase * 1.35);
  vec2 oG = refPx * (rBase * 0.85);
  vec2 oB = refPx * (rBase * 0.45);

  float rBlur = (
    texture(img, clamp(uv + vec2( oR.x,  oR.y), 0.0, 1.0)).r +
    texture(img, clamp(uv + vec2(-oR.x,  oR.y), 0.0, 1.0)).r +
    texture(img, clamp(uv + vec2( oR.x, -oR.y), 0.0, 1.0)).r +
    texture(img, clamp(uv + vec2(-oR.x, -oR.y), 0.0, 1.0)).r
  ) * 0.25;

  float gBlur = (
    texture(img, clamp(uv + vec2( oG.x,  oG.y), 0.0, 1.0)).g +
    texture(img, clamp(uv + vec2(-oG.x,  oG.y), 0.0, 1.0)).g +
    texture(img, clamp(uv + vec2( oG.x, -oG.y), 0.0, 1.0)).g +
    texture(img, clamp(uv + vec2(-oG.x, -oG.y), 0.0, 1.0)).g
  ) * 0.25;

  float bBlur = (
    texture(img, clamp(uv + vec2( oB.x,  oB.y), 0.0, 1.0)).b +
    texture(img, clamp(uv + vec2(-oB.x,  oB.y), 0.0, 1.0)).b +
    texture(img, clamp(uv + vec2( oB.x, -oB.y), 0.0, 1.0)).b +
    texture(img, clamp(uv + vec2(-oB.x, -oB.y), 0.0, 1.0)).b
  ) * 0.25;

  return vec3(
    mix(center.r, rBlur, clamp(mtf * 0.62, 0.0, 0.56)),
    mix(center.g, gBlur, clamp(mtf * 0.44, 0.0, 0.42)),
    mix(center.b, bBlur, clamp(mtf * 0.26, 0.0, 0.26))
  );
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

  // Anchor 35mm grain layout identically between preview and full-res export
  float longEdgeImg = max(uImageSize.x, uImageSize.y);
  float longEdgeOut = max(uResolution.x, uResolution.y);
  vec2 aspectNorm = uImageSize / max(longEdgeImg, 1.0);
  float grainFreq = 720.0 / max(uGrainSize, 0.45);
  vec2 uv35mm = (vUv * aspectNorm) * grainFreq;

  // Softly damp sub-pixel aliasing contrast on small preview viewports without shifting crystal layout
  float nyquistRatio = grainFreq / max(longEdgeOut, 1.0);
  float previewAliasingDamp = 1.0 / (1.0 + max(nyquistRatio - 0.95, 0.0) * 0.32);

  float clump = clamp(uFilmGrainClump, 0.0, 1.0);
  float sizeFactor = smoothstep(1.05, 2.15, uGrainSize);
  float clumpFactor = smoothstep(0.45, 0.95, clump);
  float highIsoBoost =
    smoothstep(0.28, 0.85, uGrain) *
    clamp(sizeFactor * 0.70 + clumpFactor * 0.55, 0.0, 1.0);
  float crystalSoftness = clamp(
    (uFilmIsBW == 1 ? mix(0.32, 0.24, clump) : mix(0.54, 0.38, clump)) + max(nyquistRatio - 1.15, 0.0) * 0.18,
    0.16,
    0.92
  );

  vec3 grainInfo = vec3(0.0);
  vec2 sampleUv = rawUv;

  if (uGrain > 1e-4) {
    grainInfo = physicalFilmGrain(uv35mm, clump, crystalSoftness, highIsoBoost);

    // Grain-driven stochastic edge breakup in output space, mapped cleanly through geometry warp
    float breakupStrength = uGrain * (0.12 + 0.34 * highIsoBoost) * (uFilmIsBW == 1 ? 1.0 : 0.45);
    vec2 cellStepUv = (1.0 / max(grainFreq, 1.0)) / max(aspectNorm, vec2(0.001));
    vec2 jitteredOutUv = clamp(
      imgUv + vec2(grainInfo.y, -grainInfo.z) * cellStepUv * breakupStrength,
      vec2(0.0),
      vec2(1.0)
    );
    float jInBounds = 1.0;
    vec2 jRawUv = mapGeometryUv(
      jitteredOutUv,
      uCropRect,
      uGeoInvMat,
      uGeoNormSize,
      uGeoDistortion,
      uGeoRotate90,
      uGeoFlip,
      jInBounds
    );
    sampleUv = jInBounds > 0.5 ? jRawUv : rawUv;
  }

  // Per-layer optical emulsion MTF scatter (sampled in raw texture space using uRawImageSize)
  float effectiveMtf = clamp(uFilmMtf + highIsoBoost * 0.10 * uGrain, 0.0, 1.0);
  vec3 sampledSrgb = sampleOpticalEmulsion(uImage, sampleUv, uRawImageSize, effectiveMtf, uFilmIsBW);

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

  // 5. Perceptual Highlights & Shadows (masks computed on perceptual sRGB-like luminance)
  float linLum = max(luma(lin), 0.0);
  float pLum = safePow(linLum, 1.0 / 2.2);
  if (abs(uHighlights) > 1e-4) {
    float hiMask = smoothstep(0.45, 0.96, pLum);
    lin *= exp2(uHighlights * 0.95 * hiMask);
  }
  if (abs(uShadows) > 1e-4) {
    float shMask = safePow(1.0 - clamp(pLum, 0.0, 1.0), 2.4);
    lin *= exp2(uShadows * 1.10 * shMask);
  }

  // Save tone-matched pre-shoulder luminance (exact match to EXTRACT_FRAGMENT alpha)
  float gradedPreL = dot(linearToSrgb(clamp(lin, 0.0, 1.0)), uExtractLumaWeights);

  // Sample dual-scale blur buffers only when needed
  vec4 blurNear = vec4(0.0, 0.0, 0.0, gradedPreL);
  vec4 blurWide = vec4(0.0, 0.0, 0.0, gradedPreL);
  if (uHalation > 1e-4 || abs(uClarity) > 1e-4 || (uHasFilmLut == 1 && uFilmStrength > 0.25)) {
    blurNear = texture(uBlurNear, vUv);
    blurWide = texture(uBlurWide, vUv);
  }

  // 5b. Pre-emulsion Physical Halation (tight hot core re-exposes linear emulsion BEFORE shoulder)
  vec3 innerHaloEnergy = vec3(0.0);
  vec3 outerHaloEnergy = vec3(0.0);
  if (uHalation > 1e-4) {
    if (uFilmIsBW == 1) {
      float nearBw = dot(blurNear.rgb, uFilmBwWeights);
      float wideBw = dot(blurWide.rgb, uFilmBwWeights);
      innerHaloEnergy = vec3(nearBw) * uFilmHalationTint;
      outerHaloEnergy = vec3(wideBw) * uFilmHalationTint;
      lin += (innerHaloEnergy * 0.42 + outerHaloEnergy * 0.24) * uHalation;
    } else {
      float nearEnergy = blurNear.r * 0.62 + blurNear.g * 0.30 + blurNear.b * 0.08;
      float wideEnergy = blurWide.r * 0.72 + blurWide.g * 0.22 + blurWide.b * 0.06;
      vec3 innerTint = mix(uFilmHalationTint, vec3(1.0, 0.44, 0.05), 0.35);
      vec3 outerTint = uFilmHalationTint * vec3(1.0, 0.48, 0.22);
      innerHaloEnergy = innerTint * nearEnergy;
      outerHaloEnergy = outerTint * wideEnergy;
      lin += (innerHaloEnergy * 0.44 + outerHaloEnergy * 0.20) * uHalation;
    }
  }

  // 5c. Smooth Filmic Shoulder (exact identity on [0,1] when no film stock active)
  lin = applyFilmicShoulder(lin, uFilmStrength, uHasFilmLut);

  // 5d. Chemical DIR Coupler Color Purity (works both with film stocks and standalone)
  if (uFilmIsBW == 0 && uFilmDirStrength > 1e-4) {
    lin = applyDirCouplers(lin, uFilmDirStrength);
  }

  // 6. Real Datasheet Spectral Film Emulation Pipeline (33^3 Spectral 3D LUT)
  if (uHasFilmLut == 1 && uFilmStrength > 1e-4) {
    vec3 preLin = lin;

    // Zero-DC-offset Mackie/Eberhard chemical edge adjacency in midtones
    if (uFilmStrength > 0.25) {
      float edge = gradedPreL - blurNear.a;
      float adjMask = smoothstep(0.08, 0.35, gradedPreL) * (1.0 - smoothstep(0.68, 0.94, gradedPreL));
      float adjGain = exp2(clamp(edge * 0.32 * uFilmStrength * adjMask, -0.18, 0.18));
      preLin *= adjGain;
    }

    if (abs(uFilmWarmth) > 1e-4 && uFilmIsBW == 0) {
      preLin = applyWhiteBalance(preLin, uFilmWarmth * 0.42, uFilmWarmth * -0.04);
    }
    if (abs(uFilmCharacter) > 1e-4) {
      float pushGamma = max(1.0 + uFilmCharacter * 0.26, 0.55);
      preLin = 0.184 * safePow3(max(preLin / 0.184, vec3(1e-6)), vec3(pushGamma));
    }

    vec3 preSrgb = linearToSrgb(convergeHdrPeaks(preLin));
    vec3 filmSrgb = sampleLut3D(uFilmLut, uFilmLutSize, preSrgb);

    if (uFilmIsBW == 1 && abs(uFilmWarmth) > 1e-4) {
      vec3 paperTint = vec3(
        1.0 + uFilmWarmth * 0.055,
        1.0 + uFilmWarmth * 0.018,
        1.0 - uFilmWarmth * 0.065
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

  // 7. Subtractive Color Density (perceptual OKLab)
  if (uFilmIsBW == 0 || uFilmStrength < 0.99) {
    lin = applySubtractiveDensity(lin, uDensity);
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

  // 9. Vibrance & Global Saturation
  if (abs(uVibrance) > 1e-4 || abs(uSaturation) > 1e-4) {
    float lum = luma(col);
    float mx = max(max(col.r, col.g), col.b);
    float mn = min(min(col.r, col.g), col.b);
    float sat = mx > 1e-4 ? (mx - mn) / mx : 0.0;
    float vibScale = 1.0 + uVibrance * 0.55 * (1.0 - sat);
    float satScale = 1.0 + uSaturation * 0.85;
    col = clamp(mix(vec3(lum), col, max(vibScale * satScale, 0.0)), 0.0, 1.0);
  }

  // 10. 8-Band Selective HSL + Per-Hue Density
  col = applyHslBands(col);

  // 11. 3-Way Color Balance
  {
    float l = luma(col);
    float shW = safePow(1.0 - smoothstep(0.0, 0.58, l), 1.6);
    float hiW = safePow(smoothstep(0.38, 1.0, l), 1.6);
    float midW = max(1.0 - shW - hiW, 0.0);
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

  // 14. Physical 3-Population Poisson Silver-Halide / C-41 Dye-Cloud Grain (Beer-Lambert Log-Density)
  if (uGrain > 1e-4) {
    float baseGrain = grainInfo.x;

    vec3 grainVec;
    if (uFilmIsBW == 1) {
      grainVec = vec3(baseGrain);
    } else {
      vec3 gR = poissonCrystalLayer(uv35mm * 0.88 + vec2(7.3, 13.1), min(mix(0.56, 0.40, clump) + max(nyquistRatio - 1.15, 0.0) * 0.18, 0.94), 19.0);
      vec3 gB = poissonCrystalLayer(uv35mm * 0.72 + vec2(29.7, 5.4), min(mix(0.68, 0.50, clump) + max(nyquistRatio - 1.15, 0.0) * 0.18, 0.96), 29.0);
      grainVec = vec3(
        mix(baseGrain, gR.x, 0.30),
        baseGrain,
        mix(baseGrain, gB.x, 0.42)
      );
    }

    float l = luma(col);
    float densityEnvelope;
    if (uFilmIsSlide == 1) {
      float sh = smoothstep(0.005, 0.10, l);
      float hi = 1.0 - smoothstep(0.55, 0.94, l);
      densityEnvelope = 0.16 + 0.84 * (sh * hi);
    } else {
      float sh = smoothstep(mix(0.025, 0.010, highIsoBoost), mix(0.24, 0.12, highIsoBoost), l);
      float hi = 1.0 - smoothstep(0.74, 0.99, l);
      densityEnvelope = mix(0.18, 0.28, highIsoBoost) + mix(0.82, 0.72, highIsoBoost) * (sh * hi);
    }

    // Subtle negative-to-print polarity without biasing average midtone luminance
    vec3 asymGrain = mix(
      grainVec * mix(1.0, 1.06, smoothstep(0.22, 0.72, l)),
      grainVec * mix(0.98, 0.94, smoothstep(0.45, 0.90, l)),
      step(vec3(0.0), grainVec)
    );

    float strengthScale = (uFilmIsBW == 1
      ? mix(0.92, 1.04, highIsoBoost)
      : mix(0.88, 1.02, highIsoBoost)) * previewAliasingDamp;

    // Gentle compression at top of slider prevents salt-and-pepper clipping on high-ISO stocks
    float shapedGrain = uGrain / (1.0 + uGrain * 0.35);
    vec3 grainDelta = asymGrain * shapedGrain * strengthScale * densityEnvelope;
    vec3 colLin = srgbToLinear(col);
    // Softly bound extreme spikes and apply log-normal bias correction to keep average luminance neutral
    vec3 boundedStop = tanh(grainDelta * 1.45) * 1.12;
    float approxSigma = shapedGrain * strengthScale * densityEnvelope * (uFilmIsBW == 1 ? 0.24 : 0.20) * 1.45;
    float logNormalBias = 0.34657 * approxSigma * approxSigma;
    vec3 modulatedLin = colLin * exp2(boundedStop - logNormalBias);
    vec3 modulatedSrgb = linearToSrgb(modulatedLin);
    vec3 fogGrain = tanh(grainDelta * 1.15) * 0.20 * (1.0 - smoothstep(0.0, 0.22, l));
    col = clamp(modulatedSrgb + fogGrain, 0.0, 1.0);
  }

  // 15. Natural Optical Lens Vignette (linear-light cos^4 falloff, diagonal-normalized for aspect parity)
  if (uVignette > 1e-4) {
    vec2 aspectVec = vec2(uImageSize.x / max(uImageSize.y, 1.0), 1.0);
    float halfDiag = length(aspectVec * 0.5);
    vec2 d = ((vUv - 0.5) * aspectVec) / max(halfDiag, 1e-4);
    float r2 = dot(d, d);
    float cos4 = 1.0 / ((1.0 + r2 * 0.72) * (1.0 + r2 * 0.72));
    float vigLin = mix(1.0, cos4, uVignette * 0.92);
    col = linearToSrgb(srgbToLinear(col) * vigLin);
  }

  col = mix(rawOrigSrgb, clamp(col, 0.0, 1.0), clamp(uLookStrength, 0.0, 1.0));
  fragColor = vec4(col, 1.0);
}
