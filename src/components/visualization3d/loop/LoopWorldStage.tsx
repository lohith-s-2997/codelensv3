import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { BranchContextRef } from '../../../types';
import {
  ActiveBooleanState,
  ActiveComparisonState,
  ActiveLoopState,
  VisualObject,
} from '../../../types/visualization';
import { DataOrb } from '../DataOrb';
import { ComparisonFlow } from '../liquid/ComparisonFlow';
import { BooleanFlow } from '../liquid/BooleanFlow';
import { formatVisualValue } from '../../../utils/formatVisualValue';
import {
  BREAK_EXIT_END_POS,
  BREAK_JUNCTION_POS,
  CHECKPOINT_POS,
  CONTINUE_JUNCTION_POS,
  ENTRY_SPUR_CURVE,
  ENTRY_START_POS,
  EXIT_END_POS,
  EXIT_SPUR_CURVE,
  FOR_CHECKPOINT_REJOIN_POS,
  LOOP_CIRCUIT_CURVE,
  LOOP_GATE_POS,
  START_NODE_POS,
  WORK_STATION_POS,
  getOrbPoseForLoop,
  sampleOrbTrailPoint,
} from './loopTrackMath';
import { InterruptionArc } from './InterruptionArc';
import { SpatialBridgeRibbon } from './SpatialBridgeRibbon';
import { InnerLoopWorld } from './InnerLoopWorld';

import { clampDelta } from '../motion/MotionUtils';

interface LoopWorldStageProps {
  activeLoop: ActiveLoopState;
  visualObjects: VisualObject[];
  activeComparison?: ActiveComparisonState | null;
  activeBoolean?: ActiveBooleanState | null;
  activeBranchStack?: BranchContextRef[];
  activeTargetId?: string | null;
  getPhaseProgress?: () => number;
  isPlaying?: boolean;
  isPaused?: boolean;
  speed?: number;
  replayKey?: number;
}

// Pre-allocated scratch vectors for zero-GC useFrame updates
const _orbPos = new THREE.Vector3();
const _orbTangent = new THREE.Vector3();
const _trailPos = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _lookTarget = new THREE.Vector3();

// Shared static geometries
const chevronGeo = new THREE.ConeGeometry(0.065, 0.16, 12);
const orbOuterGeo = new THREE.SphereGeometry(0.36, 40, 40);
const orbCoreGeo = new THREE.SphereGeometry(0.19, 24, 24);
const orbRingGeo = new THREE.TorusGeometry(0.47, 0.016, 12, 48);
const trailBeadGeo = new THREE.SphereGeometry(0.11, 16, 16);
const gateRingOuterGeo = new THREE.TorusGeometry(0.68, 0.028, 16, 48);
const gateRingInnerGeo = new THREE.TorusGeometry(0.56, 0.014, 12, 48);
const stanchionGeo = new THREE.CylinderGeometry(0.032, 0.048, 0.96, 12);
const gateWingRailGeo = new THREE.BoxGeometry(0.56, 0.045, 0.045);
const gateWingVaneGeo = new THREE.BoxGeometry(0.52, 0.36, 0.016);
const gateLockNodeGeo = new THREE.OctahedronGeometry(0.068, 0);
const stationPadGeo = new THREE.CylinderGeometry(0.58, 0.68, 0.08, 32);
const stationHaloGeo = new THREE.TorusGeometry(0.72, 0.018, 12, 48);
const nodePadGeo = new THREE.CylinderGeometry(0.28, 0.34, 0.05, 24);
const nodeRingGeo = new THREE.TorusGeometry(0.38, 0.015, 10, 36);
const lapPipGeo = new THREE.OctahedronGeometry(0.072, 0);
const updatePulseGeo = new THREE.SphereGeometry(0.075, 16, 16);
const miniCondPrismGeo = new THREE.OctahedronGeometry(0.18, 0);

const TRAIL_OFFSETS = [0.028, 0.056, 0.086, 0.118, 0.152];

export const LoopWorldStage: React.FC<LoopWorldStageProps> = ({
  activeLoop,
  visualObjects,
  activeComparison = null,
  activeBoolean = null,
  activeBranchStack = [],
  activeTargetId = null,
  getPhaseProgress,
  isPlaying = true,
  isPaused = false,
  speed = 1,
  replayKey = 0,
}) => {
  const energyOrbGroupRef = useRef<THREE.Group>(null);
  const orbCoreMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const orbGyroRef = useRef<THREE.Mesh>(null);
  const trailRefs = useRef<Array<THREE.Mesh | null>>([]);
  const stationHaloRef = useRef<THREE.Mesh>(null);
  const gateRingRef = useRef<THREE.Mesh>(null);
  const circuitCoreMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const exitCoreMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const loopWingPivotRef = useRef<THREE.Group>(null);
  const exitWingPivotRef = useRef<THREE.Group>(null);
  const updatePulseRef = useRef<THREE.Mesh>(null);

  const loopFrames = activeLoop.loopFrames ?? [];
  const activeDepth = activeLoop.loopDepth ?? 0;
  const isOuterActive = activeDepth === 0;

  const outerLoop = useMemo<ActiveLoopState>(() => {
    const rootFrame = loopFrames[0];
    if (!rootFrame || isOuterActive) {
      return activeLoop;
    }
    return {
      ...activeLoop,
      ...rootFrame,
      progress: 1,
      isComplete: true,
    };
  }, [activeLoop, loopFrames, isOuterActive]);

  const nestedFrames = useMemo(
    () => loopFrames.filter((f) => f.loopDepth >= 1),
    [loopFrames]
  );

  const isWhileLoop = outerLoop.loopKind === 'while';
  const isBreakActive =
    outerLoop.phase === 'break' ||
    (outerLoop.phase === 'complete' && outerLoop.terminationReason === 'break');
  const isContinueActive =
    outerLoop.phase === 'continue' ||
    (outerLoop.phase === 'iteration_end' && outerLoop.interruptedBy === 'continue');

  // Procedural circuit and entry/exit spur TubeGeometries (explicitly disposed on unmount)
  const trackGeometries = useMemo(() => {
    const circuitCore = new THREE.TubeGeometry(LOOP_CIRCUIT_CURVE, 160, 0.042, 14, true);
    const circuitCasing = new THREE.TubeGeometry(LOOP_CIRCUIT_CURVE, 160, 0.105, 16, true);
    const entryCore = new THREE.TubeGeometry(ENTRY_SPUR_CURVE, 48, 0.036, 12, false);
    const entryCasing = new THREE.TubeGeometry(ENTRY_SPUR_CURVE, 48, 0.088, 14, false);
    const exitCore = new THREE.TubeGeometry(EXIT_SPUR_CURVE, 48, 0.036, 12, false);
    const exitCasing = new THREE.TubeGeometry(EXIT_SPUR_CURVE, 48, 0.088, 14, false);
    return {
      circuitCore,
      circuitCasing,
      entryCore,
      entryCasing,
      exitCore,
      exitCasing,
    };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(trackGeometries).forEach((geo) => geo.dispose());
    };
  }, [trackGeometries]);

  // Directional chevrons placed along the normal closed circuit
  const trackChevrons = useMemo(() => {
    const items: Array<{ position: [number, number, number]; quaternion: [number, number, number, number] }> = [];
    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const count = 12;
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count;
      LOOP_CIRCUIT_CURVE.getPointAt(u, pos);
      LOOP_CIRCUIT_CURVE.getTangentAt(u, tan);
      quat.setFromUnitVectors(_upVec, tan.normalize());
      items.push({
        position: [pos.x, pos.y + 0.01, pos.z],
        quaternion: [quat.x, quat.y, quat.z, quat.w],
      });
    }
    return items;
  }, []);

  // Companion variables shown inside the loop sanctuary:
  // - For `for` loops: exclude loopVariable (carried by Energy Orb)
  // - For `while` loops: show all active variables EXCEPT operands currently shown inside ComparisonFlow/BooleanFlow at the Condition Gate
  const companionObjects = useMemo(() => {
    if (!isOuterActive) return [];
    const excludedIds = new Set<string>();
    if (!isWhileLoop && outerLoop.loopVariable?.id) {
      excludedIds.add(outerLoop.loopVariable.id);
    }
    if (outerLoop.phase === 'condition') {
      if (activeComparison) {
        if (activeComparison.leftOperand.id) excludedIds.add(activeComparison.leftOperand.id);
        if (activeComparison.rightOperand.id) excludedIds.add(activeComparison.rightOperand.id);
      }
      if (activeBoolean) {
        activeBoolean.operands.forEach((op) => {
          if (op.id) excludedIds.add(op.id);
        });
      }
    }
    return visualObjects.filter(
      (obj) => obj.state !== 'consumed' && !excludedIds.has(obj.semanticId)
    );
  }, [
    isOuterActive,
    visualObjects,
    isWhileLoop,
    outerLoop.loopVariable?.id,
    outerLoop.phase,
    activeComparison,
    activeBoolean,
  ]);

  // Segmented lap progress markers displayed in an arc in front of the Gate
  const lapMarkers = useMemo(() => {
    const count =
      outerLoop.totalIterations !== null
        ? Math.min(Math.max(outerLoop.totalIterations, 0), 12)
        : Math.min(
            12,
            outerLoop.completedIterations +
              (outerLoop.phase !== 'establish' && outerLoop.phase !== 'complete' ? 1 : 0)
          );
    const markers: Array<{ index: number; pos: [number, number, number] }> = [];
    if (count <= 0) return markers;
    const span = Math.min(1.65, count * 0.24);
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const x = (t - 0.5) * span;
      const z = 2.48 - Math.cos((t - 0.5) * Math.PI) * 0.08;
      markers.push({ index: i, pos: [x, 0.02, z] });
    }
    return markers;
  }, [
    outerLoop.totalIterations,
    outerLoop.completedIterations,
    outerLoop.phase,
  ]);

  // Semantic accent colors per phase
  const phaseAccentColor = useMemo(() => {
    switch (outerLoop.phase) {
      case 'establish':
        return '#38bdf8';
      case 'condition':
        return '#38bdf8';
      case 'condition_verdict':
        return outerLoop.conditionResult ? '#00ff66' : '#ff4d6d';
      case 'iteration_start':
        return '#00ff66';
      case 'body':
        return '#facc15';
      case 'variable_update':
        return '#38bdf8';
      case 'break':
        return '#ff4d6d';
      case 'continue':
        return '#22d3ee';
      case 'iteration_end':
        if (outerLoop.interruptedBy === 'continue') return '#22d3ee';
        if (isWhileLoop) return '#38bdf8';
        return outerLoop.willContinue ? '#00ff66' : '#38bdf8';
      case 'complete':
        return outerLoop.terminationReason === 'break' ? '#ff4d6d' : '#22d3ee';
    }
  }, [
    outerLoop.phase,
    outerLoop.conditionResult,
    outerLoop.willContinue,
    outerLoop.interruptedBy,
    outerLoop.terminationReason,
    isWhileLoop,
  ]);

  const journeyText = useMemo(() => {
    if (outerLoop.phase === 'break') {
      return `BREAK · STOPPED AT JOURNEY ${Math.max(1, outerLoop.iterationNumber)}`;
    }
    if (outerLoop.phase === 'continue') {
      return `CONTINUE · EXPRESS BYPASS (JOURNEY ${Math.max(1, outerLoop.iterationNumber)})`;
    }
    if (outerLoop.phase === 'iteration_end' && outerLoop.interruptedBy === 'continue') {
      return isWhileLoop
        ? 'BYPASS → RECHECKING CONDITION'
        : 'BYPASS → NEXT ITERATION';
    }
    if (outerLoop.phase === 'complete') {
      const count = outerLoop.completedIterations;
      if (outerLoop.terminationReason === 'break') {
        return `EXITED VIA BREAK · ${count} ${count === 1 ? 'JOURNEY' : 'JOURNEYS'} COMPLETED`;
      }
      if (isWhileLoop) {
        return `CONDITION FALSE · EXITED AFTER ${count} ${count === 1 ? 'JOURNEY' : 'JOURNEYS'}`;
      }
      return `LOOP COMPLETE · ${count} ${count === 1 ? 'JOURNEY' : 'JOURNEYS'}`;
    }
    if (outerLoop.phase === 'establish') {
      if (isWhileLoop) {
        return outerLoop.conditionText
          ? `WHILE CONDITION · ${outerLoop.conditionText}`
          : 'WHILE LOOP READY';
      }
      const total = outerLoop.totalIterations;
      return total !== null
        ? `LOOP READY · ${total} ${total === 1 ? 'JOURNEY' : 'JOURNEYS'} PLANNED`
        : 'LOOP READY';
    }
    if (outerLoop.phase === 'condition' || outerLoop.phase === 'condition_verdict') {
      const checkNum =
        (outerLoop.conditionEvaluationCount || outerLoop.completedIterations) +
        (outerLoop.phase === 'condition' ? 1 : 0);
      return `GATE CHECK #${Math.max(1, checkNum)} · SHOULD IT REPEAT?`;
    }
    if (outerLoop.totalIterations !== null) {
      return `JOURNEY ${outerLoop.iterationNumber} OF ${outerLoop.totalIterations}`;
    }
    return `JOURNEY ${Math.max(1, outerLoop.iterationNumber)} · WHILE TRUE`;
  }, [
    outerLoop.phase,
    outerLoop.completedIterations,
    outerLoop.totalIterations,
    outerLoop.iterationNumber,
    outerLoop.conditionText,
    outerLoop.conditionEvaluationCount,
    outerLoop.interruptedBy,
    outerLoop.terminationReason,
    isWhileLoop,
  ]);

  const interruptionCaption = useMemo(() => {
    if (outerLoop.phase === 'break') {
      return 'Loop stopped. No more iterations.';
    }
    if (outerLoop.phase === 'continue') {
      return 'Skipping the rest of this iteration.';
    }
    if (outerLoop.phase === 'iteration_end' && outerLoop.interruptedBy === 'continue') {
      return isWhileLoop
        ? 'Returning to check condition again.'
        : 'Moving to the next iteration.';
    }
    if (outerLoop.phase === 'complete' && outerLoop.terminationReason === 'break') {
      return 'Emergency exit taken. Post-loop code resumes.';
    }
    return null;
  }, [
    outerLoop.phase,
    outerLoop.interruptedBy,
    outerLoop.terminationReason,
    isWhileLoop,
  ]);

  const gateStatusText = useMemo(() => {
    if (outerLoop.phase === 'break') return 'BREAK · HALTED';
    if (outerLoop.phase === 'continue') return 'BYPASS ACTIVE';
    if (outerLoop.phase === 'complete' && outerLoop.terminationReason === 'break') {
      return 'STOPPED BY BREAK';
    }
    if (outerLoop.phase === 'iteration_end' && outerLoop.interruptedBy === 'continue') {
      return isWhileLoop ? 'BYPASS → RECHECK' : 'BYPASS → NEXT LAP';
    }

    if (isWhileLoop) {
      switch (outerLoop.phase) {
        case 'establish':
          return 'AWAITING CHECK';
        case 'condition':
          return 'EVALUATING';
        case 'condition_verdict':
          return outerLoop.conditionResult ? 'TRUE · RETURN OPEN' : 'FALSE · EXIT OPEN';
        case 'iteration_start':
        case 'body':
        case 'variable_update':
          return 'RETURN OPEN';
        case 'iteration_end':
          return 'RETURNING TO GATE';
        case 'complete':
          return 'RETURN LOCKED · EXITED';
      }
    }
    switch (outerLoop.phase) {
      case 'establish':
        return 'ENTER GATE';
      case 'condition':
        return 'CHECKING';
      case 'condition_verdict':
        return outerLoop.conditionResult ? 'TRUE' : 'FALSE';
      case 'iteration_start':
        return 'LOOPING';
      case 'body':
      case 'variable_update':
        return 'IN BODY';
      case 'iteration_end':
        return outerLoop.willContinue ? 'NEXT LAP' : 'EXIT READY';
      case 'complete':
        return 'EXITED';
    }
  }, [
    outerLoop.phase,
    outerLoop.conditionResult,
    outerLoop.willContinue,
    outerLoop.interruptedBy,
    outerLoop.terminationReason,
    isWhileLoop,
  ]);

  const orbBadgeText = useMemo(() => {
    if (outerLoop.phase === 'break') {
      return outerLoop.loopVariable?.value !== undefined
        ? `BREAK · ${outerLoop.loopVariable.name}=${formatVisualValue(outerLoop.loopVariable.value)}`
        : 'BREAK';
    }
    if (outerLoop.phase === 'continue') {
      return outerLoop.loopVariable?.value !== undefined
        ? `SKIP · ${outerLoop.loopVariable.name}=${formatVisualValue(outerLoop.loopVariable.value)}`
        : 'SKIP';
    }
    if (outerLoop.phase === 'iteration_end' && outerLoop.interruptedBy === 'continue') {
      return isWhileLoop ? 'RECHECK' : 'NEXT LAP';
    }
    if (outerLoop.phase === 'complete' && outerLoop.terminationReason === 'break') {
      return 'EXITED';
    }

    if (isWhileLoop) {
      switch (outerLoop.phase) {
        case 'establish':
          return 'ENTER';
        case 'condition':
          return 'CHECK';
        case 'condition_verdict':
          return outerLoop.conditionResult ? 'TRUE' : 'FALSE';
        case 'iteration_start':
          return `PASS ${Math.max(1, outerLoop.iterationNumber)}`;
        case 'body':
          return 'WORK';
        case 'variable_update':
          return outerLoop.updatedVariable
            ? `${outerLoop.updatedVariable.name} → ${formatVisualValue(outerLoop.updatedVariable.newValue)}`
            : 'UPDATE';
        case 'iteration_end':
          return 'RETURN';
        case 'complete':
          return 'EXIT';
      }
    }

    if (!outerLoop.loopVariable) {
      return outerLoop.phase === 'complete' ? 'DONE' : 'LOOP';
    }
    if (outerLoop.phase === 'establish') {
      return outerLoop.loopVariable.name;
    }
    if (outerLoop.phase === 'complete') {
      return outerLoop.loopVariable.value !== undefined && outerLoop.loopVariable.value !== null
        ? `${outerLoop.loopVariable.name} = ${formatVisualValue(outerLoop.loopVariable.value)}`
        : 'DONE';
    }
    return `${outerLoop.loopVariable.name} = ${formatVisualValue(outerLoop.loopVariable.value)}`;
  }, [
    isWhileLoop,
    outerLoop.phase,
    outerLoop.conditionResult,
    outerLoop.iterationNumber,
    outerLoop.updatedVariable,
    outerLoop.loopVariable,
    outerLoop.interruptedBy,
    outerLoop.terminationReason,
  ]);

  // Wing colors derived from outerLoop.gateState
  const loopWingColor =
    outerLoop.gateState === 'open_loop'
      ? '#00ff66'
      : outerLoop.gateState === 'bypass_active'
      ? '#22d3ee'
      : outerLoop.gateState === 'open_exit' || outerLoop.gateState === 'emergency_exit'
      ? '#ff4d6d'
      : '#38bdf8';

  const exitWingColor =
    outerLoop.gateState === 'open_exit'
      ? '#22d3ee'
      : outerLoop.gateState === 'emergency_exit'
      ? '#ff4d6d'
      : outerLoop.gateState === 'open_loop' || outerLoop.gateState === 'bypass_active'
      ? '#475569'
      : '#38bdf8';

  // Synchronized per-frame kinematics driven purely from VisualizationController progress
  useFrame((_, delta) => {
    const progress = isOuterActive
      ? getPhaseProgress
        ? getPhaseProgress()
        : outerLoop.progress
      : 1.0;
    const dt = clampDelta(delta, 0.05);
    const activeDt = isPaused ? 0 : dt;
    const dimScale = isOuterActive ? 1.0 : 0.25;

    // 1. Update Energy Orb position & heading along track/spur
    getOrbPoseForLoop(outerLoop, progress, _orbPos, _orbTangent);
    if (energyOrbGroupRef.current) {
      energyOrbGroupRef.current.position.copy(_orbPos);
    }

    if (orbGyroRef.current) {
      _lookTarget.copy(_orbPos).add(_orbTangent);
      orbGyroRef.current.lookAt(_lookTarget);
      if (activeDt > 0) {
        orbGyroRef.current.rotation.z +=
          activeDt *
          (outerLoop.phase === 'break'
            ? 0.4
            : outerLoop.phase === 'body' ||
              outerLoop.phase === 'variable_update' ||
              outerLoop.phase === 'continue'
            ? 3.0
            : 1.5);
      }
    }

    if (orbCoreMatRef.current) {
      const targetEmissive =
        outerLoop.phase === 'break' || outerLoop.phase === 'continue'
          ? 2.2
          : outerLoop.phase === 'body' || outerLoop.phase === 'variable_update'
          ? 2.1
          : outerLoop.phase === 'complete'
          ? 1.25
          : 1.65;
      orbCoreMatRef.current.emissiveIntensity = THREE.MathUtils.damp(
        orbCoreMatRef.current.emissiveIntensity,
        targetEmissive * dimScale,
        8.0,
        dt
      );
    }

    // 2. Update 5 fading trail beads behind the Energy Orb
    for (let i = 0; i < TRAIL_OFFSETS.length; i++) {
      const bead = trailRefs.current[i];
      if (!bead) continue;
      if (!isOuterActive) {
        bead.visible = false;
        continue;
      }
      const visible = sampleOrbTrailPoint(outerLoop, progress, TRAIL_OFFSETS[i], _trailPos);
      bead.visible = visible;
      if (visible) {
        bead.position.copy(_trailPos);
      }
    }

    // 3. Condition Gate Wings physical actuation
    if (loopWingPivotRef.current && exitWingPivotRef.current) {
      let targetLoopWingRot = Math.PI * 0.16; // neutral poised
      let targetExitWingRot = Math.PI * 0.14;
      if (outerLoop.gateState === 'open_loop' || outerLoop.gateState === 'bypass_active') {
        targetLoopWingRot = Math.PI * 0.44; // swings inward/open
        targetExitWingRot = 0; // locks exit path
      } else if (outerLoop.gateState === 'open_exit') {
        targetLoopWingRot = 0; // locks return/loop path
        targetExitWingRot = Math.PI * 0.44; // swings outward/open toward normal exit spur
      } else if (outerLoop.gateState === 'emergency_exit') {
        targetLoopWingRot = 0; // closed — loop halted via emergency exit
        targetExitWingRot = 0;
      }
      loopWingPivotRef.current.rotation.y = THREE.MathUtils.damp(
        loopWingPivotRef.current.rotation.y,
        targetLoopWingRot,
        7.5,
        dt
      );
      exitWingPivotRef.current.rotation.y = THREE.MathUtils.damp(
        exitWingPivotRef.current.rotation.y,
        targetExitWingRot,
        7.5,
        dt
      );
    }

    // 4. Subtle landmark illumination synced to current loop phase
    if (stationHaloRef.current && activeDt > 0) {
      const targetRotSpeed =
        isBreakActive || isContinueActive
          ? 0.08
          : outerLoop.phase === 'body' || outerLoop.phase === 'variable_update'
          ? 1.7
          : 0.35;
      stationHaloRef.current.rotation.z += activeDt * targetRotSpeed;
    }

    if (gateRingRef.current) {
      const targetScale =
        outerLoop.phase === 'condition' ||
        outerLoop.phase === 'condition_verdict' ||
        outerLoop.phase === 'iteration_end' ||
        outerLoop.phase === 'establish'
          ? 1.0 + Math.sin(progress * Math.PI) * 0.08
          : 1.0;
      gateRingRef.current.scale.setScalar(
        THREE.MathUtils.damp(gateRingRef.current.scale.x, targetScale, 8.0, dt)
      );
    }

    if (circuitCoreMatRef.current) {
      const targetCircuitIntensity = isBreakActive
        ? 0.16
        : isContinueActive
        ? 0.34
        : outerLoop.phase === 'complete' || outerLoop.gateState === 'open_exit'
        ? 0.28
        : outerLoop.phase === 'body' || outerLoop.phase === 'variable_update'
        ? 1.15
        : 0.92;
      circuitCoreMatRef.current.emissiveIntensity = THREE.MathUtils.damp(
        circuitCoreMatRef.current.emissiveIntensity,
        targetCircuitIntensity * dimScale,
        6.0,
        dt
      );
    }

    if (exitCoreMatRef.current) {
      const targetExitIntensity =
        outerLoop.phase === 'complete' && outerLoop.terminationReason !== 'break'
          ? 1.55
          : outerLoop.gateState === 'open_exit'
          ? 1.15
          : outerLoop.phase === 'iteration_end' && outerLoop.willContinue === false
          ? 0.95
          : 0.18;
      exitCoreMatRef.current.emissiveIntensity = THREE.MathUtils.damp(
        exitCoreMatRef.current.emissiveIntensity,
        targetExitIntensity * dimScale,
        6.0,
        dt
      );
    }

    // 5. Shot D variable_update energy pulse traveling from track orb into center variable orb
    if (updatePulseRef.current) {
      const showUpdatePulse = isOuterActive && outerLoop.phase === 'variable_update';
      updatePulseRef.current.visible = showUpdatePulse;
      if (showUpdatePulse) {
        updatePulseRef.current.position.set(
          THREE.MathUtils.lerp(_orbPos.x, 0, progress),
          THREE.MathUtils.lerp(_orbPos.y, 0.22, progress) + Math.sin(progress * Math.PI) * 0.32,
          THREE.MathUtils.lerp(_orbPos.z, 0.12, progress)
        );
      }
    }
  });

  const showConditionStage =
    isOuterActive &&
    isWhileLoop &&
    outerLoop.phase === 'condition' &&
    Boolean(activeComparison || activeBoolean);

  return (
    <group name="loop-world-stage">
      {/* 1. Closed Circuit Loop Track (Core Rail + Smoked Glass Conduit) */}
      <mesh geometry={trackGeometries.circuitCore}>
        <meshStandardMaterial
          ref={circuitCoreMatRef}
          color={
            isBreakActive || outerLoop.gateState === 'open_exit' ? '#ff4d6d' : '#00ff66'
          }
          emissive={
            isBreakActive || outerLoop.gateState === 'open_exit' ? '#ff4d6d' : '#00ff66'
          }
          emissiveIntensity={0.9}
          roughness={0.25}
          metalness={0.2}
        />
      </mesh>
      <mesh geometry={trackGeometries.circuitCasing}>
        <meshPhysicalMaterial
          color="#051c0e"
          roughness={0.14}
          metalness={0.1}
          transmission={0.65}
          ior={1.45}
          thickness={0.4}
          transparent
          opacity={isBreakActive ? 0.22 : isOuterActive ? 0.42 : 0.18}
          depthWrite={false}
        />
      </mesh>

      {/* Directional Flow Chevrons along the Circuit */}
      {trackChevrons.map((chev, idx) => (
        <mesh
          key={`chev-${idx}`}
          geometry={chevronGeo}
          position={chev.position}
          quaternion={chev.quaternion}
        >
          <meshStandardMaterial
            color={
              isBreakActive || outerLoop.gateState === 'open_exit' ? '#fda4af' : '#86efac'
            }
            emissive={
              isBreakActive || outerLoop.gateState === 'open_exit' ? '#ff4d6d' : '#00ff66'
            }
            emissiveIntensity={
              (isBreakActive ? 0.12 : outerLoop.gateState === 'open_exit' ? 0.25 : 0.65) *
              (isOuterActive ? 1 : 0.25)
            }
            transparent
            opacity={
              (isBreakActive ? 0.14 : outerLoop.gateState === 'open_exit' ? 0.3 : 0.55) *
              (isOuterActive ? 1 : 0.3)
            }
            roughness={0.3}
          />
        </mesh>
      ))}

      {/* 2. Dedicated Entry Spur */}
      <mesh geometry={trackGeometries.entryCore}>
        <meshStandardMaterial
          color="#38bdf8"
          emissive="#38bdf8"
          emissiveIntensity={(outerLoop.phase === 'establish' ? 1.35 : 0.4) * (isOuterActive ? 1 : 0.25)}
          roughness={0.28}
        />
      </mesh>
      <mesh geometry={trackGeometries.entryCasing}>
        <meshPhysicalMaterial
          color="#071926"
          roughness={0.18}
          transmission={0.6}
          transparent
          opacity={isOuterActive ? 0.38 : 0.15}
          depthWrite={false}
        />
      </mesh>
      <group position={[ENTRY_START_POS.x, ENTRY_START_POS.y - 0.14, ENTRY_START_POS.z]}>
        <mesh geometry={nodePadGeo}>
          <meshStandardMaterial color="#0b1822" metalness={0.6} roughness={0.3} />
        </mesh>
        <Text
          position={[0, 0.36, 0]}
          fontSize={0.14}
          color="#7dd3fc"
          anchorX="center"
          anchorY="middle"
          letterSpacing={0.08}
          outlineWidth={0.015}
          outlineColor="#020604"
        >
          ENTRY
        </Text>
      </group>

      {/* 3. Dedicated Normal Exit Spur */}
      <mesh geometry={trackGeometries.exitCore}>
        <meshStandardMaterial
          ref={exitCoreMatRef}
          color="#22d3ee"
          emissive="#22d3ee"
          emissiveIntensity={0.25}
          roughness={0.28}
        />
      </mesh>
      <mesh geometry={trackGeometries.exitCasing}>
        <meshPhysicalMaterial
          color="#061b24"
          roughness={0.18}
          transmission={0.6}
          transparent
          opacity={isOuterActive ? 0.38 : 0.15}
          depthWrite={false}
        />
      </mesh>
      <group position={[EXIT_END_POS.x, EXIT_END_POS.y - 0.14, EXIT_END_POS.z]}>
        <mesh geometry={nodePadGeo}>
          <meshStandardMaterial color="#0b1a20" metalness={0.6} roughness={0.3} />
        </mesh>
        <Text
          position={[0, 0.36, 0]}
          fontSize={0.14}
          color={
            (outerLoop.phase === 'complete' && outerLoop.terminationReason !== 'break') ||
            outerLoop.gateState === 'open_exit'
              ? '#67e8f9'
              : '#64748b'
          }
          anchorX="center"
          anchorY="middle"
          letterSpacing={0.08}
          outlineWidth={0.015}
          outlineColor="#020604"
        >
          EXIT PATH
        </Text>
      </group>

      {/* 3B. Conditional BREAK Arc & Landmarks (mounted strictly when BREAK executes) */}
      {isOuterActive && isBreakActive && (
        <>
          <InterruptionArc
            kind="break"
            isWhileLoop={isWhileLoop}
            activeLoop={outerLoop}
            getPhaseProgress={getPhaseProgress}
            isPaused={isPaused}
          />
          {outerLoop.phase === 'break' && (
            <group position={[BREAK_JUNCTION_POS.x, BREAK_JUNCTION_POS.y, BREAK_JUNCTION_POS.z]}>
              <mesh rotation={[Math.PI / 2, 0, 0]} geometry={nodeRingGeo}>
                <meshStandardMaterial
                  color="#ff4d6d"
                  emissive="#ff4d6d"
                  emissiveIntensity={1.6}
                />
              </mesh>
              <Text
                position={[0, 0.56, 0]}
                fontSize={0.15}
                color="#fda4af"
                anchorX="center"
                anchorY="middle"
                fontWeight="bold"
                letterSpacing={0.08}
                outlineWidth={0.018}
                outlineColor="#020604"
              >
                BREAK POINT
              </Text>
            </group>
          )}
          <group position={[BREAK_EXIT_END_POS.x, BREAK_EXIT_END_POS.y - 0.14, BREAK_EXIT_END_POS.z]}>
            <mesh geometry={nodePadGeo}>
              <meshStandardMaterial color="#240b12" metalness={0.65} roughness={0.28} />
            </mesh>
            <mesh position={[0, 0.04, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={nodeRingGeo}>
              <meshStandardMaterial color="#ff4d6d" emissive="#ff4d6d" emissiveIntensity={1.5} />
            </mesh>
            <Text
              position={[0, 0.42, 0]}
              fontSize={0.14}
              color="#fda4af"
              anchorX="center"
              anchorY="middle"
              fontWeight="bold"
              letterSpacing={0.08}
              outlineWidth={0.016}
              outlineColor="#020604"
            >
              EMERGENCY EXIT
            </Text>
          </group>
        </>
      )}

      {/* 3C. Conditional CONTINUE Bypass Arc (mounted strictly when CONTINUE executes) */}
      {isOuterActive && isContinueActive && (
        <>
          <InterruptionArc
            kind="continue"
            isWhileLoop={isWhileLoop}
            activeLoop={outerLoop}
            getPhaseProgress={getPhaseProgress}
            isPaused={isPaused}
          />
          {outerLoop.phase === 'continue' && (
            <group position={[CONTINUE_JUNCTION_POS.x, CONTINUE_JUNCTION_POS.y, CONTINUE_JUNCTION_POS.z]}>
              <mesh rotation={[Math.PI / 2, 0, 0]} geometry={nodeRingGeo}>
                <meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={1.55} />
              </mesh>
              <Text
                position={[-0.25, 0.52, 0]}
                fontSize={0.14}
                color="#67e8f9"
                anchorX="center"
                anchorY="middle"
                fontWeight="bold"
                letterSpacing={0.08}
                outlineWidth={0.016}
                outlineColor="#020604"
              >
                CONTINUE BYPASS
              </Text>
            </group>
          )}
          {!isWhileLoop && (
            <group
              position={[
                FOR_CHECKPOINT_REJOIN_POS.x,
                FOR_CHECKPOINT_REJOIN_POS.y - 0.04,
                FOR_CHECKPOINT_REJOIN_POS.z,
              ]}
            >
              <mesh rotation={[Math.PI / 2, 0, 0]} geometry={nodeRingGeo}>
                <meshStandardMaterial
                  color="#22d3ee"
                  emissive="#22d3ee"
                  emissiveIntensity={1.2}
                />
              </mesh>
            </group>
          )}
        </>
      )}

      {/* 4. Loop / Condition Gate Portal (Decision Landmark with Articulated Loop & Exit Wings) */}
      <group position={[LOOP_GATE_POS.x, LOOP_GATE_POS.y, LOOP_GATE_POS.z]}>
        <mesh position={[-0.64, 0.24, 0]} geometry={stanchionGeo}>
          <meshStandardMaterial color="#0c1b13" metalness={0.75} roughness={0.25} />
        </mesh>
        <mesh position={[0.64, 0.24, 0]} geometry={stanchionGeo}>
          <meshStandardMaterial color="#0c1b13" metalness={0.75} roughness={0.25} />
        </mesh>

        {/* Left Wing: Controls Return / Loop Path (opens inward on TRUE, locks coral-red on FALSE) */}
        <group ref={loopWingPivotRef} position={[-0.64, 0.28, -0.05]}>
          <mesh position={[0.28, 0.16, 0]} geometry={gateWingRailGeo}>
            <meshStandardMaterial
              color={loopWingColor}
              emissive={loopWingColor}
              emissiveIntensity={(outerLoop.gateState === 'open_loop' ? 1.1 : 0.75) * (isOuterActive ? 1 : 0.25)}
              metalness={0.5}
              roughness={0.25}
            />
          </mesh>
          <mesh position={[0.28, -0.02, 0]} geometry={gateWingVaneGeo}>
            <meshPhysicalMaterial
              color={loopWingColor}
              emissive={loopWingColor}
              emissiveIntensity={(outerLoop.gateState === 'open_exit' ? 0.55 : 0.35) * (isOuterActive ? 1 : 0.25)}
              transparent
              opacity={(outerLoop.gateState === 'open_loop' ? 0.28 : 0.52) * (isOuterActive ? 1 : 0.35)}
              roughness={0.15}
            />
          </mesh>
          <mesh position={[0.56, 0.16, 0]} geometry={gateLockNodeGeo}>
            <meshStandardMaterial
              color={loopWingColor}
              emissive={loopWingColor}
              emissiveIntensity={isOuterActive ? 1.2 : 0.25}
            />
          </mesh>
        </group>

        {/* Right Wing: Controls Exit Path (locks on TRUE, swings outward/open on FALSE) */}
        <group ref={exitWingPivotRef} position={[0.64, 0.28, 0.05]}>
          <mesh position={[-0.28, 0.16, 0]} geometry={gateWingRailGeo}>
            <meshStandardMaterial
              color={exitWingColor}
              emissive={exitWingColor}
              emissiveIntensity={(outerLoop.gateState === 'open_exit' ? 1.2 : 0.45) * (isOuterActive ? 1 : 0.25)}
              metalness={0.5}
              roughness={0.25}
            />
          </mesh>
          <mesh position={[-0.28, -0.02, 0]} geometry={gateWingVaneGeo}>
            <meshPhysicalMaterial
              color={exitWingColor}
              emissive={exitWingColor}
              emissiveIntensity={(outerLoop.gateState === 'open_exit' ? 0.55 : 0.2) * (isOuterActive ? 1 : 0.25)}
              transparent
              opacity={(outerLoop.gateState === 'open_exit' ? 0.32 : 0.44) * (isOuterActive ? 1 : 0.35)}
              roughness={0.15}
            />
          </mesh>
          <mesh position={[-0.56, 0.16, 0]} geometry={gateLockNodeGeo}>
            <meshStandardMaterial
              color={exitWingColor}
              emissive={exitWingColor}
              emissiveIntensity={isOuterActive ? 1.0 : 0.25}
            />
          </mesh>
        </group>

        <mesh
          ref={gateRingRef}
          position={[0, 0.28, 0]}
          rotation={[0, Math.PI / 2, 0]}
          geometry={gateRingOuterGeo}
        >
          <meshStandardMaterial
            color={phaseAccentColor}
            emissive={phaseAccentColor}
            emissiveIntensity={isOuterActive ? 1.1 : 0.25}
            roughness={0.25}
            metalness={0.4}
          />
        </mesh>
        <mesh position={[0, 0.28, 0]} rotation={[0, Math.PI / 2, 0]} geometry={gateRingInnerGeo}>
          <meshBasicMaterial color={phaseAccentColor} transparent opacity={isOuterActive ? 0.4 : 0.12} />
        </mesh>

        {/* Gate label placed cleanly below portal when Comparison/BooleanFlow is expanded above */}
        {isOuterActive && (
          <Text
            position={showConditionStage ? [0, -0.34, 0.24] : [0, 1.08, 0]}
            fontSize={0.14}
            color={phaseAccentColor}
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.09}
            outlineWidth={0.016}
            outlineColor="#020604"
            renderOrder={110}
            material-depthTest={false}
          >
            {`${isWhileLoop ? 'CONDITION GATE' : 'LOOP GATE'} · ${gateStatusText}`}
          </Text>
        )}

        {/* Unboxed condition expression + verdict banner on condition_verdict (or establish) */}
        {isOuterActive &&
          isWhileLoop &&
          outerLoop.conditionText &&
          (outerLoop.phase === 'condition_verdict' || outerLoop.phase === 'establish') && (
            <Text
              position={[0, 1.36, 0.08]}
              fontSize={0.21}
              color={
                outerLoop.phase === 'condition_verdict'
                  ? outerLoop.conditionResult
                    ? '#00ff66'
                    : '#ff4d6d'
                  : '#7dd3fc'
              }
              anchorX="center"
              anchorY="middle"
              fontWeight="bold"
              letterSpacing={0.05}
              outlineWidth={0.02}
              outlineColor="#020604"
              renderOrder={120}
              material-depthTest={false}
            >
              {outerLoop.phase === 'condition_verdict'
                ? `${outerLoop.conditionText}  →  ${outerLoop.conditionResult ? 'TRUE' : 'FALSE'}`
                : outerLoop.conditionText}
            </Text>
          )}
      </group>

      {/* Real C1/C2 Condition Visualization mounted directly at the Condition Gate */}
      {showConditionStage && activeComparison && (
        <group position={[0, 1.48, 2.05]} scale={0.52}>
          <ComparisonFlow
            key={`loop-cmp-${activeComparison.eventId}-${replayKey}`}
            operator={activeComparison.operator}
            leftOperand={activeComparison.leftOperand}
            rightOperand={activeComparison.rightOperand}
            resultValue={activeComparison.resultValue}
            targetVariable={null}
            isPlaying={isPlaying}
            isPaused={isPaused}
            speed={speed}
            replayKey={replayKey}
            getProgress={getPhaseProgress}
          />
        </group>
      )}
      {showConditionStage && !activeComparison && activeBoolean && (
        <group position={[0, 1.48, 2.05]} scale={0.5}>
          <BooleanFlow
            key={`loop-bool-${activeBoolean.eventId}-${replayKey}`}
            operator={activeBoolean.operator}
            operands={activeBoolean.operands}
            resultValue={activeBoolean.resultValue}
            resultTruthiness={activeBoolean.resultTruthiness}
            shortCircuited={activeBoolean.shortCircuited}
            decidingOperandIndex={activeBoolean.decidingOperandIndex}
            targetVariable={null}
            isPlaying={isPlaying}
            isPaused={isPaused}
            speed={speed}
            replayKey={replayKey}
            getProgress={getPhaseProgress}
          />
        </group>
      )}

      {/* Segmented Completed-Lap Pips along front gate bezel (unreached pips fade when stopped via BREAK) */}
      {lapMarkers.map(({ index, pos }) => {
        const isCompleted = index < outerLoop.completedIterations;
        const isCurrent =
          outerLoop.phase !== 'establish' &&
          outerLoop.phase !== 'complete' &&
          index === outerLoop.iterationIndex;
        const pipFadedByBreak = isBreakActive && !isCompleted && !isCurrent;
        const pipColor = isCompleted
          ? '#00ff66'
          : isCurrent
          ? isBreakActive
            ? '#ff4d6d'
            : '#facc15'
          : '#1e3326';
        return (
          <mesh key={`lap-pip-${index}`} geometry={lapPipGeo} position={pos}>
            <meshStandardMaterial
              color={pipColor}
              emissive={pipColor}
              emissiveIntensity={
                (pipFadedByBreak ? 0.03 : isCompleted ? 1.3 : isCurrent ? 1.4 : 0.15) *
                (isOuterActive ? 1 : 0.25)
              }
              transparent={pipFadedByBreak}
              opacity={pipFadedByBreak ? 0.15 : 1}
              roughness={0.22}
              metalness={0.35}
            />
          </mesh>
        );
      })}

      {/* 5. Start / Departure Beacon */}
      <group position={[START_NODE_POS.x, START_NODE_POS.y - 0.12, START_NODE_POS.z]}>
        <mesh geometry={nodePadGeo}>
          <meshStandardMaterial color="#0c1d13" metalness={0.7} roughness={0.28} />
        </mesh>
        <mesh position={[0, 0.04, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={nodeRingGeo}>
          <meshStandardMaterial
            color="#00ff66"
            emissive="#00ff66"
            emissiveIntensity={
              (isBreakActive ? 0.12 : outerLoop.phase === 'iteration_start' ? 1.5 : 0.45) *
              (isOuterActive ? 1 : 0.25)
            }
            roughness={0.3}
          />
        </mesh>
        <Text
          position={[0, 0.42, 0]}
          fontSize={0.13}
          color={outerLoop.phase === 'iteration_start' ? '#86efac' : '#4b6b57'}
          anchorX="center"
          anchorY="middle"
          letterSpacing={0.08}
          outlineWidth={0.015}
          outlineColor="#020604"
        >
          {isWhileLoop ? 'TRUE PATH' : 'START'}
        </Text>
      </group>

      {/* 6. Back Work / Body Station (dims cleanly when bypassed via CONTINUE or halted via BREAK) */}
      <group position={[WORK_STATION_POS.x, WORK_STATION_POS.y - 0.16, WORK_STATION_POS.z]}>
        <mesh geometry={stationPadGeo}>
          <meshStandardMaterial color="#0b1a12" metalness={0.75} roughness={0.25} />
        </mesh>
        <mesh
          ref={stationHaloRef}
          position={[0, 0.06, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          geometry={stationHaloGeo}
        >
          <meshStandardMaterial
            color={
              isBreakActive
                ? '#47222b'
                : isContinueActive
                ? '#1e3a44'
                : outerLoop.phase === 'body'
                ? '#facc15'
                : '#00ff66'
            }
            emissive={
              isBreakActive
                ? '#ff4d6d'
                : isContinueActive
                ? '#22d3ee'
                : outerLoop.phase === 'body'
                ? '#facc15'
                : '#00ff66'
            }
            emissiveIntensity={
              (isBreakActive || isContinueActive ? 0.14 : outerLoop.phase === 'body' ? 1.5 : 0.4) *
              (isOuterActive ? 1 : 0.35)
            }
            roughness={0.25}
          />
        </mesh>
        <Text
          position={[0, 0.62, 0]}
          fontSize={0.14}
          color={
            isBreakActive
              ? '#fda4af'
              : isContinueActive
              ? '#38bdf8'
              : outerLoop.phase === 'body'
              ? '#fde047'
              : '#5f806b'
          }
          anchorX="center"
          anchorY="middle"
          fontWeight="bold"
          letterSpacing={0.08}
          outlineWidth={0.016}
          outlineColor="#020604"
        >
          {isContinueActive
            ? 'BODY SKIPPED'
            : isBreakActive
            ? 'BODY HALTED'
            : 'WORK STATION'}
        </Text>
        {isOuterActive && outerLoop.phase === 'body' && outerLoop.bodySummary && (
          <Text
            position={[0, 0.88, 0]}
            fontSize={0.21}
            color="#ffffff"
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.03}
            outlineWidth={0.02}
            outlineColor="#020604"
          >
            {outerLoop.bodySummary.summaryText}
          </Text>
        )}
        {isOuterActive &&
          outerLoop.phase === 'body' &&
          (outerLoop.bodySummary?.type === 'conditionalStart' ||
            outerLoop.bodySummary?.type === 'conditionEvaluate' ||
            outerLoop.bodySummary?.type === 'branchEnter' ||
            outerLoop.bodySummary?.type === 'branchExit' ||
            outerLoop.bodySummary?.type === 'conditionalComplete' ||
            outerLoop.bodySummary?.type === 'comparison' ||
            outerLoop.bodySummary?.type === 'booleanOperation' ||
            activeBranchStack.length > 0) && (() => {
            const condSummaryType = outerLoop.bodySummary?.type;
            const isTrueVerdict =
              (condSummaryType === 'conditionEvaluate' && outerLoop.bodySummary?.resultValue === true) ||
              condSummaryType === 'branchEnter' ||
              activeBranchStack.length > 0;
            const isFalseVerdict =
              condSummaryType === 'conditionEvaluate' && outerLoop.bodySummary?.resultValue === false;
            const prismColor = isTrueVerdict ? '#00ff66' : isFalseVerdict ? '#22d3ee' : '#38bdf8';
            return (
              <group position={[0, 0.34, 0]}>
                <mesh rotation={[Math.PI / 2, 0, 0]} geometry={nodeRingGeo}>
                  <meshBasicMaterial
                    color={prismColor}
                    transparent
                    opacity={0.82}
                    depthWrite={false}
                  />
                </mesh>
                <mesh position={[0, 0.18, 0]} geometry={miniCondPrismGeo} scale={[1, 1.25, 0.65]}>
                  <meshPhysicalMaterial
                    color="#04150e"
                    emissive={prismColor}
                    emissiveIntensity={isTrueVerdict ? 1.15 : 0.72}
                    roughness={0.12}
                    metalness={0.15}
                    transmission={0.68}
                    transparent
                    opacity={0.85}
                  />
                </mesh>
                {activeBranchStack.length > 0 && (
                  <Text
                    position={[0, 0.82, 0]}
                    fontSize={0.125}
                    color="#00ff66"
                    anchorX="center"
                    anchorY="middle"
                    letterSpacing={0.1}
                    outlineWidth={0.015}
                    outlineColor="#020604"
                  >
                    {`BRANCH · ${activeBranchStack[activeBranchStack.length - 1].branchLabel}`}
                  </Text>
                )}
              </group>
            );
          })()}
      </group>

      {/* 7. Right Return / Checkpoint Marker */}
      <group position={[CHECKPOINT_POS.x, CHECKPOINT_POS.y - 0.12, CHECKPOINT_POS.z]}>
        <mesh geometry={nodePadGeo}>
          <meshStandardMaterial color="#0c1d13" metalness={0.7} roughness={0.28} />
        </mesh>
        <mesh position={[0, 0.04, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={nodeRingGeo}>
          <meshStandardMaterial
            color={isBreakActive ? '#47222b' : isContinueActive ? '#22d3ee' : '#38bdf8'}
            emissive={isBreakActive ? '#ff4d6d' : isContinueActive ? '#22d3ee' : '#38bdf8'}
            emissiveIntensity={
              (isBreakActive
                ? 0.12
                : outerLoop.phase === 'iteration_end'
                ? 1.45
                : 0.35) * (isOuterActive ? 1 : 0.25)
            }
            roughness={0.3}
          />
        </mesh>
        <Text
          position={[0, 0.42, 0]}
          fontSize={0.13}
          color={
            isBreakActive
              ? '#64748b'
              : outerLoop.phase === 'iteration_end'
              ? '#7dd3fc'
              : '#4a6675'
          }
          anchorX="center"
          anchorY="middle"
          letterSpacing={0.08}
          outlineWidth={0.015}
          outlineColor="#020604"
        >
          {isWhileLoop ? 'RETURN PATH' : 'CHECKPOINT'}
        </Text>
      </group>

      {/* 8. Unboxed Loop Header, Journey Counter & Interruption Caption */}
      {isOuterActive && (
        <group position={[0, isWhileLoop ? 2.42 : 2.05, 0.15]}>
          <Text
            position={[0, 0.24, 0]}
            fontSize={0.16}
            color="#94a3b8"
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.05}
            outlineWidth={0.016}
            outlineColor="#020604"
          >
            {outerLoop.headerText}
          </Text>
          <Text
            position={[0, 0, 0]}
            fontSize={0.20}
            color={phaseAccentColor}
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.09}
            outlineWidth={0.018}
            outlineColor="#020604"
          >
            {journeyText}
          </Text>
          {interruptionCaption && (
            <Text
              position={[0, -0.25, 0]}
              fontSize={0.15}
              color="#e2e8f0"
              anchorX="center"
              anchorY="middle"
              letterSpacing={0.04}
              outlineWidth={0.015}
              outlineColor="#020604"
            >
              {interruptionCaption}
            </Text>
          )}
        </group>
      )}

      {/* 9. Moving Loop Energy Orb */}
      <group ref={energyOrbGroupRef} position={[ENTRY_START_POS.x, ENTRY_START_POS.y, ENTRY_START_POS.z]}>
        <mesh geometry={orbOuterGeo}>
          <meshPhysicalMaterial
            color="#041208"
            roughness={0.1}
            metalness={0.15}
            transmission={0.65}
            ior={1.48}
            thickness={1.2}
            specularIntensity={1.0}
            specularColor={phaseAccentColor}
            clearcoat={1.0}
            clearcoatRoughness={0.05}
            emissive="#00240d"
            emissiveIntensity={isOuterActive ? 0.45 : 0.12}
            transparent
            opacity={isOuterActive ? 0.96 : 0.48}
          />
        </mesh>
        <mesh geometry={orbCoreGeo}>
          <meshStandardMaterial
            ref={orbCoreMatRef}
            color={phaseAccentColor}
            emissive={phaseAccentColor}
            emissiveIntensity={isOuterActive ? 1.6 : 0.4}
            roughness={0.22}
          />
        </mesh>
        <mesh ref={orbGyroRef} geometry={orbRingGeo}>
          <meshBasicMaterial color={phaseAccentColor} transparent opacity={isOuterActive ? 0.65 : 0.22} />
        </mesh>
        {isOuterActive && (
          <Text
            position={[0, 0.66, 0]}
            fontSize={0.22}
            color="#ffffff"
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.04}
            outlineWidth={0.022}
            outlineColor="#020604"
            renderOrder={100}
            material-depthTest={false}
          >
            {orbBadgeText}
          </Text>
        )}
      </group>

      {/* Fading Motion Trail Beads behind the Energy Orb */}
      {TRAIL_OFFSETS.map((_, idx) => {
        const scale = 0.85 - idx * 0.14;
        const opacity = 0.48 - idx * 0.08;
        return (
          <mesh
            key={`trail-${idx}`}
            ref={(el) => {
              trailRefs.current[idx] = el;
            }}
            geometry={trailBeadGeo}
            scale={scale}
            visible={false}
          >
            <meshBasicMaterial
              color={phaseAccentColor}
              transparent
              opacity={opacity}
              depthWrite={false}
            />
          </mesh>
        );
      })}

      {/* Shot D Energy Pulse delivering updated value to center DataOrb */}
      <mesh ref={updatePulseRef} geometry={updatePulseGeo} visible={false}>
        <meshBasicMaterial color="#38bdf8" />
      </mesh>

      {/* 10. Center Sanctuary Variable Orbs (persistent across loop iterations, zero duplicates) */}
      {companionObjects.length > 0 && (
        <group position={[0, 0, 0]}>
          {companionObjects.map((variable, idx) => {
            const count = companionObjects.length;
            const spacing = Math.min(1.55, 2.6 / Math.max(1, count - 1));
            const xOffset = count === 1 ? 0 : (idx - (count - 1) / 2) * spacing;
            return (
              <DataOrb
                key={variable.semanticId}
                id={variable.semanticId}
                name={variable.name || ''}
                value={variable.value}
                position={[xOffset, 0.22, 0.12]}
                visible={true}
                isHighlighted={variable.semanticId === activeTargetId}
                isPaused={isPaused}
                scaleMultiplier={0.68}
              />
            );
          })}
        </group>
      )}

      {/* Shot D Variable Update Telemetry (unboxed old → new callout above sanctuary orb) */}
      {isOuterActive && outerLoop.phase === 'variable_update' && outerLoop.updatedVariable && (
        <Text
          position={[0, 1.06, 0.14]}
          fontSize={0.21}
          color="#38bdf8"
          anchorX="center"
          anchorY="middle"
          fontWeight="bold"
          letterSpacing={0.05}
          outlineWidth={0.02}
          outlineColor="#020604"
          renderOrder={120}
          material-depthTest={false}
        >
          {`${outerLoop.updatedVariable.name}: ${formatVisualValue(
            outerLoop.updatedVariable.previousValue
          )} → ${formatVisualValue(outerLoop.updatedVariable.newValue)}`}
        </Text>
      )}

      {/* 11. Recursive Nested Inner Loop Chambers & Spatial-Folding Bridges */}
      {nestedFrames.map((nestedFrame) => {
        const isChildActive = nestedFrame.loopDepth === activeDepth;
        const isTransitionBridge =
          isChildActive &&
          (activeLoop.transitionKind === 'dive_in' ||
            activeLoop.transitionKind === 'return_out');
        const ancestorFrames = loopFrames.filter(
          (f) => f.loopDepth < nestedFrame.loopDepth
        );
        return (
          <React.Fragment key={`nested-stage-${nestedFrame.loopId}`}>
            <SpatialBridgeRibbon
              childDepth={nestedFrame.loopDepth}
              isActiveTransition={isTransitionBridge}
              transitionKind={
                isTransitionBridge ? activeLoop.transitionKind ?? 'none' : 'none'
              }
              getPhaseProgress={getPhaseProgress}
              fallbackProgress={activeLoop.progress}
              isPaused={isPaused}
            />
            <InnerLoopWorld
              frame={nestedFrame}
              ancestorFrames={ancestorFrames}
              isActiveWorld={isChildActive}
              visualObjects={visualObjects}
              activeComparison={isChildActive ? activeComparison : null}
              activeBoolean={isChildActive ? activeBoolean : null}
              activeBranchStack={isChildActive ? activeBranchStack : []}
              activeTargetId={activeTargetId}
              getPhaseProgress={getPhaseProgress}
              fallbackProgress={activeLoop.progress}
              isPlaying={isPlaying}
              isPaused={isPaused}
              speed={speed}
              replayKey={replayKey}
            />
          </React.Fragment>
        );
      })}
    </group>
  );
};
