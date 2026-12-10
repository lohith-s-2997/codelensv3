import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { BranchSummary } from '../../../types/semantic';
import {
  ActiveConditionalState,
  DecisionFrameState,
  VisualObject,
} from '../../../types/visualization';
import { formatVisualValue } from '../../../utils/formatVisualValue';
import { DataOrb } from '../DataOrb';
import { BranchPath, OrbInteractionState, PathwayVisualState } from './BranchPath';
import { EvaluationLensNode, LensVisualStatus } from './EvaluationLensNode';
import {
  buildLivingTreeStackLayout,
  getLivingActiveExitPos,
  getLivingActiveFrame,
  getLivingBranchWave,
  getLivingChainLinkWave,
  getLivingFocusedGateIndex,
  getLivingOrbJourney,
  getLivingSelectedRoute,
  LivingTreeStackNode,
} from './decisionTreeMath';

export interface LivingDecisionTreeProps {
  activeConditional: ActiveConditionalState;
  visualObjects: VisualObject[];
  activeTargetId?: string | null;
  getPhaseProgress?: () => number;
  isPaused?: boolean;
  replayKey?: number;
  conditionExpression?: string;
  availableBranches?: BranchSummary[];
  selectedBranch?: string | null;
}

const terminalPadGeo = new THREE.CylinderGeometry(0.26, 0.34, 0.04, 28);
const terminalRingGeo = new THREE.TorusGeometry(0.4, 0.012, 12, 44);

const _journeyPos = new THREE.Vector3();
const _journeyTan = new THREE.Vector3();

interface BillboardTagProps {
  position: [number, number, number];
  text: string;
  fontSize: number;
  color: string;
  opacity?: number;
  letterSpacing?: number;
  fontWeight?: 'normal' | 'bold';
  maxWidth?: number;
}

const BillboardTag: React.FC<BillboardTagProps> = ({
  position,
  text,
  fontSize,
  color,
  opacity = 1,
  letterSpacing = 0,
  fontWeight = 'normal',
  maxWidth = 3.2,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  useFrame((state) => {
    if (groupRef.current) {
      groupRef.current.quaternion.copy(state.camera.quaternion);
    }
  });
  return (
    <group ref={groupRef} position={position}>
      <Text
        fontSize={fontSize}
        color={color}
        anchorX="center"
        anchorY="middle"
        letterSpacing={letterSpacing}
        fontWeight={fontWeight}
        maxWidth={maxWidth}
        outlineWidth={0.018}
        outlineColor="#020403"
        fillOpacity={opacity}
      >
        {text}
      </Text>
    </group>
  );
};

function formatVariableSnapshot(
  snapshot: Record<string, unknown> | undefined,
  watched: string[] | undefined
): string | null {
  if (!snapshot) return null;
  const keys =
    watched && watched.length > 0
      ? watched.filter((k) => Object.prototype.hasOwnProperty.call(snapshot, k))
      : Object.keys(snapshot);
  if (keys.length === 0) return null;
  return keys
    .slice(0, 4)
    .map((k) => `${k} = ${formatVisualValue(snapshot[k])}`)
    .join('   ·   ');
}

function resolveLensStatus(
  frame: DecisionFrameState,
  gateBranchIndex: number,
  focusedGateIdx: number,
  isActiveDepth: boolean,
  liveProgress: number
): LensVisualStatus {
  const branch = frame.branches.find((b) => b.branchIndex === gateBranchIndex);
  const isCurrentGate =
    isActiveDepth &&
    (frame.activeBranchIndex === gateBranchIndex || gateBranchIndex === focusedGateIdx);

  if (frame.phase === 'opening') {
    return 'pending';
  }
  if (frame.phase === 'evaluating' && isActiveDepth) {
    if (isCurrentGate) {
      if (frame.evalStage === 'scanning') {
        return 'evaluating';
      }
      if (frame.conditionResult !== undefined) {
        return frame.conditionResult ? 'true' : 'false';
      }
      return liveProgress < 0.35 ? 'evaluating' : 'pending';
    }
    if (branch?.status === 'evaluated_false') return 'dimmed';
    return 'pending';
  }
  if (branch?.status === 'selected' || frame.selectedBranchIndex === gateBranchIndex) {
    return 'true';
  }
  if (branch?.status === 'evaluated_false') {
    return 'dimmed';
  }
  if (frame.selectedBranchIndex !== null && frame.selectedBranchIndex !== gateBranchIndex) {
    return 'dimmed';
  }
  return frame.conditionResult === false ? 'false' : 'pending';
}

function resolveRouteState(
  frame: DecisionFrameState,
  routeBranchIndex: number,
  routeBranchId: string,
  originGateIndex: number,
  focusedGateIdx: number,
  selectedOverride?: string | null
): PathwayVisualState {
  const effectiveSelectedId = selectedOverride ?? frame.selectedBranchId;
  const isSelected =
    effectiveSelectedId === routeBranchId ||
    frame.selectedBranchIndex === routeBranchIndex;

  if (frame.phase === 'opening') {
    return 'pending';
  }
  if (frame.phase === 'evaluating') {
    const branch = frame.branches.find((b) => b.branchIndex === routeBranchIndex);
    if (branch?.status === 'evaluated_false' || originGateIndex < focusedGateIdx) {
      return 'dimmed';
    }
    return 'pending';
  }
  if (frame.phase === 'bypass') {
    return 'dimmed';
  }
  return isSelected ? 'active' : 'dimmed';
}

function selectPrimaryTravelerId(
  visualObjects: VisualObject[],
  watchedVariables: string[] | undefined,
  conditionText: string | undefined
): string | null {
  const activeVars = visualObjects.filter((obj) => obj.state !== 'consumed');
  if (activeVars.length === 0) return null;

  if (watchedVariables && watchedVariables.length > 0) {
    const matched = activeVars.find(
      (v) => v.name && watchedVariables.includes(v.name)
    );
    if (matched) return matched.semanticId;
  }
  if (conditionText) {
    const matched = activeVars.find(
      (v) => v.name && new RegExp(`\\b${v.name}\\b`).test(conditionText)
    );
    if (matched) return matched.semanticId;
  }
  return activeVars[0].semanticId;
}

/**
 * The Living Decision Tree (Stage D4.4)
 * Suspended sculptural branching computational environment supporting:
 * - Arbitrary `if / elif / ... / [else]` chains with progressive branch unfolding
 * - 4-phase Thinking Sequence on Crystalline Evaluation Lenses
 * - Recursive nested conditionals (`depth 1, 2, 3+`) with smooth visual transitions
 */
export const LivingDecisionTree: React.FC<LivingDecisionTreeProps> = ({
  activeConditional,
  visualObjects,
  activeTargetId = null,
  getPhaseProgress,
  isPaused = false,
  replayKey = 0,
  conditionExpression,
  availableBranches,
  selectedBranch,
}) => {
  const frames = useMemo<DecisionFrameState[]>(() => {
    if (activeConditional.frames && activeConditional.frames.length > 0) {
      if (availableBranches && activeConditional.frames.length === 1) {
        return [{ ...activeConditional.frames[0], branches: availableBranches }];
      }
      return activeConditional.frames;
    }
    const single = getLivingActiveFrame(activeConditional);
    if (!single) return [];
    return [availableBranches ? { ...single, branches: availableBranches } : single];
  }, [activeConditional, availableBranches]);

  const stack = useMemo<LivingTreeStackNode[]>(() => {
    const built = buildLivingTreeStackLayout(frames);
    if (
      conditionExpression &&
      built.length > 0 &&
      built[0].layout.gates.length > 0
    ) {
      built[0].layout.gates[0] = {
        ...built[0].layout.gates[0],
        conditionText: conditionExpression,
      };
    }
    return built;
  }, [frames, conditionExpression]);

  const activeDepth = Math.max(0, stack.length - 1);
  const activeNode = stack[activeDepth] ?? null;
  const activeFrame = activeNode?.frame ?? null;
  const rootFrame = stack[0]?.frame ?? activeFrame;

  // Lock traveler orb identity to root conditionId so outer -> nested -> outer stays coherent
  const lockedPrimaryIdRef = useRef<{ conditionId: string; id: string | null }>({
    conditionId: '',
    id: null,
  });

  const primaryTravelerId = useMemo(() => {
    const rootCondId = rootFrame?.conditionId ?? '';
    const activeVars = visualObjects.filter((obj) => obj.state !== 'consumed');
    if (
      lockedPrimaryIdRef.current.conditionId === rootCondId &&
      lockedPrimaryIdRef.current.id &&
      activeVars.some((v) => v.semanticId === lockedPrimaryIdRef.current.id)
    ) {
      return lockedPrimaryIdRef.current.id;
    }
    const chosen = selectPrimaryTravelerId(
      activeVars,
      rootFrame?.watchedVariables ?? activeFrame?.watchedVariables,
      conditionExpression ?? rootFrame?.conditionText ?? activeFrame?.conditionText
    );
    lockedPrimaryIdRef.current = { conditionId: rootCondId, id: chosen };
    return chosen;
  }, [
    rootFrame?.conditionId,
    rootFrame?.watchedVariables,
    rootFrame?.conditionText,
    activeFrame?.watchedVariables,
    activeFrame?.conditionText,
    conditionExpression,
    visualObjects,
  ]);

  const primaryVariable = useMemo(
    () =>
      visualObjects.find(
        (v) => v.state !== 'consumed' && v.semanticId === primaryTravelerId
      ) ?? null,
    [visualObjects, primaryTravelerId]
  );

  const secondaryVariables = useMemo(() => {
    const activeVars = visualObjects.filter(
      (v) => v.state !== 'consumed' && v.semanticId !== primaryTravelerId
    );
    const activeLayout = activeNode?.layout;
    const selectedRoute =
      activeLayout && activeFrame
        ? getLivingSelectedRoute(activeLayout, activeFrame, selectedBranch)
        : null;
    const scale = activeLayout?.scale ?? 1;

    return activeVars.map((obj, idx) => {
      if (
        selectedRoute &&
        (activeFrame?.phase === 'executing' || activeFrame?.phase === 'exiting') &&
        obj.semanticId === activeTargetId
      ) {
        return {
          obj,
          pos: [
            selectedRoute.stationPos.x + 0.92 * scale,
            selectedRoute.stationPos.y - 0.14 * scale,
            selectedRoute.stationPos.z + 0.24 * scale,
          ] as [number, number, number],
        };
      }
      return {
        obj,
        pos: [-3.55 - idx * 0.95, 0.08, 1.92 + idx * 0.22] as [
          number,
          number,
          number,
        ],
      };
    });
  }, [
    visualObjects,
    primaryTravelerId,
    activeNode,
    activeFrame,
    selectedBranch,
    activeTargetId,
  ]);

  // Live 60fps mutable refs (zero React state churn during playback)
  const liveProgressRef = useRef<number>(
    getPhaseProgress ? getPhaseProgress() : activeConditional.progress
  );
  const orbPoseRef = useRef<THREE.Vector3>(
    activeNode?.layout.approachOriginPos.clone() ?? new THREE.Vector3(-2, 0.2, 0.7)
  );
  const routeOrbStateRef = useRef<{ activeRouteId: string | null; u: number; onRoute: boolean }>({
    activeRouteId: null,
    u: 0,
    onRoute: false,
  });
  const chainOrbStateRef = useRef<{
    activeLinkIdx: number | null;
    u: number;
    onChain: boolean;
    isTraveling: boolean;
    revealingGateProgress: number;
  }>({
    activeLinkIdx: null,
    u: 0,
    onChain: false,
    isTraveling: false,
    revealingGateProgress: 1,
  });
  const waveProgressRef = useRef<number>(0);
  const chainWaveProgressRef = useRef<number[]>([]);
  const stackRef = useRef<LivingTreeStackNode[]>(stack);
  stackRef.current = stack;

  // Immediate synchronous sample on mount / step change for pause/step accuracy
  if (stack.length > 0 && activeNode && activeFrame) {
    const initialP = getPhaseProgress
      ? getPhaseProgress()
      : activeConditional.progress;
    liveProgressRef.current = initialP;
    const sample = getLivingOrbJourney(stack, initialP, _journeyPos, _journeyTan);
    orbPoseRef.current.copy(_journeyPos);
    routeOrbStateRef.current = {
      activeRouteId: sample.activeRouteId,
      u: sample.routeOrbU,
      onRoute: sample.isTravelingOnRoute,
    };
    chainOrbStateRef.current = {
      activeLinkIdx: sample.activeChainLinkIndex,
      u: sample.chainLinkOrbU,
      onChain: sample.isTravelingOnChain,
      isTraveling: sample.isTraveling,
      revealingGateProgress: sample.revealingGateProgress,
    };
    waveProgressRef.current = getLivingBranchWave(activeFrame, initialP);
    activeNode.layout.chainLinks.forEach((_, idx) => {
      chainWaveProgressRef.current[idx] = getLivingChainLinkWave(
        activeFrame,
        idx,
        initialP
      );
    });
  }

  useFrame(() => {
    const currentStack = stackRef.current;
    if (currentStack.length === 0) return;
    const currentNode = currentStack[currentStack.length - 1];
    const liveP = getPhaseProgress
      ? getPhaseProgress()
      : activeConditional.progress;
    liveProgressRef.current = liveP;
    const sample = getLivingOrbJourney(currentStack, liveP, _journeyPos, _journeyTan);
    orbPoseRef.current.copy(_journeyPos);
    routeOrbStateRef.current = {
      activeRouteId: sample.activeRouteId,
      u: sample.routeOrbU,
      onRoute: sample.isTravelingOnRoute,
    };
    chainOrbStateRef.current = {
      activeLinkIdx: sample.activeChainLinkIndex,
      u: sample.chainLinkOrbU,
      onChain: sample.isTravelingOnChain,
      isTraveling: sample.isTraveling,
      revealingGateProgress: sample.revealingGateProgress,
    };
    waveProgressRef.current = getLivingBranchWave(currentNode.frame, liveP);
    currentNode.layout.chainLinks.forEach((_, idx) => {
      chainWaveProgressRef.current[idx] = getLivingChainLinkWave(
        currentNode.frame,
        idx,
        liveP
      );
    });
  });

  // Dispose curve geometries automatically inside BranchPath; nothing persistent here
  useEffect(() => {
    return () => {
      chainWaveProgressRef.current = [];
    };
  }, []);

  const getPrimaryOrbDynamicPos = useMemo(
    () => (outPos: THREE.Vector3) => {
      outPos.copy(orbPoseRef.current);
    },
    []
  );
  const getLiveProgress = useMemo(() => () => liveProgressRef.current, []);
  const getLiveWaveProgress = useMemo(() => () => waveProgressRef.current, []);
  const getLiveGateRevealProgress = useMemo(
    () => () => chainOrbStateRef.current.revealingGateProgress,
    []
  );

  // Build stable callback maps for the active depth's routes & chain links
  const activeRouteCallbacks = useMemo(() => {
    const map = new Map<string, () => OrbInteractionState>();
    if (!activeNode) return map;
    activeNode.layout.routes.forEach((r) => {
      map.set(r.branchId, () => ({
        active:
          routeOrbStateRef.current.onRoute &&
          routeOrbStateRef.current.activeRouteId === r.branchId,
        u: routeOrbStateRef.current.u,
      }));
    });
    return map;
  }, [activeNode]);

  const activeChainLinkCallbacks = useMemo(() => {
    if (!activeNode) return [];
    return activeNode.layout.chainLinks.map((_, idx) => ({
      getWave: () => chainWaveProgressRef.current[idx] ?? 1,
      getPulseFormation: () =>
        Math.max(0.08, Math.min(1, (liveProgressRef.current - 0.3) / 0.65)),
      getOrb: (): OrbInteractionState => ({
        active:
          chainOrbStateRef.current.onChain &&
          chainOrbStateRef.current.activeLinkIdx === idx,
        u: chainOrbStateRef.current.u,
      }),
    }));
  }, [activeNode]);

  const liveSnapshot = useMemo(() => {
    const map: Record<string, unknown> = { ...(activeFrame?.variableSnapshot || {}) };
    visualObjects.forEach((v) => {
      if (v.name && v.state !== 'consumed') {
        map[v.name] = v.value;
      }
    });
    return map;
  }, [activeFrame?.variableSnapshot, visualObjects]);

  const accentColor = useMemo(() => {
    if (!activeFrame) return '#22d3ee';
    if (activeFrame.phase === 'evaluating') {
      if (activeFrame.evalStage === 'scanning') return '#38bdf8';
      if (activeFrame.conditionResult === true) return '#00ff66';
      if (activeFrame.conditionResult === false) return '#22d3ee';
      return '#38bdf8';
    }
    if (
      activeFrame.phase === 'selected' ||
      activeFrame.phase === 'executing' ||
      activeFrame.phase === 'exiting' ||
      activeFrame.phase === 'completed'
    ) {
      if (!activeFrame.selectedBranchId) return '#22d3ee';
      return activeFrame.selectedBranchKind === 'else' ? '#22d3ee' : '#00ff66';
    }
    return '#22d3ee';
  }, [activeFrame]);

  if (!activeNode || !activeFrame) return null;

  const focusedIdx = getLivingFocusedGateIndex(activeNode.layout, activeFrame);
  const focusedGate = activeNode.layout.gates[focusedIdx] ?? activeNode.layout.gates[0];
  const currentP = liveProgressRef.current;

  const stageHeadline = (() => {
    const isNested = activeDepth > 0;
    switch (activeFrame.phase) {
      case 'opening':
        return isNested
          ? `ENTERING NESTED DECISION · L${activeDepth + 1}`
          : 'LIVING DECISION TREE';
      case 'evaluating':
        if (activeFrame.evalStage === 'scanning') {
          return focusedIdx === 0
            ? 'THINKING · CHECKING IF CONDITION'
            : `THINKING · CHECKING ELIF ${focusedIdx}`;
        }
        if (activeFrame.conditionResult === true) return 'TRUE · OPENING EXECUTION BRANCH';
        if (activeFrame.conditionResult === false) {
          return focusedIdx < activeNode.layout.gates.length - 1
            ? 'FALSE · CONTINUING TO NEXT CONDITION'
            : activeNode.layout.hasElse
            ? 'ALL FALSE · UNFOLDING ELSE BRANCH'
            : 'ALL FALSE · RETURNING TO MAIN FLOW';
        }
        return 'EVALUATING CONDITION';
      case 'selected':
        return activeFrame.selectedBranchKind === 'else'
          ? 'ELSE BRANCH · TRAVELING TO LEAF'
          : 'TRUE BRANCH · TRAVELING TO LEAF';
      case 'executing':
        if (activeFrame.selectedBranchKind === 'else') return 'EXECUTING ELSE BRANCH';
        if (activeFrame.selectedBranchKind === 'elif') return 'EXECUTING ELIF BRANCH';
        return 'EXECUTING IF BRANCH';
      case 'exiting':
        return 'CONVERGING TO TREE EXIT';
      case 'bypass':
        return 'NO BRANCH ENTERED · CONTINUING';
      case 'completed':
        return isNested
          ? 'NESTED DECISION COMPLETE · RETURNING'
          : 'DECISION COMPLETE · CONTINUING';
    }
  })();

  const varReadout = formatVariableSnapshot(
    liveSnapshot,
    activeFrame.watchedVariables
  );

  const nestedBreadcrumb =
    stack.length > 1
      ? stack
          .slice(0, -1)
          .map(
            (n, i) =>
              `L${i + 1}: ${
                n.frame.selectedBranchKind === 'else'
                  ? 'else'
                  : n.frame.branches.find((b) => b.branchId === n.frame.selectedBranchId)
                      ?.conditionText || n.frame.headerText
              }`
          )
          .join('   ›   ')
      : null;

  const isOrbTraveling =
    activeFrame.phase === 'opening' ||
    activeFrame.phase === 'selected' ||
    activeFrame.phase === 'exiting' ||
    activeFrame.phase === 'bypass' ||
    (activeFrame.phase === 'completed' && activeDepth > 0) ||
    chainOrbStateRef.current.isTraveling;

  return (
    <group name="living-decision-tree-root">
      {/* Recursive Stack: Dimmed Ancestor Trees + Active Foreground Tree */}
      {stack.map((node, d) => {
        const isActiveDepth = d === activeDepth;
        const depthDiff = activeDepth - d;
        const depthOpacityScale = isActiveDepth
          ? 1
          : Math.max(0.24, 0.54 - (depthDiff - 1) * 0.16);

        const frame = node.frame;
        const layout = node.layout;
        const nodeFocusedIdx = getLivingFocusedGateIndex(layout, frame);
        const maxRevealed = Math.max(
          0,
          Math.min(
            layout.gates.length - 1,
            frame.maxRevealedGateIndex ?? nodeFocusedIdx
          )
        );
        const frameSelectedOverride = isActiveDepth ? selectedBranch : undefined;
        const isFalseForwardPulse =
          isActiveDepth &&
          frame.phase === 'evaluating' &&
          frame.evalStage === 'verdict' &&
          frame.conditionResult === false &&
          nodeFocusedIdx < layout.gates.length - 1;

        const isElseRevealed =
          frame.selectedBranchKind === 'else' ||
          (nodeFocusedIdx === layout.gates.length - 1 &&
            ((frame.phase === 'evaluating' &&
              frame.evalStage === 'verdict' &&
              frame.conditionResult === false) ||
              frame.phase === 'selected' ||
              frame.phase === 'executing' ||
              frame.phase === 'exiting' ||
              frame.phase === 'completed'));

        const visibleRoutes = layout.routes.filter((r) => {
          if (r.branchKind === 'else') return isElseRevealed;
          return r.originGateIndex <= maxRevealed;
        });

        const showNeutralBypass =
          !layout.hasElse &&
          (frame.phase === 'bypass' ||
            (frame.phase === 'completed' && !frame.selectedBranchId));

        const activeExitPos = getLivingActiveExitPos(layout, frame);
        const continuationActive =
          isActiveDepth &&
          (frame.phase === 'exiting' ||
            frame.phase === 'completed' ||
            frame.phase === 'executing' ||
            frame.phase === 'bypass');
        const continuationColor =
          frame.selectedBranchKind === 'else' || frame.phase === 'bypass'
            ? '#22d3ee'
            : '#00ff66';

        const gateFormation0 =
          isActiveDepth && frame.phase === 'opening'
            ? Math.min(1, 0.45 + currentP * 0.55)
            : 1;
        const routeFormation =
          isActiveDepth && frame.phase === 'opening'
            ? Math.min(1, 0.55 + currentP * 0.45)
            : 1;

        const parentNode = d > 0 ? stack[d - 1] : null;
        const parentRoute = parentNode
          ? getLivingSelectedRoute(parentNode.layout, parentNode.frame)
          : null;

        return (
          <group
            key={`living-tree-depth-${d}-${frame.conditionId}`}
            name={`living-tree-depth-${d}`}
          >
            {/* Nested Entry Bridge Conduit from Parent Leaf Station */}
            {node.bridgeInCurve && (
              <BranchPath
                curve={node.bridgeInCurve}
                tone={parentRoute?.semanticTone ?? 'true'}
                visualState={
                  isActiveDepth && frame.phase === 'opening' ? 'active' : 'dimmed'
                }
                formationProgress={
                  isActiveDepth && frame.phase === 'opening'
                    ? Math.max(0.12, currentP)
                    : 1
                }
                activationProgress={
                  isActiveDepth && frame.phase === 'opening' ? 0.92 : 0.25
                }
                opacityScale={isActiveDepth ? 0.94 : depthOpacityScale}
                isPaused={isPaused}
              />
            )}

            {/* Nested Return Bridge Conduit back to Parent Leaf Station (Shot 09) */}
            {node.bridgeReturnCurve &&
              isActiveDepth &&
              frame.phase === 'completed' && (
                <BranchPath
                  curve={node.bridgeReturnCurve}
                  tone="bypass"
                  visualState="active"
                  formationProgress={Math.max(0.15, currentP)}
                  activationProgress={0.85}
                  opacityScale={0.88}
                  isPaused={isPaused}
                />
              )}

            {/* Root Approach Stem */}
            {d === 0 && (
              <BranchPath
                curve={layout.approachCurve}
                tone="bypass"
                visualState={
                  isActiveDepth && frame.phase === 'opening' ? 'active' : 'pending'
                }
                formationProgress={routeFormation}
                activationProgress={
                  isActiveDepth && frame.phase === 'opening' ? 0.78 : 0.18
                }
                opacityScale={
                  (nodeFocusedIdx > 1 ? 0.22 : 0.85) * depthOpacityScale
                }
                isPaused={isPaused}
              />
            )}

            {/* FALSE Continuation Ribbons Beneath Trunk */}
            {layout.chainLinks.map((link, linkIdx) => {
              const isReachedLink = link.toGateIndex <= maxRevealed;
              const isVerdictPulseLink =
                isFalseForwardPulse && link.fromGateIndex === nodeFocusedIdx;
              if (!isReachedLink && !isVerdictPulseLink) return null;

              const distanceBehind = Math.max(0, nodeFocusedIdx - link.toGateIndex);
              const linkOpacity =
                (distanceBehind <= 1
                  ? 1
                  : Math.max(0.18, 0.55 - (distanceBehind - 1) * 0.2)) *
                depthOpacityScale;

              const isActiveTransition =
                isActiveDepth &&
                ((frame.phase === 'evaluating' &&
                  link.toGateIndex === nodeFocusedIdx) ||
                  isVerdictPulseLink);
              const cb = isActiveDepth ? activeChainLinkCallbacks[linkIdx] : undefined;

              return (
                <BranchPath
                  key={`chain-link-${d}-${link.fromGateIndex}-${link.toGateIndex}`}
                  curve={link.curve}
                  tone="false"
                  visualState={isActiveTransition ? 'active' : 'dimmed'}
                  formationProgress={
                    isVerdictPulseLink ? Math.max(0.08, currentP) : 1
                  }
                  getFormationProgress={
                    isVerdictPulseLink ? cb?.getPulseFormation : undefined
                  }
                  getWaveProgress={cb?.getWave}
                  getOrbInteraction={cb?.getOrb}
                  opacityScale={linkOpacity}
                  isPaused={isPaused}
                />
              );
            })}

            {/* Crystalline Evaluation Lenses (strictly revealed as reached) */}
            {layout.gates.map((g, gIdx) => {
              if (gIdx > maxRevealed) return null;

              const isFocused = isActiveDepth && gIdx === nodeFocusedIdx;
              const distanceBehind = Math.max(0, nodeFocusedIdx - gIdx);
              const gateOpacity =
                (distanceBehind <= 0
                  ? 1
                  : distanceBehind === 1
                  ? 0.54
                  : Math.max(0.16, 0.36 - (distanceBehind - 1) * 0.12)) *
                depthOpacityScale;

              const lensStatus = resolveLensStatus(
                frame,
                g.branchIndex,
                nodeFocusedIdx,
                isActiveDepth,
                currentP
              );
              const branchObj = frame.branches.find(
                (b) => b.branchIndex === g.branchIndex
              );
              const isRejectedHistory =
                branchObj?.status === 'evaluated_false' || gIdx < nodeFocusedIdx;
              const isSelectedWinner =
                frame.selectedBranchIndex === g.branchIndex;
              const isMaterializing =
                isActiveDepth &&
                gIdx > 0 &&
                gIdx === nodeFocusedIdx &&
                frame.phase === 'evaluating';

              return (
                <EvaluationLensNode
                  key={`lens-${d}-${g.branchId}`}
                  position={[g.position.x, g.position.y, g.position.z]}
                  nodeScale={layout.scale}
                  branchKind={g.branchKind}
                  gateNumber={gIdx}
                  conditionText={g.conditionText}
                  status={lensStatus}
                  evalStage={isFocused ? frame.evalStage : undefined}
                  hasTestSubEventForBranch={
                    isFocused ? frame.hasTestSubEventForBranch : false
                  }
                  conditionDetail={isFocused ? frame.conditionDetail : null}
                  conditionResult={
                    isFocused
                      ? frame.conditionResult
                      : isRejectedHistory
                      ? false
                      : isSelectedWinner
                      ? true
                      : undefined
                  }
                  isFocused={isFocused}
                  isSelectedWinner={isSelectedWinner}
                  isRejectedHistory={isRejectedHistory}
                  isResultCrystalFocused={
                    isActiveDepth &&
                    isSelectedWinner &&
                    (frame.phase === 'selected' || frame.phase === 'executing')
                  }
                  formationProgress={gIdx === 0 ? gateFormation0 : 1}
                  getLiveFormationProgress={
                    isMaterializing ? getLiveGateRevealProgress : undefined
                  }
                  opacityScale={gateOpacity}
                  isPaused={isPaused}
                  getLiveProgress={getLiveProgress}
                />
              );
            })}

            {/* Sculpted TRUE / ELSE Leaf Branches (Camera-Facing Right & Forward) */}
            {visibleRoutes.map((route) => {
              const vState = resolveRouteState(
                frame,
                route.branchIndex,
                route.branchId,
                route.originGateIndex,
                nodeFocusedIdx,
                frameSelectedOverride
              );
              const isSelectedStation =
                isActiveDepth &&
                vState === 'active' &&
                (frame.phase === 'executing' || frame.phase === 'selected');
              const execSummary =
                isSelectedStation && frame.executionSummary
                  ? frame.executionSummary.summaryText
                  : null;
              const isOutput =
                isSelectedStation && frame.executionSummary?.type === 'output';

              const distanceBehind = Math.max(
                0,
                nodeFocusedIdx - route.originGateIndex
              );
              const routeOpacity =
                (vState === 'active'
                  ? 1
                  : distanceBehind <= 0
                  ? 0.88
                  : distanceBehind === 1
                  ? 0.48
                  : Math.max(0.14, 0.3 - (distanceBehind - 1) * 0.1)) *
                depthOpacityScale;

              const isRouteSelected =
                (frameSelectedOverride ?? frame.selectedBranchId) ===
                route.branchId;
              const routeToneColor =
                route.semanticTone === 'true' ? '#00ff66' : '#22d3ee';

              return (
                <React.Fragment key={`route-${d}-${route.branchId}`}>
                  <BranchPath
                    curve={route.curve}
                    stationPos={route.stationPos}
                    tone={route.semanticTone}
                    visualState={vState}
                    formationProgress={
                      route.originGateIndex === 0 ? routeFormation : 1
                    }
                    getWaveProgress={
                      isActiveDepth && vState === 'active'
                        ? getLiveWaveProgress
                        : undefined
                    }
                    getOrbInteraction={
                      isActiveDepth
                        ? activeRouteCallbacks.get(route.branchId)
                        : undefined
                    }
                    opacityScale={routeOpacity}
                    isPaused={isPaused}
                    executionSummaryText={execSummary}
                    isOutputPulse={isOutput}
                  />
                  <BillboardTag
                    position={[
                      route.labelPos.x,
                      route.labelPos.y,
                      route.labelPos.z,
                    ]}
                    text={route.label}
                    fontSize={(isRouteSelected ? 0.17 : 0.14) * layout.scale}
                    color={
                      vState === 'dimmed' && !isRouteSelected
                        ? '#475569'
                        : routeToneColor
                    }
                    opacity={
                      (isRouteSelected ? 0.98 : vState === 'dimmed' ? 0.34 : 0.82) *
                      depthOpacityScale
                    }
                    fontWeight="bold"
                    letterSpacing={0.14}
                  />
                </React.Fragment>
              );
            })}

            {/* Neutral Continuation when NO else exists & all tests failed */}
            {showNeutralBypass && (
              <BranchPath
                curve={layout.bypassCurve}
                tone="bypass"
                visualState="active"
                formationProgress={1}
                activationProgress={0.55}
                opacityScale={depthOpacityScale}
                isPaused={isPaused}
              />
            )}

            {/* Tree Exit Terminal Pad */}
            <group
              position={[
                activeExitPos.x,
                activeExitPos.y - 0.16 * layout.scale,
                activeExitPos.z,
              ]}
              scale={layout.scale}
            >
              <mesh geometry={terminalPadGeo}>
                <meshStandardMaterial
                  color="#07120e"
                  emissive={continuationColor}
                  emissiveIntensity={continuationActive ? 0.58 : 0.16}
                  metalness={0.82}
                  roughness={0.28}
                  transparent
                  opacity={
                    (continuationActive ? 0.92 : 0.5) * depthOpacityScale
                  }
                />
              </mesh>
              <mesh
                geometry={terminalRingGeo}
                position={[0, 0.03, 0]}
                rotation={[Math.PI / 2, 0, 0]}
              >
                <meshBasicMaterial
                  color={continuationColor}
                  transparent
                  opacity={
                    (continuationActive ? 0.72 : 0.3) * depthOpacityScale
                  }
                  depthWrite={false}
                />
              </mesh>
            </group>
          </group>
        );
      })}

      {/* Unboxed Camera-Facing Stage HUD centered cleanly above focal node */}
      <BillboardTag
        position={[
          focusedGate.position.x + 0.24 * activeNode.layout.scale,
          focusedGate.position.y + 1.56 * activeNode.layout.scale,
          focusedGate.position.z,
        ]}
        text={stageHeadline}
        fontSize={0.13 * Math.max(0.84, activeNode.layout.scale)}
        color={accentColor}
        opacity={0.94}
        letterSpacing={0.13}
        fontWeight="bold"
        maxWidth={4.2}
      />

      {varReadout && (
        <BillboardTag
          position={[
            focusedGate.position.x + 0.24 * activeNode.layout.scale,
            focusedGate.position.y + 1.34 * activeNode.layout.scale,
            focusedGate.position.z,
          ]}
          text={varReadout}
          fontSize={0.118 * Math.max(0.84, activeNode.layout.scale)}
          color="#cbd5e1"
          opacity={0.88}
          maxWidth={3.8}
        />
      )}

      {nestedBreadcrumb && (
        <BillboardTag
          position={[
            focusedGate.position.x + 0.24 * activeNode.layout.scale,
            focusedGate.position.y + 1.76 * activeNode.layout.scale,
            focusedGate.position.z,
          ]}
          text={nestedBreadcrumb}
          fontSize={0.1}
          color="#38bdf8"
          opacity={0.78}
          letterSpacing={0.08}
          maxWidth={4.5}
        />
      )}

      {/* Primary Traveling DataOrb (Existing component — zero duplication) */}
      {primaryVariable ? (
        <DataOrb
          key={`${primaryVariable.semanticId}-${replayKey}`}
          id={primaryVariable.semanticId}
          name={primaryVariable.name || ''}
          value={primaryVariable.value}
          position={[
            orbPoseRef.current.x,
            orbPoseRef.current.y,
            orbPoseRef.current.z,
          ]}
          getDynamicPosition={getPrimaryOrbDynamicPos}
          snapOnMount={true}
          visible={true}
          isHighlighted={
            activeFrame.phase === 'evaluating' ||
            primaryVariable.semanticId === activeTargetId
          }
          isTraveling={isOrbTraveling}
          travelColor={accentColor}
          isPaused={isPaused}
          scaleMultiplier={0.7 * Math.max(0.74, activeNode.layout.scale)}
        />
      ) : (
        <DataOrb
          key={`__living_flow_orb-${rootFrame?.conditionId ?? activeFrame.conditionId}-${replayKey}`}
          id={`__living_flow_orb-${rootFrame?.conditionId ?? activeFrame.conditionId}`}
          name="flow"
          value={
            activeFrame.conditionResult !== undefined
              ? activeFrame.conditionResult
              : activeFrame.conditionText || 'if'
          }
          position={[
            orbPoseRef.current.x,
            orbPoseRef.current.y,
            orbPoseRef.current.z,
          ]}
          getDynamicPosition={getPrimaryOrbDynamicPos}
          snapOnMount={true}
          visible={true}
          isHighlighted={activeFrame.phase === 'evaluating'}
          isTraveling={isOrbTraveling}
          travelColor={accentColor}
          isPaused={isPaused}
          scaleMultiplier={0.68 * Math.max(0.74, activeNode.layout.scale)}
        />
      )}

      {/* Companion Program Variables placed cleanly out of branch paths */}
      {secondaryVariables.length > 0 && (
        <group name="living-tree-companion-orbs">
          {secondaryVariables.map(({ obj, pos }) => (
            <DataOrb
              key={obj.semanticId}
              id={obj.semanticId}
              name={obj.name || ''}
              value={obj.value}
              position={pos}
              visible={true}
              isHighlighted={obj.semanticId === activeTargetId}
              isPaused={isPaused}
              scaleMultiplier={0.54 * Math.max(0.78, activeNode.layout.scale)}
            />
          ))}
        </group>
      )}
    </group>
  );
};
