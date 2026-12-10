import * as THREE from 'three';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';

export interface SubtractionSDFUniforms {
  [key: string]: THREE.IUniform;
  uTime: { value: number };
  uSourcePos: { value: THREE.Vector3 };
  uSourceRadius: { value: number };
  uExtractorPos: { value: THREE.Vector3 };
  uExtractorRadius: { value: number };
  uExtractorOpacity: { value: number };
  uExtractedPos: { value: THREE.Vector3 };
  uExtractedRadius: { value: number };
  uExtractedOpacity: { value: number };
  uExtractionAxis: { value: THREE.Vector3 };
  uNeckStrength: { value: number };
  uSourceBulge: { value: number };
  uSourceStretchAxis: { value: number };
  uSourceSquashPerp: { value: number };
  uMaterialize: { value: number };
  uBoundingBoxMin: { value: THREE.Vector3 };
  uBoundingBoxMax: { value: THREE.Vector3 };
  uFresnelStrength: { value: number };
  uTransmission: { value: number };
  uRoughness: { value: number };
  uIOR: { value: number };
  uEmissiveStrength: { value: number };
}

const vertexShader = /* glsl */ `
varying vec3 vWorldPosition;

void main() {
  vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPosition, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;

varying vec3 vWorldPosition;

uniform float uTime;
uniform vec3 uSourcePos;
uniform float uSourceRadius;
uniform vec3 uExtractorPos;
uniform float uExtractorRadius;
uniform float uExtractorOpacity;
uniform vec3 uExtractedPos;
uniform float uExtractedRadius;
uniform float uExtractedOpacity;

uniform vec3 uExtractionAxis;
uniform float uNeckStrength;
uniform float uSourceBulge;
uniform float uSourceStretchAxis;
uniform float uSourceSquashPerp;
uniform float uMaterialize;

uniform vec3 uBoundingBoxMin;
uniform vec3 uBoundingBoxMax;

// Physical shading parameters
uniform float uFresnelStrength;
uniform float uTransmission;
uniform float uRoughness;
uniform float uIOR;
uniform float uEmissiveStrength;

/**
 * Exact distance to oriented spheroid for the source droplet.
 * Deforms toward the extraction axis without full-body distortion.
 */
float sdOrientedSpheroid(vec3 p, vec3 center, vec3 u, float a, float b, float facingBulge) {
  vec3 v = p - center;
  float z = dot(v, u);
  vec3 vPerp = v - z * u;
  float rho = length(vPerp);

  float effectiveA = a;
  // Localized pull only toward the extraction side (z > 0)
  if (z > 0.0) {
    float poleWeight = smoothstep(0.0, a, z);
    effectiveA += facingBulge * poleWeight;
  }

  vec2 scaled = vec2(z / effectiveA, rho / b);
  float len = length(scaled);
  return (len - 1.0) * min(effectiveA, b);
}

float sdSphere(vec3 p, vec3 center, float r) {
  return length(p - center) - r;
}

/**
 * Polynomial smooth minimum for fluid neck bridge.
 */
float smin(float a, float b, float k) {
  if (k <= 0.0001) return min(a, b);
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

/**
 * Scene SDF map function: computes exact distance to the subtraction system.
 * Left: Source orb (undergoes extraction).
 * Right: Extractor orb (approaches, triggers extraction, fades).
 * Extracted piece: Pinches off from source and dissipates with extractor.
 */
float mapSDF(vec3 p, out float outDSource, out float outDExtracted, out float outDExtractor) {
  vec3 u = normalize(uExtractionAxis);

  // 1. Source Droplet
  float aSrc = uSourceRadius * uSourceStretchAxis;
  float bSrc = uSourceRadius * uSourceSquashPerp;
  float dSource = sdOrientedSpheroid(p, uSourcePos, u, aSrc, bSrc, uSourceBulge);

  // 2. Extracted Droplet (controlled mass pulled outward from source)
  float dExtracted = 100.0;
  if (uExtractedOpacity > 0.001) {
    dExtracted = sdSphere(p, uExtractedPos, uExtractedRadius * smoothstep(0.0, 0.2, uExtractedOpacity));
  }

  // 3. Source + Extracted interaction: localized fluid neck before pinch-off
  float dSourceCombined = dSource;
  if (uExtractedOpacity > 0.001) {
    dSourceCombined = smin(dSource, dExtracted, uNeckStrength);
  }

  // 4. Extractor Droplet (y operand - distinct entity, never blends into source!)
  float dExtractor = 100.0;
  if (uExtractorOpacity > 0.001) {
    dExtractor = sdSphere(p, uExtractorPos, uExtractorRadius * smoothstep(0.0, 0.15, uExtractorOpacity));
  }

  outDSource = dSource;
  outDExtracted = dExtracted;
  outDExtractor = dExtractor;

  return min(dSourceCombined, dExtractor);
}

float mapSDFSimple(vec3 p) {
  float d1, d2, d3;
  return mapSDF(p, d1, d2, d3);
}

/**
 * Tetrahedron normal calculation.
 */
vec3 calcNormal(vec3 p) {
  const float h = 0.0012;
  const vec2 k = vec2(1.0, -1.0);
  return normalize(
    k.xyy * mapSDFSimple(p + k.xyy * h) +
    k.yyx * mapSDFSimple(p + k.yyx * h) +
    k.yxy * mapSDFSimple(p + k.yxy * h) +
    k.xxx * mapSDFSimple(p + k.xxx * h)
  );
}

/**
 * Ray-box intersection.
 */
vec2 intersectBox(vec3 ro, vec3 rd, vec3 bMin, vec3 bMax) {
  vec3 invR = 1.0 / rd;
  vec3 t0 = (bMin - ro) * invR;
  vec3 t1 = (bMax - ro) * invR;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  float tNear = max(max(tmin.x, tmin.y), tmin.z);
  float tFar = min(min(tmax.x, tmax.y), tmax.z);
  return vec2(tNear, tFar);
}

/**
 * Studio Reflection Environment Generator.
 */
vec3 sampleStudioEnvironment(vec3 R) {
  vec3 col = mix(vec3(0.004, 0.012, 0.007), vec3(0.015, 0.032, 0.020), clamp(R.y * 0.5 + 0.5, 0.0, 1.0));

  vec3 overheadDir = normalize(vec3(0.2, 0.9, 0.3));
  float overheadDot = max(0.0, dot(R, overheadDir));
  col += vec3(0.85, 1.0, 0.92) * pow(overheadDot, 24.0) * 1.4;

  vec3 strip1Dir = normalize(vec3(-0.85, 0.15, -0.5));
  float strip1Dot = max(0.0, dot(R, strip1Dir));
  col += vec3(0.1, 1.0, 0.5) * pow(strip1Dot, 36.0) * 1.8;

  vec3 strip2Dir = normalize(vec3(0.75, -0.3, -0.6));
  float strip2Dot = max(0.0, dot(R, strip2Dir));
  col += vec3(1.0, 0.88, 0.2) * pow(strip2Dot, 48.0) * 0.75;

  return col;
}

void main() {
  if (uMaterialize <= 0.001) {
    discard;
  }

  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWorldPosition - cameraPosition);

  vec2 boxBounds = intersectBox(ro, rd, uBoundingBoxMin, uBoundingBoxMax);
  if (boxBounds.x > boxBounds.y || boxBounds.y < 0.0) {
    discard;
  }

  float t = max(0.0, boxBounds.x);
  float tMax = boxBounds.y;

  vec3 hitPos = vec3(0.0);
  bool hit = false;
  float minDist = 100.0;
  float finalDSource = 10.0;
  float finalDExtracted = 10.0;
  float finalDExtractor = 10.0;

  for (int i = 0; i < 76; i++) {
    vec3 p = ro + t * rd;
    float curDSrc, curDExtr, curDExttor;
    float d = mapSDF(p, curDSrc, curDExtr, curDExttor);
    minDist = min(minDist, d);

    if (d < 0.0015) {
      hit = true;
      hitPos = p;
      finalDSource = curDSrc;
      finalDExtracted = curDExtr;
      finalDExtractor = curDExttor;
      break;
    }

    t += d * 0.82;
    if (t > tMax) break;
  }

  if (!hit) {
    if (minDist < 0.22) {
      float halo = exp(-minDist * 14.0) * 0.24 * uMaterialize;
      gl_FragColor = vec4(vec3(0.0, 1.0, 0.45) * halo, halo);
      return;
    }
    discard;
  }

  vec3 N = calcNormal(hitPos);
  vec3 V = -rd;

  // Fresnel
  float F0 = pow((1.0 - uIOR) / (1.0 + uIOR), 2.0);
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = F0 + (1.0 - F0) * pow(1.0 - NdotV, 4.8);
  fresnel *= uFresnelStrength;

  // Studio Reflections
  vec3 R = reflect(rd, N);
  vec3 envColor = sampleStudioEnvironment(R);

  // Specular Highlights
  vec3 L1 = normalize(vec3(3.0, 6.0, 4.0));
  vec3 H1 = normalize(L1 + V);
  float spec1 = pow(max(0.0, dot(N, H1)), 96.0);

  vec3 L2 = normalize(vec3(-4.0, 3.0, -3.0));
  vec3 H2 = normalize(L2 + V);
  float spec2 = pow(max(0.0, dot(N, H2)), 48.0);

  // Core Glow
  float distSrc = length(hitPos - uSourcePos);
  float distExtr = length(hitPos - uExtractedPos);
  float distExttor = length(hitPos - uExtractorPos);

  float coreSrc = exp(-distSrc * 1.9);
  float coreExtr = exp(-distExtr * 2.2) * uExtractedOpacity;
  float coreExttor = exp(-distExttor * 1.9) * uExtractorOpacity;
  float coreGlow = (coreSrc + coreExtr + coreExttor) * 0.78 * uEmissiveStrength;

  // Extraction neck energy accent
  float neckRegion = smoothstep(0.24, 0.0, abs(finalDSource - finalDExtracted));
  float neckActive = smoothstep(0.01, 0.35, uNeckStrength);
  float neckAccent = neckRegion * neckActive;

  // Base palette
  vec3 darkBody = vec3(0.008, 0.024, 0.014);
  vec3 neonGreen = vec3(0.0, 1.0, 0.45);
  vec3 neonCyan = vec3(0.15, 0.95, 0.85); // High-contrast subtle separation tone
  vec3 neonYellow = vec3(0.98, 0.88, 0.18);
  vec3 specularColor = vec3(0.92, 1.0, 0.95);

  vec3 color = darkBody;
  color += neonGreen * coreGlow * uTransmission;
  color += envColor * (fresnel * 1.4 + 0.15);
  color += specularColor * (spec1 * 1.2 + spec2 * 0.6);
  // Extraction neck energy
  color += neonYellow * neckAccent * 0.65;
  // Subtle separation crest
  color += neonCyan * (coreExtr * 0.4);

  // Alpha
  float alpha = clamp(
    (fresnel * 0.85 + coreGlow * 0.75 + spec1 * 0.9 + 0.22) * uMaterialize,
    0.0,
    0.98
  );

  gl_FragColor = vec4(color, alpha);
}
`;

export function createSubtractionSDFMaterial(
  tuning: LiquidTuningConfig = DEFAULT_LIQUID_TUNING
): THREE.ShaderMaterial {
  const uniforms: SubtractionSDFUniforms = {
    uTime: { value: 0 },
    uSourcePos: { value: new THREE.Vector3(-1.6, 0.1, 0) },
    uSourceRadius: { value: 0.82 },
    uExtractorPos: { value: new THREE.Vector3(1.6, 0.1, 0) },
    uExtractorRadius: { value: 0.70 },
    uExtractorOpacity: { value: 1.0 },
    uExtractedPos: { value: new THREE.Vector3(-1.0, 0.1, 0) },
    uExtractedRadius: { value: 0.38 },
    uExtractedOpacity: { value: 0.0 },
    uExtractionAxis: { value: new THREE.Vector3(1, 0, 0) },
    uNeckStrength: { value: 0.0 },
    uSourceBulge: { value: 0.0 },
    uSourceStretchAxis: { value: 1.0 },
    uSourceSquashPerp: { value: 1.0 },
    uMaterialize: { value: 1.0 },
    uBoundingBoxMin: { value: new THREE.Vector3(-6, -3, -3) },
    uBoundingBoxMax: { value: new THREE.Vector3(6, 3, 3) },
    uFresnelStrength: { value: tuning.fresnelStrength },
    uTransmission: { value: tuning.transmission },
    uRoughness: { value: tuning.roughness },
    uIOR: { value: tuning.ior },
    uEmissiveStrength: { value: tuning.emissiveStrength },
  };

  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
  });
}
