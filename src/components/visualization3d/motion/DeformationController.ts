import * as THREE from 'three';
import { LiquidDeformationState, LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from './types';
import { Easing } from './Easing';

/**
 * Advanced Physics-Driven Liquid Deformation Controller.
 * 
 * Implements:
 * 1. Strict mathematical volume preservation: R_final = cbrt(r1^3 + r2^3)
 * 2. Arbitrary 3D merge axis calculation: mergeAxis = normalize(posB - posA)
 * 3. Localized inward facing bulges before contact (rear stays smooth sphere)
 * 4. Microscopic first contact -> continuous liquid neck progression
 * 5. Orientation-aligned damped harmonic oscillation post-merge
 */
export class DeformationController {
  /**
   * Computes exact volume-preserving radius for merged spherical droplets:
   * R = cbrt(r1^3 + r2^3) ≈ 1.2599 * r (when r1 == r2)
   */
  public static calculateVolumePreservedRadius(r1: number, r2: number): number {
    return Math.cbrt(Math.pow(r1, 3) + Math.pow(r2, 3));
  }

  private static _scratchDir = new THREE.Vector3();
  private static _unitX = new THREE.Vector3(1, 0, 0);

  /**
   * Calculates subtle velocity-aligned anisotropic elongation.
   * Preserves fluid volume (V = sx * sy * sz = 1).
   */
  public static calculateVelocityStretch(
    velocity: THREE.Vector3,
    maxStretch: number = 1.12
  ): { stretch: THREE.Vector3; rotation: THREE.Quaternion } {
    const outStretch = new THREE.Vector3(1, 1, 1);
    const outRotation = new THREE.Quaternion();
    this.calculateVelocityStretchInto(velocity, outStretch, outRotation, maxStretch);
    return { stretch: outStretch, rotation: outRotation };
  }

  /**
   * Zero-allocation velocity stretch evaluation.
   */
  public static calculateVelocityStretchInto(
    velocity: THREE.Vector3,
    outStretch: THREE.Vector3,
    outRotation: THREE.Quaternion,
    maxStretch: number = 1.12
  ): void {
    const speed = velocity.length();
    const stretchAmount = 1.0 + Math.min(maxStretch - 1.0, speed * 0.06);
    const squashAmount = 1.0 / Math.sqrt(stretchAmount);

    outStretch.set(stretchAmount, squashAmount, squashAmount);
    if (speed > 0.001) {
      this._scratchDir.copy(velocity).normalize();
      outRotation.setFromUnitVectors(this._unitX, this._scratchDir);
    } else {
      outRotation.identity();
    }
  }

  /**
   * Computes the normalized merge axis vector between two droplets in arbitrary 3D space.
   * All deformation (stretch, squash, neck, oscillation) is aligned with this vector.
   */
  public static calculateMergeAxis(posA: THREE.Vector3, posB: THREE.Vector3): THREE.Vector3 {
    return this.calculateMergeAxisInto(posA, posB, new THREE.Vector3());
  }

  /**
   * Zero-allocation merge axis computation into caller-provided vector.
   */
  public static calculateMergeAxisInto(
    posA: THREE.Vector3,
    posB: THREE.Vector3,
    out: THREE.Vector3
  ): THREE.Vector3 {
    out.subVectors(posB, posA);
    const len = out.length();
    if (len > 0.0001) {
      return out.divideScalar(len);
    }
    return out.set(1, 0, 0);
  }

  /**
   * Calculates localized inward facing bulge during approach.
   * ONLY the surface facing the other droplet deforms (teardrop-like facing inward).
   * The rear surface remains an exact sphere.
   */
  public static calculatePreContactBulge(
    distance: number,
    r1: number,
    r2: number,
    tuning: LiquidTuningConfig = DEFAULT_LIQUID_TUNING
  ): { facingBulgeA: number; facingBulgeB: number } {
    const contactThreshold = r1 + r2;
    const attractionDistance = contactThreshold + (r1 + r2) * 0.85;

    if (distance >= attractionDistance || distance <= contactThreshold) {
      return { facingBulgeA: 0, facingBulgeB: 0 };
    }

    // Normalized proximity [0 at attractionDistance, 1 at contactThreshold]
    const proximity = 1.0 - (distance - contactThreshold) / (attractionDistance - contactThreshold);
    const eased = Easing.easeInOutCubic(proximity);

    // Maximum bulge is strictly clamped (tiny localized protrusion, max 0.08 of radius)
    const maxBulge = 0.085 * (tuning.surfaceTension > 0 ? 1.0 / Math.sqrt(tuning.surfaceTension) : 1.0);
    const bulge = Math.min(0.10, eased * maxBulge * tuning.attractionStrength);

    return {
      facingBulgeA: bulge,
      facingBulgeB: bulge,
    };
  }

  /**
   * Calculates continuous liquid neck strength k for polynomial smooth-minimum.
   * Progresses:
   * - Stage 1: two almost-perfect spheres (k = 0)
   * - Stage 2: small inward bulges
   * - Stage 3: microscopic contact point (k ≈ 0.012)
   * - Stage 4: thin cylindrical liquid bridge (k ≈ 0.05 - 0.15)
   * - Stage 5: bridge thickens (k ≈ 0.25 - 0.50)
   * - Stage 6: inner curvature smooths
   * - Stage 7: two lobes become one continuous body (k ≈ 0.85)
   * - Stage 8: central constriction disappears into final sphere
   */
  public static calculateDynamicNeck(
    distance: number,
    mergeProgress: number,
    r1: number,
    r2: number,
    tuning: LiquidTuningConfig = DEFAULT_LIQUID_TUNING
  ): { neckStrength: number; neckRadius: number } {
    const contactThreshold = r1 + r2;

    // Prior to contact: no smooth union to avoid premature blobby shapes
    if (distance > contactThreshold + 0.02) {
      return { neckStrength: 0.0, neckRadius: 0.0 };
    }

    // Smooth monotonic expansion of liquid neck
    const p = Math.max(0, Math.min(1, mergeProgress));
    const smoothP = Easing.smootherstep(p);

    // Dynamic k ranges from tiny pinprick (0.015) to full unification (1.15)
    const baseK = THREE.MathUtils.lerp(0.015, 1.15, smoothP);
    const neckStrength = baseK * tuning.mergeSmoothness;

    // Effective radius of the liquid bridge
    const maxNeckR = (r1 + r2) * 0.5 * tuning.neckRadius;
    const neckRadius = THREE.MathUtils.lerp(0.02, maxNeckR, smoothP);

    return {
      neckStrength,
      neckRadius,
    };
  }

  /**
   * Calculates post-merge momentum and damped harmonic oscillation along mergeAxis:
   * offset(t) = A * exp(-damping * t) * cos(2*pi * frequency * t)
   * 
   * Volume conservation is strictly preserved via:
   * s_parallel = 1.0 + offset(t)
   * s_perpendicular = 1.0 / sqrt(s_parallel)
   * V = (4/3) * pi * a * b^2 = const.
   */
  public static calculatePostMergeOscillation(
    settleProgress: number,
    tuning: LiquidTuningConfig = DEFAULT_LIQUID_TUNING
  ): { stretchAlongAxis: number; squashPerpAxis: number; amplitude: number } {
    const t = Math.max(0, Math.min(1, settleProgress));
    
    // Controlled damped harmonic oscillator
    const decay = Math.exp(-tuning.damping * t);
    const harmonic = Math.cos(2 * Math.PI * tuning.oscillationFrequency * t);
    
    // Initial stretch elongation along merge axis caused by collision momentum
    const rawOffset = tuning.oscillationAmplitude * decay * harmonic;
    
    // Hard limits to prevent excessive deformation
    const clampedOffset = Math.max(-0.15, Math.min(0.22, rawOffset));
    
    const stretchAlongAxis = 1.0 + clampedOffset;
    // Volume conservation: V = a * b^2 -> b = 1 / sqrt(a)
    const squashPerpAxis = 1.0 / Math.sqrt(Math.max(0.6, stretchAlongAxis));

    return {
      stretchAlongAxis,
      squashPerpAxis,
      amplitude: Math.abs(clampedOffset),
    };
  }
}
