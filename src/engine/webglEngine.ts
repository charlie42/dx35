import { FILM_STOCKS } from './filmStocks';
import { HSL_BAND_ORDER, type EditState, type Lut3D } from '../types/editor';

const VERTEX_SHADER = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const EXTRACT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uImage;
uniform float uHalationThreshold;
uniform float uExposure;
out vec4 fragColor;

vec3 safePow3(vec3 x, vec3 y) {
  return pow(max(x, vec3(1e-6)), y);
}

vec3 srgbToLinear(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  return mix(cl / 12.92, safePow3((cl + 0.055) / 1.055, vec3(2.4)), step(0.04045, cl));
}

void main() {
  vec3 srgb = texture(uImage, vec2(vUv.x, 1.0 - vUv.y)).rgb;
  vec3 lin = srgbToLinear(srgb) * exp2(uExposure * 0.65);
  float lum = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  float excess = max(lum - uHalationThreshold, 0.0) / max(1.0 - uHalationThreshold, 0.05);
  vec3 bright = lin * smoothstep(0.0, 1.0, excess);
  fragColor = vec4(bright, clamp(dot(srgb, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0));
}
`;

const BLUR_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
out vec4 fragColor;

void main() {
  const float w[5] = float[](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);
  vec4 acc = texture(uTex, vUv) * w[0];
  for (int i = 1; i < 5; i++) {
    vec2 off = uDir * float(i) * 1.75;
    acc += texture(uTex, vUv + off) * w[i];
    acc += texture(uTex, vUv - off) * w[i];
  }
  fragColor = acc;
}
`;

const MAIN_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler3D;

in vec2 vUv;
uniform sampler2D uImage;
uniform sampler2D uBlurTex;
uniform sampler3D uLut;        // User custom .cube or HaldCLUT 3D LUT (unit 2)
uniform sampler3D uFilmLut;    // Built-in datasheet-baked 33^3 spectral film LUT (unit 3)

uniform int uHasLut;
uniform float uLutStrength;
uniform float uLutSize;

uniform int uHasFilmLut;
uniform float uFilmLutSize;

uniform vec2 uResolution;
uniform vec2 uImageSize;
uniform int uShowOriginal;
uniform float uLookStrength;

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

// Film emulation
uniform float uFilmStrength;
uniform float uFilmCharacter;
uniform float uFilmWarmth;
uniform int uFilmIsBW;
uniform vec3 uFilmBwWeights;
uniform float uFilmGrainClump;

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

vec3 applyWhiteBalance(vec3 lin, float temp, float tint) {
  float rGain = exp2(temp * 0.42 + tint * 0.16);
  float gGain = exp2(-tint * 0.24);
  float bGain = exp2(-temp * 0.42 + tint * 0.16);
  vec3 balanced = lin * vec3(rGain, gGain, bGain);
  float lBefore = luma(lin) + 1e-5;
  float lAfter = luma(balanced) + 1e-5;
  return balanced * mix(1.0, lBefore / lAfter, 0.65);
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

// High-quality 2D/1D hashes for discrete Poisson/cellular silver-halide crystal simulation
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

// Discrete overlapping Poisson/Boolean cellular silver-halide crystal layer (Newson-Delon-Gousseau inspired).
// Returns (zeroMeanDensity, nearestCrystalOffsetX, nearestCrystalOffsetY)
// softness: 0.2 = crisp opaque B&W silver crystals; 0.7 = translucent C-41 color dye clouds
vec3 cellularCrystalLayer(vec2 p, float softness, float seed) {
  vec2 cell = floor(p);
  vec2 f = fract(p);

  float trans = 1.0; // Beer-Lambert multiplicative transmission through overlapping crystals
  float minDist = 10.0;
  vec2 nearestOff = vec2(0.0);

  for (int oy = -1; oy <= 1; oy++) {
    for (int ox = -1; ox <= 1; ox++) {
      vec2 g = vec2(float(ox), float(oy));
      vec2 id = cell + g;
      vec2 rnd = hash22(id + vec2(seed * 17.3, seed * 31.7));
      // Random crystal center jittered inside cell
      vec2 center = g + 0.12 + rnd * 0.76;
      vec2 diff = center - f;
      // Slight random crystal anisotropy (non-circular organic pebbles)
      float angle = hash12(id + vec2(seed * 5.1, 11.9)) * 6.283185;
      float ca = cos(angle);
      float sa = sin(angle);
      vec2 rdiff = vec2(ca * diff.x - sa * diff.y, (sa * diff.x + ca * diff.y) * 1.28);
      float d = length(rdiff);

      if (d < minDist) {
        minDist = d;
        nearestOff = diff;
      }

      // Random crystal radius & optical opacity
      float rSize = mix(0.28, 0.62, hash12(id + vec2(43.1 + seed, 9.2)));
      float inner = rSize * mix(0.55, 0.12, softness);
      float cov = 1.0 - smoothstep(inner, rSize, d);
      float opacity = mix(0.28, 0.68, hash12(id + vec2(13.7, 71.3 + seed)));
      trans *= (1.0 - cov * opacity);
    }
  }

  // Convert overlapping transmission to zero-mean optical density fluctuation
  // Empirical mean of (1.0 - trans) for these parameters is ~0.34
  float density = (1.0 - trans) - 0.34;
  return vec3(density * 2.15, nearestOff.x, nearestOff.y);
}

// Multi-population physical silver halide (B&W) or dye-cloud (C-41) generator
// Returns (signedGrainSignal, crystalJitterX, crystalJitterY)
vec3 physicalFilmGrain(vec2 uv35mm, float clump, float softness, float highIsoBoost) {
  const mat2 rot37 = mat2(0.7986, -0.6018, 0.6018, 0.7986);

  // Population 1: Primary discrete silver-halide crystals / dye clouds
  vec3 pop1 = cellularCrystalLayer(uv35mm, softness, 1.0);

  // Population 2: Larger irregular aggregated clumps (stronger on cubic B&W & pushed ISO 3200+)
  float pop2Weight = mix(0.24, 0.58, clamp(clump * 0.65 + highIsoBoost * 0.55, 0.0, 1.0));
  vec3 pop2 = cellularCrystalLayer((rot37 * uv35mm) * mix(0.62, 0.50, highIsoBoost) + vec2(19.3, 47.1), softness * 0.85, 7.0);

  float combined = pop1.x * (1.0 - pop2Weight * 0.55) + pop2.x * pop2Weight;

  // At pushed 3200/6400+, sharpen crystal-clump contrast into iconic popcorn silver aggregates
  if (highIsoBoost > 1e-4) {
    float popcorn = sign(combined) * safePow(abs(combined), 0.84) * 1.22;
    combined = mix(combined, popcorn, highIsoBoost * 0.75);
  }

  // Return grain signal + nearest crystal vector for grain-scale stochastic edge breakup
  vec2 jitter = mix(pop1.yz, pop2.yz, highIsoBoost * 0.45);
  return vec3(combined, jitter);
}

vec3 sampleLut3D(sampler3D lut, float size, vec3 srgb) {
  float scale = (size - 1.0) / max(size, 1.0);
  float offset = 0.5 / max(size, 1.0);
  vec3 coord = clamp(srgb, 0.0, 1.0) * scale + offset;
  return texture(lut, coord).rgb;
}

void main() {
  vec2 imgUv = vec2(vUv.x, 1.0 - vUv.y);
  vec3 rawOrigSrgb = texture(uImage, imgUv).rgb;

  if (uShowOriginal == 1) {
    fragColor = vec4(rawOrigSrgb, 1.0);
    return;
  }

  // Precompute normalized 35mm grain coordinates + physical crystal sample so the image itself
  // can undergo grain-scale stochastic edge breakup & gelatin MTF micro-diffusion!
  float longEdge = max(uImageSize.x, uImageSize.y);
  vec2 aspectNorm = uImageSize / max(longEdge, 1.0);
  float grainFreq = 2150.0 / max(uGrainSize, 0.5);
  vec2 uv35mm = (vUv * aspectNorm) * grainFreq;
  float clump = clamp(uFilmGrainClump, 0.12, 1.0);
  float highIsoBoost = smoothstep(0.50, 0.95, uGrain) * smoothstep(1.35, 2.75, uGrainSize);
  float crystalSoftness = uFilmIsBW == 1 ? mix(0.28, 0.14, clump) : 0.62;

  vec3 grainInfo = vec3(0.0);
  vec3 sampledSrgb = rawOrigSrgb;

  if (uGrain > 1e-4) {
    grainInfo = physicalFilmGrain(uv35mm, clump, crystalSoftness, highIsoBoost);

    // 1) Grain-driven stochastic edge breakup: sample source photo near the crystal's cell center
    // so crisp digital lines physically fracture into silver-grain edges on pushed/high-ISO film!
    float breakupStrength = uGrain * (0.18 + 0.68 * highIsoBoost) * (uFilmIsBW == 1 ? 1.0 : 0.55);
    vec2 cellStepUv = (1.0 / grainFreq) / max(aspectNorm, vec2(0.001));
    vec2 jitterUv = clamp(imgUv + grainInfo.yz * cellStepUv * breakupStrength, vec2(0.0), vec2(1.0));
    sampledSrgb = texture(uImage, jitterUv).rgb;

    // 2) Narrow gelatin emulsion MTF micro-diffusion (erases harsh 1px smartphone digital sharpening
    // BEFORE crisp grain is applied, so subject edges feel optical while the grain stays sharp!)
    float mtfAmount = uGrain * (0.12 + 0.34 * highIsoBoost) * clamp(uFilmStrength + 0.35, 0.0, 1.0);
    if (mtfAmount > 0.02) {
      vec2 texel = (0.75 + highIsoBoost * 0.95) / max(uImageSize, vec2(1.0));
      vec3 mtfBlur = (
        texture(uImage, clamp(jitterUv + vec2( texel.x,  texel.y), 0.0, 1.0)).rgb +
        texture(uImage, clamp(jitterUv + vec2(-texel.x,  texel.y), 0.0, 1.0)).rgb +
        texture(uImage, clamp(jitterUv + vec2( texel.x, -texel.y), 0.0, 1.0)).rgb +
        texture(uImage, clamp(jitterUv + vec2(-texel.x, -texel.y), 0.0, 1.0)).rgb
      ) * 0.25;
      sampledSrgb = mix(sampledSrgb, mtfBlur, clamp(mtfAmount, 0.0, 0.52));
    }
  }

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

  // 3. Light Shaping mask
  float shapeEv = 0.0;
  if (uShapeEnabled == 1) {
    float mask = 0.0;
    vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
    vec2 d = (imgUv - uShapeCenter) * aspect;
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

  // 5. Highlights & Shadows
  float linLum = luma(lin);
  if (abs(uHighlights) > 1e-4) {
    float hiMask = smoothstep(0.25, 1.2, linLum);
    lin *= exp2(uHighlights * 0.85 * hiMask);
  }
  if (abs(uShadows) > 1e-4) {
    float shMask = safePow(1.0 - clamp(linLum, 0.0, 1.0), 2.2);
    lin *= exp2(uShadows * 0.95 * shMask);
  }

  // Soft shoulder protection
  lin = mix(lin, lin / (1.0 + max(lin - 0.85, vec3(0.0)) * 0.65), step(vec3(0.85), lin));

  // 6. Real Datasheet Spectral Film Emulation Pipeline (33^3 Baked Spectral 3D LUT)
  if (uHasFilmLut == 1 && uFilmStrength > 1e-4) {
    // Pre-emulsion Film Character (push/pull exposure-contrast tilt) + Scanner Warmth
    vec3 preLin = lin;
    if (abs(uFilmWarmth) > 1e-4 && uFilmIsBW == 0) {
      preLin = applyWhiteBalance(preLin, uFilmWarmth * 0.42, uFilmWarmth * -0.04);
    }
    if (abs(uFilmCharacter) > 1e-4) {
      // Pushing (+character) increases contrast & lifts mid-highs slightly; pulling softens
      float pushGamma = max(1.0 + uFilmCharacter * 0.24, 0.55);
      preLin = 0.184 * safePow3(max(preLin / 0.184, vec3(1e-6)), vec3(pushGamma));
    }
    vec3 preSrgb = linearToSrgb(preLin);
    vec3 filmSrgb = sampleLut3D(uFilmLut, uFilmLutSize, preSrgb);

    // Optional warm/cool silver paper tone shift for B&W stocks via Scanner Warmth
    if (uFilmIsBW == 1 && abs(uFilmWarmth) > 1e-4) {
      vec3 paperTint = vec3(1.0 + uFilmWarmth * 0.045, 1.0 + uFilmWarmth * 0.015, 1.0 - uFilmWarmth * 0.055);
      filmSrgb = clamp(filmSrgb * paperTint, 0.0, 1.0);
    }

    lin = mix(lin, srgbToLinear(filmSrgb), uFilmStrength);
  }

  // 7. Subtractive Color Density (perceptual OKLab)
  if (uFilmIsBW == 0 || uFilmStrength < 0.99) {
    lin = applySubtractiveDensity(lin, uDensity);
  }

  // 8. Convert to sRGB
  vec3 col = linearToSrgb(lin);

  // Clarity
  vec4 blurSample = texture(uBlurTex, vUv);
  if (abs(uClarity) > 1e-4) {
    float curL = luma(col);
    float blurL = blurSample.a;
    float detail = curL - blurL;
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

  // 13. Custom User 3D .cube / HaldCLUT LUT
  if (uHasLut == 1 && uLutStrength > 1e-4) {
    vec3 lutCol = sampleLut3D(uLut, uLutSize, col);
    col = mix(col, lutCol, uLutStrength);
  }

  // 14. Optical Halation
  if (uHalation > 1e-4) {
    vec3 halo = blurSample.rgb;
    vec3 halationGlow;
    if (uFilmIsBW == 1) {
      float bwHalo = dot(halo, uFilmBwWeights);
      halationGlow = vec3(bwHalo) * vec3(1.01, 1.005, 0.99);
    } else {
      halationGlow = vec3(halo.r * 1.35 + halo.g * 0.25, halo.g * 0.42 + halo.r * 0.18, halo.b * 0.08);
    }
    vec3 glowSrgb = linearToSrgb(halationGlow * uHalation * 0.72);
    col = 1.0 - (1.0 - col) * (1.0 - clamp(glowSrgb, 0.0, 0.75));
  }

  // 15. Physical Cellular Poisson Silver-Halide / C-41 Dye-Cloud Grain with Print Asymmetry
  if (uGrain > 1e-4) {
    float baseGrain = grainInfo.x;

    vec3 grainVec;
    if (uFilmIsBW == 1) {
      // Strictly monochromatic discrete silver crystals
      grainVec = vec3(baseGrain);
    } else {
      // C-41 dye clouds: green/magenta tightest, red slightly softer, blue/yellow noticeably larger & softer
      vec3 gR = cellularCrystalLayer(uv35mm * 0.92 + vec2(7.3, 13.1), 0.65, 13.0);
      vec3 gB = cellularCrystalLayer(uv35mm * 0.76 + vec2(29.7, 5.4), 0.75, 23.0);
      grainVec = vec3(
        mix(baseGrain, gR.x, 0.34),
        baseGrain,
        mix(baseGrain, gB.x, 0.44)
      );
    }

    float l = luma(col);
    // Negative-to-print asymmetric density response:
    // Dark crystal clumps punch crisply in midtones & upper-midtones, while deep shadows get softer fog texture
    float shadowMask = smoothstep(mix(0.02, 0.008, highIsoBoost), mix(0.22, 0.12, highIsoBoost), l);
    float highlightMask = 1.0 - smoothstep(0.76, 0.995, l);
    float densityEnvelope = mix(0.20, 0.30, highIsoBoost) + mix(0.80, 0.70, highIsoBoost) * (shadowMask * highlightMask);

    // Asymmetric silver print polarity: dark clumps slightly punchier than bright gaps in mid/high tones
    vec3 asymGrain = mix(
      grainVec * mix(1.0, 1.16, smoothstep(0.25, 0.75, l)),
      grainVec * mix(0.92, 0.78, smoothstep(0.45, 0.90, l)),
      step(vec3(0.0), grainVec)
    );

    float strengthScale = uFilmIsBW == 1
      ? mix(0.115, 0.225, highIsoBoost)
      : mix(0.082, 0.145, highIsoBoost);
    col = clamp(col + asymGrain * uGrain * strengthScale * densityEnvelope, 0.0, 1.0);
  }

  // 16. Optical Vignette
  if (uVignette > 1e-4) {
    vec2 d = (vUv - 0.5) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
    float r2 = dot(d, d);
    float vig = 1.0 - smoothstep(0.18, 1.05, r2) * uVignette * 0.72;
    col *= vig;
  }

  col = mix(rawOrigSrgb, clamp(col, 0.0, 1.0), clamp(uLookStrength, 0.0, 1.0));
  fragColor = vec4(col, 1.0);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to create WebGL shader');
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${info}`);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Failed to create WebGL program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`Program link error: ${info}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

function wheelToRgbBias(hueDeg: number, amount: number): [number, number, number] {
  if (amount <= 1e-4) return [0, 0, 0];
  const rad = (hueDeg * Math.PI) / 180;
  const r = Math.cos(rad);
  const g = Math.cos(rad - (2 * Math.PI) / 3);
  const b = Math.cos(rad + (2 * Math.PI) / 3);
  return [r * amount, g * amount, b * amount];
}

export class WebGLPhotoEngine {
  private gl: WebGL2RenderingContext;
  private canvas: HTMLCanvasElement;
  private vao: WebGLVertexArrayObject | null;
  private extractProg: WebGLProgram;
  private blurProg: WebGLProgram;
  private mainProg: WebGLProgram;

  private imageTex: WebGLTexture | null = null;
  private dummyLutTex: WebGLTexture | null = null;
  private lutTex: WebGLTexture | null = null;
  private lutSize = 2;

  private filmLutTex: WebGLTexture | null = null;
  private filmLutSize = 2;

  private blurFboA: WebGLFramebuffer | null = null;
  private blurTexA: WebGLTexture | null = null;
  private blurFboB: WebGLFramebuffer | null = null;
  private blurTexB: WebGLTexture | null = null;
  private blurW = 0;
  private blurH = 0;

  private imgWidth = 1;
  private imgHeight = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
      premultipliedAlpha: false,
    });
    if (!gl) {
      throw new Error('WebGL2 is required for real-time film emulation.');
    }
    this.gl = gl;
    this.vao = gl.createVertexArray();
    this.extractProg = createProgram(gl, VERTEX_SHADER, EXTRACT_FRAGMENT);
    this.blurProg = createProgram(gl, VERTEX_SHADER, BLUR_FRAGMENT);
    this.mainProg = createProgram(gl, VERTEX_SHADER, MAIN_FRAGMENT);
    this.dummyLutTex = this.createIdentityLut3D();
  }

  private createIdentityLut3D(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const data = new Uint8Array([
      0, 0, 0, 255,       255, 0, 0, 255,
      0, 255, 0, 255,     255, 255, 0, 255,
      0, 0, 255, 255,     255, 0, 255, 255,
      0, 255, 255, 255,   255, 255, 255, 255,
    ]);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 2, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return tex;
  }

  private uploadLut3DTexture(lut: Lut3D, unit: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.activeTexture(unit);
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const count = lut.size * lut.size * lut.size;
    const rgba = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      rgba[i * 4] = Math.round(lut.data[i * 3] * 255);
      rgba[i * 4 + 1] = Math.round(lut.data[i * 3 + 1] * 255);
      rgba[i * 4 + 2] = Math.round(lut.data[i * 3 + 2] * 255);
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

  public setImage(source: (HTMLImageElement | HTMLCanvasElement) & { width: number; height: number }): void {
    const gl = this.gl;
    if (this.imageTex) gl.deleteTexture(this.imageTex);

    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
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
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, uploadSource);

    this.imageTex = tex;
    this.imgWidth = w;
    this.imgHeight = h;
    this.ensureBlurBuffers(Math.max(64, Math.round(w / 4)), Math.max(64, Math.round(h / 4)));
  }

  public setLut(lut: Lut3D | null): void {
    const gl = this.gl;
    if (this.lutTex) {
      gl.deleteTexture(this.lutTex);
      this.lutTex = null;
      this.lutSize = 2;
    }
    if (!lut) return;
    this.lutTex = this.uploadLut3DTexture(lut, gl.TEXTURE2);
    this.lutSize = lut.size;
  }

  public setFilmLut(lut: Lut3D | null): void {
    const gl = this.gl;
    if (this.filmLutTex) {
      gl.deleteTexture(this.filmLutTex);
      this.filmLutTex = null;
      this.filmLutSize = 2;
    }
    if (!lut) return;
    this.filmLutTex = this.uploadLut3DTexture(lut, gl.TEXTURE3);
    this.filmLutSize = lut.size;
  }

  private ensureBlurBuffers(w: number, h: number): void {
    const targetW = Math.min(512, Math.max(64, w));
    const targetH = Math.min(512, Math.max(64, h));
    if (this.blurW === targetW && this.blurH === targetH && this.blurFboA && this.blurFboB) return;

    const gl = this.gl;
    if (this.blurFboA) gl.deleteFramebuffer(this.blurFboA);
    if (this.blurTexA) gl.deleteTexture(this.blurTexA);
    if (this.blurFboB) gl.deleteFramebuffer(this.blurFboB);
    if (this.blurTexB) gl.deleteTexture(this.blurTexB);

    const makeTarget = () => {
      const tex = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, targetW, targetH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo };
    };

    const a = makeTarget();
    const b = makeTarget();
    this.blurTexA = a.tex;
    this.blurFboA = a.fbo;
    this.blurTexB = b.tex;
    this.blurFboB = b.fbo;
    this.blurW = targetW;
    this.blurH = targetH;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  public render(state: EditState, showOriginal = false, targetWidth?: number, targetHeight?: number): void {
    if (!this.imageTex) return;
    const gl = this.gl;

    const outW = targetWidth ?? this.canvas.width;
    const outH = targetHeight ?? this.canvas.height;
    if (this.canvas.width !== outW || this.canvas.height !== outH) {
      this.canvas.width = outW;
      this.canvas.height = outH;
    }

    gl.bindVertexArray(this.vao);

    // --- Pass 1: Extract highlights & luminance ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurFboA);
    gl.viewport(0, 0, this.blurW, this.blurH);
    gl.useProgram(this.extractProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.uniform1i(gl.getUniformLocation(this.extractProg, 'uImage'), 0);
    gl.uniform1f(gl.getUniformLocation(this.extractProg, 'uHalationThreshold'), state.halationThreshold);
    gl.uniform1f(gl.getUniformLocation(this.extractProg, 'uExposure'), state.exposure);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // --- Pass 2: Separable Blur ---
    gl.useProgram(this.blurProg);
    const uTexLoc = gl.getUniformLocation(this.blurProg, 'uTex');
    const uDirLoc = gl.getUniformLocation(this.blurProg, 'uDir');
    gl.uniform1i(uTexLoc, 0);

    for (let pass = 0; pass < 2; pass++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurFboB);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.blurTexA);
      gl.uniform2f(uDirLoc, (1.0 + pass * 0.9) / this.blurW, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurFboA);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.blurTexB);
      gl.uniform2f(uDirLoc, 0.0, (1.0 + pass * 0.9) / this.blurH);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // --- Pass 3: Main Film Emulation & Grading Shader ---
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, outW, outH);
    const p = this.mainProg;
    gl.useProgram(p);

    // Unit 0: Source photo (sampler2D)
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.uniform1i(gl.getUniformLocation(p, 'uImage'), 0);

    // Unit 1: Blurred highlights/luma (sampler2D)
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.blurTexA);
    gl.uniform1i(gl.getUniformLocation(p, 'uBlurTex'), 1);

    // Unit 2: User custom .cube / HaldCLUT LUT (sampler3D)
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, this.lutTex ?? this.dummyLutTex);
    gl.uniform1i(gl.getUniformLocation(p, 'uLut'), 2);
    gl.uniform1i(gl.getUniformLocation(p, 'uHasLut'), this.lutTex ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(p, 'uLutStrength'), this.lutTex ? state.lutStrength : 0);
    gl.uniform1f(gl.getUniformLocation(p, 'uLutSize'), this.lutTex ? this.lutSize : 2);

    // Unit 3: Built-in datasheet spectral film LUT (sampler3D)
    const stock = FILM_STOCKS[state.filmStock];
    const hasFilm = state.filmStock !== 'none' && this.filmLutTex !== null;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_3D, hasFilm ? this.filmLutTex : this.dummyLutTex);
    gl.uniform1i(gl.getUniformLocation(p, 'uFilmLut'), 3);
    gl.uniform1i(gl.getUniformLocation(p, 'uHasFilmLut'), hasFilm ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(p, 'uFilmLutSize'), hasFilm ? this.filmLutSize : 2);

    gl.uniform2f(gl.getUniformLocation(p, 'uResolution'), outW, outH);
    gl.uniform2f(gl.getUniformLocation(p, 'uImageSize'), this.imgWidth, this.imgHeight);
    gl.uniform1i(gl.getUniformLocation(p, 'uShowOriginal'), showOriginal ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(p, 'uLookStrength'), state.lookStrength);

    // Exact `/restore` `dim` uniforms
    gl.uniform1i(gl.getUniformLocation(p, 'uDimEnabled'), state.restoreDim.enabled ? 1 : 0);
    gl.uniform3f(
      gl.getUniformLocation(p, 'uDimGains'),
      state.restoreDim.gains[0],
      state.restoreDim.gains[1],
      state.restoreDim.gains[2]
    );
    gl.uniform1f(gl.getUniformLocation(p, 'uDimK'), state.restoreDim.k);
    gl.uniform1f(gl.getUniformLocation(p, 'uDimB'), state.restoreDim.b);

    // Light & Tone
    gl.uniform1f(gl.getUniformLocation(p, 'uExposure'), state.exposure);
    gl.uniform1f(gl.getUniformLocation(p, 'uContrast'), state.contrast);
    gl.uniform1f(gl.getUniformLocation(p, 'uHighlights'), state.highlights);
    gl.uniform1f(gl.getUniformLocation(p, 'uShadows'), state.shadows);
    gl.uniform1f(gl.getUniformLocation(p, 'uWhiteCeiling'), state.whiteCeiling);
    gl.uniform1f(gl.getUniformLocation(p, 'uBlackFloor'), state.blackFloor);
    gl.uniform1f(gl.getUniformLocation(p, 'uClarity'), state.clarity);

    // Color
    gl.uniform1f(gl.getUniformLocation(p, 'uTemp'), state.temperature);
    gl.uniform1f(gl.getUniformLocation(p, 'uTint'), state.tint);
    gl.uniform1f(gl.getUniformLocation(p, 'uDensity'), state.density);
    gl.uniform1f(gl.getUniformLocation(p, 'uSaturation'), state.saturation);
    gl.uniform1f(gl.getUniformLocation(p, 'uVibrance'), state.vibrance);
    gl.uniform1f(gl.getUniformLocation(p, 'uSkinTone'), state.skinTone);

    // 3-Way Color Balance
    const shBias = wheelToRgbBias(state.shadowTone.hue, state.shadowTone.amount);
    const midBias = wheelToRgbBias(state.midtoneTone.hue, state.midtoneTone.amount);
    const hiBias = wheelToRgbBias(state.highlightTone.hue, state.highlightTone.amount);
    gl.uniform3f(gl.getUniformLocation(p, 'uShadowTint'), shBias[0], shBias[1], shBias[2]);
    gl.uniform3f(gl.getUniformLocation(p, 'uMidtoneTint'), midBias[0], midBias[1], midBias[2]);
    gl.uniform3f(gl.getUniformLocation(p, 'uHighlightTint'), hiBias[0], hiBias[1], hiBias[2]);

    // 8-band HSL + Density
    const hslFlat = new Float32Array(8 * 3);
    HSL_BAND_ORDER.forEach((key, idx) => {
      const band = state.hsl[key];
      hslFlat[idx * 3] = band.hue;
      hslFlat[idx * 3 + 1] = band.sat;
      hslFlat[idx * 3 + 2] = band.density;
    });
    const hslLoc = gl.getUniformLocation(p, 'uHsl[0]') ?? gl.getUniformLocation(p, 'uHsl');
    if (hslLoc) gl.uniform3fv(hslLoc, hslFlat);

    // Film dynamics
    const effectiveFilmStrength = hasFilm ? state.filmStrength : 0;
    gl.uniform1f(gl.getUniformLocation(p, 'uFilmStrength'), effectiveFilmStrength);
    gl.uniform1f(gl.getUniformLocation(p, 'uFilmCharacter'), state.filmCharacter);
    gl.uniform1f(gl.getUniformLocation(p, 'uFilmWarmth'), state.filmWarmth);
    gl.uniform1i(gl.getUniformLocation(p, 'uFilmIsBW'), stock.isBW ? 1 : 0);
    gl.uniform3f(gl.getUniformLocation(p, 'uFilmBwWeights'), stock.bwWeights[0], stock.bwWeights[1], stock.bwWeights[2]);
    gl.uniform1f(gl.getUniformLocation(p, 'uFilmGrainClump'), stock.grainClump);

    // Optics
    const totalHalation = Math.min(1.0, state.halation + stock.baseHalation * effectiveFilmStrength * 0.45);
    const totalGrain = Math.min(1.0, state.grain + stock.baseGrain * effectiveFilmStrength * 0.45);
    gl.uniform1f(gl.getUniformLocation(p, 'uHalation'), totalHalation);
    gl.uniform1f(gl.getUniformLocation(p, 'uGrain'), totalGrain);
    gl.uniform1f(gl.getUniformLocation(p, 'uGrainSize'), state.grainSize);
    gl.uniform1f(gl.getUniformLocation(p, 'uVignette'), state.vignette);

    // Light shaping
    gl.uniform1i(gl.getUniformLocation(p, 'uShapeEnabled'), state.lightShape.enabled ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(p, 'uShapeType'), state.lightShape.type === 'radial' ? 1 : 0);
    gl.uniform2f(gl.getUniformLocation(p, 'uShapeCenter'), state.lightShape.x, state.lightShape.y);
    gl.uniform1f(gl.getUniformLocation(p, 'uShapeAngle'), state.lightShape.angle);
    gl.uniform1f(gl.getUniformLocation(p, 'uShapeRadius'), state.lightShape.radius);
    gl.uniform1f(gl.getUniformLocation(p, 'uShapeExposure'), state.lightShape.exposure);
    gl.uniform1i(gl.getUniformLocation(p, 'uShapeInvert'), state.lightShape.invert ? 1 : 0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  public exportBlob(
    state: EditState,
    mimeType: 'image/png' | 'image/jpeg' = 'image/jpeg',
    quality = 0.95
  ): Promise<Blob> {
    const gl = this.gl;
    const maxTex = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096);
    const scale = Math.min(1, maxTex / Math.max(this.imgWidth, this.imgHeight));
    const exportW = Math.max(1, Math.round(this.imgWidth * scale));
    const exportH = Math.max(1, Math.round(this.imgHeight * scale));

    const prevW = this.canvas.width;
    const prevH = this.canvas.height;

    this.render(state, false, exportW, exportH);

    return new Promise((resolve, reject) => {
      this.canvas.toBlob(
        (blob) => {
          this.render(state, false, prevW, prevH);
          if (blob) resolve(blob);
          else reject(new Error('Failed to encode exported image.'));
        },
        mimeType,
        quality
      );
    });
  }

  public dispose(): void {
    const gl = this.gl;
    if (this.imageTex) gl.deleteTexture(this.imageTex);
    if (this.dummyLutTex) gl.deleteTexture(this.dummyLutTex);
    if (this.lutTex) gl.deleteTexture(this.lutTex);
    if (this.filmLutTex) gl.deleteTexture(this.filmLutTex);
    if (this.blurFboA) gl.deleteFramebuffer(this.blurFboA);
    if (this.blurTexA) gl.deleteTexture(this.blurTexA);
    if (this.blurFboB) gl.deleteFramebuffer(this.blurFboB);
    if (this.blurTexB) gl.deleteTexture(this.blurTexB);
    if (this.vao) gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.extractProg);
    gl.deleteProgram(this.blurProg);
    gl.deleteProgram(this.mainProg);
  }
}
