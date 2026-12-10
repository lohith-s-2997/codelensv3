import * as THREE from 'three';
import { BranchSummary } from '../../../types/semantic';
import { ActiveConditionalState, DecisionFrameState } from '../../../types/visualization';
import { Easing } from '../motion/Easing';
import {
  getLivingDecisionCameraPose,
  shouldUseLivingDecisionTree,
} from './decisionTreeMath';

export const DECISION_CHAMBER_DEFAULT_POS = new THREE.Vector3(0, 0.5, 6.8);
export const DECISION_CHAMBER_DEFAULT_TARGET = new THREE.Vector3(0, 0, 0);

// Approach origin and Gate threshold so the existing DataOrb settles cleanly before entering the core
export const DECISION_APPROACH_START_POS = new THREE.Vector3(-2.65, 0.22, 1.48);
export const DECISION_GATE_ENTRY_POS = new THREE.Vector3(-0.94, 0.40, 0.68);
export const DECISION_CONTINUATION_POS = new THREE.Vector3(0, 0.36, -2.32);

const CASCADE_GATE_SPACING_X = 2.65;

export interface DecisionGateSpec {
  branchIndex: number;
  branchId: string;
  branchKind: 'if' | 'elif';
  conditionText: string;
  position: THREE.Vector3;
  entryPos: THREE.Vector3;
  resultRevealPos: THREE.Vector3;
  spineU: number;
  quaternion: [number, number, number, number];
}

export interface DecisionBranchRouteSpec {
  branchIndex: number;
  branchId: string;
  branchKind: 'if' | 'elif' | 'else';
  label: string;
  originGateIndex: number;
  originPos: THREE.Vector3;
  stationPos: THREE.Vector3;
  continuationPos: THREE.Vector3;
  labelPos: THREE.Vector3;
  gateEntryCurve: THREE.CubicBezierCurve3;
  entryCurve: THREE.CubicBezierCurve3;
  continuationCurve: THREE.CubicBezierCurve3;
  curve: THREE.CurvePath<THREE.Vector3>;
  entryFraction: number;
  semanticTone: 'true' | 'false';
}

export interface DecisionChainLinkSpec {
  fromGateIndex: number;
  toGateIndex: number;
  curve: THREE.CubicBezierCurve3;
}

export interface DecisionLayoutSpec {
  approachOriginPos: THREE.Vector3;
  gateEntryPos: THREE.Vector3;
  approachCurve: THREE.CubicBezierCurve3;
  bypassCurve: THREE.CubicBezierCurve3;
  bypassEndPos: THREE.Vector3;
  gates: DecisionGateSpec[];
  routes: DecisionBranchRouteSpec[];
  chainLinks: DecisionChainLinkSpec[];
  exitAnchorPos: THREE.Vector3;
  hasElse: boolean;
}

export interface DecisionOrbJourneySample {
  activeRouteId: string | null;
  routeOrbU: number;
  isTravelingOnRoute: boolean;
  activeChainLinkIndex: number | null;
  chainLinkOrbU: number;
  isTravelingOnChain: boolean;
  revealingGateProgress: number;
  isTraveling: boolean;
}

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpOrbPos = new THREE.Vector3();
const _tmpOrbTan = new THREE.Vector3();

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function buildBranchCurvePath(
  gateEntryPos: THREE.Vector3,
  originPos: THREE.Vector3,
  ctrl1: THREE.Vector3,
  ctrl2: THREE.Vector3,
  stationPos: THREE.Vector3,
  contCtrl1: THREE.Vector3,
  contCtrl2: THREE.Vector3,
  continuationPos: THREE.Vector3
): {
  gateEntryCurve: THREE.CubicBezierCurve3;
  entryCurve: THREE.CubicBezierCurve3;
  continuationCurve: THREE.CubicBezierCurve3;
  curve: THREE.CurvePath<THREE.Vector3>;
  entryFraction: number;
} {
  const gateEntryCurve = new THREE.CubicBezierCurve3(
    gateEntryPos.clone(),
    new THREE.Vector3(
      THREE.MathUtils.lerp(gateEntryPos.x, originPos.x, 0.35),
      THREE.MathUtils.lerp(gateEntryPos.y, originPos.y, 0.45),
      THREE.MathUtils.lerp(gateEntryPos.z, originPos.z, 0.35)
    ),
    new THREE.Vector3(
      THREE.MathUtils.lerp(gateEntryPos.x, originPos.x, 0.72),
      THREE.MathUtils.lerp(gateEntryPos.y, originPos.y, 0.85),
      THREE.MathUtils.lerp(gateEntryPos.z, originPos.z, 0.72)
    ),
    originPos.clone()
  );

  const entryCurve = new THREE.CubicBezierCurve3(
    originPos.clone(),
    ctrl1,
    ctrl2,
    stationPos.clone()
  );
  const continuationCurve = new THREE.CubicBezierCurve3(
    stationPos.clone(),
    contCtrl1,
    contCtrl2,
    continuationPos.clone()
  );
  const curve = new THREE.CurvePath<THREE.Vector3>();
  curve.add(entryCurve);
  curve.add(continuationCurve);

  const entryLen = entryCurve.getLength();
  const totalLen = Math.max(0.001, curve.getLength());
  const entryFraction = clamp01(entryLen / totalLen);

  return { gateEntryCurve, entryCurve, continuationCurve, curve, entryFraction };
}

export function getActiveDecisionFrame(
  activeConditional: ActiveConditionalState | null | undefined
): DecisionFrameState | null {
  if (!activeConditional) return null;
  const frames = activeConditional.frames;
  if (frames && frames.length > 0) {
    const idx = Math.max(
      0,
      Math.min(frames.length - 1, activeConditional.activeFrameIndex ?? frames.length - 1)
    );
    return frames[idx];
  }
  return {
    conditionId: activeConditional.conditionId,
    depth: 0,
    sourceLine: activeConditional.branches[0]?.sourceLine ?? 1,
    headerText: activeConditional.conditionText ?? 'if condition',
    branches: activeConditional.branches,
    activeBranchIndex: activeConditional.activeBranchIndex ?? 0,
    selectedBranchId: activeConditional.activeBranchId,
    selectedBranchIndex: activeConditional.activeBranchIndex,
    selectedBranchKind: activeConditional.activeBranchKind,
    maxRevealedGateIndex: activeConditional.maxRevealedGateIndex,
    hasTestSubEventForBranch: activeConditional.hasTestSubEventForBranch,
    conditionText: activeConditional.conditionText,
    conditionResult: activeConditional.conditionResult,
    evalStage: activeConditional.evalStage,
    conditionDetail: activeConditional.conditionDetail ?? null,
    variableSnapshot: activeConditional.variableSnapshot,
    phase: activeConditional.phase,
    executionSummary: activeConditional.executionSummary ?? null,
  };
}

/**
 * Builds deterministic 3D geometry strictly for the AST branches that actually exist:
 * - Plain `if`: 1 central Quantum Decision Core + 1 TRUE pathway (no fabricated FALSE path).
 * - `if / else`: 1 central Quantum Decision Core + separate TRUE & FALSE 3D Bezier curves.
 * - `if / elif / ... / [else]`: Dynamic non-overlapping cascade spine supporting arbitrary elif counts.
 */
export function buildDecisionLayout(branches: BranchSummary[]): DecisionLayoutSpec {
  const safeBranches: BranchSummary[] =
    branches.length > 0
      ? branches
      : [
          {
            branchId: 'default:branch:0',
            branchKind: 'if',
            branchIndex: 0,
            conditionText: 'condition',
            sourceLine: 1,
            status: 'pending',
          },
        ];

  const testBranches = safeBranches.filter((b) => b.branchKind !== 'else');
  const elseBranch = safeBranches.find((b) => b.branchKind === 'else') || null;
  const G = Math.max(1, testBranches.length);
  const hasElse = elseBranch !== null;

  const gates: DecisionGateSpec[] = [];
  const routes: DecisionBranchRouteSpec[] = [];
  const chainLinks: DecisionChainLinkSpec[] = [];

  if (G === 1 && !hasElse) {
    // Plain `if` without `else`: render ONLY the TRUE branch. Never fabricate a FALSE path.
    const b0 = testBranches[0];
    const gatePos = new THREE.Vector3(0, 0.44, 0.46);
    const gateEntryPos = DECISION_GATE_ENTRY_POS.clone();
    const approachOriginPos = DECISION_APPROACH_START_POS.clone();

    gates.push({
      branchIndex: b0.branchIndex,
      branchId: b0.branchId,
      branchKind: 'if',
      conditionText: b0.conditionText || 'condition',
      position: gatePos,
      entryPos: gateEntryPos.clone(),
      resultRevealPos: gatePos.clone().add(new THREE.Vector3(0, 0.5, 0)),
      spineU: 0,
      quaternion: [0, 0, 0, 1],
    });

    const trueStation = new THREE.Vector3(-1.72, 0.48, -0.78);
    const continuationPos = new THREE.Vector3(-0.18, 0.36, -2.32);
    const truePaths = buildBranchCurvePath(
      gateEntryPos,
      gatePos,
      new THREE.Vector3(-0.72, 0.48, 0.16),
      new THREE.Vector3(-1.48, 0.52, -0.22),
      trueStation,
      new THREE.Vector3(-1.82, 0.44, -1.34),
      new THREE.Vector3(-0.92, 0.38, -1.98),
      continuationPos
    );

    routes.push({
      branchIndex: b0.branchIndex,
      branchId: b0.branchId,
      branchKind: 'if',
      label: 'TRUE',
      originGateIndex: 0,
      originPos: gatePos.clone(),
      stationPos: trueStation,
      continuationPos,
      labelPos: new THREE.Vector3(-1.26, 0.92, -0.14),
      ...truePaths,
      semanticTone: 'true',
    });

    const approachCurve = new THREE.CubicBezierCurve3(
      approachOriginPos.clone(),
      new THREE.Vector3(-2.05, 0.28, 1.24),
      new THREE.Vector3(-1.42, 0.36, 0.92),
      gateEntryPos.clone()
    );

    // Subtle neutral continuation route around the unentered `if` gate when condition is False
    const bypassCurve = new THREE.CubicBezierCurve3(
      gateEntryPos.clone(),
      new THREE.Vector3(-0.22, 0.34, -0.15),
      new THREE.Vector3(0.18, 0.34, -1.25),
      continuationPos.clone()
    );

    return {
      approachOriginPos,
      gateEntryPos,
      approachCurve,
      bypassCurve,
      bypassEndPos: continuationPos.clone(),
      gates,
      routes,
      chainLinks,
      exitAnchorPos: continuationPos,
      hasElse: false,
    };
  }

  if (G === 1 && hasElse && elseBranch) {
    // Symmetrical `if / else`: TRUE left (lime) & FALSE right (cyan), converging to shared continuation
    const b0 = testBranches[0];
    const gatePos = new THREE.Vector3(0, 0.44, 0.48);
    const gateEntryPos = DECISION_GATE_ENTRY_POS.clone();
    const approachOriginPos = DECISION_APPROACH_START_POS.clone();

    gates.push({
      branchIndex: b0.branchIndex,
      branchId: b0.branchId,
      branchKind: 'if',
      conditionText: b0.conditionText || 'condition',
      position: gatePos,
      entryPos: gateEntryPos.clone(),
      resultRevealPos: gatePos.clone().add(new THREE.Vector3(0, 0.5, 0)),
      spineU: 0,
      quaternion: [0, 0, 0, 1],
    });

    const trueStation = new THREE.Vector3(-1.75, 0.62, -0.74);
    const falseStation = new THREE.Vector3(1.75, -0.28, -0.74);
    const sharedContinuation = DECISION_CONTINUATION_POS.clone();

    const truePaths = buildBranchCurvePath(
      gateEntryPos,
      gatePos,
      new THREE.Vector3(-0.75, 0.65, 0.22),
      new THREE.Vector3(-1.50, 0.70, -0.18),
      trueStation,
      new THREE.Vector3(-1.85, 0.52, -1.36),
      new THREE.Vector3(-0.90, 0.38, -2.02),
      sharedContinuation
    );

    routes.push({
      branchIndex: b0.branchIndex,
      branchId: b0.branchId,
      branchKind: 'if',
      label: 'TRUE',
      originGateIndex: 0,
      originPos: gatePos.clone(),
      stationPos: trueStation,
      continuationPos: sharedContinuation,
      labelPos: new THREE.Vector3(-1.35, 1.12, -0.12),
      ...truePaths,
      semanticTone: 'true',
    });

    const falsePaths = buildBranchCurvePath(
      gateEntryPos,
      gatePos,
      new THREE.Vector3(0.75, -0.12, 0.22),
      new THREE.Vector3(1.50, -0.22, -0.18),
      falseStation,
      new THREE.Vector3(1.85, -0.18, -1.36),
      new THREE.Vector3(0.90, 0.22, -2.02),
      sharedContinuation
    );

    routes.push({
      branchIndex: elseBranch.branchIndex,
      branchId: elseBranch.branchId,
      branchKind: 'else',
      label: 'FALSE',
      originGateIndex: 0,
      originPos: gatePos.clone(),
      stationPos: falseStation,
      continuationPos: sharedContinuation,
      labelPos: new THREE.Vector3(1.35, 0.22, -0.12),
      ...falsePaths,
      semanticTone: 'false',
    });

    const approachCurve = new THREE.CubicBezierCurve3(
      approachOriginPos.clone(),
      new THREE.Vector3(-2.05, 0.28, 1.24),
      new THREE.Vector3(-1.42, 0.36, 0.92),
      gateEntryPos.clone()
    );

    return {
      approachOriginPos,
      gateEntryPos,
      approachCurve,
      bypassCurve: falsePaths.entryCurve.clone(),
      bypassEndPos: sharedContinuation.clone(),
      gates,
      routes,
      chainLinks,
      exitAnchorPos: sharedContinuation,
      hasElse: true,
    };
  }

  // Dynamic non-overlapping spine for `if / elif / ... / [else]` (Stage D4.4)
  // Gate 0 starts centered at x = 0 so initial framing & progressive reveal feel anchored
  // while arbitrary numbers of elif clauses expand smoothly along +X without overlap.
  const gateEntryPos0 = DECISION_GATE_ENTRY_POS.clone();
  const approachOriginPos = DECISION_APPROACH_START_POS.clone();

  for (let k = 0; k < G; k++) {
    const b = testBranches[k];
    const gx = k * CASCADE_GATE_SPACING_X;
    const gz = 0.52 - Math.sin(k * 0.42) * 0.16;
    const gatePos = new THREE.Vector3(gx, 0.44, gz);
    const entryPos =
      k === 0
        ? gateEntryPos0.clone()
        : new THREE.Vector3(gx - 0.94, 0.4, gz + 0.16);

    gates.push({
      branchIndex: b.branchIndex,
      branchId: b.branchId,
      branchKind: k === 0 ? 'if' : 'elif',
      conditionText: b.conditionText || 'condition',
      position: gatePos,
      entryPos,
      resultRevealPos: gatePos.clone().add(new THREE.Vector3(0, 0.5, 0)),
      spineU: k * (1 / Math.max(1, G - 1)),
      quaternion: [0, 0, 0, 1],
    });

    const stationPos = new THREE.Vector3(gx - 0.14, 0.48, -0.92);
    const routeContinuationPos = new THREE.Vector3(gx, 0.36, -2.35);

    const branchPaths = buildBranchCurvePath(
      entryPos,
      gatePos,
      new THREE.Vector3(gx - 0.06, 0.5, gz - 0.44),
      new THREE.Vector3(gx - 0.12, 0.52, -0.44),
      stationPos,
      new THREE.Vector3(gx - 0.12, 0.44, -1.48),
      new THREE.Vector3(gx - 0.04, 0.38, -2.02),
      routeContinuationPos
    );

    routes.push({
      branchIndex: b.branchIndex,
      branchId: b.branchId,
      branchKind: k === 0 ? 'if' : 'elif',
      label: 'TRUE',
      originGateIndex: k,
      originPos: gatePos.clone(),
      stationPos,
      continuationPos: routeContinuationPos,
      labelPos: new THREE.Vector3(gx - 0.3, 0.92, -0.22),
      ...branchPaths,
      semanticTone: 'true',
    });

    if (k > 0) {
      const prevGate = gates[k - 1];
      chainLinks.push({
        fromGateIndex: k - 1,
        toGateIndex: k,
        curve: new THREE.CubicBezierCurve3(
          prevGate.entryPos.clone(),
          new THREE.Vector3(
            prevGate.position.x - 0.08,
            0.34,
            prevGate.position.z + 0.56
          ),
          new THREE.Vector3(
            (prevGate.position.x + gatePos.x) * 0.5,
            0.36,
            (prevGate.position.z + gz) * 0.5 + 0.42
          ),
          entryPos.clone()
        ),
      });
    }
  }

  const lastGate = gates[gates.length - 1];
  const bypassEndPos = new THREE.Vector3(
    lastGate.position.x + (hasElse ? 1.12 : 0.95),
    0.36,
    -2.35
  );

  if (hasElse && elseBranch) {
    const elseStation = new THREE.Vector3(lastGate.position.x + 1.88, 0.48, -0.74);
    const elseContinuation = bypassEndPos.clone();
    const elsePaths = buildBranchCurvePath(
      lastGate.entryPos,
      lastGate.position,
      new THREE.Vector3(lastGate.position.x + 0.76, 0.48, lastGate.position.z - 0.12),
      new THREE.Vector3(lastGate.position.x + 1.54, 0.52, -0.32),
      elseStation,
      new THREE.Vector3(elseStation.x - 0.08, 0.42, -1.46),
      new THREE.Vector3(elseContinuation.x + 0.35, 0.38, -2.02),
      elseContinuation
    );
    routes.push({
      branchIndex: elseBranch.branchIndex,
      branchId: elseBranch.branchId,
      branchKind: 'else',
      label: 'ELSE',
      originGateIndex: G - 1,
      originPos: lastGate.position.clone(),
      stationPos: elseStation,
      continuationPos: elseContinuation,
      labelPos: new THREE.Vector3(lastGate.position.x + 1.28, 0.92, -0.14),
      ...elsePaths,
      semanticTone: 'false',
    });
  }

  const approachCurve = new THREE.CubicBezierCurve3(
    approachOriginPos.clone(),
    new THREE.Vector3(-2.05, 0.28, 1.24),
    new THREE.Vector3(-1.42, 0.36, 0.92),
    gateEntryPos0.clone()
  );

  // Subtle unlabelled neutral continuation path when all if/elif fail and NO else exists
  const bypassCurve = new THREE.CubicBezierCurve3(
    lastGate.entryPos.clone(),
    new THREE.Vector3(lastGate.position.x + 0.45, 0.34, lastGate.position.z + 0.45),
    new THREE.Vector3(lastGate.position.x + 1.12, 0.34, -0.95),
    bypassEndPos.clone()
  );

  return {
    approachOriginPos,
    gateEntryPos: gateEntryPos0,
    approachCurve,
    bypassCurve,
    bypassEndPos,
    gates,
    routes,
    chainLinks,
    exitAnchorPos: bypassEndPos,
    hasElse,
  };
}

export function getSelectedDecisionRoute(
  layout: DecisionLayoutSpec,
  frame: DecisionFrameState,
  selectedOverride?: string | null
): DecisionBranchRouteSpec | null {
  const targetId = selectedOverride ?? frame.selectedBranchId;
  if (targetId) {
    const byId = layout.routes.find((r) => r.branchId === targetId);
    if (byId) return byId;
  }
  if (frame.selectedBranchIndex !== null && frame.selectedBranchIndex !== undefined) {
    const byIdx = layout.routes.find((r) => r.branchIndex === frame.selectedBranchIndex);
    if (byIdx) return byIdx;
  }
  return null;
}

export function getFocusedGateIndex(
  layout: DecisionLayoutSpec,
  frame: DecisionFrameState
): number {
  const exactIdx = layout.gates.findIndex(
    (g) => g.branchIndex === frame.activeBranchIndex
  );
  if (exactIdx >= 0) return exactIdx;
  if (frame.selectedBranchKind === 'else' || frame.phase === 'bypass') {
    return Math.max(0, layout.gates.length - 1);
  }
  const revealed = frame.maxRevealedGateIndex ?? 0;
  return Math.max(0, Math.min(layout.gates.length - 1, revealed));
}

export function getActiveExitAnchorPos(
  layout: DecisionLayoutSpec,
  frame: DecisionFrameState
): THREE.Vector3 {
  const selectedRoute = getSelectedDecisionRoute(layout, frame);
  if (selectedRoute) return selectedRoute.continuationPos;
  const gateIdx = getFocusedGateIndex(layout, frame);
  const routeForGate = layout.routes[gateIdx];
  if (frame.phase === 'bypass' || (frame.phase === 'completed' && !frame.selectedBranchId)) {
    return layout.bypassEndPos;
  }
  return routeForGate ? routeForGate.continuationPos : layout.exitAnchorPos;
}

function getChainTravelWindow(
  frame: DecisionFrameState,
  focusedIdx: number
): { hasChainTravel: boolean; travelWindowEnd: number } {
  if (focusedIdx <= 0) {
    return { hasChainTravel: false, travelWindowEnd: 0 };
  }
  if (frame.evalStage === 'scanning') {
    return { hasChainTravel: true, travelWindowEnd: 0.48 };
  }
  if (frame.evalStage === 'verdict' && !frame.hasTestSubEventForBranch) {
    return { hasChainTravel: true, travelWindowEnd: 0.42 };
  }
  return { hasChainTravel: false, travelWindowEnd: 0 };
}

/**
 * Evaluates C⁰ continuous 3D position, forward tangent, and normalized BranchPath/ChainLink u
 * for the existing DataOrb across every semantic phase of D4.3 and D4.4.
 */
export function getDecisionOrbJourney(
  frame: DecisionFrameState,
  layout: DecisionLayoutSpec,
  rawProgress: number,
  outPosition: THREE.Vector3,
  outTangent: THREE.Vector3
): DecisionOrbJourneySample {
  const p = clamp01(rawProgress);
  const selectedRoute = getSelectedDecisionRoute(layout, frame);
  const focusedIdx = getFocusedGateIndex(layout, frame);
  const focusedGate = layout.gates[focusedIdx] ?? layout.gates[0];

  switch (frame.phase) {
    case 'opening': {
      const t = Easing.smootherstep(p);
      layout.approachCurve.getPointAt(t, outPosition);
      layout.approachCurve.getTangentAt(t, outTangent);
      return {
        activeRouteId: null,
        routeOrbU: 0,
        isTravelingOnRoute: false,
        activeChainLinkIndex: null,
        chainLinkOrbU: 0,
        isTravelingOnChain: false,
        revealingGateProgress: 1,
        isTraveling: true,
      };
    }

    case 'evaluating': {
      const { hasChainTravel, travelWindowEnd } = getChainTravelWindow(frame, focusedIdx);
      const link = hasChainTravel ? layout.chainLinks[focusedIdx - 1] : undefined;

      if (hasChainTravel && link && p < travelWindowEnd) {
        const lt = Easing.smootherstep(p / travelWindowEnd);
        link.curve.getPointAt(lt, outPosition);
        link.curve.getTangentAt(lt, outTangent);
        return {
          activeRouteId: null,
          routeOrbU: 0,
          isTravelingOnRoute: false,
          activeChainLinkIndex: focusedIdx - 1,
          chainLinkOrbU: lt,
          isTravelingOnChain: true,
          revealingGateProgress: Easing.smoothstep(clamp01(lt * 1.15)),
          isTraveling: true,
        };
      }

      outPosition.copy(focusedGate.entryPos);
      outTangent.set(1, 0, -0.22).normalize();
      return {
        activeRouteId: null,
        routeOrbU: 0,
        isTravelingOnRoute: false,
        activeChainLinkIndex: hasChainTravel ? focusedIdx - 1 : null,
        chainLinkOrbU: 1,
        isTravelingOnChain: false,
        revealingGateProgress: 1,
        isTraveling: false,
      };
    }

    case 'selected': {
      const route = selectedRoute ?? layout.routes[0];
      // [0, 0.36]: smooth entry from active gate's entryPos into the DecisionGate core as path awakens
      // [0.36, 1.0]: smooth curved journey along the selected BranchPath to the execution station
      if (p < 0.36) {
        const gt = Easing.smootherstep(p / 0.36);
        route.gateEntryCurve.getPointAt(gt, outPosition);
        route.gateEntryCurve.getTangentAt(gt, outTangent);
        return {
          activeRouteId: route.branchId,
          routeOrbU: 0,
          isTravelingOnRoute: false,
          activeChainLinkIndex: null,
          chainLinkOrbU: 1,
          isTravelingOnChain: false,
          revealingGateProgress: 1,
          isTraveling: true,
        };
      }
      const rt = Easing.smootherstep((p - 0.36) / 0.64);
      route.entryCurve.getPointAt(rt, outPosition);
      route.entryCurve.getTangentAt(rt, outTangent);
      return {
        activeRouteId: route.branchId,
        routeOrbU: rt * route.entryFraction,
        isTravelingOnRoute: true,
        activeChainLinkIndex: null,
        chainLinkOrbU: 1,
        isTravelingOnChain: false,
        revealingGateProgress: 1,
        isTraveling: true,
      };
    }

    case 'executing': {
      const route = selectedRoute ?? layout.routes[0];
      outPosition.copy(route.stationPos);
      outTangent.set(0, 0, -1);
      return {
        activeRouteId: route.branchId,
        routeOrbU: route.entryFraction,
        isTravelingOnRoute: true,
        activeChainLinkIndex: null,
        chainLinkOrbU: 1,
        isTravelingOnChain: false,
        revealingGateProgress: 1,
        isTraveling: false,
      };
    }

    case 'exiting': {
      const route = selectedRoute ?? layout.routes[0];
      const ct = Easing.smootherstep(p);
      route.continuationCurve.getPointAt(ct, outPosition);
      route.continuationCurve.getTangentAt(ct, outTangent);
      const u = route.entryFraction + ct * (1 - route.entryFraction);
      return {
        activeRouteId: route.branchId,
        routeOrbU: u,
        isTravelingOnRoute: true,
        activeChainLinkIndex: null,
        chainLinkOrbU: 1,
        isTravelingOnChain: false,
        revealingGateProgress: 1,
        isTraveling: true,
      };
    }

    case 'bypass': {
      const bt = Easing.smootherstep(p);
      layout.bypassCurve.getPointAt(bt, outPosition);
      layout.bypassCurve.getTangentAt(bt, outTangent);
      return {
        activeRouteId: null,
        routeOrbU: 0,
        isTravelingOnRoute: false,
        activeChainLinkIndex: null,
        chainLinkOrbU: 1,
        isTravelingOnChain: false,
        revealingGateProgress: 1,
        isTraveling: true,
      };
    }

    case 'completed': {
      const endPos = selectedRoute ? selectedRoute.continuationPos : layout.bypassEndPos;
      outPosition.copy(endPos);
      outTangent.set(0, 0, -1);
      return {
        activeRouteId: selectedRoute ? selectedRoute.branchId : null,
        routeOrbU: 1,
        isTravelingOnRoute: false,
        activeChainLinkIndex: null,
        chainLinkOrbU: 1,
        isTravelingOnChain: false,
        revealingGateProgress: 1,
        isTraveling: false,
      };
    }
  }
}

/**
 * Computes progressive wave awakening (0..1) along the selected BranchPath
 * and smooth dimming progress for unselected paths.
 */
export function getBranchWaveProgress(
  frame: DecisionFrameState,
  rawProgress: number
): number {
  const p = clamp01(rawProgress);
  if (frame.phase === 'selected') {
    // Progressive wave launches from the DecisionGate across the whole selected path over [0..0.58]
    return Easing.smootherstep(clamp01(p / 0.58));
  }
  if (frame.phase === 'executing' || frame.phase === 'exiting' || frame.phase === 'completed') {
    return 1;
  }
  return 0;
}

/**
 * Computes progressive wave pulse along the FALSE continuation ChainLink when transitioning
 * from rejected Gate k-1 toward Gate k.
 */
export function getChainLinkWaveProgress(
  frame: DecisionFrameState,
  linkIndex: number,
  rawProgress: number
): number {
  const p = clamp01(rawProgress);
  const focusedIdx = frame.activeBranchIndex ?? 0;

  if (frame.phase === 'evaluating' && frame.evalStage === 'verdict' && frame.conditionResult === false) {
    if (linkIndex === focusedIdx) {
      return Easing.smootherstep(clamp01((p - 0.35) / 0.6));
    }
  }

  if (frame.phase === 'evaluating' && linkIndex === focusedIdx - 1) {
    const { hasChainTravel, travelWindowEnd } = getChainTravelWindow(frame, focusedIdx);
    if (hasChainTravel) {
      return Easing.smootherstep(clamp01(p / Math.max(0.1, travelWindowEnd)));
    }
    return 1;
  }

  return linkIndex < (frame.maxRevealedGateIndex ?? 0) ? 1 : 0;
}

function getCascadeGateFocusPos(gate: DecisionGateSpec, out: THREE.Vector3): THREE.Vector3 {
  return out.set(gate.position.x - 0.36, 1.38, gate.position.z + 4.32);
}
function getCascadeGateFocusTarget(gate: DecisionGateSpec, out: THREE.Vector3): THREE.Vector3 {
  return out.set(gate.position.x - 0.1, 0.45, gate.position.z - 0.16);
}
function getCascadeGateScanEndPos(gate: DecisionGateSpec, out: THREE.Vector3): THREE.Vector3 {
  return out.set(gate.position.x - 0.28, 1.36, gate.position.z + 4.22);
}
function getCascadeGateScanEndTarget(gate: DecisionGateSpec, out: THREE.Vector3): THREE.Vector3 {
  return out.set(gate.position.x - 0.05, 0.46, gate.position.z - 0.18);
}
function getCascadeGateVerdictPos(gate: DecisionGateSpec, out: THREE.Vector3): THREE.Vector3 {
  return out.set(gate.position.x - 0.16, 1.54, gate.position.z + 4.82);
}
function getCascadeGateVerdictTarget(gate: DecisionGateSpec, out: THREE.Vector3): THREE.Vector3 {
  return out.set(gate.position.x, 0.42, gate.position.z - 0.28);
}

const _camPosA = new THREE.Vector3();
const _camPosB = new THREE.Vector3();
const _camTgtA = new THREE.Vector3();
const _camTgtB = new THREE.Vector3();

/**
 * Stage D4.3 (6-Shot Single Gate) & Stage D4.4 (7-Shot Progressive Cascade Choreography):
 * - Shot A Overview -> Shot B Condition Focus -> Shot C FALSE Transition -> Shot D Next Gate Reveal
 *   -> Shot E TRUE/ELSE Acceptance -> Shot F Execution Follow -> Shot G Convergence.
 * All shots are C⁰ continuous across adjacent events and strictly inside OrbitControls limits
 * (distance [3.5, 12], polar [PI/6, PI/2]).
 */
export function getDecisionCameraPose(
  activeConditional: ActiveConditionalState,
  rawProgress: number,
  outCamPos: THREE.Vector3,
  outCamTarget: THREE.Vector3
): void {
  if (shouldUseLivingDecisionTree(activeConditional)) {
    getLivingDecisionCameraPose(activeConditional, rawProgress, outCamPos, outCamTarget);
    return;
  }

  const frame = getActiveDecisionFrame(activeConditional);
  if (!frame) {
    outCamPos.copy(DECISION_CHAMBER_DEFAULT_POS);
    outCamTarget.copy(DECISION_CHAMBER_DEFAULT_TARGET);
    return;
  }

  const layout = buildDecisionLayout(frame.branches);
  const p = clamp01(rawProgress);
  const selectedRoute = getSelectedDecisionRoute(layout, frame);

  // Preserve D4.3 refined 6-shot framing when there is only 1 test gate (`if` or `if/else`)
  if (layout.gates.length <= 1) {
    const overviewPosX = layout.hasElse ? -0.1 : -0.34;
    const overviewTargetX = layout.hasElse ? -0.14 : -0.42;

    const shotOverviewPos = _tmpVecA.set(overviewPosX, 1.98, 6.48);
    const shotOverviewTarget = _tmpVecB.set(overviewTargetX, 0.34, -0.35);

    switch (frame.phase) {
      case 'opening': {
        const t = Easing.smootherstep(p);
        outCamPos.set(
          THREE.MathUtils.lerp(shotOverviewPos.x, -0.58, t),
          THREE.MathUtils.lerp(shotOverviewPos.y, 1.48, t),
          THREE.MathUtils.lerp(shotOverviewPos.z, 5.18, t)
        );
        outCamTarget.set(
          THREE.MathUtils.lerp(shotOverviewTarget.x, -0.28, t),
          THREE.MathUtils.lerp(shotOverviewTarget.y, 0.44, t),
          THREE.MathUtils.lerp(shotOverviewTarget.z, 0.38, t)
        );
        break;
      }

      case 'evaluating': {
        if (frame.evalStage !== 'verdict') {
          const t = Easing.smootherstep(p);
          outCamPos.set(
            THREE.MathUtils.lerp(-0.58, -0.42, t),
            THREE.MathUtils.lerp(1.48, 1.36, t),
            THREE.MathUtils.lerp(5.18, 4.82, t)
          );
          outCamTarget.set(
            THREE.MathUtils.lerp(-0.28, -0.16, t),
            THREE.MathUtils.lerp(0.44, 0.46, t),
            THREE.MathUtils.lerp(0.38, 0.34, t)
          );
        } else {
          const t = Easing.smootherstep(p);
          const startPosX = frame.hasTestSubEventForBranch ? -0.42 : -0.58;
          const startPosY = frame.hasTestSubEventForBranch ? 1.36 : 1.48;
          const startPosZ = frame.hasTestSubEventForBranch ? 4.82 : 5.18;
          const startTgtX = frame.hasTestSubEventForBranch ? -0.16 : -0.28;
          const startTgtY = frame.hasTestSubEventForBranch ? 0.46 : 0.44;
          const startTgtZ = frame.hasTestSubEventForBranch ? 0.34 : 0.38;
          outCamPos.set(
            THREE.MathUtils.lerp(startPosX, layout.hasElse ? 0.0 : -0.32, t),
            THREE.MathUtils.lerp(startPosY, 1.78, t),
            THREE.MathUtils.lerp(startPosZ, 5.75, t)
          );
          outCamTarget.set(
            THREE.MathUtils.lerp(startTgtX, layout.hasElse ? 0.0 : -0.38, t),
            THREE.MathUtils.lerp(startTgtY, 0.38, t),
            THREE.MathUtils.lerp(startTgtZ, -0.25, t)
          );
        }
        break;
      }

      case 'selected': {
        const route = selectedRoute ?? layout.routes[0];
        const revealPosX = layout.hasElse ? 0.0 : -0.32;
        const revealTargetX = layout.hasElse ? 0.0 : -0.38;

        if (p < 0.36) {
          const t = Easing.smootherstep(p / 0.36);
          outCamPos.set(
            THREE.MathUtils.lerp(revealPosX, route.originPos.x * 0.3 + route.stationPos.x * 0.14, t),
            THREE.MathUtils.lerp(1.78, 1.66, t),
            THREE.MathUtils.lerp(5.75, 5.38, t)
          );
          outCamTarget.set(
            THREE.MathUtils.lerp(revealTargetX, route.stationPos.x * 0.24, t),
            THREE.MathUtils.lerp(0.38, 0.42, t),
            THREE.MathUtils.lerp(-0.25, -0.05, t)
          );
        } else {
          const rt = Easing.smootherstep((p - 0.36) / 0.64);
          route.entryCurve.getPointAt(rt, _tmpOrbPos);
          _tmpOrbTan.set(0, 0, 0);

          const startFollowX = route.originPos.x * 0.3 + route.stationPos.x * 0.14;
          const endFollowX = route.stationPos.x * 0.68;
          const followX = THREE.MathUtils.lerp(startFollowX, endFollowX, rt);

          outCamPos.set(
            followX,
            THREE.MathUtils.lerp(1.66, 1.52, rt),
            THREE.MathUtils.lerp(5.38, route.stationPos.z + 4.42, rt)
          );
          outCamTarget.set(
            THREE.MathUtils.lerp(route.stationPos.x * 0.24, route.stationPos.x * 0.72, rt),
            THREE.MathUtils.lerp(0.42, 0.44, rt),
            THREE.MathUtils.lerp(-0.05, route.stationPos.z + 0.12, rt)
          );
        }
        break;
      }

      case 'executing': {
        const route = selectedRoute ?? layout.routes[0];
        const t = Easing.smootherstep(p);
        outCamPos.set(
          THREE.MathUtils.lerp(route.stationPos.x * 0.68, route.stationPos.x * 0.62, t),
          THREE.MathUtils.lerp(1.52, 1.48, t),
          THREE.MathUtils.lerp(route.stationPos.z + 4.42, route.stationPos.z + 4.55, t)
        );
        outCamTarget.set(
          THREE.MathUtils.lerp(route.stationPos.x * 0.72, route.stationPos.x * 0.66, t),
          THREE.MathUtils.lerp(0.44, 0.4, t),
          THREE.MathUtils.lerp(route.stationPos.z + 0.12, route.stationPos.z + 0.18, t)
        );
        break;
      }

      case 'exiting': {
        const route = selectedRoute ?? layout.routes[0];
        const t = Easing.smootherstep(p);
        outCamPos.set(
          THREE.MathUtils.lerp(route.stationPos.x * 0.62, shotOverviewPos.x, t),
          THREE.MathUtils.lerp(1.48, shotOverviewPos.y, t),
          THREE.MathUtils.lerp(route.stationPos.z + 4.55, shotOverviewPos.z, t)
        );
        outCamTarget.set(
          THREE.MathUtils.lerp(route.stationPos.x * 0.66, shotOverviewTarget.x, t),
          THREE.MathUtils.lerp(0.4, shotOverviewTarget.y, t),
          THREE.MathUtils.lerp(route.stationPos.z + 0.18, shotOverviewTarget.z, t)
        );
        break;
      }

      case 'bypass': {
        const t = Easing.smootherstep(p);
        outCamPos.set(
          THREE.MathUtils.lerp(-0.32, shotOverviewPos.x, t),
          THREE.MathUtils.lerp(1.78, shotOverviewPos.y, t),
          THREE.MathUtils.lerp(5.75, shotOverviewPos.z, t)
        );
        outCamTarget.set(
          THREE.MathUtils.lerp(-0.38, shotOverviewTarget.x, t),
          THREE.MathUtils.lerp(0.38, shotOverviewTarget.y, t),
          THREE.MathUtils.lerp(-0.25, shotOverviewTarget.z, t)
        );
        break;
      }

      case 'completed': {
        outCamPos.copy(shotOverviewPos);
        outCamTarget.copy(shotOverviewTarget);
        break;
      }
    }
    return;
  }

  // Stage D4.4 Multi-Gate Cascade 7-Shot Progressive Camera Choreography
  const focusedIdx = getFocusedGateIndex(layout, frame);
  const gate = layout.gates[focusedIdx] ?? layout.gates[0];
  const prevGate = focusedIdx > 0 ? layout.gates[focusedIdx - 1] : gate;
  const lastGate = layout.gates[layout.gates.length - 1];

  switch (frame.phase) {
    case 'opening': {
      // SHOT A — INITIAL OVERVIEW -> glide into Gate 0 Condition Focus
      const t = Easing.smootherstep(p);
      _camPosA.set(-0.28, 1.96, 6.45);
      _camTgtA.set(-0.16, 0.34, -0.35);
      getCascadeGateFocusPos(gate, _camPosB);
      getCascadeGateFocusTarget(gate, _camTgtB);
      outCamPos.lerpVectors(_camPosA, _camPosB, t);
      outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      break;
    }

    case 'evaluating': {
      const { hasChainTravel, travelWindowEnd } = getChainTravelWindow(frame, focusedIdx);
      if (hasChainTravel) {
        if (p < travelWindowEnd) {
          // SHOT C (FALSE Transition) -> SHOT D (Next Gate Reveal): follow orb from Gate k-1 to Gate k
          const t = Easing.smootherstep(p / travelWindowEnd);
          getCascadeGateVerdictPos(prevGate, _camPosA);
          getCascadeGateVerdictTarget(prevGate, _camTgtA);
          getCascadeGateFocusPos(gate, _camPosB);
          getCascadeGateFocusTarget(gate, _camTgtB);
          outCamPos.lerpVectors(_camPosA, _camPosB, t);
          outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
          // Subtle lateral arc lift mid-transition so the continuation wave & incoming gate read clearly
          const arcLift = Math.sin(t * Math.PI) * 0.24;
          outCamPos.y += arcLift * 0.8;
          outCamPos.z += arcLift * 1.1;
        } else {
          // Arrived at Gate k: calm Shot B Condition Focus or Verdict pull
          const t = Easing.smootherstep((p - travelWindowEnd) / (1 - travelWindowEnd));
          getCascadeGateFocusPos(gate, _camPosA);
          getCascadeGateFocusTarget(gate, _camTgtA);
          if (frame.evalStage === 'verdict') {
            getCascadeGateVerdictPos(gate, _camPosB);
            getCascadeGateVerdictTarget(gate, _camTgtB);
          } else {
            getCascadeGateScanEndPos(gate, _camPosB);
            getCascadeGateScanEndTarget(gate, _camTgtB);
          }
          outCamPos.lerpVectors(_camPosA, _camPosB, t);
          outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
        }
      } else if (frame.evalStage !== 'verdict') {
        // SHOT B — CONDITION FOCUS
        const t = Easing.smootherstep(p);
        getCascadeGateFocusPos(gate, _camPosA);
        getCascadeGateFocusTarget(gate, _camTgtA);
        getCascadeGateScanEndPos(gate, _camPosB);
        getCascadeGateScanEndTarget(gate, _camTgtB);
        outCamPos.lerpVectors(_camPosA, _camPosB, t);
        outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      } else {
        // Verdict Reveal on Gate k (start from scan end if a test sub-event ran, else from focus start)
        const t = Easing.smootherstep(p);
        if (frame.hasTestSubEventForBranch) {
          getCascadeGateScanEndPos(gate, _camPosA);
          getCascadeGateScanEndTarget(gate, _camTgtA);
        } else {
          getCascadeGateFocusPos(gate, _camPosA);
          getCascadeGateFocusTarget(gate, _camTgtA);
        }
        getCascadeGateVerdictPos(gate, _camPosB);
        getCascadeGateVerdictTarget(gate, _camTgtB);
        outCamPos.lerpVectors(_camPosA, _camPosB, t);
        outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      }
      break;
    }

    case 'selected': {
      // SHOT E — TRUE / ELSE ACCEPTANCE -> smooth glide into Branch Follow
      const route = selectedRoute ?? layout.routes[0];
      const originGate = layout.gates[route.originGateIndex] ?? lastGate;
      getCascadeGateVerdictPos(originGate, _camPosA);
      getCascadeGateVerdictTarget(originGate, _camTgtA);

      const midPosX = THREE.MathUtils.lerp(originGate.position.x, route.stationPos.x, 0.35);
      const midTargetX = THREE.MathUtils.lerp(originGate.position.x, route.stationPos.x, 0.42);
      const stationCamX =
        route.stationPos.x + (route.branchKind === 'else' ? -0.14 : 0.14);

      if (p < 0.36) {
        const t = Easing.smootherstep(p / 0.36);
        _camPosB.set(midPosX, 1.62, route.originPos.z + 4.72);
        _camTgtB.set(midTargetX, 0.44, THREE.MathUtils.lerp(route.originPos.z, route.stationPos.z, 0.35));
        outCamPos.lerpVectors(_camPosA, _camPosB, t);
        outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      } else {
        const rt = Easing.smootherstep((p - 0.36) / 0.64);
        _camPosA.set(midPosX, 1.62, route.originPos.z + 4.72);
        _camTgtA.set(midTargetX, 0.44, THREE.MathUtils.lerp(route.originPos.z, route.stationPos.z, 0.35));
        _camPosB.set(stationCamX, 1.48, route.stationPos.z + 4.58);
        _camTgtB.set(route.stationPos.x, 0.42, route.stationPos.z + 0.08);
        outCamPos.lerpVectors(_camPosA, _camPosB, rt);
        outCamTarget.lerpVectors(_camTgtA, _camTgtB, rt);
      }
      break;
    }

    case 'executing': {
      // SHOT F — EXECUTION FOLLOW: steady framing of active station & statement execution
      const route = selectedRoute ?? layout.routes[0];
      const t = Easing.smootherstep(p);
      const stationCamX =
        route.stationPos.x + (route.branchKind === 'else' ? -0.14 : 0.14);
      _camPosA.set(stationCamX, 1.48, route.stationPos.z + 4.58);
      _camTgtA.set(route.stationPos.x, 0.42, route.stationPos.z + 0.08);
      _camPosB.set(route.stationPos.x, 1.46, route.stationPos.z + 4.68);
      _camTgtB.set(route.stationPos.x, 0.4, route.stationPos.z + 0.14);
      outCamPos.lerpVectors(_camPosA, _camPosB, t);
      outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      break;
    }

    case 'exiting': {
      // SHOT G — CONVERGENCE: smooth transition to downstream continuation anchor
      const route = selectedRoute ?? layout.routes[0];
      const endPos = route.continuationPos;
      const t = Easing.smootherstep(p);
      _camPosA.set(route.stationPos.x, 1.46, route.stationPos.z + 4.68);
      _camTgtA.set(route.stationPos.x, 0.4, route.stationPos.z + 0.14);
      _camPosB.set(endPos.x, 1.88, endPos.z + 6.85);
      _camTgtB.set(endPos.x, 0.34, endPos.z + 1.25);
      outCamPos.lerpVectors(_camPosA, _camPosB, t);
      outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      break;
    }

    case 'bypass': {
      // No else & all FALSE: glide from final gate verdict to neutral downstream continuation
      const endPos = layout.bypassEndPos;
      const t = Easing.smootherstep(p);
      getCascadeGateVerdictPos(lastGate, _camPosA);
      getCascadeGateVerdictTarget(lastGate, _camTgtA);
      _camPosB.set(endPos.x, 1.88, endPos.z + 6.85);
      _camTgtB.set(endPos.x, 0.34, endPos.z + 1.25);
      outCamPos.lerpVectors(_camPosA, _camPosB, t);
      outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      break;
    }

    case 'completed': {
      const endPos = selectedRoute ? selectedRoute.continuationPos : layout.bypassEndPos;
      outCamPos.set(endPos.x, 1.88, endPos.z + 6.85);
      outCamTarget.set(endPos.x, 0.34, endPos.z + 1.25);
      break;
    }
  }
}
