import * as THREE from 'three';
import { BranchSummary } from '../../../types/semantic';
import { ActiveConditionalState, DecisionFrameState } from '../../../types/visualization';
import { Easing } from '../motion/Easing';

export interface LivingTreeNodeSpec {
  branchIndex: number;
  branchId: string;
  branchKind: 'if' | 'elif';
  conditionText: string;
  position: THREE.Vector3;
  entryPos: THREE.Vector3;
  resultPos: THREE.Vector3;
}

export interface LivingTreeRouteSpec {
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

export interface LivingTreeLinkSpec {
  fromGateIndex: number;
  toGateIndex: number;
  curve: THREE.CubicBezierCurve3;
}

export interface LivingTreeLayoutSpec {
  depth: number;
  scale: number;
  origin: THREE.Vector3;
  approachOriginPos: THREE.Vector3;
  gateEntryPos: THREE.Vector3;
  approachCurve: THREE.CubicBezierCurve3;
  bypassCurve: THREE.CubicBezierCurve3;
  bypassEndPos: THREE.Vector3;
  gates: LivingTreeNodeSpec[];
  routes: LivingTreeRouteSpec[];
  chainLinks: LivingTreeLinkSpec[];
  exitAnchorPos: THREE.Vector3;
  hasElse: boolean;
}

export interface LivingTreeOrbJourneySample {
  activeRouteId: string | null;
  routeOrbU: number;
  isTravelingOnRoute: boolean;
  activeChainLinkIndex: number | null;
  chainLinkOrbU: number;
  isTravelingOnChain: boolean;
  revealingGateProgress: number;
  isTraveling: boolean;
}

export interface LivingTreeStackNode {
  frame: DecisionFrameState;
  layout: LivingTreeLayoutSpec;
  parentBranchPos: THREE.Vector3 | null;
  bridgeInCurve: THREE.CubicBezierCurve3 | null;
  bridgeReturnCurve: THREE.CubicBezierCurve3 | null;
}

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _camPosA = new THREE.Vector3();
const _camPosB = new THREE.Vector3();
const _camTgtA = new THREE.Vector3();
const _camTgtB = new THREE.Vector3();

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function sampleCurve(
  curve: THREE.Curve<THREE.Vector3>,
  u: number,
  outPos: THREE.Vector3,
  outTan: THREE.Vector3
): void {
  const safeU = clamp01(u);
  curve.getPointAt(safeU, outPos);
  curve.getTangentAt(safeU, outTan);
}

export function shouldUseLivingDecisionTree(
  activeConditional: ActiveConditionalState | null | undefined,
  availableBranches?: BranchSummary[]
): boolean {
  if (!activeConditional) return false;
  if (activeConditional.isNested || (activeConditional.frames?.length ?? 0) > 1) {
    return true;
  }
  if (activeConditional.hasNestedConditionals) {
    return true;
  }
  const activeFrame = getLivingActiveFrame(activeConditional);
  if (activeFrame && (activeFrame.depth > 0 || activeFrame.hasNestedConditionals)) {
    return true;
  }
  const branches = availableBranches ?? activeFrame?.branches ?? activeConditional.branches ?? [];
  const testCount = branches.filter((b) => b.branchKind !== 'else').length;
  return testCount > 1;
}

export function getLivingActiveFrame(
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
    hasNestedConditionals: activeConditional.hasNestedConditionals,
    conditionText: activeConditional.conditionText,
    conditionResult: activeConditional.conditionResult,
    evalStage: activeConditional.evalStage,
    conditionDetail: activeConditional.conditionDetail ?? null,
    variableSnapshot: activeConditional.variableSnapshot,
    phase: activeConditional.phase,
    executionSummary: activeConditional.executionSummary ?? null,
  };
}

function buildRoutePaths(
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
    new THREE.Vector3().lerpVectors(gateEntryPos, originPos, 0.36),
    new THREE.Vector3().lerpVectors(gateEntryPos, originPos, 0.72),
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

function pt(origin: THREE.Vector3, scale: number, x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(
    origin.x + x * scale,
    origin.y + y * scale,
    origin.z + z * scale
  );
}

/**
 * Builds a single Living Decision Tree layout for an `if / elif / ... / [else]` block
 * anchored at `origin` with uniform scale `scale`.
 *
 * Spatial guarantees:
 * - Main evaluation trunk advances gently along +X with subtle organic height/depth wave.
 * - Result formation & TRUE/ELSE execution branches ALWAYS unfold toward the camera-facing RIGHT
 *   and forward (+Z) so nothing ever renders behind the tree or node.
 * - FALSE continuation ribbons curve underneath the evaluation lens to reach the next condition
 *   cleanly without crossing the forward TRUE leaf branches.
 */
export function buildLivingTreeLayout(
  branches: BranchSummary[],
  depth: number = 0,
  origin: THREE.Vector3 = new THREE.Vector3(0, 0, 0),
  scale: number = 1
): LivingTreeLayoutSpec {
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

  const nodeStepX = G <= 4 ? 2.85 : G <= 7 ? 2.55 : 2.3;
  const startX = -0.55;

  const gates: LivingTreeNodeSpec[] = [];
  const routes: LivingTreeRouteSpec[] = [];
  const chainLinks: LivingTreeLinkSpec[] = [];

  for (let k = 0; k < G; k++) {
    const b = testBranches[k];
    const lx = startX + k * nodeStepX;
    const ly = 0.78 + Math.sin(k * 0.72) * 0.16;
    const lz = 0.18 - Math.sin(k * 0.52) * 0.22;

    const nodePos = pt(origin, scale, lx, ly, lz);
    const entryPos =
      k === 0
        ? pt(origin, scale, lx - 0.96, ly - 0.34, lz + 0.36)
        : pt(origin, scale, lx - 0.86, ly - 0.22, lz + 0.24);
    const resultPos = pt(origin, scale, lx + 1.18, ly + 0.08, lz + 0.34);

    gates.push({
      branchIndex: b.branchIndex,
      branchId: b.branchId,
      branchKind: k === 0 ? 'if' : 'elif',
      conditionText: b.conditionText || 'condition',
      position: nodePos,
      entryPos,
      resultPos,
    });

    // TRUE branch unfolds toward camera-facing right & slightly forward
    const stationPos = pt(origin, scale, lx + 1.54, ly - 0.18, lz + 0.78);
    const continuationPos = pt(origin, scale, lx + 1.92, ly - 0.46, lz + 0.14);

    const branchPaths = buildRoutePaths(
      entryPos,
      nodePos,
      pt(origin, scale, lx + 0.52, ly - 0.02, lz + 0.34),
      pt(origin, scale, lx + 1.16, ly - 0.1, lz + 0.68),
      stationPos,
      pt(origin, scale, lx + 1.72, ly - 0.28, lz + 0.62),
      pt(origin, scale, lx + 1.84, ly - 0.38, lz + 0.34),
      continuationPos
    );

    routes.push({
      branchIndex: b.branchIndex,
      branchId: b.branchId,
      branchKind: k === 0 ? 'if' : 'elif',
      label: 'TRUE',
      originGateIndex: k,
      originPos: nodePos.clone(),
      stationPos,
      continuationPos,
      labelPos: pt(origin, scale, lx + 0.96, ly + 0.14, lz + 0.56),
      ...branchPaths,
      semanticTone: 'true',
    });

    if (k > 0) {
      const prevGate = gates[k - 1];
      const prevX = startX + (k - 1) * nodeStepX;
      const prevY = 0.78 + Math.sin((k - 1) * 0.72) * 0.16;
      const prevZ = 0.18 - Math.sin((k - 1) * 0.52) * 0.22;

      chainLinks.push({
        fromGateIndex: k - 1,
        toGateIndex: k,
        curve: new THREE.CubicBezierCurve3(
          prevGate.entryPos.clone(),
          pt(origin, scale, prevX + 0.24, prevY - 0.56, prevZ - 0.22),
          pt(origin, scale, (prevX + lx) * 0.5 + 0.15, (prevY + ly) * 0.5 - 0.5, (prevZ + lz) * 0.5 - 0.12),
          entryPos.clone()
        ),
      });
    }
  }

  const lastGate = gates[gates.length - 1];
  const lastX = startX + (G - 1) * nodeStepX;
  const lastY = 0.78 + Math.sin((G - 1) * 0.72) * 0.16;
  const lastZ = 0.18 - Math.sin((G - 1) * 0.52) * 0.22;

  const approachOriginPos = pt(origin, scale, startX - 1.85, 0.22, 0.72);
  const gateEntryPos = gates[0].entryPos.clone();

  const approachCurve = new THREE.CubicBezierCurve3(
    approachOriginPos.clone(),
    pt(origin, scale, startX - 1.5, 0.28, 0.68),
    pt(origin, scale, startX - 1.2, 0.36, 0.6),
    gateEntryPos.clone()
  );

  const bypassEndPos = pt(
    origin,
    scale,
    lastX + (hasElse ? 2.12 : 1.58),
    lastY - 0.48,
    lastZ + 0.14
  );

  if (hasElse && elseBranch) {
    const elseOrigin = lastGate.entryPos.clone();
    const elseStation = pt(origin, scale, lastX + 1.72, lastY - 0.28, lastZ + 0.72);
    const elseContinuation = bypassEndPos.clone();

    const elseEntryCurve = new THREE.CubicBezierCurve3(
      elseOrigin.clone(),
      pt(origin, scale, lastX + 0.35, lastY - 0.55, lastZ - 0.12),
      pt(origin, scale, lastX + 1.18, lastY - 0.42, lastZ + 0.42),
      elseStation.clone()
    );
    const elseContCurve = new THREE.CubicBezierCurve3(
      elseStation.clone(),
      pt(origin, scale, lastX + 1.9, lastY - 0.36, lastZ + 0.54),
      pt(origin, scale, lastX + 2.04, lastY - 0.44, lastZ + 0.32),
      elseContinuation.clone()
    );
    const elseCurve = new THREE.CurvePath<THREE.Vector3>();
    elseCurve.add(elseEntryCurve);
    elseCurve.add(elseContCurve);
    const elseEntryLen = elseEntryCurve.getLength();
    const elseTotalLen = Math.max(0.001, elseCurve.getLength());

    routes.push({
      branchIndex: elseBranch.branchIndex,
      branchId: elseBranch.branchId,
      branchKind: 'else',
      label: 'ELSE',
      originGateIndex: G - 1,
      originPos: elseOrigin,
      stationPos: elseStation,
      continuationPos: elseContinuation,
      labelPos: pt(origin, scale, lastX + 1.16, lastY - 0.08, lastZ + 0.58),
      gateEntryCurve: new THREE.CubicBezierCurve3(
        elseOrigin.clone(),
        elseOrigin.clone(),
        elseOrigin.clone(),
        elseOrigin.clone()
      ),
      entryCurve: elseEntryCurve,
      continuationCurve: elseContCurve,
      curve: elseCurve,
      entryFraction: clamp01(elseEntryLen / elseTotalLen),
      semanticTone: 'false',
    });
  }

  const bypassCurve = new THREE.CubicBezierCurve3(
    lastGate.entryPos.clone(),
    pt(origin, scale, lastX + 0.32, lastY - 0.56, lastZ - 0.14),
    pt(origin, scale, lastX + 1.05, lastY - 0.52, lastZ + 0.08),
    bypassEndPos.clone()
  );

  return {
    depth,
    scale,
    origin: origin.clone(),
    approachOriginPos,
    gateEntryPos,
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

/**
 * Recursively anchors nested conditionals (depth 0 -> 1 -> 2 -> 3+) off the active parent branch's
 * leaf station so parent trees stay cleanly visible on the left/background flank while nested sub-trees
 * open seamlessly into camera-facing right space.
 */
export function buildLivingTreeStackLayout(
  frames: DecisionFrameState[]
): LivingTreeStackNode[] {
  if (frames.length === 0) return [];
  const stack: LivingTreeStackNode[] = [];

  for (let d = 0; d < frames.length; d++) {
    const frame = frames[d];
    const scale = d === 0 ? 1.0 : Math.max(0.56, Math.pow(0.78, d));

    if (d === 0) {
      const layout = buildLivingTreeLayout(frame.branches, 0, new THREE.Vector3(0, 0, 0), 1.0);
      stack.push({
        frame,
        layout,
        parentBranchPos: null,
        bridgeInCurve: null,
        bridgeReturnCurve: null,
      });
    } else {
      const parentNode = stack[d - 1];
      const parentRoute =
        getLivingSelectedRoute(parentNode.layout, parentNode.frame) ??
        parentNode.layout.routes[0];
      const parentLeafPos = parentRoute.stationPos.clone();
      const parentScale = parentNode.layout.scale;

      // Sample depth-d root gate offset to align nested gate 0 cleanly rightward & forward of parent leaf
      const unitLayout = buildLivingTreeLayout(frame.branches, d, new THREE.Vector3(0, 0, 0), scale);
      const desiredEntry0 = new THREE.Vector3(
        parentLeafPos.x + 1.18 * parentScale,
        parentLeafPos.y + 0.02 * parentScale,
        parentLeafPos.z + 0.28 * parentScale
      );
      const origin = desiredEntry0.clone().sub(unitLayout.gateEntryPos);
      const layout = buildLivingTreeLayout(frame.branches, d, origin, scale);

      const bridgeInCurve = new THREE.CubicBezierCurve3(
        parentLeafPos.clone(),
        new THREE.Vector3(
          THREE.MathUtils.lerp(parentLeafPos.x, layout.gateEntryPos.x, 0.36),
          parentLeafPos.y + 0.14 * parentScale,
          THREE.MathUtils.lerp(parentLeafPos.z, layout.gateEntryPos.z, 0.35) + 0.16 * parentScale
        ),
        new THREE.Vector3(
          THREE.MathUtils.lerp(parentLeafPos.x, layout.gateEntryPos.x, 0.72),
          layout.gateEntryPos.y + 0.08 * scale,
          THREE.MathUtils.lerp(parentLeafPos.z, layout.gateEntryPos.z, 0.75) + 0.1 * scale
        ),
        layout.gateEntryPos.clone()
      );

      const nestedEnd = getLivingActiveExitPos(layout, frame);
      const bridgeReturnCurve = new THREE.CubicBezierCurve3(
        nestedEnd.clone(),
        new THREE.Vector3(
          THREE.MathUtils.lerp(nestedEnd.x, parentLeafPos.x, 0.38),
          nestedEnd.y - 0.24 * scale,
          THREE.MathUtils.lerp(nestedEnd.z, parentLeafPos.z, 0.35) - 0.18 * scale
        ),
        new THREE.Vector3(
          THREE.MathUtils.lerp(nestedEnd.x, parentLeafPos.x, 0.72),
          parentLeafPos.y - 0.18 * parentScale,
          THREE.MathUtils.lerp(nestedEnd.z, parentLeafPos.z, 0.72) - 0.12 * scale
        ),
        parentLeafPos.clone()
      );

      stack.push({
        frame,
        layout,
        parentBranchPos: parentLeafPos,
        bridgeInCurve,
        bridgeReturnCurve,
      });
    }
  }

  return stack;
}

export function getLivingSelectedRoute(
  layout: LivingTreeLayoutSpec,
  frame: DecisionFrameState,
  selectedOverride?: string | null
): LivingTreeRouteSpec | null {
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

export function getLivingFocusedGateIndex(
  layout: LivingTreeLayoutSpec,
  frame: DecisionFrameState
): number {
  const exactIdx = layout.gates.findIndex((g) => g.branchIndex === frame.activeBranchIndex);
  if (exactIdx >= 0) return exactIdx;
  if (frame.selectedBranchKind === 'else' || frame.phase === 'bypass') {
    return Math.max(0, layout.gates.length - 1);
  }
  const revealed = frame.maxRevealedGateIndex ?? 0;
  return Math.max(0, Math.min(layout.gates.length - 1, revealed));
}

export function getLivingActiveExitPos(
  layout: LivingTreeLayoutSpec,
  frame: DecisionFrameState
): THREE.Vector3 {
  const selectedRoute = getLivingSelectedRoute(layout, frame);
  if (selectedRoute) return selectedRoute.continuationPos;
  if (frame.phase === 'bypass' || (frame.phase === 'completed' && !frame.selectedBranchId)) {
    return layout.bypassEndPos;
  }
  const gateIdx = getLivingFocusedGateIndex(layout, frame);
  const routeForGate = layout.routes[gateIdx];
  return routeForGate ? routeForGate.continuationPos : layout.exitAnchorPos;
}

function getChainTravelWindow(
  frame: DecisionFrameState,
  focusedIdx: number
): { hasChainTravel: boolean; travelWindowEnd: number } {
  if (focusedIdx <= 0 || frame.chainArrivedAtBranch) {
    return { hasChainTravel: false, travelWindowEnd: 0 };
  }
  if (frame.evalStage === 'scanning') {
    return { hasChainTravel: true, travelWindowEnd: 0.28 };
  }
  if (frame.evalStage === 'verdict' && !frame.hasTestSubEventForBranch) {
    return { hasChainTravel: true, travelWindowEnd: 0.28 };
  }
  return { hasChainTravel: false, travelWindowEnd: 0 };
}

/**
 * Evaluates C⁰ continuous 3D position, tangent, and normalized wave/orb interaction parameters
 * for the existing DataOrb across the Living Decision Tree (including nested branch transitions).
 */
export function getLivingOrbJourney(
  stack: LivingTreeStackNode[],
  rawProgress: number,
  outPosition: THREE.Vector3,
  outTangent: THREE.Vector3
): LivingTreeOrbJourneySample {
  const p = clamp01(rawProgress);
  const activeNode = stack[stack.length - 1];
  const frame = activeNode.frame;
  const layout = activeNode.layout;
  const parentNode = stack.length > 1 ? stack[stack.length - 2] : null;

  const selectedRoute = getLivingSelectedRoute(layout, frame);
  const focusedIdx = getLivingFocusedGateIndex(layout, frame);
  const focusedGate = layout.gates[focusedIdx] ?? layout.gates[0];

  switch (frame.phase) {
    case 'opening': {
      const t = Easing.smootherstep(p);
      if (parentNode && activeNode.bridgeInCurve) {
        sampleCurve(activeNode.bridgeInCurve, t, outPosition, outTangent);
      } else {
        sampleCurve(layout.approachCurve, t, outPosition, outTangent);
      }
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
        sampleCurve(link.curve, lt, outPosition, outTangent);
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
      outTangent.set(1, 0.15, -0.1).normalize();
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
      if (route.branchKind === 'else') {
        const rt = Easing.smootherstep(p);
        sampleCurve(route.entryCurve, rt, outPosition, outTangent);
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

      if (p < 0.32) {
        const gt = Easing.smootherstep(p / 0.32);
        sampleCurve(route.gateEntryCurve, gt, outPosition, outTangent);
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

      const rt = Easing.smootherstep((p - 0.32) / 0.68);
      sampleCurve(route.entryCurve, rt, outPosition, outTangent);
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
      outTangent.set(1, 0, 0);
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
      sampleCurve(route.continuationCurve, ct, outPosition, outTangent);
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
      sampleCurve(layout.bypassCurve, bt, outPosition, outTangent);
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
      if (parentNode && activeNode.bridgeReturnCurve) {
        const t = Easing.smootherstep(p);
        sampleCurve(activeNode.bridgeReturnCurve, t, outPosition, outTangent);
        return {
          activeRouteId: selectedRoute ? selectedRoute.branchId : null,
          routeOrbU: 1,
          isTravelingOnRoute: false,
          activeChainLinkIndex: null,
          chainLinkOrbU: 1,
          isTravelingOnChain: false,
          revealingGateProgress: 1,
          isTraveling: true,
        };
      }
      const endPos = selectedRoute ? selectedRoute.continuationPos : layout.bypassEndPos;
      outPosition.copy(endPos);
      outTangent.set(1, 0, 0);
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

export function getLivingChainLinkWave(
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

export function getLivingBranchWave(
  frame: DecisionFrameState,
  rawProgress: number
): number {
  const p = clamp01(rawProgress);
  if (frame.phase === 'selected') {
    return Easing.smootherstep(clamp01(p / 0.56));
  }
  if (frame.phase === 'executing' || frame.phase === 'exiting' || frame.phase === 'completed') {
    return 1;
  }
  return 0;
}

// =========================================================================
// 10-SHOT CAMERA CHOREOGRAPHY FOR THE LIVING DECISION TREE
// Shots 01-10: C⁰ continuous across every phase, node & nested depth,
// and strictly bounded within OrbitControls [3.5, 12] distance & [PI/6, PI/2] polar.
// =========================================================================

function getCamScale(depth: number): number {
  if (depth <= 0) return 1.0;
  return Math.max(0.9, Math.pow(0.94, depth));
}

function getEstablishingStartPose(
  layout: LivingTreeLayoutSpec,
  outPos: THREE.Vector3,
  outTgt: THREE.Vector3
): void {
  const g0 = layout.gates[0].position;
  const s = layout.scale;
  const cs = getCamScale(layout.depth);
  outPos.set(g0.x - 0.24 * s, g0.y + 1.24 * s, g0.z + 5.25 * cs);
  outTgt.set(g0.x - 0.12 * s, g0.y + 0.04 * s, g0.z + 0.1 * s);
}

function getFocusStartPose(
  layout: LivingTreeLayoutSpec,
  k: number,
  outPos: THREE.Vector3,
  outTgt: THREE.Vector3
): void {
  const gate = layout.gates[k] ?? layout.gates[0];
  const s = layout.scale;
  const cs = getCamScale(layout.depth);
  // Subtle alternating 3/4 view angle across elif stages (Shot 05 dynamism)
  const altY = k > 0 && k % 2 === 1 ? 0.14 : 0.0;
  const altX = k > 0 ? (k % 2 === 1 ? -0.14 : 0.1) : 0.0;
  outPos.set(
    gate.position.x + (0.58 + altX) * s,
    gate.position.y + (0.86 + altY) * s,
    gate.position.z + 4.42 * cs
  );
  outTgt.set(
    gate.position.x + 0.36 * s,
    gate.position.y + 0.06 * s,
    gate.position.z + 0.12 * s
  );
}

function getFocusEndPose(
  layout: LivingTreeLayoutSpec,
  k: number,
  outPos: THREE.Vector3,
  outTgt: THREE.Vector3
): void {
  const gate = layout.gates[k] ?? layout.gates[0];
  const s = layout.scale;
  const cs = getCamScale(layout.depth);
  const altY = k > 0 && k % 2 === 1 ? 0.14 : 0.0;
  const altX = k > 0 ? (k % 2 === 1 ? -0.14 : 0.1) : 0.0;
  outPos.set(
    gate.position.x + (0.66 + altX) * s,
    gate.position.y + (0.82 + altY) * s,
    gate.position.z + 4.26 * cs
  );
  outTgt.set(
    gate.position.x + 0.42 * s,
    gate.position.y + 0.08 * s,
    gate.position.z + 0.14 * s
  );
}

function getVerdictPose(
  layout: LivingTreeLayoutSpec,
  k: number,
  outPos: THREE.Vector3,
  outTgt: THREE.Vector3
): void {
  const gate = layout.gates[k] ?? layout.gates[0];
  const s = layout.scale;
  const cs = getCamScale(layout.depth);
  // Shot 03: Lens on left-center, right-side TRUE/FALSE Result Crystal & text clear on right
  outPos.set(
    gate.position.x + 0.92 * s,
    gate.position.y + 0.88 * s,
    gate.position.z + 4.46 * cs
  );
  outTgt.set(
    gate.position.x + 0.64 * s,
    gate.position.y + 0.08 * s,
    gate.position.z + 0.18 * s
  );
}

function getLeafMidPose(
  layout: LivingTreeLayoutSpec,
  route: LivingTreeRouteSpec,
  outPos: THREE.Vector3,
  outTgt: THREE.Vector3
): void {
  const s = layout.scale;
  const cs = getCamScale(layout.depth);
  const midX = THREE.MathUtils.lerp(route.originPos.x, route.stationPos.x, 0.46);
  const midY = THREE.MathUtils.lerp(route.originPos.y, route.stationPos.y, 0.46);
  const midZ = THREE.MathUtils.lerp(route.originPos.z, route.stationPos.z, 0.46);
  outPos.set(midX + 0.48 * s, midY + 0.86 * s, midZ + 4.32 * cs);
  outTgt.set(midX + 0.16 * s, midY + 0.04 * s, midZ + 0.1 * s);
}

function getStationPose(
  layout: LivingTreeLayoutSpec,
  route: LivingTreeRouteSpec,
  outPos: THREE.Vector3,
  outTgt: THREE.Vector3
): void {
  const s = layout.scale;
  const cs = getCamScale(layout.depth);
  outPos.set(
    route.stationPos.x + 0.28 * s,
    route.stationPos.y + 0.86 * s,
    route.stationPos.z + 4.18 * cs
  );
  outTgt.set(
    route.stationPos.x + 0.04 * s,
    route.stationPos.y + 0.02 * s,
    route.stationPos.z + 0.05 * s
  );
}

function getTerminalPose(
  layout: LivingTreeLayoutSpec,
  endPos: THREE.Vector3,
  outPos: THREE.Vector3,
  outTgt: THREE.Vector3
): void {
  const s = layout.scale;
  const cs = getCamScale(layout.depth);
  outPos.set(endPos.x - 0.18 * s, endPos.y + 1.18 * s, endPos.z + 5.15 * cs);
  outTgt.set(endPos.x - 0.28 * s, endPos.y + 0.18 * s, endPos.z - 0.05 * s);
}

export function getLivingDecisionCameraPose(
  activeConditional: ActiveConditionalState,
  rawProgress: number,
  outCamPos: THREE.Vector3,
  outCamTarget: THREE.Vector3
): void {
  const rawFrames = activeConditional.frames;
  const frames: DecisionFrameState[] =
    rawFrames && rawFrames.length > 0
      ? rawFrames
      : (() => {
          const single = getLivingActiveFrame(activeConditional);
          return single ? [single] : [];
        })();

  const stack = buildLivingTreeStackLayout(frames);
  if (stack.length === 0) {
    outCamPos.set(0, 0.5, 6.8);
    outCamTarget.set(0, 0, 0);
    return;
  }

  const activeNode = stack[stack.length - 1];
  const parentNode = stack.length > 1 ? stack[stack.length - 2] : null;
  const frame = activeNode.frame;
  const layout = activeNode.layout;
  const p = clamp01(rawProgress);

  const selectedRoute = getLivingSelectedRoute(layout, frame);
  const focusedIdx = getLivingFocusedGateIndex(layout, frame);
  const lastGateIdx = Math.max(0, layout.gates.length - 1);

  switch (frame.phase) {
    case 'opening': {
      const t = Easing.smootherstep(p);
      if (parentNode) {
        // SHOT 08 — Nested Conditional Transition: smoothly pull laterally & push in from parent leaf
        const parentRoute =
          getLivingSelectedRoute(parentNode.layout, parentNode.frame) ??
          parentNode.layout.routes[0];
        getStationPose(parentNode.layout, parentRoute, _camPosA, _camTgtA);
      } else {
        // SHOT 01 — Establishing View -> glide into Gate 0 comparison focus
        getEstablishingStartPose(layout, _camPosA, _camTgtA);
      }
      getFocusStartPose(layout, 0, _camPosB, _camTgtB);
      outCamPos.lerpVectors(_camPosA, _camPosB, t);
      outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      if (parentNode) {
        const arc = Math.sin(t * Math.PI) * 0.18;
        outCamPos.y += arc;
        outCamPos.z += arc * 0.7;
      }
      break;
    }

    case 'evaluating': {
      const { hasChainTravel, travelWindowEnd } = getChainTravelWindow(frame, focusedIdx);
      if (hasChainTravel && p < travelWindowEnd) {
        // SHOT 04 — FALSE Transition Tracking: smoothly follow orb along continuation branch
        const t = Easing.smootherstep(p / travelWindowEnd);
        getVerdictPose(layout, focusedIdx - 1, _camPosA, _camTgtA);
        getFocusStartPose(layout, focusedIdx, _camPosB, _camTgtB);
        outCamPos.lerpVectors(_camPosA, _camPosB, t);
        outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
        const arcLift = Math.sin(t * Math.PI) * 0.22 * layout.scale;
        outCamPos.y += arcLift * 0.75;
        outCamPos.z += arcLift;
      } else if (hasChainTravel) {
        // SHOT 05 — Next Condition Evaluation (settled into varied 3/4 view)
        const t = Easing.smootherstep((p - travelWindowEnd) / (1 - travelWindowEnd));
        getFocusStartPose(layout, focusedIdx, _camPosA, _camTgtA);
        if (frame.evalStage === 'verdict') {
          getVerdictPose(layout, focusedIdx, _camPosB, _camTgtB);
        } else {
          getFocusEndPose(layout, focusedIdx, _camPosB, _camTgtB);
        }
        outCamPos.lerpVectors(_camPosA, _camPosB, t);
        outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      } else if (frame.evalStage !== 'verdict') {
        // SHOT 02 — Comparison Focus (start from FocusEnd if already settled on this gate via prior sub-event)
        const t = Easing.smootherstep(p);
        if (frame.chainArrivedAtBranch) {
          getFocusEndPose(layout, focusedIdx, _camPosA, _camTgtA);
        } else {
          getFocusStartPose(layout, focusedIdx, _camPosA, _camTgtA);
        }
        getFocusEndPose(layout, focusedIdx, _camPosB, _camTgtB);
        outCamPos.lerpVectors(_camPosA, _camPosB, t);
        outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      } else {
        // SHOT 03 — Result Reveal (node left, FALSE/TRUE crystal on right, both visible)
        const t = Easing.smootherstep(p);
        if (frame.hasTestSubEventForBranch) {
          getFocusEndPose(layout, focusedIdx, _camPosA, _camTgtA);
        } else {
          getFocusStartPose(layout, focusedIdx, _camPosA, _camTgtA);
        }
        getVerdictPose(layout, focusedIdx, _camPosB, _camTgtB);
        outCamPos.lerpVectors(_camPosA, _camPosB, t);
        outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      }
      break;
    }

    case 'selected': {
      // SHOT 06 — TRUE / ELSE Branch Reveal -> smoothly glide right into Execution Follow
      const route = selectedRoute ?? layout.routes[0];
      const originGateIdx = Math.max(0, Math.min(lastGateIdx, route.originGateIndex));
      getVerdictPose(layout, originGateIdx, _camPosA, _camTgtA);
      getLeafMidPose(layout, route, _camPosB, _camTgtB);

      if (p < 0.36) {
        const t = Easing.smootherstep(p / 0.36);
        outCamPos.lerpVectors(_camPosA, _camPosB, t);
        outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      } else {
        const rt = Easing.smootherstep((p - 0.36) / 0.64);
        _camPosA.copy(_camPosB);
        _camTgtA.copy(_camTgtB);
        getStationPose(layout, route, _camPosB, _camTgtB);
        outCamPos.lerpVectors(_camPosA, _camPosB, rt);
        outCamTarget.lerpVectors(_camTgtA, _camTgtB, rt);
      }
      break;
    }

    case 'executing': {
      // SHOT 07 — Execution Follow (start/end exact at stationPose for C⁰ nested & exit transitions)
      const route = selectedRoute ?? layout.routes[0];
      getStationPose(layout, route, outCamPos, outCamTarget);
      const breathe = Math.sin(p * Math.PI) * 0.06 * layout.scale;
      outCamPos.y += breathe;
      outCamPos.z += breathe * 1.2;
      break;
    }

    case 'exiting': {
      // Transition from Execution Leaf to Tree Exit Terminal
      const route = selectedRoute ?? layout.routes[0];
      const t = Easing.smootherstep(p);
      getStationPose(layout, route, _camPosA, _camTgtA);
      getTerminalPose(layout, route.continuationPos, _camPosB, _camTgtB);
      outCamPos.lerpVectors(_camPosA, _camPosB, t);
      outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      break;
    }

    case 'bypass': {
      const t = Easing.smootherstep(p);
      getVerdictPose(layout, lastGateIdx, _camPosA, _camTgtA);
      getTerminalPose(layout, layout.bypassEndPos, _camPosB, _camTgtB);
      outCamPos.lerpVectors(_camPosA, _camPosB, t);
      outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
      break;
    }

    case 'completed': {
      const endPos = selectedRoute ? selectedRoute.continuationPos : layout.bypassEndPos;
      if (parentNode) {
        // SHOT 09 — Nested Return: reverse camera smoothly back to parent branch station
        const t = Easing.smootherstep(p);
        const parentRoute =
          getLivingSelectedRoute(parentNode.layout, parentNode.frame) ??
          parentNode.layout.routes[0];
        getTerminalPose(layout, endPos, _camPosA, _camTgtA);
        getStationPose(parentNode.layout, parentRoute, _camPosB, _camTgtB);
        outCamPos.lerpVectors(_camPosA, _camPosB, t);
        outCamTarget.lerpVectors(_camTgtA, _camTgtB, t);
        const arc = Math.sin(t * Math.PI) * 0.22;
        outCamPos.y += arc;
        outCamPos.z += arc * 0.9;
      } else {
        // SHOT 10 — Final Return
        getTerminalPose(layout, endPos, outCamPos, outCamTarget);
      }
      break;
    }
  }

  void _tmpVecA;
  void _tmpVecB;
}
