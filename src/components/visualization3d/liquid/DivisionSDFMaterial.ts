import * as THREE from 'three';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';

export interface DivisionSDFUniforms {
  [key: string]: THREE.IUniform;
  uTime: { value: number };
  uDivisorCount: { value: number };
  uParentCenter: { value: THREE.Vector3 };
  uParentRadius: { value: number };
  uParentOpacity: { value: number };
  uDaughterPos: { value: THREE.Vector3[] };
  uDaughterRadius: { value: number[] };
  uDaughterOpacity: { value: number[] };
  uNeckProgress: { value: number[] };
  uIsPinched: { value: number };
  uPinchRecoil: { value: number };
  uFusionStrength: { value: number };
  uDivisorPos: { value: THREE.Vector3 };
  uDivisorRadius: { value: number };
  uDivisorOpacity: { value: number };
  uDivisorPulse: { value: number };
  uAttractorPos: { value: THREE.Vector3[] };
  uAttractorIntensity: { value: number };
  uSelectedDaughterIndex: { value: number };
  uSelectedGlow: { value: number };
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
uniform int uDivisorCount;
uniform vec3 uParentCenter;
uniform float uParentRadius;
uniform float uParentOpacity;

uniform vec3 uDaughterPos[8];
uniform float uDaughterRadius[8];
uniform float uDaughterOpacity[8];
uniform float uNeckProgress[8];
uniform float uIsPinched;
uniform float uPinchRecoil;
uniform float uFusionStrength;

uniform vec3 uDivisorPos;
uniform float uDivisorRadius;
uniform float uDivisorOpacity;
uniform float uDivisorPulse;

uniform vec3 uAttractorPos[8];
uniform float uAttractorIntensity;

uniform int uSelectedDaughterIndex;
uniform float uSelectedGlow;
uniform float uMaterialize;

uniform vec3 uBoundingBoxMin;
uniform vec3 uBoundingBoxMax;

// Physical optical properties
uniform float uFresnelStrength;
uniform float uTransmission;
uniform float uRoughness;
uniform float uIOR;
uniform float uEmissiveStrength;

/**
 * Polynomial smooth minimum for organic fluid fusion.
 */
float smin(float a, float b, float k) {
  if (k <= 0.0001) return min(a, b);
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

/**
 * Capsule / neck segment distance with dynamic catenoid waist profile.
 */
float sdNeck(vec3 p, vec3 c0, vec3 c1, float r0, float r1, float neckProgress) {
  vec3 v = c1 - c0;
  float L2 = dot(v, v);
  if (L2 < 0.0001) return 1000.0;
  
  float t = clamp(dot(p - c0, v) / L2, 0.0, 1.0);
  vec3 pAxis = c0 + t * v;
  float dAxis = length(p - pAxis);
  
  // Parabolic waist constriction: peaks at t = 0.5
  float waistProfile = 4.0 * t * (1.0 - t);
  float waistFactor = mix(0.78, 0.03, clamp(neckProgress, 0.0, 1.0));
  float rBase = mix(r0, r1, t);
  float rNeck = rBase * (1.0 - waistProfile * (1.0 - waistFactor));
  
  return dAxis - max(0.005, rNeck);
}

/**
 * Master Scene SDF map function for Division Pinch-off Mechanics:
 * Evaluates parent mass, lobes, narrowing necks, severed daughter droplets, and divisor orb.
 */
float mapSDF(vec3 p, out float outNearestFluidDist, out float outDivisorDist, out int outHitDaughterIdx) {
  float dFluid = 1000.0;
  outHitDaughterIdx = -1;
  float minDaughterDist = 1000.0;

  // 1. Central parent mass (active before total division / pinch)
  if (uParentOpacity > 0.01 && uParentRadius > 0.01) {
    float dParent = length(p - uParentCenter) - uParentRadius;
    dFluid = dParent;
  }

  // 2. Lobes, Necks, and Daughter Droplets
  for (int i = 0; i < 8; i++) {
    if (i >= uDivisorCount) break;
    if (uDaughterOpacity[i] <= 0.01 || uDaughterRadius[i] <= 0.005) continue;

    vec3 cDaughter = uDaughterPos[i];
    float rDaughter = uDaughterRadius[i];
    float dDaughter = length(p - cDaughter) - rDaughter;

    // Recoil deformation on severed inner pole at pinch moment
    if (uIsPinched > 0.5 && uPinchRecoil > 0.001) {
      vec3 toCenter = normalize(uParentCenter - cDaughter);
      vec3 fromDaughterCenter = normalize(p - cDaughter);
      float innerFacing = max(0.0, dot(fromDaughterCenter, toCenter));
      dDaughter += uPinchRecoil * pow(innerFacing, 3.5) * 0.12;
    }

    if (dDaughter < minDaughterDist) {
      minDaughterDist = dDaughter;
      outHitDaughterIdx = i;
    }

    if (uIsPinched < 0.5 && uParentRadius > 0.02) {
      // Fluid connected via neck
      float dNeck = sdNeck(p, uParentCenter, cDaughter, uParentRadius, rDaughter, uNeckProgress[i]);
      float dLobeGroup = smin(dDaughter, dNeck, 0.15);
      
      if (dFluid > 900.0) {
        dFluid = dLobeGroup;
      } else {
        dFluid = smin(dFluid, dLobeGroup, uFusionStrength);
      }
    } else {
      // Pinched off: independent daughter droplet
      dFluid = min(dFluid, dDaughter);
    }
  }

  outNearestFluidDist = dFluid;

  // 3. Divisor controller orb
  float dDiv = 1000.0;
  if (uDivisorOpacity > 0.01) {
    dDiv = length(p - uDivisorPos) - uDivisorRadius;
  }
  outDivisorDist = dDiv;

  return min(dFluid, dDiv);
}

float mapSDFSimple(vec3 p) {
  float dF, dD;
  int idx;
  return mapSDF(p, dF, dD, idx);
}

/**
 * High-precision tetrahedron normal calculation.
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
 * Bounding volume intersection.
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
 * Studio reflection environment generator.
 */
vec3 sampleStudioEnvironment(vec3 R) {
  vec3 col = mix(vec3(0.004, 0.012, 0.007), vec3(0.015, 0.032, 0.020), clamp(R.y * 0.5 + 0.5, 0.0, 1.0));

  // Overhead softbox
  vec3 overheadDir = normalize(vec3(0.2, 0.9, 0.3));
  float overheadDot = max(0.0, dot(R, overheadDir));
  col += vec3(0.85, 1.0, 0.92) * pow(overheadDot, 24.0) * 1.4;

  // Neon-green key strip
  vec3 strip1Dir = normalize(vec3(-0.85, 0.15, -0.5));
  float strip1Dot = max(0.0, dot(R, strip1Dir));
  col += vec3(0.1, 1.0, 0.5) * pow(strip1Dot, 36.0) * 1.8;

  // Neon-yellow rim strip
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
  float hitFluidDist = 100.0;
  float hitDivisorDist = 100.0;
  int hitDaughterIdx = -1;

  for (int i = 0; i < 76; i++) {
    vec3 p = ro + t * rd;
    float curFluidDist, curDivDist;
    int curDaughterIdx;
    float d = mapSDF(p, curFluidDist, curDivDist, curDaughterIdx);
    minDist = min(minDist, d);

    if (d < 0.0016) {
      hit = true;
      hitPos = p;
      hitFluidDist = curFluidDist;
      hitDivisorDist = curDivDist;
      hitDaughterIdx = curDaughterIdx;
      break;
    }

    t += d * 0.82;
    if (t > tMax) break;
  }

  // Energy field glow around attractors if no surface hit
  if (!hit) {
    float attractorGlow = 0.0;
    if (uAttractorIntensity > 0.01) {
      for (int i = 0; i < 8; i++) {
        if (i >= uDivisorCount) break;
        float dAttr = length(ro + t * rd - uAttractorPos[i]);
        attractorGlow += exp(-dAttr * 3.5) * uAttractorIntensity;
      }
    }

    if (minDist < 0.22 || attractorGlow > 0.01) {
      float halo = (exp(-minDist * 14.0) * 0.24 + attractorGlow * 0.35) * uMaterialize;
      vec3 haloColor = mix(vec3(0.0, 1.0, 0.45), vec3(0.0, 0.9, 1.0), clamp(attractorGlow * 2.0, 0.0, 1.0));
      gl_FragColor = vec4(haloColor * halo, halo);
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

  vec3 R = reflect(rd, N);
  vec3 envColor = sampleStudioEnvironment(R);

  // Specular highlights
  vec3 L1 = normalize(vec3(3.0, 6.0, 4.0));
  vec3 H1 = normalize(L1 + V);
  float spec1 = pow(max(0.0, dot(N, H1)), 96.0);

  vec3 L2 = normalize(vec3(-4.0, 3.0, -3.0));
  vec3 H2 = normalize(L2 + V);
  float spec2 = pow(max(0.0, dot(N, H2)), 48.0);

  bool isDivisor = (hitDivisorDist < hitFluidDist + 0.04);

  vec3 darkBody = vec3(0.008, 0.024, 0.014);
  vec3 neonGreen = vec3(0.0, 1.0, 0.45);
  vec3 neonYellow = vec3(0.98, 0.90, 0.18);
  vec3 cyanControl = vec3(0.12, 0.88, 1.0);
  vec3 specularColor = vec3(0.92, 1.0, 0.95);

  vec3 color = darkBody;

  if (isDivisor) {
    // Divisor controller orb styling
    float distDiv = length(hitPos - uDivisorPos);
    float coreDiv = exp(-distDiv * 2.2) * uDivisorOpacity;

    float pulseRing = 0.0;
    if (uDivisorPulse > 0.001) {
      float rPulse = uDivisorRadius + uDivisorPulse * 0.45;
      float pulseDist = abs(distDiv - rPulse);
      pulseRing = exp(-pulseDist * 14.0) * uDivisorPulse;
    }

    float glow = (coreDiv * 0.9 + pulseRing * 1.3) * uEmissiveStrength;
    color += cyanControl * glow * uTransmission;
    color += envColor * (fresnel * 1.35 + 0.15);
    color += specularColor * (spec1 * 1.1 + spec2 * 0.5);
  } else {
    // Liquid Equal-Share Fluid Body
    float coreLuminescence = 0.0;

    // Parent central mass luminescence
    if (uParentOpacity > 0.01) {
      float distParent = length(hitPos - uParentCenter);
      coreLuminescence += exp(-distParent * 2.1) * uParentOpacity * 0.8;
    }

    // Daughter droplets luminescence
    for (int i = 0; i < 8; i++) {
      if (i >= uDivisorCount) break;
      if (uDaughterOpacity[i] <= 0.01) continue;
      float distDaughter = length(hitPos - uDaughterPos[i]);
      float daughterCore = exp(-distDaughter * 2.2) * uDaughterOpacity[i];
      
      // Selected quotient radiance boost
      if (i == uSelectedDaughterIndex && uSelectedGlow > 0.01) {
        daughterCore += exp(-distDaughter * 1.6) * uSelectedGlow * 1.6;
      }
      coreLuminescence += daughterCore;
    }

    // Neck tension luminescence (luminous green-yellow when neck is razor thin)
    float neckTension = 0.0;
    if (uIsPinched < 0.5) {
      for (int i = 0; i < 8; i++) {
        if (i >= uDivisorCount) break;
        neckTension += smoothstep(0.6, 0.95, uNeckProgress[i]) * 0.6;
      }
    }

    float totalCore = (coreLuminescence + neckTension * 0.8) * uEmissiveStrength;
    vec3 fluidNeon = mix(neonGreen, neonYellow, clamp(neckTension * 0.65, 0.0, 1.0));

    // If selected quotient has activated, add a warm gold-green radiance
    if (hitDaughterIdx == uSelectedDaughterIndex && uSelectedGlow > 0.01) {
      fluidNeon = mix(fluidNeon, vec3(0.4, 1.0, 0.7), clamp(uSelectedGlow * 0.8, 0.0, 1.0));
    }

    color += fluidNeon * totalCore * uTransmission;
    color += envColor * (fresnel * 1.4 + 0.15);
    color += specularColor * (spec1 * 1.2 + spec2 * 0.6);
  }

  float alpha = clamp(
    (fresnel * 0.85 + spec1 * 0.9 + 0.35) * uMaterialize,
    0.0,
    0.98
  );

  gl_FragColor = vec4(color, alpha);
}
`;

export function createDivisionSDFMaterial(
  tuning: LiquidTuningConfig = DEFAULT_LIQUID_TUNING
): THREE.ShaderMaterial {
  const uniforms: DivisionSDFUniforms = {
    uTime: { value: 0 },
    uDivisorCount: { value: 3 },
    uParentCenter: { value: new THREE.Vector3(-1.85, 0.1, 0) },
    uParentRadius: { value: 0.85 },
    uParentOpacity: { value: 1.0 },
    uDaughterPos: {
      value: Array.from({ length: 8 }, () => new THREE.Vector3(-1.85, 0.1, 0)),
    },
    uDaughterRadius: { value: Array(8).fill(0.0) },
    uDaughterOpacity: { value: Array(8).fill(0.0) },
    uNeckProgress: { value: Array(8).fill(0.0) },
    uIsPinched: { value: 0.0 },
    uPinchRecoil: { value: 0.0 },
    uFusionStrength: { value: 0.45 },
    uDivisorPos: { value: new THREE.Vector3(1.85, 0.1, 0) },
    uDivisorRadius: { value: 0.55 },
    uDivisorOpacity: { value: 1.0 },
    uDivisorPulse: { value: 0.0 },
    uAttractorPos: {
      value: Array.from({ length: 8 }, () => new THREE.Vector3(-1.85, 0.1, 0)),
    },
    uAttractorIntensity: { value: 0.0 },
    uSelectedDaughterIndex: { value: 0 },
    uSelectedGlow: { value: 0.0 },
    uMaterialize: { value: 0.0 },
    uBoundingBoxMin: { value: new THREE.Vector3(-7, -4.5, -3) },
    uBoundingBoxMax: { value: new THREE.Vector3(7, 4.5, 3) },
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
    side: THREE.BackSide,
  });
}
