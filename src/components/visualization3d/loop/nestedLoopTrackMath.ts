import * as THREE from 'three';
import { ActiveLoopState, LoopFrameState } from '../../../types/visualization';
import { Easing } from '../motion/Easing';
import {
  WORK_STATION_POS,
  getInterruptionArcState as getOuterInterruptionArcState,
  getLoopCameraShot,
  InterruptionArcState,
} from './loopTrackMath';

// ============================================================================
// Inner World Local Geometry & Spatial Landmarks (distinct from Outer World)
// ============================================================================

export const INNER_GATE_POS = new THREE.Vector3(0, 0.14, 1.42);
export const INNER_START_POS = new THREE.Vector3(-1.72, 0.24, 0.68);
export const INNER_WORK_POS = new THREE.Vector3(0, 0.44, -1.38);
export const INNER_CHECKPOINT_POS = new THREE.Vector3(1.72, 0.24, 0.68);
export const INNER_ENTRY_START_POS = new THREE.Vector3(-1.58, 0.18, 2.02);
export const INNER_EXIT_END_POS = new THREE.Vector3(1.58, 0.18, 2.02);
export const INNER_BREAK_EXIT_END_POS = new THREE.Vector3(2.52, 0.16, 1.04);

// Sculpted elevated stadium-chamfered inner circuit
export const INNER_CIRCUIT_CURVE = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(0, 0.14, 1.42),       // u = 0.00: Inner Condition / Loop Gate
    new THREE.Vector3(-1.08, 0.18, 1.24),
    new THREE.Vector3(-1.72, 0.24, 0.68),   // u ~ 0.17: Start Node
    new THREE.Vector3(-1.62, 0.34, -0.42),
    new THREE.Vector3(-0.88, 0.42, -1.18),
    new THREE.Vector3(0, 0.44, -1.38),      // u ~ 0.50: Inner Work Chamber
    new THREE.Vector3(0.88, 0.42, -1.18),
    new THREE.Vector3(1.62, 0.34, -0.42),
    new THREE.Vector3(1.72, 0.24, 0.68),    // u ~ 0.83: Checkpoint / Return
    new THREE.Vector3(1.08, 0.18, 1.24),
  ],
  true,
  'catmullrom',
  0.48
);

export const INNER_ENTRY_SPUR_CURVE = new THREE.CatmullRomCurve3(
  [
    INNER_ENTRY_START_POS.clone(),
    new THREE.Vector3(-1.05, 0.16, 1.82),
    new THREE.Vector3(-0.48, 0.15, 1.60),
    INNER_GATE_POS.clone(),
  ],
  false,
  'catmullrom',
  0.5
);

export const INNER_EXIT_SPUR_CURVE = new THREE.CatmullRomCurve3(
  [
    INNER_GATE_POS.clone(),
    new THREE.Vector3(0.48, 0.15, 1.60),
    new THREE.Vector3(1.05, 0.16, 1.82),
    INNER_EXIT_END_POS.clone(),
  ],
  false,
  'catmullrom',
  0.5
);

// Inner D3 Break & Continue junctions + Bezier arcs
export const INNER_CONTINUE_JUNCTION_U = 0.44;
export const INNER_BREAK_JUNCTION_U = 0.48;
export const INNER_FOR_CHECKPOINT_REJOIN_U = 0.84;

export const INNER_CONTINUE_JUNCTION_POS = INNER_CIRCUIT_CURVE.getPointAt(INNER_CONTINUE_JUNCTION_U);
export const INNER_BREAK_JUNCTION_POS = INNER_CIRCUIT_CURVE.getPointAt(INNER_BREAK_JUNCTION_U);
export const INNER_FOR_CHECKPOINT_REJOIN_POS = INNER_CIRCUIT_CURVE.getPointAt(INNER_FOR_CHECKPOINT_REJOIN_U);

export const INNER_BREAK_EXIT_CURVE = new THREE.CubicBezierCurve3(
  INNER_BREAK_JUNCTION_POS.clone(),
  new THREE.Vector3(0.98, 1.44, -1.12),
  new THREE.Vector3(2.10, 1.18, 0.14),
  INNER_BREAK_EXIT_END_POS.clone()
);

export const INNER_FOR_CONTINUE_BYPASS_CURVE = new THREE.CubicBezierCurve3(
  INNER_CONTINUE_JUNCTION_POS.clone(),
  new THREE.Vector3(-0.18, 1.52, -0.62),
  new THREE.Vector3(0.94, 1.32, 0.22),
  INNER_FOR_CHECKPOINT_REJOIN_POS.clone()
);

export const INNER_WHILE_CONTINUE_BYPASS_CURVE = new THREE.CubicBezierCurve3(
  INNER_CONTINUE_JUNCTION_POS.clone(),
  new THREE.Vector3(-0.22, 1.54, -0.48),
  new THREE.Vector3(0.24, 1.34, 0.72),
  INNER_GATE_POS.clone()
);

// ============================================================================
// Recursive World Transform Stack (supports depth 0, 1, 2, 3+)
// ============================================================================

export interface LoopWorldTransform {
  depth: number;
  origin: THREE.Vector3;
  scale: number;
}

export function getLoopWorldTransform(depth: number): LoopWorldTransform {
  if (depth <= 0) {
    return {
      depth: 0,
      origin: new THREE.Vector3(0, 0, 0),
      scale: 1.0,
    };
  }

  const origin = new THREE.Vector3(0, 0, 0);
  for (let d = 1; d <= depth; d++) {
    const stepDecay = Math.pow(0.92, d - 1);
    const lateralDir = d % 2 === 1 ? 1 : -1;
    origin.x += lateralDir * 0.52 * stepDecay;
    origin.y += -1.42 * stepDecay;
    origin.z += -6.25 * stepDecay;
  }

  const scale = Math.max(0.74, Math.pow(0.92, depth - 1) * 0.92);
  return { depth, origin, scale };
}

export function localToWorldPoint(
  depth: number,
  localPoint: THREE.Vector3,
  outWorld: THREE.Vector3
): THREE.Vector3 {
  const tf = getLoopWorldTransform(depth);
  return outWorld.copy(localPoint).multiplyScalar(tf.scale).add(tf.origin);
}

/**
 * Spatial-folding curve connecting parent depth (d - 1) Work Station
 * forward/downward into child depth (d) Entry Dock.
 */
export function buildSpatialBridgeCurve(
  childDepth: number,
  mode: 'entry' | 'return' = 'entry'
): THREE.CubicBezierCurve3 {
  const parentDepth = Math.max(0, childDepth - 1);
  const parentLocalStation = parentDepth === 0 ? WORK_STATION_POS : INNER_WORK_POS;
  const parentAnchorWorld = localToWorldPoint(
    parentDepth,
    parentLocalStation,
    new THREE.Vector3()
  );

  const childAnchorLocal = mode === 'entry' ? INNER_ENTRY_START_POS : INNER_EXIT_END_POS;
  const childAnchorWorld = localToWorldPoint(
    childDepth,
    childAnchorLocal,
    new THREE.Vector3()
  );

  const lateralSign = childDepth % 2 === 1 ? -1 : 1;
  if (mode === 'entry') {
    const cp1 = parentAnchorWorld
      .clone()
      .lerp(childAnchorWorld, 0.34)
      .add(new THREE.Vector3(lateralSign * 0.55, 0.38, -0.35));
    const cp2 = parentAnchorWorld
      .clone()
      .lerp(childAnchorWorld, 0.72)
      .add(new THREE.Vector3(lateralSign * 0.28, -0.22, 0.35));
    return new THREE.CubicBezierCurve3(parentAnchorWorld, cp1, cp2, childAnchorWorld);
  }

  const cp1 = childAnchorWorld
    .clone()
    .lerp(parentAnchorWorld, 0.32)
    .add(new THREE.Vector3(-lateralSign * 0.45, 0.28, 0.35));
  const cp2 = childAnchorWorld
    .clone()
    .lerp(parentAnchorWorld, 0.72)
    .add(new THREE.Vector3(-lateralSign * 0.24, 0.34, -0.25));
  return new THREE.CubicBezierCurve3(childAnchorWorld, cp1, cp2, parentAnchorWorld);
}

// ============================================================================
// Inner World Orb Kinematics & Interruption Arcs
// ============================================================================

const INNER_DIRECT_JUMP_LIFT = 0.08;
const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();
const _tmpC = new THREE.Vector3();

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function getInnerInterruptionCurve(
  kind: 'break' | 'continue',
  isWhileLoop: boolean
): THREE.Curve<THREE.Vector3> {
  if (kind === 'break') {
    return INNER_BREAK_EXIT_CURVE;
  }
  return isWhileLoop ? INNER_WHILE_CONTINUE_BYPASS_CURVE : INNER_FOR_CONTINUE_BYPASS_CURVE;
}

export function getInnerInterruptionArcState(
  frame: Pick<LoopFrameState, 'phase' | 'terminationReason' | 'interruptedBy'>,
  rawProgress: number
): InterruptionArcState {
  return getOuterInterruptionArcState(frame as ActiveLoopState, rawProgress);
}

function evalInnerDirectJump(
  startPos: THREE.Vector3,
  endPos: THREE.Vector3,
  jumpT: number,
  outPos: THREE.Vector3
): void {
  outPos.lerpVectors(startPos, endPos, jumpT);
  outPos.y += Math.sin(Math.PI * jumpT) * INNER_DIRECT_JUMP_LIFT;
}

export function getInnerCircuitParam(
  frame: LoopFrameState,
  rawProgress: number
): number | null {
  const p = clamp01(rawProgress);

  switch (frame.phase) {
    case 'establish':
    case 'complete':
      return null;
    case 'condition':
    case 'condition_verdict':
      return 0.0;
    case 'iteration_start':
      return 0.36 * Easing.controlledAcceleration(p);
    case 'body': {
      const eased = Easing.smootherstep(p);
      if (frame.bodySubStartU !== undefined && frame.bodySubEndU !== undefined) {
        return frame.bodySubStartU + (frame.bodySubEndU - frame.bodySubStartU) * eased;
      }
      const bodyType = frame.bodySummary?.type;
      if (frame.loopKind === 'while') {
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
      if (frame.bodySubStartU !== undefined && frame.bodySubEndU !== undefined) {
        return frame.bodySubStartU + (frame.bodySubEndU - frame.bodySubStartU) * eased;
      }
      return 0.54 + 0.12 * eased;
    }
    case 'break': {
      if (p <= 0.22) {
        const subStart = frame.bodySubStartU ?? INNER_BREAK_JUNCTION_U;
        return subStart + (INNER_BREAK_JUNCTION_U - subStart) * Easing.smootherstep(p / 0.22);
      }
      return p < 0.48 ? INNER_BREAK_JUNCTION_U : null;
    }
    case 'continue': {
      if (p <= 0.24) {
        const subStart = frame.bodySubStartU ?? INNER_CONTINUE_JUNCTION_U;
        return subStart + (INNER_CONTINUE_JUNCTION_U - subStart) * Easing.smootherstep(p / 0.24);
      }
      return p < 0.48 ? INNER_CONTINUE_JUNCTION_U : null;
    }
    case 'iteration_end': {
      if (frame.interruptedBy === 'continue') {
        if (frame.loopKind === 'while') return 0.0;
        if (p <= 0.14) return INNER_FOR_CHECKPOINT_REJOIN_U;
        const localT = Easing.smootherstep((p - 0.14) / 0.82);
        return INNER_FOR_CHECKPOINT_REJOIN_U + (1.0 - INNER_FOR_CHECKPOINT_REJOIN_U) * localT;
      }
      return 0.66 + 0.34 * Easing.smootherstep(p);
    }
  }
}

export function getInnerOrbPose(
  frame: LoopFrameState,
  rawProgress: number,
  outPos: THREE.Vector3,
  outTangent?: THREE.Vector3
): void {
  const p = clamp01(rawProgress);

  if (frame.phase === 'establish') {
    const u = Easing.smootherstep(p);
    INNER_ENTRY_SPUR_CURVE.getPointAt(u, outPos);
    if (outTangent) INNER_ENTRY_SPUR_CURVE.getTangentAt(u, outTangent);
    return;
  }

  if (frame.phase === 'break') {
    const arcState = getInnerInterruptionArcState(frame, p);
    const jumpDir = _tmpC.subVectors(INNER_BREAK_EXIT_END_POS, INNER_BREAK_JUNCTION_POS).normalize();

    if (p <= 0.22) {
      const subStart = frame.bodySubStartU ?? INNER_BREAK_JUNCTION_U;
      const u = subStart + (INNER_BREAK_JUNCTION_U - subStart) * Easing.smootherstep(p / 0.22);
      INNER_CIRCUIT_CURVE.getPointAt(u, outPos);
      if (outTangent) INNER_CIRCUIT_CURVE.getTangentAt(u, outTangent);
      return;
    }
    if (p < 0.48) {
      outPos.copy(INNER_BREAK_JUNCTION_POS);
      if (outTangent) {
        INNER_CIRCUIT_CURVE.getTangentAt(INNER_BREAK_JUNCTION_U, _tmpA);
        const turnT = Easing.smootherstep(clamp01((p - 0.22) / 0.26));
        outTangent.lerpVectors(_tmpA, jumpDir, turnT).normalize();
      }
      return;
    }
    evalInnerDirectJump(INNER_BREAK_JUNCTION_POS, INNER_BREAK_EXIT_END_POS, arcState.jumpProgress, outPos);
    if (outTangent) outTangent.copy(jumpDir);
    return;
  }

  if (frame.phase === 'continue') {
    const isWhile = frame.loopKind === 'while';
    const destPos = isWhile ? INNER_GATE_POS : INNER_FOR_CHECKPOINT_REJOIN_POS;
    const destU = isWhile ? 0.0 : INNER_FOR_CHECKPOINT_REJOIN_U;
    const arcState = getInnerInterruptionArcState(frame, p);
    const jumpDir = _tmpC.subVectors(destPos, INNER_CONTINUE_JUNCTION_POS).normalize();

    if (p <= 0.24) {
      const subStart = frame.bodySubStartU ?? INNER_CONTINUE_JUNCTION_U;
      const u = subStart + (INNER_CONTINUE_JUNCTION_U - subStart) * Easing.smootherstep(p / 0.24);
      INNER_CIRCUIT_CURVE.getPointAt(u, outPos);
      if (outTangent) INNER_CIRCUIT_CURVE.getTangentAt(u, outTangent);
      return;
    }
    if (p < 0.48) {
      outPos.copy(INNER_CONTINUE_JUNCTION_POS);
      if (outTangent) {
        INNER_CIRCUIT_CURVE.getTangentAt(INNER_CONTINUE_JUNCTION_U, _tmpA);
        const turnT = Easing.smootherstep(clamp01((p - 0.24) / 0.24));
        outTangent.lerpVectors(_tmpA, jumpDir, turnT).normalize();
      }
      return;
    }
    evalInnerDirectJump(INNER_CONTINUE_JUNCTION_POS, destPos, arcState.jumpProgress, outPos);
    if (outTangent) {
      INNER_CIRCUIT_CURVE.getTangentAt(destU, _tmpB);
      const blendOut = Easing.smootherstep(clamp01((arcState.jumpProgress - 0.8) / 0.2));
      outTangent.lerpVectors(jumpDir, _tmpB, blendOut).normalize();
    }
    return;
  }

  if (frame.phase === 'iteration_end' && frame.interruptedBy === 'continue') {
    if (frame.loopKind === 'while') {
      outPos.copy(INNER_GATE_POS);
      if (outTangent) INNER_CIRCUIT_CURVE.getTangentAt(0.0, outTangent);
      return;
    }
    if (p <= 0.14) {
      outPos.copy(INNER_FOR_CHECKPOINT_REJOIN_POS);
      if (outTangent) INNER_CIRCUIT_CURVE.getTangentAt(INNER_FOR_CHECKPOINT_REJOIN_U, outTangent);
      return;
    }
    const rejoinT = Easing.smootherstep(clamp01((p - 0.14) / 0.82));
    const circuitU = INNER_FOR_CHECKPOINT_REJOIN_U + (1.0 - INNER_FOR_CHECKPOINT_REJOIN_U) * rejoinT;
    const wrappedU = ((circuitU % 1) + 1) % 1;
    INNER_CIRCUIT_CURVE.getPointAt(wrappedU, outPos);
    if (outTangent) INNER_CIRCUIT_CURVE.getTangentAt(wrappedU, outTangent);
    return;
  }

  if (frame.phase === 'complete') {
    if (frame.terminationReason === 'break') {
      const returnT = Easing.smootherstep(clamp01((p - 0.08) / 0.55));
      outPos.lerpVectors(INNER_BREAK_EXIT_END_POS, INNER_EXIT_END_POS, returnT);
      if (outTangent) {
        outTangent.subVectors(INNER_EXIT_END_POS, INNER_BREAK_EXIT_END_POS).normalize();
      }
      return;
    }
    const u = Easing.smootherstep(p);
    INNER_EXIT_SPUR_CURVE.getPointAt(u, outPos);
    if (outTangent) INNER_EXIT_SPUR_CURVE.getTangentAt(u, outTangent);
    return;
  }

  const circuitU = getInnerCircuitParam(frame, p) ?? 0;
  const wrappedU = ((circuitU % 1) + 1) % 1;
  INNER_CIRCUIT_CURVE.getPointAt(wrappedU, outPos);
  if (outTangent) INNER_CIRCUIT_CURVE.getTangentAt(wrappedU, outTangent);
}

export function sampleInnerOrbTrailPoint(
  frame: LoopFrameState,
  rawProgress: number,
  trailOffset: number,
  outPos: THREE.Vector3
): boolean {
  const p = clamp01(rawProgress);

  if (frame.phase === 'establish') {
    const u = Easing.smootherstep(p) - trailOffset * 1.5;
    if (u < 0) return false;
    INNER_ENTRY_SPUR_CURVE.getPointAt(u, outPos);
    return true;
  }
  if (frame.phase === 'condition' || frame.phase === 'condition_verdict') {
    return false;
  }
  if (frame.phase === 'break') {
    if (p <= 0.22) {
      const subStart = frame.bodySubStartU ?? INNER_BREAK_JUNCTION_U;
      const headU = subStart + (INNER_BREAK_JUNCTION_U - subStart) * Easing.smootherstep(p / 0.22);
      const sampleU = headU - trailOffset;
      if (sampleU < 0) return false;
      INNER_CIRCUIT_CURVE.getPointAt(((sampleU % 1) + 1) % 1, outPos);
      return true;
    }
    if (p < 0.48) return false;
    const arcState = getInnerInterruptionArcState(frame, p);
    const sampleJumpT = arcState.jumpProgress - trailOffset * 1.35;
    if (sampleJumpT < 0 || arcState.jumpProgress >= 0.995) return false;
    evalInnerDirectJump(INNER_BREAK_JUNCTION_POS, INNER_BREAK_EXIT_END_POS, sampleJumpT, outPos);
    return true;
  }
  if (frame.phase === 'continue') {
    if (p <= 0.24) {
      const subStart = frame.bodySubStartU ?? INNER_CONTINUE_JUNCTION_U;
      const headU = subStart + (INNER_CONTINUE_JUNCTION_U - subStart) * Easing.smootherstep(p / 0.24);
      const sampleU = headU - trailOffset;
      if (sampleU < 0) return false;
      INNER_CIRCUIT_CURVE.getPointAt(((sampleU % 1) + 1) % 1, outPos);
      return true;
    }
    if (p < 0.48) return false;
    const destPos = frame.loopKind === 'while' ? INNER_GATE_POS : INNER_FOR_CHECKPOINT_REJOIN_POS;
    const arcState = getInnerInterruptionArcState(frame, p);
    const sampleJumpT = arcState.jumpProgress - trailOffset * 1.35;
    if (sampleJumpT < 0 || arcState.jumpProgress >= 0.995) return false;
    evalInnerDirectJump(INNER_CONTINUE_JUNCTION_POS, destPos, sampleJumpT, outPos);
    return true;
  }
  if (frame.phase === 'iteration_end' && frame.interruptedBy === 'continue') {
    if (frame.loopKind === 'while' || p <= 0.14) return false;
    const rejoinT = Easing.smootherstep(clamp01((p - 0.14) / 0.82));
    const headU = INNER_FOR_CHECKPOINT_REJOIN_U + (1.0 - INNER_FOR_CHECKPOINT_REJOIN_U) * rejoinT;
    const sampleU = headU - trailOffset;
    if (sampleU < INNER_FOR_CHECKPOINT_REJOIN_U) return false;
    INNER_CIRCUIT_CURVE.getPointAt(((sampleU % 1) + 1) % 1, outPos);
    return true;
  }
  if (frame.phase === 'complete') {
    if (frame.terminationReason === 'break') return false;
    const u = Easing.smootherstep(p) - trailOffset * 1.4;
    if (u < 0) return false;
    INNER_EXIT_SPUR_CURVE.getPointAt(u, outPos);
    return true;
  }

  const circuitU = getInnerCircuitParam(frame, p);
  if (circuitU === null) return false;
  const sampleU = circuitU - trailOffset;
  if (sampleU < 0 && frame.iterationIndex === 0) {
    const spurU = clamp01(1 + sampleU * 1.5);
    INNER_ENTRY_SPUR_CURVE.getPointAt(spurU, outPos);
    return true;
  }
  INNER_CIRCUIT_CURVE.getPointAt(((sampleU % 1) + 1) % 1, outPos);
  return true;
}

// ============================================================================
// Cinematic Nested Camera Choreography (Dive In / Execute / Return Pullback)
// ============================================================================

const _innerOrbCam = new THREE.Vector3();
const _camP0 = new THREE.Vector3();
const _camT0 = new THREE.Vector3();
const _camP1 = new THREE.Vector3();
const _camT1 = new THREE.Vector3();

function evaluateInnerLocalFollowPose(
  frame: LoopFrameState,
  rawProgress: number,
  outLocalCam: THREE.Vector3,
  outLocalTarget: THREE.Vector3
): void {
  getInnerOrbPose(frame, rawProgress, _innerOrbCam);
  outLocalCam.set(
    _innerOrbCam.x * 0.44,
    1.54 + (_innerOrbCam.y - 0.25) * 0.22,
    4.18 + (_innerOrbCam.z - 0.10) * 0.24
  );
  outLocalTarget.set(
    _innerOrbCam.x * 0.30,
    0.26 + (_innerOrbCam.y - 0.25) * 0.20,
    0.08 + (_innerOrbCam.z - 0.10) * 0.30
  );
}

function evaluateInnerLocalPose(
  frame: LoopFrameState,
  rawProgress: number,
  outLocalCam: THREE.Vector3,
  outLocalTarget: THREE.Vector3
): void {
  const p = clamp01(rawProgress);
  const eased = Easing.smootherstep(p);

  switch (frame.phase) {
    case 'establish': {
      outLocalCam.set(
        frame.loopKind === 'while' ? 0.0 : 0.08,
        frame.loopKind === 'while' ? 1.56 : 1.66,
        frame.loopKind === 'while' ? 4.46 : 4.58
      );
      outLocalTarget.set(
        0.0,
        frame.loopKind === 'while' ? 0.42 : 0.24,
        frame.loopKind === 'while' ? 0.85 : 0.16
      );
      return;
    }
    case 'condition': {
      _tmpA.set(0.0, 1.48, 5.12);
      _tmpB.set(0.0, 1.42, 5.02);
      outLocalCam.lerpVectors(_tmpA, _tmpB, eased);
      _tmpA.set(0.0, 0.60, 1.10);
      _tmpB.set(0.0, 0.64, 1.20);
      outLocalTarget.lerpVectors(_tmpA, _tmpB, eased);
      return;
    }
    case 'condition_verdict': {
      _tmpA.set(0.0, 1.42, 5.02);
      _tmpB.set(frame.conditionResult ? -0.18 : 0.18, 1.44, 4.96);
      outLocalCam.lerpVectors(_tmpA, _tmpB, eased);
      _tmpA.set(0.0, 0.64, 1.20);
      _tmpB.set(frame.conditionResult ? -0.10 : 0.12, 0.50, 1.15);
      outLocalTarget.lerpVectors(_tmpA, _tmpB, eased);
      return;
    }
    case 'iteration_start':
    case 'body': {
      evaluateInnerLocalFollowPose(frame, p, outLocalCam, outLocalTarget);
      return;
    }
    case 'variable_update': {
      if (frame.loopKind === 'while') {
        _tmpA.set(0.24, 1.38, 4.18);
        _tmpB.set(0.46, 1.28, 3.96);
        outLocalCam.lerpVectors(_tmpA, _tmpB, eased);
        _tmpA.set(0.0, 0.24, 0.08);
        _tmpB.set(0.04, 0.26, 0.08);
        outLocalTarget.lerpVectors(_tmpA, _tmpB, eased);
        return;
      }
      evaluateInnerLocalFollowPose(frame, p, outLocalCam, outLocalTarget);
      return;
    }
    case 'break': {
      _tmpA.set(0.24, 1.66, 4.24);
      _tmpB.set(0.86, 1.72, 4.68);
      outLocalCam.lerpVectors(_tmpA, _tmpB, eased);
      _tmpA.set(0.10, 0.36, -0.58);
      _tmpB.set(0.82, 0.28, 0.02);
      outLocalTarget.lerpVectors(_tmpA, _tmpB, eased);
      return;
    }
    case 'continue': {
      _tmpA.set(-0.06, 1.68, 4.08);
      _tmpB.set(0.24, 1.66, 4.42);
      outLocalCam.lerpVectors(_tmpA, _tmpB, eased);
      _tmpA.set(-0.10, 0.44, -0.46);
      _tmpB.set(0.20, 0.48, 0.18);
      outLocalTarget.lerpVectors(_tmpA, _tmpB, eased);
      return;
    }
    case 'iteration_end': {
      if (frame.interruptedBy === 'continue') {
        _tmpA.set(0.24, 1.66, 4.42);
        _tmpB.set(0.10, 1.52, 4.56);
        outLocalCam.lerpVectors(_tmpA, _tmpB, eased);
        _tmpA.set(0.20, 0.48, 0.18);
        _tmpB.set(0.04, 0.40, 0.85);
        outLocalTarget.lerpVectors(_tmpA, _tmpB, eased);
        return;
      }
      evaluateInnerLocalFollowPose(frame, p, outLocalCam, outLocalTarget);
      return;
    }
    case 'complete': {
      if (frame.terminationReason === 'break') {
        outLocalCam.set(0.86, 1.72, 4.68);
        outLocalTarget.set(0.82, 0.28, 0.02);
        return;
      }
      outLocalCam.set(0.10, 1.62, 4.62);
      outLocalTarget.set(0.0, 0.24, 0.16);
      return;
    }
  }
}

function getWorldStationCameraPose(
  depth: number,
  outCamPos: THREE.Vector3,
  outTarget: THREE.Vector3
): void {
  if (depth <= 0) {
    // Matches Outer LoopWorldStage FOLLOW pose at WORK_STATION_POS (0, 0.56, -1.78)
    outCamPos.set(0, 2.086, 4.484);
    outTarget.set(0, 0.382, -0.444);
    return;
  }
  const tf = getLoopWorldTransform(depth);
  // Matches Inner FOLLOW pose at INNER_WORK_POS (0, 0.44, -1.38)
  outCamPos.set(0, 1.582, 3.825).multiplyScalar(tf.scale).add(tf.origin);
  outTarget.set(0, 0.298, -0.364).multiplyScalar(tf.scale).add(tf.origin);
}

/**
 * Computes world-space camera position & target for either top-level (D1-D3)
 * or nested recursive loops (2+ levels), including smooth spatial dive-in and return pullback.
 */
export function getNestedLoopCameraPose(
  activeLoop: ActiveLoopState,
  rawProgress: number,
  outCamPos: THREE.Vector3,
  outTarget: THREE.Vector3
): void {
  const depth = activeLoop.loopDepth ?? 0;
  const frames = activeLoop.loopFrames;

  // Preserve 100% existing D1-D3 behavior for non-nested outer loops
  if (depth === 0 && !activeLoop.hasNestedLoops) {
    getLoopCameraShot(activeLoop, rawProgress, outCamPos, outTarget);
    return;
  }

  // Depth 0 outer loop inside a program that has nested loops still uses outer camera math cleanly
  if (depth === 0) {
    getLoopCameraShot(activeLoop, rawProgress, outCamPos, outTarget);
    return;
  }

  const activeFrame: LoopFrameState =
    (frames && frames[activeLoop.activeFrameIndex ?? frames.length - 1]) || {
      eventId: activeLoop.eventId,
      loopId: activeLoop.loopId,
      parentLoopId: activeLoop.parentLoopId ?? null,
      loopDepth: depth,
      loopType: activeLoop.loopType ?? (activeLoop.loopKind === 'while' ? 'while' : 'for'),
      loopKind: activeLoop.loopKind,
      headerText: activeLoop.headerText,
      conditionText: activeLoop.conditionText,
      phase: activeLoop.phase,
      loopVariable: activeLoop.loopVariable,
      actualIterationValue: activeLoop.actualIterationValue,
      watchedVariables: activeLoop.watchedVariables,
      rangeSpec: activeLoop.rangeSpec,
      iterationIndex: activeLoop.iterationIndex,
      iterationNumber: activeLoop.iterationNumber,
      totalIterations: activeLoop.totalIterations,
      completedIterations: activeLoop.completedIterations,
      willContinue: activeLoop.willContinue,
      conditionResult: activeLoop.conditionResult,
      conditionEvaluationCount: activeLoop.conditionEvaluationCount,
      gateState: activeLoop.gateState,
      updatedVariable: activeLoop.updatedVariable,
      terminationReason: activeLoop.terminationReason,
      interruptedBy: activeLoop.interruptedBy,
      controlTransferType: activeLoop.controlTransferType,
      controlFlowTargetLoopId: activeLoop.controlFlowTargetLoopId,
      skippedSourceLines: activeLoop.skippedSourceLines,
      nextExecutionTarget: activeLoop.nextExecutionTarget,
      interruptedIterationNumber: activeLoop.interruptedIterationNumber,
      entryEventId: activeLoop.entryEventId,
      exitEventId: activeLoop.exitEventId,
      bodySubStartU: activeLoop.bodySubStartU,
      bodySubEndU: activeLoop.bodySubEndU,
      bodySummary: activeLoop.bodySummary,
    };

  const p = clamp01(rawProgress);
  const tf = getLoopWorldTransform(depth);

  // 1. Cinematic Dive-In (Parent Work Station -> Curved Forward/Descending Dolly -> Inner World Overview)
  if (activeFrame.phase === 'establish') {
    getWorldStationCameraPose(depth - 1, _camP0, _camT0);
    evaluateInnerLocalPose(activeFrame, 1.0, _camP1, _camT1);
    localToWorldPoint(depth, _camP1, _camP1);
    localToWorldPoint(depth, _camT1, _camT1);

    const diveT = Easing.smootherstep(p);
    const arcEnv = Math.sin(Math.PI * diveT);
    const lateralDir = depth % 2 === 1 ? 1 : -1;

    outCamPos.lerpVectors(_camP0, _camP1, diveT);
    outCamPos.x += lateralDir * 0.52 * tf.scale * arcEnv;
    outCamPos.y += 0.24 * tf.scale * arcEnv;

    outTarget.lerpVectors(_camT0, _camT1, diveT);
    outTarget.x += lateralDir * 0.22 * tf.scale * arcEnv;
    return;
  }

  // 2. Cinematic Return Pullback (Inner World -> Smooth Reverse Dolly -> Parent Work Station)
  if (activeFrame.phase === 'complete') {
    evaluateInnerLocalPose(activeFrame, 0.0, _camP0, _camT0);
    localToWorldPoint(depth, _camP0, _camP0);
    localToWorldPoint(depth, _camT0, _camT0);

    getWorldStationCameraPose(depth - 1, _camP1, _camT1);

    const pullT = Easing.smootherstep(clamp01((p - 0.14) / 0.86));
    const arcEnv = Math.sin(Math.PI * pullT);
    const lateralDir = depth % 2 === 1 ? -1 : 1;

    outCamPos.lerpVectors(_camP0, _camP1, pullT);
    outCamPos.x += lateralDir * 0.46 * tf.scale * arcEnv;
    outCamPos.y += 0.30 * tf.scale * arcEnv;

    outTarget.lerpVectors(_camT0, _camT1, pullT);
    outTarget.x += lateralDir * 0.18 * tf.scale * arcEnv;
    return;
  }

  // 3. Active Inner World Execution Framing
  evaluateInnerLocalPose(activeFrame, p, _camP0, _camT0);
  localToWorldPoint(depth, _camP0, outCamPos);
  localToWorldPoint(depth, _camT0, outTarget);
}
