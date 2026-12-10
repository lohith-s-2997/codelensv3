import * as THREE from 'three';
import { MotionPath } from './MotionPath';
import { Easing } from './Easing';
import { DeformationController } from './DeformationController';
import { PathType, EasingType } from './types';

export interface AnimateObjectConfig {
  from: THREE.Vector3;
  to: THREE.Vector3;
  pathType?: PathType;
  controlPoints?: THREE.Vector3[];
  arcHeight?: number;
  lateralCurve?: number;
  easing?: EasingType;
  enableStretch?: boolean;
}

export interface MotionSample {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  stretch: THREE.Vector3;
  rotation: THREE.Quaternion;
  tangent: THREE.Vector3;
}

/**
 * High-level MotionController for 3D trajectory calculation.
 * Decoupled from specific programming operations: accepts arbitrary start,
 * destination, and spatial constraints.
 */
export class MotionController {
  private path: MotionPath;
  private easing: EasingType;
  private enableStretch: boolean;

  constructor(config: AnimateObjectConfig) {
    this.path = new MotionPath({
      from: config.from,
      to: config.to,
      pathType: config.pathType || 'linear',
      controlPoints: config.controlPoints,
      arcHeight: config.arcHeight,
      lateralCurve: config.lateralCurve,
    });
    this.easing = config.easing || 'controlledAcceleration';
    this.enableStretch = config.enableStretch ?? true;
  }

  /**
   * Evaluates the object's spatial state at normalized progress [0, 1].
   */
  public sample(progress: number): MotionSample {
    const out: MotionSample = {
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      stretch: new THREE.Vector3(1, 1, 1),
      rotation: new THREE.Quaternion(),
      tangent: new THREE.Vector3(),
    };
    return this.sampleInto(progress, out);
  }

  /**
   * Zero-allocation spatial sampling into a reusable MotionSample container.
   */
  public sampleInto(progress: number, out: MotionSample): MotionSample {
    const easedProgress = Easing.evaluate(this.easing, progress);
    this.path.getPointInto(easedProgress, out.position);
    this.path.getVelocityInto(easedProgress, out.velocity);
    this.path.getTangentInto(easedProgress, out.tangent);

    if (this.enableStretch) {
      DeformationController.calculateVelocityStretchInto(
        out.velocity,
        out.stretch,
        out.rotation
      );
    } else {
      out.stretch.set(1, 1, 1);
      out.rotation.identity();
    }

    return out;
  }

  public get start(): THREE.Vector3 {
    return this.path.from;
  }

  public get destination(): THREE.Vector3 {
    return this.path.to;
  }
}
