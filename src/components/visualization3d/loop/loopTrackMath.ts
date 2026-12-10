import * as THREE from 'three';
import { ActiveLoopState } from '../../../types/visualization';
import { Easing } from '../motion/Easing';

export const DEFAULT_CHAMBER_CAMERA_POS = new THREE.Vector3(0, 0.5, 6.8);
export const DEFAULT_CHAMBER_CAMERA_TARGET = new THREE.Vector3(0, 0, 0);

// Key spatial landmarks for Loop World (elevated cleanly above the datum pedestal at y = -1.40)
export const LOOP_GATE_POS = new THREE.Vector3(0, 0.22, 2.05);
export const START_NODE_POS = new THREE.Vector3(-2.35, 0.34, 1.15);
export const WORK_STATION_POS = new THREE.Vector3(0, 0.56, -1.78);
export const CHECKPOINT_POS = new THREE.Vector3(2.35, 0.34, 1.15);
export const ENTRY_START_POS = new THREE.Vector3(-3.55, 0.22, 3.05);
export const EXIT_END_POS = new THREE.Vector3(3.35, 0.18, 3.05);

// Closed circuit track: Loop Gate (u=0) -> Start (u~0.16) -> Work Station (u~0.50) -> Checkpoint (u~0.83) -> Loop Gate (u=1)
export const LOOP_CIRCUIT_CURVE = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(0, 0.22, 2.05),      // Front: Loop / Condition Gate
    new THREE.Vector3(-1.45, 0.26, 1.82),
    new THREE.Vector3(-2.45, 0.35, 0.95),  // Left: Start / Departure
    new THREE.Vector3(-2.25, 0.46, -0.58),
    new THREE.Vector3(-1.15, 0.54, -1.55),
    new THREE.Vector3(0, 0.56, -1.78),     // Back: Work / Body Station
    new THREE.Vector3(1.15, 0.54, -1.55),
    new THREE.Vector3(2.25, 0.46, -0.58),
    new THREE.Vector3(2.45, 0.35, 0.95),   // Right: Checkpoint / Return Path
    new THREE.Vector3(1.45, 0.26, 1.82),
  ],
  true,
  'catmullrom',
  0.5
);

// Dedicated entry spur into the Loop / Condition Gate
export const ENTRY_SPUR_CURVE = new THREE.CatmullRomCurve3(
  [
    ENTRY_START_POS.clone(),
    new THREE.Vector3(-2.35, 0.22, 2.68),
    new THREE.Vector3(-1.15, 0.22, 2.32),
    LOOP_GATE_POS.clone(),
  ],
  false,
  'catmullrom',
  0.5
);

// Dedicated exit spur out of the Loop / Condition Gate upon completion
export const EXIT_SPUR_CURVE = new THREE.CatmullRomCurve3(
  [
    LOOP_GATE_POS.clone(),
    new THREE.Vector3(1.15, 0.21, 2.34),
    new THREE.Vector3(2.35, 0.19, 2.72),
    EXIT_END_POS.clone(),
  ],
  false,
  'catmullrom',
  0.5
);

// Stage D3 junctions & conditional interruption Bezier arcs
export const CONTINUE_JUNCTION_U = 0.44;
export const BREAK_JUNCTION_U = 0.48;
export const FOR_CHECKPOINT_REJOIN_U = 0.84;

export const CONTINUE_JUNCTION_POS = LOOP_CIRCUIT_CURVE.getPointAt(CONTINUE_JUNCTION_U);
export const BREAK_JUNCTION_POS = LOOP_CIRCUIT_CURVE.getPointAt(BREAK_JUNCTION_U);
export const FOR_CHECKPOINT_REJOIN_POS = LOOP_CIRCUIT_CURVE.getPointAt(FOR_CHECKPOINT_REJOIN_U);
export const BREAK_EXIT_END_POS = new THREE.Vector3(3.55, 0.22, 1.55);

// Smooth Bezier indicator arc for BREAK: sweeps upward & outward from break source to exit beacon
export const BREAK_EXIT_CURVE = new THREE.CubicBezierCurve3(
  BREAK_JUNCTION_POS.clone(),
  new THREE.Vector3(1.38, 1.92, -1.52),
  new THREE.Vector3(2.92, 1.58, 0.22),
  BREAK_EXIT_END_POS.clone()
);

// Smooth Bezier indicator arc for `for` CONTINUE: arches cleanly over skipped Work Station to Checkpoint
export const FOR_CONTINUE_BYPASS_CURVE = new THREE.CubicBezierCurve3(
  CONTINUE_JUNCTION_POS.clone(),
  new THREE.Vector3(-0.22, 2.06, -0.84),
  new THREE.Vector3(1.22, 1.78, 0.24),
  FOR_CHECKPOINT_REJOIN_POS.clone()
);

// Smooth Bezier indicator arc for `while` CONTINUE: arches cleanly over skipped Work Station to Condition Gate
export const WHILE_CONTINUE_BYPASS_CURVE = new THREE.CubicBezierCurve3(
  CONTINUE_JUNCTION_POS.clone(),
  new THREE.Vector3(-0.30, 2.08, -0.68),
  new THREE.Vector3(0.32, 1.80, 0.96),
  LOOP_GATE_POS.clone()
);

export interface InterruptionArcState {
  kind: 'break' | 'continue' | null;
  drawProgress: number;
  opacity: number;
  jumpProgress: number;
}

const DIRECT_JUMP_LIFT = 0.10;

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpVecC = new THREE.Vector3();

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function getInterruptionCurve(
  kind: 'break' | 'continue',
  isWhileLoop: boolean
): THREE.Curve<THREE.Vector3> {
  if (kind === 'break') {
    return BREAK_EXIT_CURVE;
  }
  return isWhileLoop ? WHILE_CONTINUE_BYPASS_CURVE : FOR_CONTINUE_BYPASS_CURVE;
}

/**
 * Deterministic progressive formation, hold, and fade-out envelope for the conditional
 * BREAK (red) and CONTINUE (blue) Bezier arcs, paired with the Energy Orb's direct jump.
 */
export function getInterruptionArcState(
  activeLoop: ActiveLoopState,
  rawProgress: number
): InterruptionArcState {
  const p = clamp01(rawProgress);

  if (activeLoop.phase === 'break') {
    const opacity = Easing.smoothstep(clamp01((p - 0.16) / 0.10));
    const drawProgress = Easing.easeInOutCubic(clamp01((p - 0.18) / 0.38));
    const jumpProgress = Easing.smootherstep(clamp01((p - 0.48) / 0.48));
    return { kind: 'break', drawProgress, opacity, jumpProgress };
  }

  if (activeLoop.phase === 'complete' && activeLoop.terminationReason === 'break') {
    const fadeOut = 1 - Easing.smootherstep(clamp01((p - 0.10) / 0.36));
    return {
      kind: 'break',
      drawProgress: 1,
      opacity: fadeOut,
      jumpProgress: 1,
    };
  }

  if (activeLoop.phase === 'continue') {
    const opacity = Easing.smoothstep(clamp01((p - 0.16) / 0.10));
    const drawProgress = Easing.easeInOutCubic(clamp01((p - 0.18) / 0.38));
    const jumpProgress = Easing.smootherstep(clamp01((p - 0.48) / 0.50));
    return { kind: 'continue', drawProgress, opacity, jumpProgress };
  }

  if (activeLoop.phase === 'iteration_end' && activeLoop.interruptedBy === 'continue') {
    const fadeOut = 1 - Easing.smootherstep(clamp01((p - 0.08) / 0.36));
    return {
      kind: 'continue',
      drawProgress: 1,
      opacity: fadeOut,
      jumpProgress: 1,
    };
  }

  return { kind: null, drawProgress: 0, opacity: 0, jumpProgress: 0 };
}

function evaluateDirectJumpPoint(
  startPos: THREE.Vector3,
  endPos: THREE.Vector3,
  jumpT: number,
  outPos: THREE.Vector3
): void {
  outPos.lerpVectors(startPos, endPos, jumpT);
  outPos.y += Math.sin(Math.PI * jumpT) * DIRECT_JUMP_LIFT;
}

/**
 * Returns the normalized circuit parameter u in [0, 1] when the orb is on the closed loop track,
 * or null when on entry/exit spurs or performing a direct break/continue jump.
 */
export function getCircuitParamForLoop(activeLoop: ActiveLoopState, rawProgress: number): number | null {
  const p = clamp01(rawProgress);

  switch (activeLoop.phase) {
    case 'establish':
    case 'complete':
      return null;
    case 'condition':
    case 'condition_verdict':
      return 0.0;
    case 'iteration_start': {
      const eased = Easing.controlledAcceleration(p);
      return 0.0 + 0.36 * eased;
    }
    case 'body': {
      const eased = Easing.smootherstep(p);
      if (
        activeLoop.bodySubStartU !== undefined &&
        activeLoop.bodySubEndU !== undefined
      ) {
        return (
          activeLoop.bodySubStartU +
          (activeLoop.bodySubEndU - activeLoop.bodySubStartU) * eased
        );
      }
      const bodyType = activeLoop.bodySummary?.type;
      if (activeLoop.loopKind === 'while') {
        if (
          bodyType === 'binaryOperation' ||
          bodyType === 'comparison' ||
          bodyType === 'booleanOperation'
        ) {
          return 0.44 + 0.12 * eased;
        }
        return 0.36 + 0.18 * eased;
      }
      if (
        bodyType === 'binaryOperation' ||
        bodyType === 'comparison' ||
        bodyType === 'booleanOperation'
      ) {
        return 0.36 + 0.17 * eased;
      }
      if (bodyType === 'assignment') {
        return 0.53 + 0.13 * eased;
      }
      return 0.36 + 0.30 * eased;
    }
    case 'variable_update': {
      const eased = Easing.smootherstep(p);
      if (
        activeLoop.bodySubStartU !== undefined &&
        activeLoop.bodySubEndU !== undefined
      ) {
        return (
          activeLoop.bodySubStartU +
          (activeLoop.bodySubEndU - activeLoop.bodySubStartU) * eased
        );
      }
      return 0.54 + 0.12 * eased;
    }
    case 'break': {
      if (p <= 0.22) {
        const subStart = activeLoop.bodySubStartU ?? BREAK_JUNCTION_U;
        const localT = Easing.smootherstep(p / 0.22);
        return subStart + (BREAK_JUNCTION_U - subStart) * localT;
      }
      return p < 0.48 ? BREAK_JUNCTION_U : null;
    }
    case 'continue': {
      if (p <= 0.24) {
        const subStart = activeLoop.bodySubStartU ?? CONTINUE_JUNCTION_U;
        const localT = Easing.smootherstep(p / 0.24);
        return subStart + (CONTINUE_JUNCTION_U - subStart) * localT;
      }
      return p < 0.48 ? CONTINUE_JUNCTION_U : null;
    }
    case 'iteration_end': {
      if (activeLoop.interruptedBy === 'continue') {
        if (activeLoop.loopKind === 'while') {
          return 0.0;
        }
        if (p <= 0.14) {
          return FOR_CHECKPOINT_REJOIN_U;
        }
        const localT = Easing.smootherstep((p - 0.14) / 0.82);
        return FOR_CHECKPOINT_REJOIN_U + (1.0 - FOR_CHECKPOINT_REJOIN_U) * localT;
      }
      const eased = Easing.smootherstep(p);
      return 0.66 + 0.34 * eased;
    }
  }
}

/**
 * Deterministically computes the Energy Orb's world position & forward tangent
 * strictly from (activeLoop, phaseProgress). On BREAK and CONTINUE, the orb executes
 * a direct smooth point-to-point jump while the Bezier arc forms overhead/outward to explain it.
 */
export function getOrbPoseForLoop(
  activeLoop: ActiveLoopState,
  rawProgress: number,
  outPos: THREE.Vector3,
  outTangent?: THREE.Vector3
): void {
  const p = clamp01(rawProgress);

  if (activeLoop.phase === 'establish') {
    const u = Easing.smootherstep(p);
    ENTRY_SPUR_CURVE.getPointAt(u, outPos);
    if (outTangent) ENTRY_SPUR_CURVE.getTangentAt(u, outTangent);
    return;
  }

  if (activeLoop.phase === 'break') {
    const arcState = getInterruptionArcState(activeLoop, p);
    const jumpDir = _tmpVecC.subVectors(BREAK_EXIT_END_POS, BREAK_JUNCTION_POS).normalize();

    if (p <= 0.22) {
      const subStart = activeLoop.bodySubStartU ?? BREAK_JUNCTION_U;
      const u = subStart + (BREAK_JUNCTION_U - subStart) * Easing.smootherstep(p / 0.22);
      LOOP_CIRCUIT_CURVE.getPointAt(u, outPos);
      if (outTangent) LOOP_CIRCUIT_CURVE.getTangentAt(u, outTangent);
      return;
    }

    if (p < 0.48) {
      outPos.copy(BREAK_JUNCTION_POS);
      if (outTangent) {
        LOOP_CIRCUIT_CURVE.getTangentAt(BREAK_JUNCTION_U, _tmpVecA);
        const turnT = Easing.smootherstep(clamp01((p - 0.22) / 0.26));
        outTangent.lerpVectors(_tmpVecA, jumpDir, turnT).normalize();
      }
      return;
    }

    evaluateDirectJumpPoint(BREAK_JUNCTION_POS, BREAK_EXIT_END_POS, arcState.jumpProgress, outPos);
    if (outTangent) {
      outTangent.copy(jumpDir);
    }
    return;
  }

  if (activeLoop.phase === 'continue') {
    const isWhile = activeLoop.loopKind === 'while';
    const destPos = isWhile ? LOOP_GATE_POS : FOR_CHECKPOINT_REJOIN_POS;
    const destCircuitU = isWhile ? 0.0 : FOR_CHECKPOINT_REJOIN_U;
    const arcState = getInterruptionArcState(activeLoop, p);
    const jumpDir = _tmpVecC.subVectors(destPos, CONTINUE_JUNCTION_POS).normalize();

    if (p <= 0.24) {
      const subStart = activeLoop.bodySubStartU ?? CONTINUE_JUNCTION_U;
      const u = subStart + (CONTINUE_JUNCTION_U - subStart) * Easing.smootherstep(p / 0.24);
      LOOP_CIRCUIT_CURVE.getPointAt(u, outPos);
      if (outTangent) LOOP_CIRCUIT_CURVE.getTangentAt(u, outTangent);
      return;
    }

    if (p < 0.48) {
      outPos.copy(CONTINUE_JUNCTION_POS);
      if (outTangent) {
        LOOP_CIRCUIT_CURVE.getTangentAt(CONTINUE_JUNCTION_U, _tmpVecA);
        const turnT = Easing.smootherstep(clamp01((p - 0.24) / 0.24));
        outTangent.lerpVectors(_tmpVecA, jumpDir, turnT).normalize();
      }
      return;
    }

    evaluateDirectJumpPoint(CONTINUE_JUNCTION_POS, destPos, arcState.jumpProgress, outPos);
    if (outTangent) {
      LOOP_CIRCUIT_CURVE.getTangentAt(destCircuitU, _tmpVecB);
      const blendOut = Easing.smootherstep(clamp01((arcState.jumpProgress - 0.80) / 0.20));
      outTangent.lerpVectors(jumpDir, _tmpVecB, blendOut).normalize();
    }
    return;
  }

  if (activeLoop.phase === 'iteration_end' && activeLoop.interruptedBy === 'continue') {
    if (activeLoop.loopKind === 'while') {
      outPos.copy(LOOP_GATE_POS);
      if (outTangent) LOOP_CIRCUIT_CURVE.getTangentAt(0.0, outTangent);
      return;
    }
    if (p <= 0.14) {
      outPos.copy(FOR_CHECKPOINT_REJOIN_POS);
      if (outTangent) LOOP_CIRCUIT_CURVE.getTangentAt(FOR_CHECKPOINT_REJOIN_U, outTangent);
      return;
    }
    const rejoinT = Easing.smootherstep(clamp01((p - 0.14) / 0.82));
    const circuitU = FOR_CHECKPOINT_REJOIN_U + (1.0 - FOR_CHECKPOINT_REJOIN_U) * rejoinT;
    const wrappedU = ((circuitU % 1) + 1) % 1;
    LOOP_CIRCUIT_CURVE.getPointAt(wrappedU, outPos);
    if (outTangent) LOOP_CIRCUIT_CURVE.getTangentAt(wrappedU, outTangent);
    return;
  }

  if (activeLoop.phase === 'complete') {
    if (activeLoop.terminationReason === 'break') {
      outPos.copy(BREAK_EXIT_END_POS);
      if (outTangent) {
        outTangent.subVectors(BREAK_EXIT_END_POS, BREAK_JUNCTION_POS).normalize();
      }
      return;
    }
    const u = Easing.smootherstep(p);
    EXIT_SPUR_CURVE.getPointAt(u, outPos);
    if (outTangent) EXIT_SPUR_CURVE.getTangentAt(u, outTangent);
    return;
  }

  const circuitU = getCircuitParamForLoop(activeLoop, p) ?? 0;
  const wrappedU = ((circuitU % 1) + 1) % 1;
  LOOP_CIRCUIT_CURVE.getPointAt(wrappedU, outPos);
  if (outTangent) LOOP_CIRCUIT_CURVE.getTangentAt(wrappedU, outTangent);
}

/**
 * Samples a point slightly behind the active Energy Orb for fading motion-trail beads.
 */
export function sampleOrbTrailPoint(
  activeLoop: ActiveLoopState,
  rawProgress: number,
  trailOffset: number,
  outPos: THREE.Vector3
): boolean {
  const p = clamp01(rawProgress);

  if (activeLoop.phase === 'establish') {
    const u = Easing.smootherstep(p) - trailOffset * 1.6;
    if (u < 0) return false;
    ENTRY_SPUR_CURVE.getPointAt(u, outPos);
    return true;
  }

  if (activeLoop.phase === 'condition' || activeLoop.phase === 'condition_verdict') {
    return false;
  }

  if (activeLoop.phase === 'break') {
    if (p <= 0.22) {
      const subStart = activeLoop.bodySubStartU ?? BREAK_JUNCTION_U;
      const headU = subStart + (BREAK_JUNCTION_U - subStart) * Easing.smootherstep(p / 0.22);
      const sampleU = headU - trailOffset;
      if (sampleU < 0) return false;
      LOOP_CIRCUIT_CURVE.getPointAt(((sampleU % 1) + 1) % 1, outPos);
      return true;
    }
    if (p < 0.48) {
      return false;
    }
    const arcState = getInterruptionArcState(activeLoop, p);
    const sampleJumpT = arcState.jumpProgress - trailOffset * 1.35;
    if (sampleJumpT < 0 || arcState.jumpProgress >= 0.995) return false;
    evaluateDirectJumpPoint(BREAK_JUNCTION_POS, BREAK_EXIT_END_POS, sampleJumpT, outPos);
    return true;
  }

  if (activeLoop.phase === 'continue') {
    if (p <= 0.24) {
      const subStart = activeLoop.bodySubStartU ?? CONTINUE_JUNCTION_U;
      const headU = subStart + (CONTINUE_JUNCTION_U - subStart) * Easing.smootherstep(p / 0.24);
      const sampleU = headU - trailOffset;
      if (sampleU < 0) return false;
      LOOP_CIRCUIT_CURVE.getPointAt(((sampleU % 1) + 1) % 1, outPos);
      return true;
    }
    if (p < 0.48) {
      return false;
    }
    const destPos = activeLoop.loopKind === 'while' ? LOOP_GATE_POS : FOR_CHECKPOINT_REJOIN_POS;
    const arcState = getInterruptionArcState(activeLoop, p);
    const sampleJumpT = arcState.jumpProgress - trailOffset * 1.35;
    if (sampleJumpT < 0 || arcState.jumpProgress >= 0.995) return false;
    evaluateDirectJumpPoint(CONTINUE_JUNCTION_POS, destPos, sampleJumpT, outPos);
    return true;
  }

  if (activeLoop.phase === 'iteration_end' && activeLoop.interruptedBy === 'continue') {
    if (activeLoop.loopKind === 'while' || p <= 0.14) {
      return false;
    }
    const rejoinT = Easing.smootherstep(clamp01((p - 0.14) / 0.82));
    const headU = FOR_CHECKPOINT_REJOIN_U + (1.0 - FOR_CHECKPOINT_REJOIN_U) * rejoinT;
    const sampleU = headU - trailOffset;
    if (sampleU < FOR_CHECKPOINT_REJOIN_U) return false;
    LOOP_CIRCUIT_CURVE.getPointAt(((sampleU % 1) + 1) % 1, outPos);
    return true;
  }

  if (activeLoop.phase === 'complete') {
    if (activeLoop.terminationReason === 'break') {
      return false;
    }
    const u = Easing.smootherstep(p) - trailOffset * 1.5;
    if (u < 0) return false;
    EXIT_SPUR_CURVE.getPointAt(u, outPos);
    return true;
  }

  const circuitU = getCircuitParamForLoop(activeLoop, p);
  if (circuitU === null) return false;
  const sampleU = circuitU - trailOffset;
  if (sampleU < 0 && activeLoop.iterationIndex === 0) {
    const spurU = clamp01(1 + sampleU * 1.6);
    ENTRY_SPUR_CURVE.getPointAt(spurU, outPos);
    return true;
  }
  const wrappedU = ((sampleU % 1) + 1) % 1;
  LOOP_CIRCUIT_CURVE.getPointAt(wrappedU, outPos);
  return true;
}

export type LoopCameraShotId =
  | 'OVERVIEW'
  | 'FOLLOW'
  | 'VARIABLE_FOCUS'
  | 'CONDITION_GATE'
  | 'BREAK_EXIT'
  | 'CONTINUE_BYPASS';

const _camOrbPos = new THREE.Vector3();

/**
 * Shot B (FOLLOW): Reusable, calm tracking shot tied continuously to the Energy Orb's
 * position on the circuit so repeated iterations share the exact same familiar angle
 * without dizzying camera sweeps.
 */
function evaluateFollowShot(
  activeLoop: ActiveLoopState,
  rawProgress: number,
  outCamPos: THREE.Vector3,
  outTarget: THREE.Vector3
): void {
  getOrbPoseForLoop(activeLoop, rawProgress, _camOrbPos);
  outCamPos.set(
    _camOrbPos.x * 0.42,
    2.04 + (_camOrbPos.y - 0.35) * 0.22,
    4.92 + (_camOrbPos.z - 0.20) * 0.22
  );
  outTarget.set(
    _camOrbPos.x * 0.28,
    0.34 + (_camOrbPos.y - 0.35) * 0.20,
    0.15 + (_camOrbPos.z - 0.20) * 0.30
  );
}

/**
 * Determines the active recurring shot (Shots A-F) and evaluates its smooth camera
 * pose & look-at target strictly from (activeLoop, phaseProgress).
 * All poses stay safely inside OrbitControls bounds (distance 3.65-8.0, polarAngle 0.62-1.45, z > -4).
 */
export function getLoopCameraShot(
  activeLoop: ActiveLoopState,
  rawProgress: number,
  outCamPos: THREE.Vector3,
  outTarget: THREE.Vector3
): LoopCameraShotId {
  const p = clamp01(rawProgress);
  const eased = Easing.smootherstep(p);

  switch (activeLoop.phase) {
    // Shot A — Overview
    case 'establish': {
      _tmpVecA.set(-0.28, 2.48, 6.72);
      _tmpVecB.set(
        activeLoop.loopKind === 'while' ? 0.0 : 0.12,
        activeLoop.loopKind === 'while' ? 2.08 : 2.28,
        activeLoop.loopKind === 'while' ? 5.85 : 6.18
      );
      outCamPos.lerpVectors(_tmpVecA, _tmpVecB, eased);

      _tmpVecA.set(-0.10, 0.24, 0.32);
      _tmpVecB.set(
        0.0,
        activeLoop.loopKind === 'while' ? 0.62 : 0.28,
        activeLoop.loopKind === 'while' ? 1.20 : 0.42
      );
      outTarget.lerpVectors(_tmpVecA, _tmpVecB, eased);
      return 'OVERVIEW';
    }

    // Shot D — Condition Gate (consistent frontal / 3/4 view)
    case 'condition': {
      _tmpVecA.set(0.0, 1.72, 5.66);
      _tmpVecB.set(0.0, 1.62, 5.56);
      outCamPos.lerpVectors(_tmpVecA, _tmpVecB, eased);

      _tmpVecA.set(0.0, 0.80, 1.62);
      _tmpVecB.set(0.0, 0.90, 1.78);
      outTarget.lerpVectors(_tmpVecA, _tmpVecB, eased);
      return 'CONDITION_GATE';
    }

    case 'condition_verdict': {
      _tmpVecA.set(0.0, 1.62, 5.56);
      _tmpVecB.set(activeLoop.conditionResult ? -0.24 : 0.24, 1.64, 5.52);
      outCamPos.lerpVectors(_tmpVecA, _tmpVecB, eased);

      _tmpVecA.set(0.0, 0.90, 1.78);
      _tmpVecB.set(activeLoop.conditionResult ? -0.14 : 0.16, 0.66, 1.72);
      outTarget.lerpVectors(_tmpVecA, _tmpVecB, eased);
      return 'CONDITION_GATE';
    }

    // Shot B — Follow (reusable calm orbital tracking shared across all normal iterations)
    case 'iteration_start':
    case 'body': {
      evaluateFollowShot(activeLoop, p, outCamPos, outTarget);
      return 'FOLLOW';
    }

    // Shot C — Variable Focus (medium close-up centered on sanctuary variable orb)
    case 'variable_update': {
      if (activeLoop.loopKind === 'while') {
        _tmpVecA.set(0.28, 1.72, 4.72);
        _tmpVecB.set(0.56, 1.56, 4.46);
        outCamPos.lerpVectors(_tmpVecA, _tmpVecB, eased);

        _tmpVecA.set(0.0, 0.32, 0.12);
        _tmpVecB.set(0.06, 0.34, 0.12);
        outTarget.lerpVectors(_tmpVecA, _tmpVecB, eased);
        return 'VARIABLE_FOCUS';
      }
      evaluateFollowShot(activeLoop, p, outCamPos, outTarget);
      return 'FOLLOW';
    }

    // Shot E — Break Exit (frames break source -> forming red Bezier arc -> direct exit jump)
    case 'break': {
      _tmpVecA.set(0.32, 2.18, 5.12);
      _tmpVecB.set(1.15, 2.28, 5.75);
      outCamPos.lerpVectors(_tmpVecA, _tmpVecB, eased);

      _tmpVecA.set(0.15, 0.46, -0.75);
      _tmpVecB.set(1.15, 0.36, -0.05);
      outTarget.lerpVectors(_tmpVecA, _tmpVecB, eased);
      return 'BREAK_EXIT';
    }

    // Shot F — Continue Bypass (frames bypass source -> forming blue Bezier arc -> checkpoint)
    case 'continue': {
      _tmpVecA.set(-0.08, 2.20, 4.82);
      _tmpVecB.set(0.32, 2.18, 5.28);
      outCamPos.lerpVectors(_tmpVecA, _tmpVecB, eased);

      _tmpVecA.set(-0.14, 0.56, -0.62);
      _tmpVecB.set(0.28, 0.62, 0.25);
      outTarget.lerpVectors(_tmpVecA, _tmpVecB, eased);
      return 'CONTINUE_BYPASS';
    }

    case 'iteration_end': {
      if (activeLoop.interruptedBy === 'continue') {
        _tmpVecA.set(0.32, 2.18, 5.28);
        _tmpVecB.set(0.14, 1.92, 5.52);
        outCamPos.lerpVectors(_tmpVecA, _tmpVecB, eased);

        _tmpVecA.set(0.28, 0.62, 0.25);
        _tmpVecB.set(0.06, 0.52, 1.15);
        outTarget.lerpVectors(_tmpVecA, _tmpVecB, eased);
        return 'CONTINUE_BYPASS';
      }
      evaluateFollowShot(activeLoop, p, outCamPos, outTarget);
      return 'FOLLOW';
    }

    // Shot A — Overview (final exit / break summary)
    case 'complete': {
      if (activeLoop.terminationReason === 'break') {
        _tmpVecA.set(1.15, 2.28, 5.75);
        _tmpVecB.set(0.34, 2.48, 6.95);
        outCamPos.lerpVectors(_tmpVecA, _tmpVecB, eased);

        _tmpVecA.set(1.15, 0.36, -0.05);
        _tmpVecB.set(0.42, 0.24, 0.22);
        outTarget.lerpVectors(_tmpVecA, _tmpVecB, eased);
        return 'OVERVIEW';
      }
      _tmpVecA.set(0.18, 1.85, 5.45);
      _tmpVecB.set(0.0, 2.42, 6.82);
      outCamPos.lerpVectors(_tmpVecA, _tmpVecB, eased);

      _tmpVecA.set(0.12, 0.34, 1.15);
      _tmpVecB.set(0.0, 0.24, 0.22);
      outTarget.lerpVectors(_tmpVecA, _tmpVecB, eased);
      return 'OVERVIEW';
    }
  }
}

/**
 * Unified Loop World Camera Choreography (Shots A-F).
 */
export function getLoopCameraPose(
  activeLoop: ActiveLoopState,
  rawProgress: number,
  outCamPos: THREE.Vector3,
  outTarget: THREE.Vector3
): void {
  getLoopCameraShot(activeLoop, rawProgress, outCamPos, outTarget);
}
