import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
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
import { DecisionGate, GateVisualStatus } from './DecisionGate';
import { DecisionLabels } from './DecisionLabels';
import { LivingDecisionTree } from './LivingDecisionTree';
import { shouldUseLivingDecisionTree } from './decisionTreeMath';
import {
  buildDecisionLayout,
  getActiveDecisionFrame,
  getActiveExitAnchorPos,
  getBranchWaveProgress,
  getChainLinkWaveProgress,
  getDecisionOrbJourney,
  getFocusedGateIndex,
  getSelectedDecisionRoute,
} from './decisionTrackMath';

export interface DecisionUniverseStageProps {
  activeConditional: ActiveConditionalState;
  visualObjects: VisualObject[];
  activeTargetId?: string | null;
  getPhaseProgress?: () => number;
  isPlaying?: boolean;
  isPaused?: boolean;
  speed?: number;
  replayKey?: number;
  // Optional controlled props ready for D4.4 extensions
  conditionExpression?: string;
  availableBranches?: BranchSummary[];
  selectedBranch?: string | null;
  formationProgress?: number;
  branchActivationProgress?: number;
}

const continuationNodeGeo = new THREE.CylinderGeometry(0.28, 0.36, 0.04, 28);
const continuationRingGeo = new THREE.TorusGeometry(0.42, 0.013, 12, 48);

const _journeyPos = new THREE.Vector3();
const _journeyTan = new THREE.Vector3();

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

function resolveGateStatus(
  frame: DecisionFrameState,
  gateBranchIndex: number,
  focusedGateIdx: number,
  liveProgress: number
): GateVisualStatus {
  const branch = frame.branches.find((b) => b.branchIndex === gateBranchIndex);
  const isCurrentGate = frame.activeBranchIndex === gateBranchIndex || gateBranchIndex === focusedGateIdx;

  if (frame.phase === 'opening') {
    return 'pending';
  }
  if (frame.phase === 'evaluating') {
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

function resolveRouteVisualState(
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

export const DecisionUniverseStage: React.FC<DecisionUniverseStageProps> = ({
  activeConditional,
  visualObjects,
  activeTargetId = null,
  getPhaseProgress,
  isPaused = false,
  replayKey = 0,
  conditionExpression,
  availableBranches,
  selectedBranch,
  formationProgress,
  branchActivationProgress,
}) => {
  const useLivingTree = useMemo(
    () => shouldUseLivingDecisionTree(activeConditional, availableBranches),
    [activeConditional, availableBranches]
  );

  const activeFrame = useMemo(
    () => getActiveDecisionFrame(activeConditional),
    [activeConditional]
  );

  const effectiveBranches = availableBranches ?? activeFrame?.branches ?? [];

  const layout = useMemo(() => {
    const built = buildDecisionLayout(effectiveBranches);
    if (conditionExpression && built.gates.length > 0) {
      built.gates[0] = {
        ...built.gates[0],
        conditionText: conditionExpression,
      };
    }
    return built;
  }, [effectiveBranches, conditionExpression]);

  const isCascade = layout.gates.length > 1;

  // Keep the traveling DataOrb identity locked per conditionId so newly created
  // variables inside a branch body do not swap the traveler orb mid-journey.
  const lockedPrimaryIdRef = useRef<{ conditionId: string; id: string | null }>({
    conditionId: '',
    id: null,
  });

  const primaryTravelerId = useMemo(() => {
    const condId = activeFrame?.conditionId ?? '';
    const activeVars = visualObjects.filter((obj) => obj.state !== 'consumed');
    if (
      lockedPrimaryIdRef.current.conditionId === condId &&
      lockedPrimaryIdRef.current.id &&
      activeVars.some((v) => v.semanticId === lockedPrimaryIdRef.current.id)
    ) {
      return lockedPrimaryIdRef.current.id;
    }
    const chosen = selectPrimaryTravelerId(
      activeVars,
      activeFrame?.watchedVariables,
      conditionExpression ?? activeFrame?.conditionText
    );
    lockedPrimaryIdRef.current = { conditionId: condId, id: chosen };
    return chosen;
  }, [
    activeFrame?.conditionId,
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
    const selectedRoute = activeFrame
      ? getSelectedDecisionRoute(layout, activeFrame, selectedBranch)
      : null;

    return activeVars.map((obj, idx) => {
      if (
        selectedRoute &&
        (activeFrame?.phase === 'executing' || activeFrame?.phase === 'exiting') &&
        obj.semanticId === activeTargetId
      ) {
        return {
          obj,
          pos: [
            selectedRoute.stationPos.x + (selectedRoute.stationPos.x < 0 ? -0.95 : 0.95),
            0.2,
            selectedRoute.stationPos.z + 0.15,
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
    activeFrame,
    layout,
    selectedBranch,
    activeTargetId,
  ]);

  // Live mutable refs updated at 60fps in useFrame with zero React re-renders
  const liveProgressRef = useRef<number>(
    getPhaseProgress ? getPhaseProgress() : activeConditional.progress
  );
  const orbPoseRef = useRef<THREE.Vector3>(layout.approachOriginPos.clone());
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

  // Sync immediate sample on phase/event change so initial mount / paused stepping is exact
  if (activeFrame) {
    const initialP = getPhaseProgress
      ? getPhaseProgress()
      : activeConditional.progress;
    liveProgressRef.current = initialP;
    const sample = getDecisionOrbJourney(
      activeFrame,
      layout,
      initialP,
      _journeyPos,
      _journeyTan
    );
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
    waveProgressRef.current = getBranchWaveProgress(activeFrame, initialP);
    layout.chainLinks.forEach((_, idx) => {
      chainWaveProgressRef.current[idx] = getChainLinkWaveProgress(
        activeFrame,
        idx,
        initialP
      );
    });
  }

  useFrame(() => {
    if (!activeFrame) return;
    const liveP = getPhaseProgress
      ? getPhaseProgress()
      : activeConditional.progress;
    liveProgressRef.current = liveP;
    const sample = getDecisionOrbJourney(
      activeFrame,
      layout,
      liveP,
      _journeyPos,
      _journeyTan
    );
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
    waveProgressRef.current = getBranchWaveProgress(activeFrame, liveP);
    layout.chainLinks.forEach((_, idx) => {
      chainWaveProgressRef.current[idx] = getChainLinkWaveProgress(
        activeFrame,
        idx,
        liveP
      );
    });
  });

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

  const routeInteractionCallbacks = useMemo(() => {
    const map = new Map<string, () => OrbInteractionState>();
    layout.routes.forEach((r) => {
      map.set(r.branchId, () => ({
        active:
          routeOrbStateRef.current.onRoute &&
          routeOrbStateRef.current.activeRouteId === r.branchId,
        u: routeOrbStateRef.current.u,
      }));
    });
    return map;
  }, [layout.routes]);

  const chainLinkCallbacks = useMemo(() => {
    return layout.chainLinks.map((_, idx) => ({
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
  }, [layout.chainLinks]);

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
      if (activeFrame.conditionResult === false) return '#ff4d6d';
      return '#38bdf8';
    }
    if (
      activeFrame.phase === 'selected' ||
      activeFrame.phase === 'executing' ||
      activeFrame.phase === 'exiting' ||
      activeFrame.phase === 'completed'
    ) {
      if (!activeFrame.selectedBranchId) return '#22d3ee';
      return activeFrame.selectedBranchKind === 'else' ? '#ff4d6d' : '#00ff66';
    }
    return '#22d3ee';
  }, [activeFrame]);

  const focusedGateIdx = activeFrame
    ? getFocusedGateIndex(layout, activeFrame)
    : 0;

  const stageHeadline = useMemo(() => {
    if (!activeFrame) return 'QUANTUM DECISION CORE';
    switch (activeFrame.phase) {
      case 'opening':
        return isCascade ? 'APPROACHING DECISION CASCADE' : 'APPROACHING DECISION GATE';
      case 'evaluating':
        if (activeFrame.evalStage === 'scanning') {
          if (!isCascade) return 'EVALUATING CONDITION';
          return focusedGateIdx === 0
            ? 'CHECKING IF CONDITION'
            : `CHECKING ELIF ${focusedGateIdx} CONDITION`;
        }
        if (activeFrame.conditionResult === true) return 'CONDITION TRUE · OPENING PATH';
        if (activeFrame.conditionResult === false) {
          if (!isCascade) return 'CONDITION FALSE · DIVERTING';
          return focusedGateIdx < layout.gates.length - 1
            ? 'CONDITION FALSE · ADVANCING'
            : layout.hasElse
            ? 'ALL FALSE · DIVERTING TO ELSE'
            : 'ALL FALSE · CONTINUING';
        }
        return 'EVALUATING CONDITION';
      case 'selected':
        if (activeFrame.selectedBranchKind === 'else') {
          return isCascade ? 'ELSE PATH ACTIVATED · TRAVELING' : 'FALSE PATH ACTIVATED · TRAVELING';
        }
        return 'TRUE PATH ACTIVATED · TRAVELING';
      case 'executing':
        if (activeFrame.selectedBranchKind === 'else') return 'EXECUTING ELSE BRANCH';
        if (activeFrame.selectedBranchKind === 'elif') return 'EXECUTING ELIF BRANCH';
        return 'EXECUTING IF BRANCH';
      case 'exiting':
        return 'CONVERGING TO MAIN FLOW';
      case 'bypass':
        return 'ALL CONDITIONS FALSE · CONTINUING';
      case 'completed':
        return activeFrame.selectedBranchId
          ? 'DECISION COMPLETE · CONTINUING'
          : 'GATE BYPASSED · CONTINUING';
    }
  }, [activeFrame, isCascade, focusedGateIdx, layout.gates.length, layout.hasElse]);

  if (useLivingTree) {
    return (
      <LivingDecisionTree
        activeConditional={activeConditional}
        visualObjects={visualObjects}
        activeTargetId={activeTargetId}
        getPhaseProgress={getPhaseProgress}
        isPaused={isPaused}
        replayKey={replayKey}
        conditionExpression={conditionExpression}
        availableBranches={availableBranches}
        selectedBranch={selectedBranch}
      />
    );
  }

  if (!activeFrame) return null;

  const currentP = liveProgressRef.current;

  // Strictly reveal ONLY gates reached by Python execution so far (never unreached elif gates)
  const maxRevealedGateIndex = isCascade
    ? Math.max(0, Math.min(layout.gates.length - 1, activeFrame.maxRevealedGateIndex ?? focusedGateIdx))
    : 0;

  const gateFormation0 =
    formationProgress !== undefined
      ? formationProgress
      : activeFrame.phase === 'opening'
      ? Math.min(1, 0.42 + currentP * 0.58)
      : 1;

  const routeFormation =
    formationProgress !== undefined
      ? formationProgress
      : activeFrame.phase === 'opening'
      ? Math.min(1, 0.55 + currentP * 0.45)
      : 1;

  const varReadout = formatVariableSnapshot(
    liveSnapshot,
    activeFrame.watchedVariables
  );

  const activeExitPos = getActiveExitAnchorPos(layout, activeFrame);

  const continuationActive =
    activeFrame.phase === 'exiting' ||
    activeFrame.phase === 'completed' ||
    activeFrame.phase === 'executing' ||
    activeFrame.phase === 'bypass';
  const continuationColor =
    activeFrame.selectedBranchKind === 'else' || activeFrame.phase === 'bypass'
      ? '#ff4d6d'
      : '#00ff66';

  const isOrbTraveling =
    activeFrame.phase === 'opening' ||
    activeFrame.phase === 'selected' ||
    activeFrame.phase === 'exiting' ||
    activeFrame.phase === 'bypass' ||
    chainOrbStateRef.current.isTraveling;

  const showNeutralBypass =
    !layout.hasElse &&
    (activeFrame.phase === 'bypass' ||
      (activeFrame.phase === 'completed' && !activeFrame.selectedBranchId));

  // Show ELSE destination route in a cascade ONLY once the final test gate has been reached
  // and either failed or selected ELSE (never prematurely on Gate 0 of a multi-elif cascade).
  const isElseRevealed =
    !isCascade ||
    activeFrame.selectedBranchKind === 'else' ||
    (focusedGateIdx === layout.gates.length - 1 &&
      ((activeFrame.phase === 'evaluating' &&
        activeFrame.evalStage === 'verdict' &&
        activeFrame.conditionResult === false) ||
        activeFrame.phase === 'selected' ||
        activeFrame.phase === 'executing' ||
        activeFrame.phase === 'exiting' ||
        activeFrame.phase === 'completed'));

  const visibleRoutes = layout.routes.filter((r) => {
    if (!isCascade) return true;
    if (r.branchKind === 'else') return isElseRevealed;
    return r.originGateIndex <= maxRevealedGateIndex;
  });

  // Render continuation links ONLY for reached transitions (or extending forward during FALSE verdict pulse)
  const isFinalGateFalseForwardPulse =
    isCascade &&
    activeFrame.phase === 'evaluating' &&
    activeFrame.evalStage === 'verdict' &&
    activeFrame.conditionResult === false &&
    focusedGateIdx < layout.gates.length - 1;

  return (
    <group name="decision-universe">
      {/* Subtle Approach Conduit leading the DataOrb to Gate 0 threshold */}
      <BranchPath
        curve={layout.approachCurve}
        tone="bypass"
        visualState={activeFrame.phase === 'opening' ? 'active' : 'pending'}
        formationProgress={routeFormation}
        activationProgress={activeFrame.phase === 'opening' ? 0.72 : 0.2}
        opacityScale={isCascade && focusedGateIdx > 1 ? 0.25 : 1}
        isPaused={isPaused}
      />

      {/* Sequential Cascade Continuation Links (FALSE -> next gate) */}
      {layout.chainLinks.map((link, linkIdx) => {
        const isReachedLink = link.toGateIndex <= maxRevealedGateIndex;
        const isVerdictPulseLink =
          isFinalGateFalseForwardPulse && link.fromGateIndex === focusedGateIdx;
        if (!isReachedLink && !isVerdictPulseLink) return null;

        const distanceBehind = Math.max(0, focusedGateIdx - link.toGateIndex);
        const linkOpacity =
          distanceBehind <= 1 ? 1 : Math.max(0.18, 0.55 - (distanceBehind - 1) * 0.2);

        const isActiveTransition =
          (activeFrame.phase === 'evaluating' && link.toGateIndex === focusedGateIdx) ||
          isVerdictPulseLink;
        const linkState: PathwayVisualState = isActiveTransition ? 'active' : 'dimmed';
        const cb = chainLinkCallbacks[linkIdx];

        return (
          <BranchPath
            key={`link-${link.fromGateIndex}-${link.toGateIndex}`}
            curve={link.curve}
            tone="false"
            visualState={linkState}
            formationProgress={isVerdictPulseLink ? Math.max(0.08, currentP) : 1}
            getFormationProgress={isVerdictPulseLink ? cb?.getPulseFormation : undefined}
            getWaveProgress={cb?.getWave}
            getOrbInteraction={cb?.getOrb}
            opacityScale={linkOpacity}
            isPaused={isPaused}
          />
        );
      })}

      {/* 3-Layer Quantum Decision Core(s) — ONLY gates actually reached by execution */}
      {layout.gates.map((g, gIdx) => {
        if (gIdx > maxRevealedGateIndex) return null;

        const isFocused = gIdx === focusedGateIdx;
        const distanceBehind = focusedGateIdx - gIdx;
        const gateOpacityScale =
          distanceBehind <= 0
            ? 1
            : distanceBehind === 1
            ? 0.56
            : Math.max(0.14, 0.36 - (distanceBehind - 1) * 0.14);

        const status = resolveGateStatus(
          activeFrame,
          g.branchIndex,
          focusedGateIdx,
          currentP
        );

        const isCurrentlyMaterializing =
          isCascade && gIdx > 0 && gIdx === focusedGateIdx && activeFrame.phase === 'evaluating';

        return (
          <DecisionGate
            key={g.branchId}
            position={[g.position.x, g.position.y, g.position.z]}
            branchKind={g.branchKind}
            conditionText={g.conditionText}
            status={status}
            evalStage={isFocused ? activeFrame.evalStage : undefined}
            isFocused={isFocused}
            formationProgress={gIdx === 0 ? gateFormation0 : 1}
            getLiveFormationProgress={
              isCurrentlyMaterializing ? getLiveGateRevealProgress : undefined
            }
            activationProgress={branchActivationProgress ?? (isFocused ? 0.8 : 0.25)}
            opacityScale={gateOpacityScale}
            isPaused={isPaused}
            getLiveProgress={getLiveProgress}
          />
        );
      })}

      {/* Curved 3D TRUE / FALSE / ELSE Branch Conduits (strictly faithful to AST & reached state) */}
      {visibleRoutes.map((route) => {
        const vState = resolveRouteVisualState(
          activeFrame,
          route.branchIndex,
          route.branchId,
          route.originGateIndex,
          focusedGateIdx,
          selectedBranch
        );
        const isSelectedStation =
          vState === 'active' &&
          (activeFrame.phase === 'executing' || activeFrame.phase === 'selected');
        const execSummary =
          isSelectedStation && activeFrame.executionSummary
            ? activeFrame.executionSummary.summaryText
            : null;
        const isOutput =
          isSelectedStation && activeFrame.executionSummary?.type === 'output';

        const distanceBehind = Math.max(0, focusedGateIdx - route.originGateIndex);
        const routeOpacityScale =
          vState === 'active'
            ? 1
            : distanceBehind <= 0
            ? 1
            : distanceBehind === 1
            ? 0.52
            : Math.max(0.14, 0.34 - (distanceBehind - 1) * 0.14);

        return (
          <BranchPath
            key={route.branchId}
            curve={route.curve}
            stationPos={route.stationPos}
            tone={route.semanticTone}
            visualState={vState}
            formationProgress={route.originGateIndex === 0 ? routeFormation : 1}
            activationProgress={
              branchActivationProgress !== undefined && vState === 'active'
                ? branchActivationProgress
                : undefined
            }
            getWaveProgress={vState === 'active' ? getLiveWaveProgress : undefined}
            getOrbInteraction={routeInteractionCallbacks.get(route.branchId)}
            opacityScale={routeOpacityScale}
            isPaused={isPaused}
            executionSummaryText={execSummary}
            isOutputPulse={isOutput}
          />
        );
      })}

      {/* Unlabelled Neutral Continuation Filament (ONLY when all if/elif are False and no `else` exists) */}
      {showNeutralBypass && (
        <BranchPath
          curve={layout.bypassCurve}
          tone="bypass"
          visualState="active"
          formationProgress={1}
          activationProgress={0.55}
          isPaused={isPaused}
        />
      )}

      {/* Downstream Continuation Region Anchor */}
      <group
        position={[
          activeExitPos.x,
          activeExitPos.y - 0.16,
          activeExitPos.z,
        ]}
      >
        <mesh geometry={continuationNodeGeo}>
          <meshStandardMaterial
            color="#07120e"
            emissive={continuationColor}
            emissiveIntensity={continuationActive ? 0.55 : 0.16}
            metalness={0.82}
            roughness={0.28}
            transparent
            opacity={continuationActive ? 0.92 : 0.55}
          />
        </mesh>
        <mesh
          geometry={continuationRingGeo}
          position={[0, 0.03, 0]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <meshBasicMaterial
            color={continuationColor}
            transparent
            opacity={continuationActive ? 0.72 : 0.34}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* Clean Unboxed Floating Typography */}
      <DecisionLabels
        gates={layout.gates}
        routes={visibleRoutes}
        focusedGateIndex={focusedGateIdx}
        maxRevealedGateIndex={maxRevealedGateIndex}
        selectedBranchId={selectedBranch ?? activeFrame.selectedBranchId}
        conditionResult={activeFrame.conditionResult}
        evalStage={activeFrame.evalStage}
        evaluatedText={activeFrame.conditionDetail?.evaluatedText ?? null}
        variableReadout={varReadout}
        phaseLabel={stageHeadline}
        accentColor={accentColor}
      />

      {/* Primary Traveling DataOrb (Existing program variable orb — NEVER duplicated) */}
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
          scaleMultiplier={0.74}
        />
      ) : (
        <DataOrb
          key={`__cond_flow_orb-${activeFrame.conditionId}-${replayKey}`}
          id={`__cond_flow_orb-${activeFrame.conditionId}`}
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
          scaleMultiplier={0.72}
        />
      )}

      {/* Companion Variables cleanly framed without duplicating or obstructing the traveler */}
      {secondaryVariables.length > 0 && (
        <group name="decision-companion-orbs">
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
              scaleMultiplier={0.56}
            />
          ))}
        </group>
      )}
    </group>
  );
};

export { DecisionUniverseStage as DecisionUniverse };
