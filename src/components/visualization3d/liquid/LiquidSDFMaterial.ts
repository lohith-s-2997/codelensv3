import * as THREE from 'three';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';

export interface LiquidSDFUniforms {
  [key: string]: THREE.IUniform;
  uTime: { value: number };
  uBlob1Pos: { value: THREE.Vector3 };
  uBlob1Radius: { value: number };
  uBlob2Pos: { value: THREE.Vector3 };
  uBlob2Radius: { value: number };
  uMergeAxis: { value: THREE.Vector3 };
  uStretchAlongAxis: { value: number };
  uSquashPerpAxis: { value: number };
  uFacingBulgeA: { value: number };
  uFacingBulgeB: { value: number };
  uMergeStrength: { value: number };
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
uniform vec3 uBlob1Pos;
uniform float uBlob1Radius;
uniform vec3 uBlob2Pos;
uniform float uBlob2Radius;

uniform vec3 uMergeAxis;
uniform float uStretchAlongAxis;
uniform float uSquashPerpAxis;
uniform float uFacingBulgeA;
uniform float uFacingBulgeB;
uniform float uMergeStrength;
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
 * Exact distance to a volume-preserving spheroid oriented along an arbitrary unit axis u.
 * a = radius along axis u
 * b = radius perpendicular to axis u
 * V = (4/3) * pi * a * b^2 = const.
 */
float sdOrientedSpheroid(vec3 p, vec3 center, vec3 u, float a, float b, float facingBulge, bool isA) {
  vec3 v = p - center;
  float z = dot(v, u);
  vec3 vPerp = v - z * u;
  float rho = length(vPerp);

  // Localized inward facing bulge only on the hemisphere facing companion droplet
  // Droplet A faces in +u direction (z > 0)
  // Droplet B faces in -u direction (z < 0)
  float effectiveA = a;
  if (isA && z > 0.0) {
    float poleWeight = smoothstep(0.0, a, z);
    effectiveA += facingBulge * poleWeight;
  } else if (!isA && z < 0.0) {
    float poleWeight = smoothstep(0.0, a, -z);
    effectiveA += facingBulge * poleWeight;
  }

  // Exact spheroid distance profile
  vec2 scaled = vec2(z / effectiveA, rho / b);
  float len = length(scaled);
  return (len - 1.0) * min(effectiveA, b);
}

/**
 * Polynomial smooth minimum for organic liquid fusion without polygonal clipping.
 * Dynamically controlled by neck parameter k.
 */
float smin(float a, float b, float k) {
  if (k <= 0.0001) return min(a, b);
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

/**
 * Scene SDF map function: computes exact distance to the liquid droplet system.
 * Absolutely NO procedural surface noise or random vertex displacements.
 * The surface stays mathematically smooth and physically spherical.
 */
float mapSDF(vec3 p, out float outD1, out float outD2) {
  vec3 u = normalize(uMergeAxis);

  // Semi-axes calculated from volume-preserving stretch & squash
  float a1 = uBlob1Radius * uStretchAlongAxis;
  float b1 = uBlob1Radius * uSquashPerpAxis;

  float a2 = uBlob2Radius * uStretchAlongAxis;
  float b2 = uBlob2Radius * uSquashPerpAxis;

  float d1 = sdOrientedSpheroid(p, uBlob1Pos, u, a1, b1, uFacingBulgeA, true);
  float d2 = sdOrientedSpheroid(p, uBlob2Pos, u, a2, b2, uFacingBulgeB, false);

  outD1 = d1;
  outD2 = d2;

  return smin(d1, d2, uMergeStrength);
}

float mapSDFSimple(vec3 p) {
  float dummy1, dummy2;
  return mapSDF(p, dummy1, dummy2);
}

/**
 * High-accuracy tetrahedron normal calculation.
 * Clean, noise-free sampling produces pristine specular highlights and reflections.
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
 * Studio Reflection Environment Generator.
 * Simulates a high-end cinematic dark studio with controlled luminous light strips.
 * Makes surface curvature readable and produces elegant specular streaks.
 */
vec3 sampleStudioEnvironment(vec3 R) {
  // Ambient deep studio gradient
  vec3 col = mix(vec3(0.004, 0.012, 0.007), vec3(0.015, 0.032, 0.020), clamp(R.y * 0.5 + 0.5, 0.0, 1.0));

  // 1. Soft overhead mint-white softbox
  vec3 overheadDir = normalize(vec3(0.2, 0.9, 0.3));
  float overheadDot = max(0.0, dot(R, overheadDir));
  col += vec3(0.85, 1.0, 0.92) * pow(overheadDot, 24.0) * 1.4;

  // 2. Vertical cyan-green studio strip light (left side)
  vec3 strip1Dir = normalize(vec3(-0.85, 0.15, -0.5));
  float strip1Dot = max(0.0, dot(R, strip1Dir));
  col += vec3(0.1, 1.0, 0.5) * pow(strip1Dot, 36.0) * 1.8;

  // 3. Warm neon-yellow rim accent (right side)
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

  // Compute entry and exit through bounding box
  vec2 boxBounds = intersectBox(ro, rd, uBoundingBoxMin, uBoundingBoxMax);
  if (boxBounds.x > boxBounds.y || boxBounds.y < 0.0) {
    discard;
  }

  float t = max(0.0, boxBounds.x);
  float tMax = boxBounds.y;

  vec3 hitPos = vec3(0.0);
  bool hit = false;
  float minDist = 100.0;
  float finalD1 = 10.0;
  float finalD2 = 10.0;

  // Raymarch loop: 72 steps with conservative step size for sub-millimeter precision
  for (int i = 0; i < 72; i++) {
    vec3 p = ro + t * rd;
    float curD1, curD2;
    float d = mapSDF(p, curD1, curD2);
    minDist = min(minDist, d);

    if (d < 0.0015) {
      hit = true;
      hitPos = p;
      finalD1 = curD1;
      finalD2 = curD2;
      break;
    }

    t += d * 0.82;
    if (t > tMax) break;
  }

  // Delicate atmospheric edge halo for rays grazing the liquid boundary
  if (!hit) {
    if (minDist < 0.22) {
      float halo = exp(-minDist * 14.0) * 0.24 * uMaterialize;
      gl_FragColor = vec4(vec3(0.0, 1.0, 0.45) * halo, halo);
      return;
    }
    discard;
  }

  // Surface normal and viewing vector
  vec3 N = calcNormal(hitPos);
  vec3 V = -rd;

  // 1. Physically Based Fresnel (Schlick approximation with water IOR = 1.333)
  float F0 = pow((1.0 - uIOR) / (1.0 + uIOR), 2.0); // ~0.02 for water
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = F0 + (1.0 - F0) * pow(1.0 - NdotV, 4.8);
  fresnel *= uFresnelStrength;

  // 2. Studio Reflection Vector
  vec3 R = reflect(rd, N);
  vec3 envColor = sampleStudioEnvironment(R);

  // 3. Direct Specular Highlights
  // Key Light (top-right mint-white)
  vec3 L1 = normalize(vec3(3.0, 6.0, 4.0));
  vec3 H1 = normalize(L1 + V);
  float spec1 = pow(max(0.0, dot(N, H1)), 96.0);

  // Rim Light (back-left neon green)
  vec3 L2 = normalize(vec3(-4.0, 3.0, -3.0));
  vec3 H2 = normalize(L2 + V);
  float spec2 = pow(max(0.0, dot(N, H2)), 48.0);

  // 4. Volumetric Internal Bioluminescent Core Glow
  // Originates from INSIDE the droplets rather than painted on the outside
  float distA = length(hitPos - uBlob1Pos);
  float distB = length(hitPos - uBlob2Pos);
  float coreA = exp(-distA * 1.9);
  float coreB = exp(-distB * 1.9);
  float coreGlow = (coreA + coreB) * 0.78 * uEmissiveStrength;

  // 5. Liquid Neck Energy Accent
  // Detects the high-tension fluid bridge junction during fusion
  float neckRegion = smoothstep(0.28, 0.0, abs(finalD1 - finalD2));
  float neckActive = smoothstep(0.015, 0.45, uMergeStrength);
  float neckAccent = neckRegion * neckActive;

  // Color Composition
  vec3 darkBody = vec3(0.008, 0.024, 0.014); // Deep oceanic dark liquid glass
  vec3 neonGreen = vec3(0.0, 1.0, 0.45);      // Signature neon green core
  vec3 neonYellow = vec3(0.98, 0.88, 0.18);   // Delicate surface tension neck accent
  vec3 specularColor = vec3(0.92, 1.0, 0.95);

  vec3 color = darkBody;
  // Transmitted internal core glow
  color += neonGreen * coreGlow * uTransmission;
  // Surface studio reflections modulated by Fresnel
  color += envColor * (fresnel * 1.4 + 0.15);
  // Crisp directional specular glints
  color += specularColor * (spec1 * 1.2 + spec2 * 0.6);
  // High-tension energy along the liquid bridge
  color += neonYellow * neckAccent * 0.55;

  // Restrained, clean alpha blending
  float alpha = clamp(
    (fresnel * 0.85 + coreGlow * 0.75 + spec1 * 0.9 + 0.22) * uMaterialize,
    0.0,
    0.98
  );

  gl_FragColor = vec4(color, alpha);
}
`;

export function createLiquidSDFMaterial(tuning: LiquidTuningConfig = DEFAULT_LIQUID_TUNING): THREE.ShaderMaterial {
  const uniforms: LiquidSDFUniforms = {
    uTime: { value: 0 },
    uBlob1Pos: { value: new THREE.Vector3(-1.85, 0.1, 0) },
    uBlob1Radius: { value: 0.82 },
    uBlob2Pos: { value: new THREE.Vector3(1.85, 0.1, 0) },
    uBlob2Radius: { value: 0.82 },
    uMergeAxis: { value: new THREE.Vector3(1, 0, 0) },
    uStretchAlongAxis: { value: 1.0 },
    uSquashPerpAxis: { value: 1.0 },
    uFacingBulgeA: { value: 0.0 },
    uFacingBulgeB: { value: 0.0 },
    uMergeStrength: { value: 0.0 },
    uMaterialize: { value: 1.0 },
    uBoundingBoxMin: { value: new THREE.Vector3(-5, -3, -3) },
    uBoundingBoxMax: { value: new THREE.Vector3(5, 3, 3) },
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
