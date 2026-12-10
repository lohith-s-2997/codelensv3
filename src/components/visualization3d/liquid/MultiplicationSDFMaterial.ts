import * as THREE from 'three';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';

export interface MultiplicationSDFUniforms {
  [key: string]: THREE.IUniform;
  uTime: { value: number };
  uCopyCount: { value: number };
  uCopyPos: { value: THREE.Vector3[] };
  uCopyRadius: { value: number[] };
  uCopyOpacity: { value: number[] };
  uFusionStrength: { value: number };
  uMultiplierPos: { value: THREE.Vector3 };
  uMultiplierRadius: { value: number };
  uMultiplierOpacity: { value: number };
  uMultiplierPulse: { value: number };
  uBuildupEnergy: { value: number };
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
uniform int uCopyCount;
uniform vec3 uCopyPos[8];
uniform float uCopyRadius[8];
uniform float uCopyOpacity[8];
uniform float uFusionStrength;

uniform vec3 uMultiplierPos;
uniform float uMultiplierRadius;
uniform float uMultiplierOpacity;
uniform float uMultiplierPulse;

uniform float uBuildupEnergy;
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
 * Polynomial smooth minimum for organic liquid fusion.
 */
float smin(float a, float b, float k) {
  if (k <= 0.0001) return min(a, b);
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

/**
 * Scene SDF map function for multiplication:
 * Evaluates the M replicated source instances and the controller multiplier orb.
 */
float mapSDF(vec3 p, out float outNearestCopyDist, out float outMultDist) {
  float dCopies = 1000.0;
  outNearestCopyDist = 1000.0;

  for (int i = 0; i < 8; i++) {
    if (i >= uCopyCount) break;
    if (uCopyOpacity[i] <= 0.01) continue;

    float r = uCopyRadius[i];
    vec3 c = uCopyPos[i];
    float d = length(p - c) - r;

    outNearestCopyDist = min(outNearestCopyDist, d);

    if (uFusionStrength > 0.001) {
      dCopies = smin(dCopies, d, uFusionStrength);
    } else {
      dCopies = min(dCopies, d);
    }
  }

  float dMult = 1000.0;
  if (uMultiplierOpacity > 0.01) {
    dMult = length(p - uMultiplierPos) - uMultiplierRadius;
  }
  outMultDist = dMult;

  return min(dCopies, dMult);
}

float mapSDFSimple(vec3 p) {
  float dC, dM;
  return mapSDF(p, dC, dM);
}

/**
 * High-accuracy tetrahedron normal calculation.
 */
vec3 calcNormal(vec3 p) {
  const float h = 0.0015;
  const vec2 k = vec2(1.0, -1.0);
  return normalize(
    k.xyy * mapSDFSimple(p + k.xyy * h) +
    k.yyx * mapSDFSimple(p + k.yyx * h) +
    k.yxy * mapSDFSimple(p + k.yxy * h) +
    k.xxx * mapSDFSimple(p + k.xxx * h)
  );
}

/**
 * Ray-box intersection to bound raymarching strictly within active volume.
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
 * Cinematic Studio Reflection Environment Generator.
 */
vec3 sampleStudioEnvironment(vec3 R) {
  vec3 col = mix(vec3(0.004, 0.012, 0.007), vec3(0.015, 0.032, 0.020), clamp(R.y * 0.5 + 0.5, 0.0, 1.0));

  // 1. Soft overhead softbox
  vec3 overheadDir = normalize(vec3(0.2, 0.9, 0.3));
  float overheadDot = max(0.0, dot(R, overheadDir));
  col += vec3(0.85, 1.0, 0.92) * pow(overheadDot, 24.0) * 1.4;

  // 2. Cyan-green studio strip light
  vec3 strip1Dir = normalize(vec3(-0.85, 0.15, -0.5));
  float strip1Dot = max(0.0, dot(R, strip1Dir));
  col += vec3(0.1, 1.0, 0.5) * pow(strip1Dot, 36.0) * 1.8;

  // 3. Neon-yellow rim accent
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
  float hitCopyDist = 100.0;
  float hitMultDist = 100.0;

  for (int i = 0; i < 76; i++) {
    vec3 p = ro + t * rd;
    float curCopyDist, curMultDist;
    float d = mapSDF(p, curCopyDist, curMultDist);
    minDist = min(minDist, d);

    if (d < 0.0016) {
      hit = true;
      hitPos = p;
      hitCopyDist = curCopyDist;
      hitMultDist = curMultDist;
      break;
    }

    t += d * 0.82;
    if (t > tMax) break;
  }

  // Atmospheric halo for grazing rays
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

  // Fresnel (Schlick approximation)
  float F0 = pow((1.0 - uIOR) / (1.0 + uIOR), 2.0);
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = F0 + (1.0 - F0) * pow(1.0 - NdotV, 4.8);
  fresnel *= uFresnelStrength;

  vec3 R = reflect(rd, N);
  vec3 envColor = sampleStudioEnvironment(R);

  // Specular highlights
  vec3 L1 = normalize(vec3(3.0, 6.0, 4.0));
  vec3 H1 = normalize(L1 + V);
  float spec1 = pow(max(0.0, dot(N, H1)), 96.0);

  vec3 L2 = normalize(vec3(-4.0, 3.0, -3.0));
  vec3 H2 = normalize(L2 + V);
  float spec2 = pow(max(0.0, dot(N, H2)), 48.0);

  // Volumetric core luminescence across copies
  float coreCopies = 0.0;
  for (int i = 0; i < 8; i++) {
    if (i >= uCopyCount) break;
    if (uCopyOpacity[i] <= 0.01) continue;
    float dist = length(hitPos - uCopyPos[i]);
    coreCopies += exp(-dist * 2.1) * uCopyOpacity[i];
  }

  // Multiplier core luminescence
  float distMult = length(hitPos - uMultiplierPos);
  float coreMult = exp(-distMult * 2.1) * uMultiplierOpacity;

  // Multiplier pulse effect
  float pulseRing = 0.0;
  if (uMultiplierPulse > 0.001 && uMultiplierOpacity > 0.1) {
    float rPulse = uMultiplierRadius + uMultiplierPulse * 0.4;
    float pulseDist = abs(distMult - rPulse);
    pulseRing = exp(-pulseDist * 12.0) * uMultiplierPulse;
  }

  // Buildup energy surge (neon yellow/green luminescence)
  float buildupSurge = uBuildupEnergy * (0.8 + 0.4 * sin(uTime * 24.0));

  // Determine if surface belongs to multiplier or copy cluster
  bool isMultiplier = (hitMultDist < hitCopyDist + 0.05);

  vec3 darkBody = vec3(0.008, 0.024, 0.014);
  vec3 neonGreen = vec3(0.0, 1.0, 0.45);
  vec3 neonYellow = vec3(0.98, 0.90, 0.18);
  vec3 cyanControl = vec3(0.15, 0.95, 0.85); // distinctive multiplier controller accent
  vec3 specularColor = vec3(0.92, 1.0, 0.95);

  vec3 color = darkBody;

  if (isMultiplier) {
    // Multiplier controller orb styling
    float glow = (coreMult * 0.85 + pulseRing * 1.2) * uEmissiveStrength;
    color += mix(cyanControl, neonGreen, 0.3) * glow * uTransmission;
    color += envColor * (fresnel * 1.3 + 0.15);
    color += specularColor * (spec1 * 1.1 + spec2 * 0.5);
  } else {
    // Source copies styling
    float totalCore = (coreCopies * 0.78 + buildupSurge * 0.6) * uEmissiveStrength;
    vec3 baseNeon = mix(neonGreen, neonYellow, clamp(uBuildupEnergy * 0.7 + uFusionStrength * 0.4, 0.0, 1.0));
    color += baseNeon * totalCore * uTransmission;
    color += envColor * (fresnel * 1.4 + 0.15);
    color += specularColor * (spec1 * 1.2 + spec2 * 0.6);

    // Subtle fusion tension glow during composition
    if (uFusionStrength > 0.01) {
      color += neonYellow * uFusionStrength * 0.35;
    }
  }

  float alpha = clamp(
    (fresnel * 0.85 + (coreCopies + coreMult) * 0.75 + spec1 * 0.9 + 0.22) * uMaterialize,
    0.0,
    0.98
  );

  gl_FragColor = vec4(color, alpha);
}
`;

export function createMultiplicationSDFMaterial(
  tuning: LiquidTuningConfig = DEFAULT_LIQUID_TUNING
): THREE.ShaderMaterial {
  const initialCopyPos: THREE.Vector3[] = [];
  const initialCopyRadius: number[] = [];
  const initialCopyOpacity: number[] = [];

  for (let i = 0; i < 8; i++) {
    initialCopyPos.push(new THREE.Vector3(-1.85, 0.1, 0));
    initialCopyRadius.push(0.82);
    initialCopyOpacity.push(i === 0 ? 1.0 : 0.0);
  }

  const uniforms: MultiplicationSDFUniforms = {
    uTime: { value: 0 },
    uCopyCount: { value: 1 },
    uCopyPos: { value: initialCopyPos },
    uCopyRadius: { value: initialCopyRadius },
    uCopyOpacity: { value: initialCopyOpacity },
    uFusionStrength: { value: 0.0 },
    uMultiplierPos: { value: new THREE.Vector3(1.85, 0.1, 0) },
    uMultiplierRadius: { value: 0.82 },
    uMultiplierOpacity: { value: 1.0 },
    uMultiplierPulse: { value: 0.0 },
    uBuildupEnergy: { value: 0.0 },
    uMaterialize: { value: 1.0 },
    uBoundingBoxMin: { value: new THREE.Vector3(-6, -4, -3) },
    uBoundingBoxMax: { value: new THREE.Vector3(6, 4, 3) },
    uFresnelStrength: { value: tuning.fresnelStrength },
    uTransmission: { value: tuning.transmission },
    uRoughness: { value: tuning.roughness },
    uIOR: { value: tuning.ior },
    uEmissiveStrength: { value: tuning.emissiveStrength },
  };

  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    side: THREE.BackSide,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
}
