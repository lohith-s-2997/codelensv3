import * as THREE from 'three';
import { MotionPathConfig, PathType } from './types';

/**
 * Direction-independent 3D Motion Path Engine.
 * Supports arbitrary movement along any combination of X, Y, Z axes,
 * smooth curves, bezier splines, arcs, and multi-point follow-paths.
 */
export class MotionPath {
  public readonly from: THREE.Vector3;
  public readonly to: THREE.Vector3;
  public readonly pathType: PathType;
  private curve: THREE.Curve<THREE.Vector3>;

  constructor(config: MotionPathConfig) {
    this.from = config.from.clone();
    this.to = config.to.clone();
    this.pathType = config.pathType || 'linear';
    this.curve = this.buildCurve(config);
  }

  private buildCurve(config: MotionPathConfig): THREE.Curve<THREE.Vector3> {
    const { from, to, pathType = 'linear', controlPoints, arcHeight = 0.6, lateralCurve = 0.25 } = config;
    const delta = new THREE.Vector3().subVectors(to, from);
    const distance = delta.length();

    switch (pathType) {
      case 'arc': {
        // Elevated arc in 3D: mid-point raised along perpendicular or Y axis
        const mid = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
        // Add elevation perpendicular to motion direction
        mid.y += Math.max(0.2, arcHeight * Math.min(1.5, distance * 0.4));
        return new THREE.QuadraticBezierCurve3(from, mid, to);
      }

      case 'curved': {
        // Organic S-curve / lateral curving
        const mid1 = new THREE.Vector3().lerpVectors(from, to, 0.33);
        const mid2 = new THREE.Vector3().lerpVectors(from, to, 0.66);
        // Compute perpendicular offset vector in 3D
        const normal = new THREE.Vector3(-delta.z, delta.y * 0.2, delta.x).normalize();
        if (normal.lengthSq() < 0.001) normal.set(0, 1, 0);
        mid1.addScaledVector(normal, lateralCurve);
        mid2.addScaledVector(normal, -lateralCurve * 0.5);
        return new THREE.CubicBezierCurve3(from, mid1, mid2, to);
      }

      case 'bezier': {
        if (controlPoints && controlPoints.length >= 2) {
          return new THREE.CubicBezierCurve3(from, controlPoints[0], controlPoints[1], to);
        }
        if (controlPoints && controlPoints.length === 1) {
          return new THREE.QuadraticBezierCurve3(from, controlPoints[0], to);
        }
        // Fallback default smooth bezier
        const cp1 = new THREE.Vector3().lerpVectors(from, to, 0.35);
        cp1.y += 0.4;
        const cp2 = new THREE.Vector3().lerpVectors(from, to, 0.65);
        return new THREE.CubicBezierCurve3(from, cp1, cp2, to);
      }

      case 'catmullRom':
      case 'followPath': {
        const points = [from, ...(controlPoints || []), to];
        return new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5);
      }

      case 'vertical':
      case 'depth':
      case 'diagonal':
      case 'converge':
      case 'diverge':
      case 'linear':
      default:
        return new THREE.LineCurve3(from, to);
    }
  }

  private _scratchP0 = new THREE.Vector3();
  private _scratchP1 = new THREE.Vector3();

  /**
   * Sample position at normalized progress t in [0, 1].
   */
  public getPointAt(t: number): THREE.Vector3 {
    const clampedT = Math.max(0, Math.min(1, t));
    return this.curve.getPoint(clampedT);
  }

  /**
   * Zero-allocation position sample into caller-provided vector.
   */
  public getPointInto(t: number, out: THREE.Vector3): THREE.Vector3 {
    const clampedT = Math.max(0, Math.min(1, t));
    return this.curve.getPoint(clampedT, out);
  }

  /**
   * Sample tangent (direction vector) at normalized progress t in [0, 1].
   */
  public getTangentAt(t: number): THREE.Vector3 {
    const clampedT = Math.max(0, Math.min(1, t));
    return this.curve.getTangent(clampedT);
  }

  /**
   * Zero-allocation tangent sample into caller-provided vector.
   */
  public getTangentInto(t: number, out: THREE.Vector3): THREE.Vector3 {
    const clampedT = Math.max(0, Math.min(1, t));
    return this.curve.getTangent(clampedT, out);
  }

  /**
   * Sample instantaneous 3D velocity vector at normalized progress t.
   */
  public getVelocityAt(t: number, dt: number = 0.01): THREE.Vector3 {
    return this.getVelocityInto(t, new THREE.Vector3(), dt);
  }

  /**
   * Zero-allocation velocity sample into caller-provided vector.
   */
  public getVelocityInto(t: number, out: THREE.Vector3, dt: number = 0.01): THREE.Vector3 {
    const clampedT = Math.max(0, Math.min(1, t));
    const t0 = Math.max(0, clampedT - dt);
    const t1 = Math.min(1, clampedT + dt);
    this.curve.getPoint(t0, this._scratchP0);
    this.curve.getPoint(t1, this._scratchP1);
    const span = Math.max(0.0001, t1 - t0);
    return out.subVectors(this._scratchP1, this._scratchP0).multiplyScalar(1 / span);
  }

  /**
   * Reusable factory for converging paths (e.g. multiple objects -> center target).
   */
  public static createConvergePath(from: THREE.Vector3, target: THREE.Vector3): MotionPath {
    return new MotionPath({
      from,
      to: target,
      pathType: 'curved',
      lateralCurve: 0.15,
      arcHeight: 0.2,
    });
  }

  /**
   * Reusable factory for diverging paths (e.g. source -> destination).
   */
  public static createDivergePath(source: THREE.Vector3, destination: THREE.Vector3): MotionPath {
    return new MotionPath({
      from: source,
      to: destination,
      pathType: 'curved',
      lateralCurve: 0.2,
      arcHeight: 0.3,
    });
  }
}
