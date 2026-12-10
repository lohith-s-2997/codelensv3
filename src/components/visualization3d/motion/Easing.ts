import { EasingType } from './types';

/**
 * Reusable mathematical easing functions for cinematic 3D motion and physical deformation.
 */
export class Easing {
  public static linear(t: number): number {
    return Math.max(0, Math.min(1, t));
  }

  public static easeInOutCubic(t: number): number {
    const c = Math.max(0, Math.min(1, t));
    return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
  }

  public static easeInOutQuint(t: number): number {
    const c = Math.max(0, Math.min(1, t));
    return c < 0.5 ? 16 * c * c * c * c * c : 1 - Math.pow(-2 * c + 2, 5) / 2;
  }

  public static smoothstep(t: number): number {
    const c = Math.max(0, Math.min(1, t));
    return Math.max(0, Math.min(1, c * c * (3 - 2 * c)));
  }

  public static smootherstep(t: number): number {
    const c = Math.max(0, Math.min(1, t));
    return Math.max(0, Math.min(1, c * c * c * (c * (c * 6 - 15) + 10)));
  }

  /**
   * Critically damped spring formulation:
   * Reaches target rapidly without excessive cartoony bouncing.
   */
  public static criticallyDampedSpring(t: number, omega: number = 8.0): number {
    const c = Math.max(0, Math.min(1, t));
    return 1 - Math.exp(-omega * c) * (1 + omega * c);
  }

  /**
   * Controlled physical acceleration profile:
   * Rest -> Accelerate -> Glide -> Decelerate -> Settle
   */
  public static controlledAcceleration(t: number): number {
    const c = Math.max(0, Math.min(1, t));
    // Blend of smootherstep with subtle inertial settling
    const base = c * c * c * (c * (c * 6 - 15) + 10);
    // Subtle overshoot damping during final 15% of progress
    if (c > 0.85) {
      const settleProgress = (c - 0.85) / 0.15;
      const overshoot = Math.sin(settleProgress * Math.PI) * 0.015;
      return Math.min(1.0, base + overshoot);
    }
    return base;
  }

  /**
   * Damped harmonic oscillation for fluid droplets:
   * Models surface wave propagation and viscous relaxation.
   */
  public static dampedHarmonic(
    t: number,
    frequency: number = 3.5,
    decay: number = 4.2
  ): number {
    return Math.cos(2 * Math.PI * frequency * t) * Math.exp(-decay * t);
  }

  public static evaluate(type: EasingType, t: number): number {
    switch (type) {
      case 'easeInOutCubic':
        return Easing.easeInOutCubic(t);
      case 'easeInOutQuint':
        return Easing.easeInOutQuint(t);
      case 'smoothstep':
        return Easing.smoothstep(t);
      case 'smootherstep':
        return Easing.smootherstep(t);
      case 'criticallyDampedSpring':
        return Easing.criticallyDampedSpring(t);
      case 'controlledAcceleration':
        return Easing.controlledAcceleration(t);
      case 'linear':
      default:
        return Easing.linear(t);
    }
  }
}
