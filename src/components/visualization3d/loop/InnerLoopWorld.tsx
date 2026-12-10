import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { BranchContextRef } from '../../../types';
import {
  ActiveBooleanState,
  ActiveComparisonState,
  ActiveLoopState,
  LoopFrameState,
  VisualObject,
} from '../../../types/visualization';
import { DataOrb } from '../DataOrb';
import { ComparisonFlow } from '../liquid/ComparisonFlow';
import { BooleanFlow } from '../liquid/BooleanFlow';
import { formatVisualValue } from '../../../utils/formatVisualValue';
import { clampDelta } from '../motion/MotionUtils';
import { InterruptionArc } from './InterruptionArc';
import {
  INNER_BREAK_EXIT_END_POS,
  INNER_BREAK_JUNCTION_POS,
  INNER_CHECKPOINT_POS,
  INNER_CIRCUIT_CURVE,
  INNER_CONTINUE_JUNCTION_POS,
  INNER_ENTRY_SPUR_CURVE,
  INNER_ENTRY_START_POS,
  INNER_EXIT_END_POS,
  INNER_EXIT_SPUR_CURVE,
  INNER_FOR_CHECKPOINT_REJOIN_POS,
  INNER_GATE_POS,
  INNER_START_POS,
  INNER_WORK_POS,
  getInnerInterruptionCurve,
  getInnerOrbPose,
  getLoopWorldTransform,
  sampleInnerOrbTrailPoint,
} from './nestedLoopTrackMath';

interface InnerLoopWorldProps {
  frame: LoopFrameState;
  ancestorFrames: LoopFrameState[];
  isActiveWorld: boolean;
  visualObjects: VisualObject[];
  activeComparison?: ActiveComparisonState | null;
  activeBoolean?: ActiveBooleanState | null;
  activeBranchStack?: BranchContextRef[];
  activeTargetId?: string | null;
  getPhaseProgress?: () => number;
  fallbackProgress?: number;
  isPlaying?: boolean;
  isPaused?: boolean;
  speed?: number;
  replayKey?: number;
}

const _orbPos = new THREE.Vector3();
const _orbTangent = new THREE.Vector3();
const _trailPos = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _lookTarget = new THREE.Vector3();

// Shared module-level static geometries (zero runtime recreation)
const innerDeckGeo = new THREE.CylinderGeometry(2.15, 2.38, 0.05, 6);
const innerDeckRimGeo = new THREE.TorusGeometry(2.26, 0.014, 10, 6);
const innerSubRingGeo = new THREE.TorusGeometry(1.18, 0.012, 10, 48);
const innerChevronGeo = new THREE.ConeGeometry(0.055, 0.13, 12);
const innerOrbOuterGeo = new THREE.SphereGeometry(0.29, 36, 36);
const innerOrbCoreGeo = new THREE.SphereGeometry(0.15, 22, 22);
const innerOrbRingGeo = new THREE.TorusGeometry(0.38, 0.014, 12, 44);
const innerTrailBeadGeo = new THREE.SphereGeometry(0.088, 14, 14);
const innerGateRingOuterGeo = new THREE.TorusGeometry(0.54, 0.024, 14, 44);
const innerGateRingInnerGeo = new THREE.TorusGeometry(0.44, 0.012, 10, 44);
const innerStanchionGeo = new THREE.CylinderGeometry(0.026, 0.038, 0.76, 12);
const innerWingRailGeo = new THREE.BoxGeometry(0.44, 0.036, 0.036);
const innerWingVaneGeo = new THREE.BoxGeometry(0.40, 0.28, 0.014);
const innerGateLockGeo = new THREE.OctahedronGeometry(0.055, 0);
const innerStationPadGeo = new THREE.CylinderGeometry(0.46, 0.56, 0.07, 6);
const innerStationHaloGeo = new THREE.TorusGeometry(0.58, 0.016, 10, 44);
const innerNodePadGeo = new THREE.CylinderGeometry(0.22, 0.27, 0.045, 20);
const innerNodeRingGeo = new THREE.TorusGeometry(0.30, 0.013, 10, 32);
const innerLapPipGeo = new THREE.OctahedronGeometry(0.058, 0);
const innerUpdatePulseGeo = new THREE.SphereGeometry(0.062, 14, 14);
const innerMiniPrismGeo = new THREE.OctahedronGeometry(0.15, 0);

const TRAIL_OFFSETS = [0.028, 0.056, 0.086, 0.118, 0.152];

export const InnerLoopWorld: React.FC<InnerLoopWorldProps> = ({
  frame,
  ancestorFrames,
  isActiveWorld,
  visualObjects,
  activeComparison = null,
  activeBoolean = null,
  activeBranchStack = [],
  activeTargetId = null,
  getPhaseProgress,
  fallbackProgress = 1,
  isPlaying = true,
  isPaused = false,
  speed = 1,
  replayKey = 0,
}) => {
  const tf = useMemo(() => getLoopWorldTransform(frame.loopDepth), [frame.loopDepth]);

  const energyOrbGroupRef = useRef<THREE.Group>(null);
  const orbCoreMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const orbGyroRef = useRef<THREE.Mesh>(null);
  const trailRefs = useRef<Array<THREE.Mesh | null>>([]);
  const stationHaloRef = useRef<THREE.Mesh>(null);
  const gateRingRef = useRef<THREE.Mesh>(null);
  const subRingRef = useRef<THREE.Mesh>(null);
  const circuitCoreMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const exitCoreMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const loopWingPivotRef = useRef<THREE.Group>(null);
  const exitWingPivotRef = useRef<THREE.Group>(null);
  const updatePulseRef = useRef<THREE.Mesh>(null);

  const isWhileLoop = frame.loopKind === 'while';
  const isBreakActive =
    frame.phase === 'break' ||
    (frame.phase === 'complete' && frame.terminationReason === 'break');
  const isContinueActive =
    frame.phase === 'continue' ||
    (frame.phase === 'iteration_end' && frame.interruptedBy === 'continue');

  const trackGeometries = useMemo(() => {
    const circuitCore = new THREE.TubeGeometry(INNER_CIRCUIT_CURVE, 140, 0.034, 14, true);
    const circuitCasing = new THREE.TubeGeometry(INNER_CIRCUIT_CURVE, 140, 0.086, 16, true);
    const entryCore = new THREE.TubeGeometry(INNER_ENTRY_SPUR_CURVE, 44, 0.028, 12, false);
    const entryCasing = new THREE.TubeGeometry(INNER_ENTRY_SPUR_CURVE, 44, 0.072, 14, false);
    const exitCore = new THREE.TubeGeometry(INNER_EXIT_SPUR_CURVE, 44, 0.028, 12, false);
    const exitCasing = new THREE.TubeGeometry(INNER_EXIT_SPUR_CURVE, 44, 0.072, 14, false);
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

  const trackChevrons = useMemo(() => {
    const items: Array<{
      position: [number, number, number];
      quaternion: [number, number, number, number];
    }> = [];
    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const count = 10;
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count;
      INNER_CIRCUIT_CURVE.getPointAt(u, pos);
      INNER_CIRCUIT_CURVE.getTangentAt(u, tan);
      quat.setFromUnitVectors(_upVec, tan.normalize());
      items.push({
        position: [pos.x, pos.y + 0.01, pos.z],
        quaternion: [quat.x, quat.y, quat.z, quat.w],
      });
    }
    return items;
  }, []);

  // Build ActiveLoopState-compatible shim for InterruptionArc reuse
  const frameAsActiveLoop = useMemo<ActiveLoopState>(
    () => ({
      ...frame,
      progress: fallbackProgress,
      isComplete: fallbackProgress >= 1.0,
    }),
    [frame, fallbackProgress]
  );

  // Sanctuary variables: render inside active inner world only so ancestor orbs stay clear & non-duplicated
  const ancestorVarNames = useMemo(() => {
    const map = new Map<string, { label: string; value: unknown }>();
    ancestorFrames.forEach((anc) => {
      if (anc.loopVariable?.id) {
        const val =
          anc.actualIterationValue !== undefined
            ? anc.actualIterationValue
            : anc.loopVariable.value;
        map.set(anc.loopVariable.id, {
          label: anc.loopDepth === 0 ? 'OUTER' : `LVL ${anc.loopDepth}`,
          value: val,
        });
      }
    });
    return map;
  }, [ancestorFrames]);

  const companionObjects = useMemo(() => {
    if (!isActiveWorld) return [];
    const excludedIds = new Set<string>();
    if (!isWhileLoop && frame.loopVariable?.id) {
      excludedIds.add(frame.loopVariable.id);
    }
    if (frame.phase === 'condition') {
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
    isActiveWorld,
    visualObjects,
    isWhileLoop,
    frame.loopVariable?.id,
    frame.phase,
    activeComparison,
    activeBoolean,
  ]);

  const lapMarkers = useMemo(() => {
    const count =
      frame.totalIterations !== null
        ? Math.min(Math.max(frame.totalIterations, 0), 10)
        : Math.min(
            10,
            frame.completedIterations +
              (frame.phase !== 'establish' && frame.phase !== 'complete' ? 1 : 0)
          );
    const markers: Array<{ index: number; pos: [number, number, number] }> = [];
    if (count <= 0) return markers;
    const span = Math.min(1.3, count * 0.2);
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const x = (t - 0.5) * span;
      const z = 1.76 - Math.cos((t - 0.5) * Math.PI) * 0.06;
      markers.push({ index: i, pos: [x, 0.01, z] });
    }
    return markers;
  }, [frame.totalIterations, frame.completedIterations, frame.phase]);

  const phaseAccentColor = useMemo(() => {
    switch (frame.phase) {
      case 'establish':
        return '#22d3ee';
      case 'condition':
        return '#38bdf8';
      case 'condition_verdict':
        return frame.conditionResult ? '#00ff66' : '#ff4d6d';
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
        if (frame.interruptedBy === 'continue') return '#22d3ee';
        if (isWhileLoop) return '#38bdf8';
        return frame.willContinue ? '#00ff66' : '#38bdf8';
      case 'complete':
        return frame.terminationReason === 'break' ? '#ff4d6d' : '#22d3ee';
    }
  }, [
    frame.phase,
    frame.conditionResult,
    frame.willContinue,
    frame.interruptedBy,
    frame.terminationReason,
    isWhileLoop,
  ]);

  const parentContextLine = useMemo(() => {
    const parts = ancestorFrames.map((anc) => {
      const tag = anc.loopDepth === 0 ? 'OUTER' : `LEVEL ${anc.loopDepth}`;
      const iterLabel = anc.iterationNumber > 0 ? `#${anc.iterationNumber}` : '';
      const varPart = anc.loopVariable
        ? `${anc.loopVariable.name}=${formatVisualValue(
            anc.actualIterationValue !== undefined
              ? anc.actualIterationValue
              : anc.loopVariable.value
          )}`
        : iterLabel;
      return `${tag} ${varPart}`.trim();
    });
    parts.push(`INNER DEPTH ${frame.loopDepth}`);
    return parts.join('   ·   ');
  }, [ancestorFrames, frame.loopDepth]);

  const journeyText = useMemo(() => {
    if (frame.phase === 'break') {
      return `INNER BREAK · EXITS TO ${frame.loopDepth <= 1 ? 'OUTER' : `LEVEL ${frame.loopDepth - 1}`}`;
    }
    if (frame.phase === 'continue') {
      return `INNER CONTINUE · NEXT INNER PASS (${Math.max(1, frame.iterationNumber)})`;
    }
    if (frame.phase === 'iteration_end' && frame.interruptedBy === 'continue') {
      return isWhileLoop ? 'INNER BYPASS → RECHECKING' : 'INNER BYPASS → NEXT ITERATION';
    }
    if (frame.phase === 'complete') {
      const count = frame.completedIterations;
      if (count === 0) {
        return frame.terminationReason === 'condition_false'
          ? '0 ITERATIONS · RETURNING TO OUTER'
          : '0 ITERATIONS · IMMEDIATE RETURN';
      }
      if (frame.terminationReason === 'break') {
        return `INNER BREAK COMPLETE · ${count} ${count === 1 ? 'PASS' : 'PASSES'} · RETURNING`;
      }
      return `INNER COMPLETE · ${count} ${count === 1 ? 'PASS' : 'PASSES'} · RETURNING`;
    }
    if (frame.phase === 'establish') {
      if (frame.totalIterations === 0) {
        return 'INNER LOOP · 0 ITERATIONS';
      }
      if (isWhileLoop) {
        return frame.conditionText ? `ENTERING INNER · ${frame.conditionText}` : 'ENTERING INNER WHILE';
      }
      const total = frame.totalIterations;
      return total !== null
        ? `ENTERING INNER · ${total} ${total === 1 ? 'ITERATION' : 'ITERATIONS'}`
        : 'ENTERING INNER LOOP';
    }
    if (frame.phase === 'condition' || frame.phase === 'condition_verdict') {
      const checkNum =
        (frame.conditionEvaluationCount || frame.completedIterations) +
        (frame.phase === 'condition' ? 1 : 0);
      return `INNER CHECK #${Math.max(1, checkNum)} · ${frame.conditionText ?? 'CONDITION'}`;
    }
    if (frame.totalIterations !== null) {
      return `INNER ITERATION ${frame.iterationNumber} OF ${frame.totalIterations}`;
    }
    return `INNER ITERATION ${Math.max(1, frame.iterationNumber)}`;
  }, [
    frame.phase,
    frame.loopDepth,
    frame.iterationNumber,
    frame.completedIterations,
    frame.totalIterations,
    frame.terminationReason,
    frame.interruptedBy,
    frame.conditionText,
    frame.conditionEvaluationCount,
    isWhileLoop,
  ]);

  const orbBadgeText = useMemo(() => {
    if (frame.phase === 'break') {
      return frame.loopVariable?.value !== undefined
        ? `BREAK · ${frame.loopVariable.name}=${formatVisualValue(frame.loopVariable.value)}`
        : 'INNER BREAK';
    }
    if (frame.phase === 'continue') {
      return frame.loopVariable?.value !== undefined
        ? `SKIP · ${frame.loopVariable.name}=${formatVisualValue(frame.loopVariable.value)}`
        : 'INNER SKIP';
    }
    if (frame.phase === 'complete') {
      return frame.completedIterations === 0 ? '0 PASSES' : 'RETURN';
    }
    if (frame.phase === 'establish') {
      if (frame.totalIterations === 0) return 'EMPTY (0)';
      return frame.loopVariable?.name ?? 'INNER';
    }
    if (isWhileLoop) {
      if (frame.phase === 'condition') return 'CHECK';
      if (frame.phase === 'condition_verdict') return frame.conditionResult ? 'TRUE' : 'FALSE';
      if (frame.phase === 'variable_update' && frame.updatedVariable) {
        return `${frame.updatedVariable.name} → ${formatVisualValue(frame.updatedVariable.newValue)}`;
      }
      if (frame.loopVariable?.value !== undefined) {
        return `${frame.loopVariable.name} = ${formatVisualValue(frame.loopVariable.value)}`;
      }
      return `PASS ${Math.max(1, frame.iterationNumber)}`;
    }
    if (!frame.loopVariable) return 'INNER';
    return `${frame.loopVariable.name} = ${formatVisualValue(frame.loopVariable.value)}`;
  }, [
    frame.phase,
    frame.completedIterations,
    frame.totalIterations,
    frame.loopVariable,
    frame.conditionResult,
    frame.updatedVariable,
    frame.iterationNumber,
    isWhileLoop,
  ]);

  const loopWingColor =
    frame.gateState === 'open_loop'
      ? '#00ff66'
      : frame.gateState === 'bypass_active'
      ? '#22d3ee'
      : frame.gateState === 'open_exit' || frame.gateState === 'emergency_exit'
      ? '#ff4d6d'
      : '#22d3ee';

  const exitWingColor =
    frame.gateState === 'open_exit'
      ? '#22d3ee'
      : frame.gateState === 'emergency_exit'
      ? '#ff4d6d'
      : frame.gateState === 'open_loop' || frame.gateState === 'bypass_active'
      ? '#475569'
      : '#38bdf8';

  useFrame((_, delta) => {
    const progress = isActiveWorld
      ? getPhaseProgress
        ? getPhaseProgress()
        : fallbackProgress
      : 1.0;
    const dt = clampDelta(delta, 0.05);
    const activeDt = isPaused ? 0 : dt;
    const dimScale = isActiveWorld ? 1.0 : 0.25;

    // 1. Update Inner Energy Orb along inner circuit/spurs
    getInnerOrbPose(frame, progress, _orbPos, _orbTangent);
    if (energyOrbGroupRef.current) {
      energyOrbGroupRef.current.position.copy(_orbPos);
      energyOrbGroupRef.current.visible = isActiveWorld;
    }

    if (orbGyroRef.current) {
      _lookTarget.copy(_orbPos).add(_orbTangent);
      orbGyroRef.current.lookAt(_lookTarget);
      if (activeDt > 0) {
        orbGyroRef.current.rotation.z +=
          activeDt * (frame.phase === 'body' || frame.phase === 'variable_update' ? 2.8 : 1.4);
      }
    }

    if (orbCoreMatRef.current) {
      const targetEmissive =
        frame.phase === 'complete' ? 1.15 : frame.phase === 'break' || frame.phase === 'continue' ? 2.1 : 1.7;
      orbCoreMatRef.current.emissiveIntensity = THREE.MathUtils.damp(
        orbCoreMatRef.current.emissiveIntensity,
        targetEmissive * dimScale,
        8.0,
        dt
      );
    }

    // 2. Trail beads
    for (let i = 0; i < TRAIL_OFFSETS.length; i++) {
      const bead = trailRefs.current[i];
      if (!bead) continue;
      if (!isActiveWorld) {
        bead.visible = false;
        continue;
      }
      const visible = sampleInnerOrbTrailPoint(frame, progress, TRAIL_OFFSETS[i], _trailPos);
      bead.visible = visible;
      if (visible) bead.position.copy(_trailPos);
    }

    // 3. Gate wing actuation
    if (loopWingPivotRef.current && exitWingPivotRef.current) {
      let targetLoopRot = Math.PI * 0.16;
      let targetExitRot = Math.PI * 0.14;
      if (frame.gateState === 'open_loop' || frame.gateState === 'bypass_active') {
        targetLoopRot = Math.PI * 0.44;
        targetExitRot = 0;
      } else if (frame.gateState === 'open_exit') {
        targetLoopRot = 0;
        targetExitRot = Math.PI * 0.44;
      } else if (frame.gateState === 'emergency_exit') {
        targetLoopRot = 0;
        targetExitRot = 0;
      }
      loopWingPivotRef.current.rotation.y = THREE.MathUtils.damp(
        loopWingPivotRef.current.rotation.y,
        targetLoopRot,
        7.5,
        dt
      );
      exitWingPivotRef.current.rotation.y = THREE.MathUtils.damp(
        exitWingPivotRef.current.rotation.y,
        targetExitRot,
        7.5,
        dt
      );
    }

    if (stationHaloRef.current && activeDt > 0) {
      stationHaloRef.current.rotation.z +=
        activeDt * (frame.phase === 'body' ? 1.7 : 0.42);
    }

    if (subRingRef.current && activeDt > 0) {
      subRingRef.current.rotation.z -= activeDt * 0.28;
    }

    if (gateRingRef.current) {
      const targetScale =
        frame.phase === 'condition' ||
        frame.phase === 'condition_verdict' ||
        frame.phase === 'establish'
          ? 1.0 + Math.sin(progress * Math.PI) * 0.08
          : 1.0;
      gateRingRef.current.scale.setScalar(
        THREE.MathUtils.damp(gateRingRef.current.scale.x, targetScale, 8.0, dt)
      );
    }

    if (circuitCoreMatRef.current) {
      const baseIntensity = isBreakActive
        ? 0.18
        : isContinueActive
        ? 0.38
        : frame.phase === 'complete'
        ? 0.34
        : frame.phase === 'body' || frame.phase === 'variable_update'
        ? 1.2
        : 0.96;
      circuitCoreMatRef.current.emissiveIntensity = THREE.MathUtils.damp(
        circuitCoreMatRef.current.emissiveIntensity,
        baseIntensity * dimScale,
        6.0,
        dt
      );
    }

    if (exitCoreMatRef.current) {
      const baseExit =
        frame.phase === 'complete' && frame.terminationReason !== 'break'
          ? 1.5
          : frame.gateState === 'open_exit'
          ? 1.05
          : 0.24;
      exitCoreMatRef.current.emissiveIntensity = THREE.MathUtils.damp(
        exitCoreMatRef.current.emissiveIntensity,
        baseExit * dimScale,
        6.0,
        dt
      );
    }

    if (updatePulseRef.current) {
      const showUpdatePulse = isActiveWorld && frame.phase === 'variable_update';
      updatePulseRef.current.visible = showUpdatePulse;
      if (showUpdatePulse) {
        updatePulseRef.current.position.set(
          THREE.MathUtils.lerp(_orbPos.x, 0, progress),
          THREE.MathUtils.lerp(_orbPos.y, 0.18, progress) + Math.sin(progress * Math.PI) * 0.25,
          THREE.MathUtils.lerp(_orbPos.z, 0.08, progress)
        );
      }
    }
  });

  const showConditionStage =
    isActiveWorld &&
    isWhileLoop &&
    frame.phase === 'condition' &&
    Boolean(activeComparison || activeBoolean);

  return (
    <group
      name={`inner-loop-world-depth-${frame.loopDepth}`}
      position={[tf.origin.x, tf.origin.y, tf.origin.z]}
      scale={[tf.scale, tf.scale, tf.scale]}
    >
      {/* 1. Distinct Terraced Hexagonal Chamber Floor & Quantum Sub-Ring */}
      <mesh position={[0, -0.26, 0]} geometry={innerDeckGeo}>
        <meshStandardMaterial
          color="#030b08"
          metalness={0.78}
          roughness={0.34}
          transparent
          opacity={isActiveWorld ? 0.88 : 0.4}
        />
      </mesh>
      <mesh position={[0, -0.22, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={innerDeckRimGeo}>
        <meshStandardMaterial
          color="#22d3ee"
          emissive="#22d3ee"
          emissiveIntensity={isActiveWorld ? 0.55 : 0.16}
          roughness={0.25}
        />
      </mesh>
      <mesh
        ref={subRingRef}
        position={[0, -0.18, 0.04]}
        rotation={[Math.PI / 2, 0, 0]}
        geometry={innerSubRingGeo}
      >
        <meshBasicMaterial
          color="#00ff66"
          transparent
          opacity={isActiveWorld ? 0.28 : 0.1}
          depthWrite={false}
        />
      </mesh>

      {/* 2. Inner Circuit Track (Distinct Cyan/Lime Energy Track + Glass Conduit) */}
      <mesh geometry={trackGeometries.circuitCore}>
        <meshStandardMaterial
          ref={circuitCoreMatRef}
          color={
            isBreakActive || frame.gateState === 'open_exit' ? '#ff4d6d' : '#22d3ee'
          }
          emissive={
            isBreakActive || frame.gateState === 'open_exit' ? '#ff4d6d' : '#00ff66'
          }
          emissiveIntensity={isActiveWorld ? 0.96 : 0.25}
          roughness={0.24}
          metalness={0.22}
        />
      </mesh>
      <mesh geometry={trackGeometries.circuitCasing}>
        <meshPhysicalMaterial
          color="#051a1d"
          roughness={0.14}
          metalness={0.1}
          transmission={0.62}
          ior={1.45}
          thickness={0.35}
          transparent
          opacity={isActiveWorld ? (isBreakActive ? 0.22 : 0.42) : 0.18}
          depthWrite={false}
        />
      </mesh>

      {trackChevrons.map((chev, idx) => (
        <mesh
          key={`inner-chev-${idx}`}
          geometry={innerChevronGeo}
          position={chev.position}
          quaternion={chev.quaternion}
        >
          <meshStandardMaterial
            color={isBreakActive ? '#fda4af' : '#67e8f9'}
            emissive={isBreakActive ? '#ff4d6d' : '#22d3ee'}
            emissiveIntensity={isActiveWorld ? (isBreakActive ? 0.14 : 0.62) : 0.12}
            transparent
            opacity={isActiveWorld ? (isBreakActive ? 0.15 : 0.55) : 0.15}
            roughness={0.3}
          />
        </mesh>
      ))}

      {/* 3. Entry & Return Spurs Docking to Spatial Bridge Ribbon */}
      <mesh geometry={trackGeometries.entryCore}>
        <meshStandardMaterial
          color="#22d3ee"
          emissive="#22d3ee"
          emissiveIntensity={frame.phase === 'establish' ? 1.4 : 0.42}
          roughness={0.26}
        />
      </mesh>
      <mesh geometry={trackGeometries.entryCasing}>
        <meshPhysicalMaterial
          color="#061924"
          roughness={0.18}
          transmission={0.58}
          transparent
          opacity={0.34}
          depthWrite={false}
        />
      </mesh>
      <group position={[INNER_ENTRY_START_POS.x, INNER_ENTRY_START_POS.y - 0.11, INNER_ENTRY_START_POS.z]}>
        <mesh geometry={innerNodePadGeo}>
          <meshStandardMaterial color="#091a24" metalness={0.62} roughness={0.28} />
        </mesh>
        {isActiveWorld && (
          <Text
            position={[0, 0.28, 0]}
            fontSize={0.11}
            color="#67e8f9"
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.08}
            outlineWidth={0.014}
            outlineColor="#020604"
          >
            DIVE ENTRY
          </Text>
        )}
      </group>

      <mesh geometry={trackGeometries.exitCore}>
        <meshStandardMaterial
          ref={exitCoreMatRef}
          color="#38bdf8"
          emissive="#38bdf8"
          emissiveIntensity={0.28}
          roughness={0.26}
        />
      </mesh>
      <mesh geometry={trackGeometries.exitCasing}>
        <meshPhysicalMaterial
          color="#061b26"
          roughness={0.18}
          transmission={0.58}
          transparent
          opacity={0.34}
          depthWrite={false}
        />
      </mesh>
      <group position={[INNER_EXIT_END_POS.x, INNER_EXIT_END_POS.y - 0.11, INNER_EXIT_END_POS.z]}>
        <mesh geometry={innerNodePadGeo}>
          <meshStandardMaterial color="#091a24" metalness={0.62} roughness={0.28} />
        </mesh>
        {isActiveWorld && (
          <Text
            position={[0, 0.28, 0]}
            fontSize={0.11}
            color={frame.phase === 'complete' ? '#67e8f9' : '#64748b'}
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.08}
            outlineWidth={0.014}
            outlineColor="#020604"
          >
            RETURN PORT
          </Text>
        )}
      </group>

      {/* 4. Conditional Inner BREAK / CONTINUE Arcs (strictly mounted when triggered in THIS inner loop) */}
      {isActiveWorld && isBreakActive && (
        <>
          <InterruptionArc
            kind="break"
            isWhileLoop={isWhileLoop}
            activeLoop={frameAsActiveLoop}
            getPhaseProgress={getPhaseProgress}
            isPaused={isPaused}
            curveOverride={getInnerInterruptionCurve('break', isWhileLoop)}
          />
          {frame.phase === 'break' && (
            <group position={[INNER_BREAK_JUNCTION_POS.x, INNER_BREAK_JUNCTION_POS.y, INNER_BREAK_JUNCTION_POS.z]}>
              <mesh rotation={[Math.PI / 2, 0, 0]} geometry={innerNodeRingGeo}>
                <meshStandardMaterial color="#ff4d6d" emissive="#ff4d6d" emissiveIntensity={1.6} />
              </mesh>
              <Text
                position={[0, 0.42, 0]}
                fontSize={0.12}
                color="#fda4af"
                anchorX="center"
                anchorY="middle"
                fontWeight="bold"
                letterSpacing={0.08}
                outlineWidth={0.016}
                outlineColor="#020604"
              >
                INNER BREAK
              </Text>
            </group>
          )}
          <group position={[INNER_BREAK_EXIT_END_POS.x, INNER_BREAK_EXIT_END_POS.y - 0.11, INNER_BREAK_EXIT_END_POS.z]}>
            <mesh geometry={innerNodePadGeo}>
              <meshStandardMaterial color="#240b12" metalness={0.65} roughness={0.28} />
            </mesh>
            <mesh position={[0, 0.03, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={innerNodeRingGeo}>
              <meshStandardMaterial color="#ff4d6d" emissive="#ff4d6d" emissiveIntensity={1.5} />
            </mesh>
            <Text
              position={[0, 0.34, 0]}
              fontSize={0.11}
              color="#fda4af"
              anchorX="center"
              anchorY="middle"
              fontWeight="bold"
              letterSpacing={0.08}
              outlineWidth={0.015}
              outlineColor="#020604"
            >
              EXIT TO OUTER
            </Text>
          </group>
        </>
      )}

      {isActiveWorld && isContinueActive && (
        <>
          <InterruptionArc
            kind="continue"
            isWhileLoop={isWhileLoop}
            activeLoop={frameAsActiveLoop}
            getPhaseProgress={getPhaseProgress}
            isPaused={isPaused}
            curveOverride={getInnerInterruptionCurve('continue', isWhileLoop)}
          />
          {frame.phase === 'continue' && (
            <group position={[INNER_CONTINUE_JUNCTION_POS.x, INNER_CONTINUE_JUNCTION_POS.y, INNER_CONTINUE_JUNCTION_POS.z]}>
              <mesh rotation={[Math.PI / 2, 0, 0]} geometry={innerNodeRingGeo}>
                <meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={1.55} />
              </mesh>
              <Text
                position={[-0.18, 0.42, 0]}
                fontSize={0.12}
                color="#67e8f9"
                anchorX="center"
                anchorY="middle"
                fontWeight="bold"
                letterSpacing={0.08}
                outlineWidth={0.015}
                outlineColor="#020604"
              >
                INNER CONTINUE
              </Text>
            </group>
          )}
          {!isWhileLoop && (
            <group
              position={[
                INNER_FOR_CHECKPOINT_REJOIN_POS.x,
                INNER_FOR_CHECKPOINT_REJOIN_POS.y - 0.03,
                INNER_FOR_CHECKPOINT_REJOIN_POS.z,
              ]}
            >
              <mesh rotation={[Math.PI / 2, 0, 0]} geometry={innerNodeRingGeo}>
                <meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={1.2} />
              </mesh>
            </group>
          )}
        </>
      )}

      {/* 5. Inner Condition / Loop Gate */}
      <group position={[INNER_GATE_POS.x, INNER_GATE_POS.y, INNER_GATE_POS.z]}>
        <mesh position={[-0.50, 0.19, 0]} geometry={innerStanchionGeo}>
          <meshStandardMaterial color="#0b1a1c" metalness={0.75} roughness={0.25} />
        </mesh>
        <mesh position={[0.50, 0.19, 0]} geometry={innerStanchionGeo}>
          <meshStandardMaterial color="#0b1a1c" metalness={0.75} roughness={0.25} />
        </mesh>

        <group ref={loopWingPivotRef} position={[-0.50, 0.22, -0.04]}>
          <mesh position={[0.22, 0.12, 0]} geometry={innerWingRailGeo}>
            <meshStandardMaterial
              color={loopWingColor}
              emissive={loopWingColor}
              emissiveIntensity={frame.gateState === 'open_loop' ? 1.1 : 0.72}
              metalness={0.5}
              roughness={0.25}
            />
          </mesh>
          <mesh position={[0.22, -0.02, 0]} geometry={innerWingVaneGeo}>
            <meshPhysicalMaterial
              color={loopWingColor}
              emissive={loopWingColor}
              emissiveIntensity={0.4}
              transparent
              opacity={frame.gateState === 'open_loop' ? 0.28 : 0.5}
              roughness={0.15}
            />
          </mesh>
          <mesh position={[0.44, 0.12, 0]} geometry={innerGateLockGeo}>
            <meshStandardMaterial color={loopWingColor} emissive={loopWingColor} emissiveIntensity={1.15} />
          </mesh>
        </group>

        <group ref={exitWingPivotRef} position={[0.50, 0.22, 0.04]}>
          <mesh position={[-0.22, 0.12, 0]} geometry={innerWingRailGeo}>
            <meshStandardMaterial
              color={exitWingColor}
              emissive={exitWingColor}
              emissiveIntensity={frame.gateState === 'open_exit' ? 1.15 : 0.42}
              metalness={0.5}
              roughness={0.25}
            />
          </mesh>
          <mesh position={[-0.22, -0.02, 0]} geometry={innerWingVaneGeo}>
            <meshPhysicalMaterial
              color={exitWingColor}
              emissive={exitWingColor}
              emissiveIntensity={0.28}
              transparent
              opacity={frame.gateState === 'open_exit' ? 0.34 : 0.44}
              roughness={0.15}
            />
          </mesh>
          <mesh position={[-0.44, 0.12, 0]} geometry={innerGateLockGeo}>
            <meshStandardMaterial color={exitWingColor} emissive={exitWingColor} emissiveIntensity={0.95} />
          </mesh>
        </group>

        <mesh
          ref={gateRingRef}
          position={[0, 0.22, 0]}
          rotation={[0, Math.PI / 2, 0]}
          geometry={innerGateRingOuterGeo}
        >
          <meshStandardMaterial
            color={phaseAccentColor}
            emissive={phaseAccentColor}
            emissiveIntensity={isActiveWorld ? 1.05 : 0.32}
            roughness={0.25}
            metalness={0.4}
          />
        </mesh>
        <mesh position={[0, 0.22, 0]} rotation={[0, Math.PI / 2, 0]} geometry={innerGateRingInnerGeo}>
          <meshBasicMaterial color={phaseAccentColor} transparent opacity={0.38} />
        </mesh>

        {isActiveWorld && isWhileLoop && frame.conditionText && (frame.phase === 'condition_verdict' || frame.phase === 'establish') && (
          <Text
            position={[0, 1.06, 0.06]}
            fontSize={0.17}
            color={
              frame.phase === 'condition_verdict'
                ? frame.conditionResult
                  ? '#00ff66'
                  : '#ff4d6d'
                : '#7dd3fc'
            }
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.05}
            outlineWidth={0.018}
            outlineColor="#020604"
            renderOrder={120}
            material-depthTest={false}
          >
            {frame.phase === 'condition_verdict'
              ? `${frame.conditionText}  →  ${frame.conditionResult ? 'TRUE' : 'FALSE'}`
              : frame.conditionText}
          </Text>
        )}
      </group>

      {showConditionStage && activeComparison && (
        <group position={[0, 1.22, 1.42]} scale={0.42}>
          <ComparisonFlow
            key={`inner-cmp-${activeComparison.eventId}-${replayKey}`}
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
        <group position={[0, 1.22, 1.42]} scale={0.42}>
          <BooleanFlow
            key={`inner-bool-${activeBoolean.eventId}-${replayKey}`}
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

      {/* Lap progress pips */}
      {lapMarkers.map(({ index, pos }) => {
        const isCompleted = index < frame.completedIterations;
        const isCurrent =
          frame.phase !== 'establish' &&
          frame.phase !== 'complete' &&
          index === frame.iterationIndex;
        const pipFaded = isBreakActive && !isCompleted && !isCurrent;
        const pipColor = isCompleted
          ? '#00ff66'
          : isCurrent
          ? isBreakActive
            ? '#ff4d6d'
            : '#facc15'
          : '#1b3032';
        return (
          <mesh key={`inner-pip-${index}`} geometry={innerLapPipGeo} position={pos}>
            <meshStandardMaterial
              color={pipColor}
              emissive={pipColor}
              emissiveIntensity={pipFaded ? 0.03 : isCompleted ? 1.25 : isCurrent ? 1.35 : 0.16}
              transparent={pipFaded}
              opacity={pipFaded ? 0.16 : 1}
              roughness={0.22}
              metalness={0.35}
            />
          </mesh>
        );
      })}

      {/* 6. Start & Checkpoint Beacons */}
      <group position={[INNER_START_POS.x, INNER_START_POS.y - 0.1, INNER_START_POS.z]}>
        <mesh geometry={innerNodePadGeo}>
          <meshStandardMaterial color="#091d17" metalness={0.7} roughness={0.28} />
        </mesh>
        <mesh position={[0, 0.03, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={innerNodeRingGeo}>
          <meshStandardMaterial
            color="#00ff66"
            emissive="#00ff66"
            emissiveIntensity={frame.phase === 'iteration_start' ? 1.45 : 0.4}
          />
        </mesh>
      </group>

      <group position={[INNER_CHECKPOINT_POS.x, INNER_CHECKPOINT_POS.y - 0.1, INNER_CHECKPOINT_POS.z]}>
        <mesh geometry={innerNodePadGeo}>
          <meshStandardMaterial color="#091d17" metalness={0.7} roughness={0.28} />
        </mesh>
        <mesh position={[0, 0.03, 0]} rotation={[Math.PI / 2, 0, 0]} geometry={innerNodeRingGeo}>
          <meshStandardMaterial
            color={isContinueActive ? '#22d3ee' : '#38bdf8'}
            emissive={isContinueActive ? '#22d3ee' : '#38bdf8'}
            emissiveIntensity={frame.phase === 'iteration_end' ? 1.4 : 0.35}
          />
        </mesh>
      </group>

      {/* 7. Inner Hexagonal Work Chamber + Deeper Dive / Conditional Mini-Prism */}
      <group position={[INNER_WORK_POS.x, INNER_WORK_POS.y - 0.12, INNER_WORK_POS.z]}>
        <mesh geometry={innerStationPadGeo}>
          <meshStandardMaterial color="#081b19" metalness={0.76} roughness={0.24} />
        </mesh>
        <mesh
          ref={stationHaloRef}
          position={[0, 0.05, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          geometry={innerStationHaloGeo}
        >
          <meshStandardMaterial
            color={
              isBreakActive
                ? '#47222b'
                : isContinueActive
                ? '#1e3a44'
                : frame.phase === 'body'
                ? '#facc15'
                : '#22d3ee'
            }
            emissive={
              isBreakActive
                ? '#ff4d6d'
                : isContinueActive
                ? '#22d3ee'
                : frame.phase === 'body'
                ? '#facc15'
                : '#22d3ee'
            }
            emissiveIntensity={
              isBreakActive || isContinueActive ? 0.16 : frame.phase === 'body' ? 1.45 : 0.48
            }
            roughness={0.25}
          />
        </mesh>

        {isActiveWorld && frame.phase === 'body' && frame.bodySummary && (
          <Text
            position={[0, 0.72, 0]}
            fontSize={0.17}
            color="#ffffff"
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.03}
            outlineWidth={0.018}
            outlineColor="#020604"
          >
            {frame.bodySummary.summaryText}
          </Text>
        )}

        {isActiveWorld &&
          frame.phase === 'body' &&
          (frame.bodySummary?.type === 'conditionalStart' ||
            frame.bodySummary?.type === 'conditionEvaluate' ||
            frame.bodySummary?.type === 'branchEnter' ||
            frame.bodySummary?.type === 'branchExit' ||
            frame.bodySummary?.type === 'conditionalComplete' ||
            frame.bodySummary?.type === 'comparison' ||
            frame.bodySummary?.type === 'booleanOperation' ||
            activeBranchStack.length > 0) &&
          (() => {
            const condType = frame.bodySummary?.type;
            const isTrueVerdict =
              (condType === 'conditionEvaluate' && frame.bodySummary?.resultValue === true) ||
              condType === 'branchEnter' ||
              activeBranchStack.length > 0;
            const isFalseVerdict =
              condType === 'conditionEvaluate' && frame.bodySummary?.resultValue === false;
            const prismColor = isTrueVerdict ? '#00ff66' : isFalseVerdict ? '#22d3ee' : '#38bdf8';
            return (
              <group position={[0, 0.28, 0]}>
                <mesh rotation={[Math.PI / 2, 0, 0]} geometry={innerNodeRingGeo}>
                  <meshBasicMaterial color={prismColor} transparent opacity={0.82} depthWrite={false} />
                </mesh>
                <mesh position={[0, 0.15, 0]} geometry={innerMiniPrismGeo} scale={[1, 1.25, 0.65]}>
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
                    position={[0, 0.66, 0]}
                    fontSize={0.11}
                    color="#00ff66"
                    anchorX="center"
                    anchorY="middle"
                    letterSpacing={0.09}
                    outlineWidth={0.014}
                    outlineColor="#020604"
                  >
                    {`BRANCH · ${activeBranchStack[activeBranchStack.length - 1].branchLabel}`}
                  </Text>
                )}
              </group>
            );
          })()}
      </group>

      {/* 8. Unboxed Inner World Header HUD (Parent Context + Active Inner Loop Telemetry) */}
      {isActiveWorld && (
        <group position={[0, isWhileLoop ? 1.88 : 1.62, 0.10]}>
          <Text
            position={[0, 0.36, 0]}
            fontSize={0.115}
            color="#67e8f9"
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.07}
            outlineWidth={0.014}
            outlineColor="#020604"
          >
            {parentContextLine}
          </Text>
          <Text
            position={[0, 0.17, 0]}
            fontSize={0.135}
            color="#94a3b8"
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.05}
            outlineWidth={0.014}
            outlineColor="#020604"
          >
            {frame.headerText}
          </Text>
          <Text
            position={[0, -0.03, 0]}
            fontSize={0.165}
            color={phaseAccentColor}
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.08}
            outlineWidth={0.016}
            outlineColor="#020604"
          >
            {journeyText}
          </Text>
        </group>
      )}

      {/* 9. Inner Moving Energy Orb + Trail Beads */}
      <group
        ref={energyOrbGroupRef}
        position={[INNER_ENTRY_START_POS.x, INNER_ENTRY_START_POS.y, INNER_ENTRY_START_POS.z]}
      >
        <mesh geometry={innerOrbOuterGeo}>
          <meshPhysicalMaterial
            color="#041517"
            roughness={0.1}
            metalness={0.15}
            transmission={0.65}
            ior={1.48}
            thickness={1.0}
            specularIntensity={1.0}
            specularColor={phaseAccentColor}
            clearcoat={1.0}
            clearcoatRoughness={0.05}
            emissive="#002422"
            emissiveIntensity={0.45}
            transparent
            opacity={0.96}
          />
        </mesh>
        <mesh geometry={innerOrbCoreGeo}>
          <meshStandardMaterial
            ref={orbCoreMatRef}
            color={phaseAccentColor}
            emissive={phaseAccentColor}
            emissiveIntensity={1.65}
            roughness={0.22}
          />
        </mesh>
        <mesh ref={orbGyroRef} geometry={innerOrbRingGeo}>
          <meshBasicMaterial color={phaseAccentColor} transparent opacity={0.65} />
        </mesh>
        {isActiveWorld && (
          <Text
            position={[0, 0.54, 0]}
            fontSize={0.175}
            color="#ffffff"
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.04}
            outlineWidth={0.018}
            outlineColor="#020604"
            renderOrder={100}
            material-depthTest={false}
          >
            {orbBadgeText}
          </Text>
        )}
      </group>

      {TRAIL_OFFSETS.map((_, idx) => {
        const scale = 0.85 - idx * 0.14;
        const opacity = 0.46 - idx * 0.08;
        return (
          <mesh
            key={`inner-trail-${idx}`}
            ref={(el) => {
              trailRefs.current[idx] = el;
            }}
            geometry={innerTrailBeadGeo}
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

      <mesh ref={updatePulseRef} geometry={innerUpdatePulseGeo} visible={false}>
        <meshBasicMaterial color="#38bdf8" />
      </mesh>

      {/* 10. Inner Sanctuary Variable Orbs (includes frozen Outer Parent var + accumulators) */}
      {isActiveWorld && companionObjects.length > 0 && (
        <group position={[0, 0, 0]}>
          {companionObjects.map((variable, idx) => {
            const count = companionObjects.length;
            const spacing = Math.min(1.22, 2.15 / Math.max(1, count - 1));
            const xOffset = count === 1 ? 0 : (idx - (count - 1) / 2) * spacing;
            const ancMeta = ancestorVarNames.get(variable.semanticId);
            return (
              <group key={variable.semanticId} position={[xOffset, 0.16, 0.08]}>
                <DataOrb
                  id={variable.semanticId}
                  name={variable.name || ''}
                  value={variable.value}
                  position={[0, 0, 0]}
                  visible={true}
                  isHighlighted={variable.semanticId === activeTargetId}
                  isPaused={isPaused}
                  scaleMultiplier={0.56}
                />
                {ancMeta && (
                  <Text
                    position={[0, 0.56, 0]}
                    fontSize={0.095}
                    color="#67e8f9"
                    anchorX="center"
                    anchorY="middle"
                    letterSpacing={0.08}
                    outlineWidth={0.012}
                    outlineColor="#020604"
                  >
                    {`${ancMeta.label} · FROZEN`}
                  </Text>
                )}
              </group>
            );
          })}
        </group>
      )}

      {isActiveWorld && frame.phase === 'variable_update' && frame.updatedVariable && (
        <Text
          position={[0, 0.86, 0.10]}
          fontSize={0.17}
          color="#38bdf8"
          anchorX="center"
          anchorY="middle"
          fontWeight="bold"
          letterSpacing={0.05}
          outlineWidth={0.018}
          outlineColor="#020604"
          renderOrder={120}
          material-depthTest={false}
        >
          {`${frame.updatedVariable.name}: ${formatVisualValue(
            frame.updatedVariable.previousValue
          )} → ${formatVisualValue(frame.updatedVariable.newValue)}`}
        </Text>
      )}
    </group>
  );
};
