import * as THREE from 'three';

export type PathType =
  | 'linear'
  | 'curved'
  | 'bezier'
  | 'catmullRom'
  | 'arc'
  | 'converge'
  | 'diverge'
  | 'vertical'
  | 'depth'
  | 'diagonal'
  | 'followPath';

export type EasingType =
  | 'linear'
  | 'easeInOutCubic'
  | 'easeInOutQuint'
  | 'smoothstep'
  | 'smootherstep'
  | 'criticallyDampedSpring'
  | 'controlledAcceleration';

export type Vector3Tuple = [number, number, number];

export interface MotionPathConfig {
  from: THREE.Vector3;
  to: THREE.Vector3;
  pathType?: PathType;
  controlPoints?: THREE.Vector3[];
  arcHeight?: number;
  lateralCurve?: number;
}

export type TimelinePhase =
  | 'materialize'
  | 'rest'
  | 'attraction'
  | 'magneticPull'
  | 'firstContact'
  | 'merging'
  | 'postMergeSettle'
  | 'resultReveal'
  | 'complete';

export interface PhaseTiming {
  start: number; // Normalized [0, 1]
  end: number;   // Normalized [0, 1]
}

export interface LiquidDeformationState {
  stretchAlongAxis: number;   // Stretch factor s along mergeAxis (s > 1 = elongated)
  squashPerpAxis: number;     // Volume preserving compensation = 1 / sqrt(s)
  facingBulgeA: number;       // Localized pre-contact bulge on A's facing pole [0, 1]
  facingBulgeB: number;       // Localized pre-contact bulge on B's facing pole [0, 1]
  neckStrength: number;       // Dynamic smin smoothing parameter k [0, 1.2]
  neckRadius: number;         // Controlled radius of liquid bridge
  oscillationAmplitude: number; // Damped harmonic factor
}

export interface LiquidTuningConfig {
  surfaceTension: number;       // 0.0 - 2.0 (higher = stiffer spherical preference)
  viscosity: number;            // 0.0 - 2.0 (reaction smoothness)
  mergeSmoothness: number;      // 0.0 - 2.0 (smooth union scaling)
  neckRadius: number;           // 0.0 - 1.5 (maximum bridge thickness)
  attractionStrength: number;   // 0.0 - 2.0 (inward pull acceleration)
  oscillationAmplitude: number; // 0.0 - 0.4 (post-merge inertia wobble)
  oscillationFrequency: number; // 1.0 - 8.0 (harmonic frequency)
  damping: number;              // 1.0 - 10.0 (rate of oscillation decay)
  fresnelStrength: number;      // 0.0 - 2.0 (edge reflectivity)
  transmission: number;         // 0.0 - 1.0 (translucency)
  roughness: number;            // 0.0 - 1.0 (surface smoothness)
  ior: number;                  // 1.0 - 2.0 (index of refraction, water = 1.333)
  emissiveStrength: number;     // 0.0 - 2.0 (internal neon glow)
}

export const DEFAULT_LIQUID_TUNING: LiquidTuningConfig = {
  surfaceTension: 1.0,
  viscosity: 1.0,
  mergeSmoothness: 1.0,
  neckRadius: 0.85,
  attractionStrength: 1.0,
  oscillationAmplitude: 0.12,
  oscillationFrequency: 3.8,
  damping: 5.4,
  fresnelStrength: 1.0,
  transmission: 0.82,
  roughness: 0.05,
  ior: 1.333,
  emissiveStrength: 0.9,
};

