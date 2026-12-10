import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { OperandReference, ComparisonOperator } from '../../../types';
import { OperationTargetVariable } from '../../../types/visualization';
import { MotionTimeline } from '../motion/MotionTimeline';
import { Easing } from '../motion/Easing';
import { formatVisualValue } from '../../../utils/formatVisualValue';
import { clampDelta, clamp01 } from '../motion/MotionUtils';

export interface ComparisonFlowProps {
  operator: ComparisonOperator;
  leftOperand: OperandReference;
  rightOperand: OperandReference;
  resultValue: boolean;
  targetVariable?: OperationTargetVariable | null;
  replayKey?: number;
  isPlaying?: boolean;
  isPaused?: boolean;
  speed?: number;
  getProgress?: () => number;
  onAnimationComplete?: () => void;
}

// Shared static geometries for GPU efficiency
const orbShellGeo = new THREE.SphereGeometry(0.68, 48, 48);
const orbCoreGeo = new THREE.SphereGeometry(0.32, 32, 32);
const orbRingGeo = new THREE.TorusGeometry(0.76, 0.016, 12, 64);
const outerReticleGeo = new THREE.TorusGeometry(0.64, 0.024, 16, 64);
const innerReticleGeo = new THREE.TorusGeometry(0.46, 0.018, 12, 48);
const verdictCrystalGeo = new THREE.OctahedronGeometry(0.24, 0);
const balanceBarGeo = new THREE.CylinderGeometry(0.014, 0.014, 1.45, 16);
const scanBeamGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.85, 12);
const arcBracketGeo = new THREE.TorusGeometry(0.74, 0.014, 10, 32, Math.PI * 0.45);
const pulsePacketGeo = new THREE.SphereGeometry(0.065, 16, 16);

const COLOR_SCAN = new THREE.Color('#38bdf8');
const COLOR_TRUE = new THREE.Color('#00ff66');
const COLOR_FALSE = new THREE.Color('#ff4d6d');
const COLOR_MUTED = new THREE.Color('#86efac');

function describeComparisonReason(
  operator: ComparisonOperator,
  leftVal: unknown,
  rightVal: unknown,
  result: boolean
): string {
  const lStr = formatVisualValue(leftVal);
  const rStr = formatVisualValue(rightVal);

  if (typeof leftVal === 'number' && typeof rightVal === 'number') {
    if (leftVal === rightVal) {
      return result
        ? `${lStr} equals ${rStr} · HOLDS`
        : `${lStr} equals ${rStr} · FAILS ${operator}`;
    }
    const relation = leftVal > rightVal ? '>' : '<';
    return result
      ? `${lStr} ${relation} ${rStr} · HOLDS`
      : `${lStr} ${relation} ${rStr} · FAILS ${operator}`;
  }

  return result
    ? `${lStr} ${operator} ${rStr} · HOLDS`
    : `${lStr} ${operator} ${rStr} · FAILS`;
}

export const ComparisonFlow: React.FC<ComparisonFlowProps> = ({
  operator,
  leftOperand,
  rightOperand,
  resultValue,
  targetVariable,
  replayKey = 0,
  isPlaying = true,
  isPaused = false,
  speed = 1,
  getProgress,
  onAnimationComplete,
}) => {
  const timelineRef = useRef<MotionTimeline>(new MotionTimeline(4.2));
  const hasFinishedRef = useRef<boolean>(false);
  const ambientTimeRef = useRef<number>(0);

  // Discrete phase for crisp label visibility changes without per-frame React churn
  const [visualStage, setVisualStage] = useState<
    'approach' | 'inspect' | 'verdict' | 'assigned'
  >('approach');
  const lastStageRef = useRef<'approach' | 'inspect' | 'verdict' | 'assigned'>('approach');

  // Transform refs
  const leftOrbGroupRef = useRef<THREE.Group>(null);
  const rightOrbGroupRef = useRef<THREE.Group>(null);
  const leftRingRef = useRef<THREE.Mesh>(null);
  const rightRingRef = useRef<THREE.Mesh>(null);
  const reticleGroupRef = useRef<THREE.Group>(null);
  const outerReticleRef = useRef<THREE.Mesh>(null);
  const innerReticleRef = useRef<THREE.Mesh>(null);
  const balanceGroupRef = useRef<THREE.Group>(null);
  const crystalRef = useRef<THREE.Mesh>(null);
  const crystalMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const outerReticleMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const leftBeamRef = useRef<THREE.Mesh>(null);
  const rightBeamRef = useRef<THREE.Mesh>(null);
  const leftPulseRef = useRef<THREE.Mesh>(null);
  const rightPulseRef = useRef<THREE.Mesh>(null);

  useEffect(() => {
    timelineRef.current.reset();
    hasFinishedRef.current = false;
    lastStageRef.current = 'approach';
    setVisualStage('approach');
  }, [replayKey, operator, leftOperand, rightOperand, resultValue, targetVariable]);

  // Compute physical tilt / magnitude relationship for visual "why" explanation
  const comparisonMetrics = useMemo(() => {
    const lNum = typeof leftOperand.value === 'number' ? leftOperand.value : null;
    const rNum = typeof rightOperand.value === 'number' ? rightOperand.value : null;

    let balanceTilt = 0;
    let leftDominance = 0; // +1 if left > right, -1 if right > left, 0 if equal
    if (lNum !== null && rNum !== null) {
      const denom = Math.max(Math.abs(lNum), Math.abs(rNum), 1);
      // Tilt beam down toward the heavier/larger value: right-heavy tilts negative Z
      balanceTilt = THREE.MathUtils.clamp(((lNum - rNum) / denom) * 0.32, -0.32, 0.32);
      if (lNum > rNum) leftDominance = 1;
      else if (lNum < rNum) leftDominance = -1;
    }

    const reasonText = describeComparisonReason(
      operator,
      leftOperand.value,
      rightOperand.value,
      resultValue
    );

    return {
      balanceTilt,
      leftDominance,
      reasonText,
      leftDisplay: formatVisualValue(leftOperand.value),
      rightDisplay: formatVisualValue(rightOperand.value),
      verdictColor: resultValue ? '#00ff66' : '#ff4d6d',
    };
  }, [operator, leftOperand.value, rightOperand.value, resultValue]);

  useFrame((_, delta) => {
    const dt = clampDelta(delta, 0.05);
    const timeline = timelineRef.current;

    if (getProgress) {
      timeline.setProgress(getProgress());
    } else {
      if (isPlaying && !isPaused) {
        timeline.update(dt * speed);
      }
      if (timeline.isComplete() && !hasFinishedRef.current) {
        hasFinishedRef.current = true;
        if (onAnimationComplete) onAnimationComplete();
      }
    }

    if (!isPaused) {
      ambientTimeRef.current += dt * speed;
    }

    const p = timeline.progress;
    const t = ambientTimeRef.current;

    // Update discrete stage only on threshold transition
    const nextStage: 'approach' | 'inspect' | 'verdict' | 'assigned' =
      p >= 0.88 && targetVariable?.name
        ? 'assigned'
        : p >= 0.72
          ? 'verdict'
          : p >= 0.36
            ? 'inspect'
            : 'approach';

    if (nextStage !== lastStageRef.current) {
      lastStageRef.current = nextStage;
      setVisualStage(nextStage);
    }

    // 1. Orbs enter and glide inward to SEPARATED inspection stops (never merge!)
    // Start at x = ±2.15, pause cleanly at x = ±1.42
    const matFactor = Easing.smootherstep(clamp01(p / 0.14));
    const glideProgress = Easing.smootherstep(clamp01((p - 0.12) / 0.24));
    const orbX = THREE.MathUtils.lerp(2.15, 1.42, glideProgress);
    const floatOffset = Math.sin(t * 1.8) * 0.03;

    // Slight vertical offset when numeric magnitudes differ to visually reinforce < / >
    let leftMagnitudeY = 0;
    let rightMagnitudeY = 0;
    if (p >= 0.42 && comparisonMetrics.leftDominance !== 0) {
      const magBlend = Easing.smootherstep(clamp01((p - 0.42) / 0.18));
      leftMagnitudeY = comparisonMetrics.leftDominance * 0.14 * magBlend;
      rightMagnitudeY = -comparisonMetrics.leftDominance * 0.14 * magBlend;
    }

    if (leftOrbGroupRef.current) {
      leftOrbGroupRef.current.position.set(-orbX, 0.05 + floatOffset + leftMagnitudeY, 0);
      leftOrbGroupRef.current.scale.setScalar(Math.max(0.001, matFactor));
    }
    if (rightOrbGroupRef.current) {
      rightOrbGroupRef.current.position.set(orbX, 0.05 - floatOffset + rightMagnitudeY, 0);
      rightOrbGroupRef.current.scale.setScalar(Math.max(0.001, matFactor));
    }

    if (leftRingRef.current) {
      leftRingRef.current.rotation.z = t * 0.6;
      leftRingRef.current.rotation.x = Math.PI * 0.35;
    }
    if (rightRingRef.current) {
      rightRingRef.current.rotation.z = -t * 0.6;
      rightRingRef.current.rotation.x = Math.PI * 0.35;
    }

    // 2. Stationary Central Inspection Reticle
    if (reticleGroupRef.current) {
      reticleGroupRef.current.scale.setScalar(Math.max(0.001, 0.85 + 0.15 * matFactor));
    }
    if (outerReticleRef.current) {
      outerReticleRef.current.rotation.z = t * (p >= 0.36 && p < 0.72 ? 1.4 : 0.45);
    }
    if (innerReticleRef.current) {
      innerReticleRef.current.rotation.z = -t * (p >= 0.36 && p < 0.72 ? 2.1 : 0.7);
      innerReticleRef.current.rotation.y = Math.sin(t * 1.1) * 0.25;
    }

    // 3. Inspection Beams & Traveling Scan Pulses (p in [0.34, 0.74])
    const inspectActive = p >= 0.34;
    const inspectStrength = inspectActive
      ? Easing.smootherstep(clamp01((p - 0.34) / 0.12))
      : 0;

    if (leftBeamRef.current && rightBeamRef.current) {
      leftBeamRef.current.visible = inspectActive;
      rightBeamRef.current.visible = inspectActive;
      leftBeamRef.current.scale.set(1, Math.max(0.01, inspectStrength), 1);
      rightBeamRef.current.scale.set(1, Math.max(0.01, inspectStrength), 1);
    }

    if (leftPulseRef.current && rightPulseRef.current) {
      const pulseWindow = p >= 0.38 && p < 0.72;
      leftPulseRef.current.visible = pulseWindow;
      rightPulseRef.current.visible = pulseWindow;
      if (pulseWindow) {
        const travel = ((p - 0.38) / 0.34) % 1;
        leftPulseRef.current.position.set(
          THREE.MathUtils.lerp(-1.15, -0.42, travel),
          0.05,
          0.05
        );
        rightPulseRef.current.position.set(
          THREE.MathUtils.lerp(1.15, 0.42, travel),
          0.05,
          0.05
        );
      }
    }

    // 4. Magnitude Balance Caliper (communicates WHY condition is TRUE/FALSE)
    if (balanceGroupRef.current) {
      const tiltBlend = Easing.smootherstep(clamp01((p - 0.42) / 0.2));
      balanceGroupRef.current.rotation.z = comparisonMetrics.balanceTilt * tiltBlend;
    }

    // 5. Verdict Color Transition at p >= 0.72
    const verdictBlend = Easing.smootherstep(clamp01((p - 0.70) / 0.1));
    const targetColor = resultValue ? COLOR_TRUE : COLOR_FALSE;

    if (crystalRef.current && crystalMatRef.current) {
      crystalRef.current.rotation.y = t * 1.4;
      crystalRef.current.rotation.x = Math.sin(t * 1.2) * 0.2;
      const pulseScale = p >= 0.72 ? 1.15 + Math.sin(t * 4.5) * 0.08 : 0.78;
      crystalRef.current.scale.setScalar(pulseScale);
      crystalMatRef.current.color.lerpColors(COLOR_SCAN, targetColor, verdictBlend);
      crystalMatRef.current.emissive.lerpColors(COLOR_SCAN, targetColor, verdictBlend);
      crystalMatRef.current.emissiveIntensity = 0.7 + verdictBlend * 1.1;
    }

    if (outerReticleMatRef.current) {
      outerReticleMatRef.current.color.lerpColors(COLOR_MUTED, targetColor, verdictBlend);
      outerReticleMatRef.current.emissive.lerpColors(COLOR_MUTED, targetColor, verdictBlend);
      outerReticleMatRef.current.emissiveIntensity = 0.45 + verdictBlend * 0.9;
    }
  });

  const verdictColor = comparisonMetrics.verdictColor;
  const isVerdictVisible = visualStage === 'verdict' || visualStage === 'assigned';
  const isInspectingOrBeyond = visualStage !== 'approach';

  return (
    <group>
      {/* 1. LEFT OPERAND ORB (Remains separate, never merges) */}
      <group ref={leftOrbGroupRef} position={[-2.15, 0.05, 0]}>
        <mesh geometry={orbShellGeo}>
          <meshPhysicalMaterial
            color="#041208"
            roughness={0.12}
            metalness={0.15}
            transmission={0.65}
            ior={1.48}
            thickness={1.6}
            specularIntensity={1.0}
            specularColor={
              isVerdictVisible ? verdictColor : '#38bdf8'
            }
            clearcoat={1.0}
            clearcoatRoughness={0.06}
            emissive="#00240d"
            emissiveIntensity={0.42}
            transparent
            opacity={0.96}
          />
        </mesh>
        <mesh geometry={orbCoreGeo}>
          <meshStandardMaterial
            color="#00ff66"
            emissive="#00ff66"
            emissiveIntensity={0.9}
            transparent
            opacity={0.38}
          />
        </mesh>
        <mesh ref={leftRingRef} geometry={orbRingGeo}>
          <meshBasicMaterial
            color={isVerdictVisible ? verdictColor : '#38bdf8'}
            transparent
            opacity={0.45}
          />
        </mesh>

        {leftOperand.name && (
          <Text
            position={[0, 1.05, 0.05]}
            fontSize={0.21}
            color="#86efac"
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.06}
            fontWeight="bold"
            renderOrder={90}
            material-depthTest={false}
          >
            {leftOperand.name}
          </Text>
        )}

        <Text
          position={[0, 0, 0.12]}
          fontSize={0.46}
          color="#ffffff"
          anchorX="center"
          anchorY="middle"
          fontWeight="bold"
          renderOrder={110}
          material-depthTest={false}
        >
          {comparisonMetrics.leftDisplay}
        </Text>
      </group>

      {/* 2. RIGHT OPERAND ORB (Remains separate, never merges) */}
      <group ref={rightOrbGroupRef} position={[2.15, 0.05, 0]}>
        <mesh geometry={orbShellGeo}>
          <meshPhysicalMaterial
            color="#041208"
            roughness={0.12}
            metalness={0.15}
            transmission={0.65}
            ior={1.48}
            thickness={1.6}
            specularIntensity={1.0}
            specularColor={
              isVerdictVisible ? verdictColor : '#38bdf8'
            }
            clearcoat={1.0}
            clearcoatRoughness={0.06}
            emissive="#00240d"
            emissiveIntensity={0.42}
            transparent
            opacity={0.96}
          />
        </mesh>
        <mesh geometry={orbCoreGeo}>
          <meshStandardMaterial
            color="#00ff66"
            emissive="#00ff66"
            emissiveIntensity={0.9}
            transparent
            opacity={0.38}
          />
        </mesh>
        <mesh ref={rightRingRef} geometry={orbRingGeo}>
          <meshBasicMaterial
            color={isVerdictVisible ? verdictColor : '#38bdf8'}
            transparent
            opacity={0.45}
          />
        </mesh>

        {rightOperand.name && (
          <Text
            position={[0, 1.05, 0.05]}
            fontSize={0.21}
            color="#86efac"
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.06}
            fontWeight="bold"
            renderOrder={90}
            material-depthTest={false}
          >
            {rightOperand.name}
          </Text>
        )}

        <Text
          position={[0, 0, 0.12]}
          fontSize={0.46}
          color="#ffffff"
          anchorX="center"
          anchorY="middle"
          fontWeight="bold"
          renderOrder={110}
          material-depthTest={false}
        >
          {comparisonMetrics.rightDisplay}
        </Text>
      </group>

      {/* 3. STATIONARY CENTRAL COMPARISON / INSPECTION POINT */}
      <group ref={reticleGroupRef} position={[0, 0.05, 0]}>
        {/* Outer precision sensor bezel */}
        <mesh ref={outerReticleRef} geometry={outerReticleGeo}>
          <meshStandardMaterial
            ref={outerReticleMatRef}
            color="#86efac"
            emissive="#86efac"
            emissiveIntensity={0.5}
            roughness={0.25}
            metalness={0.75}
            transparent
            opacity={0.9}
          />
        </mesh>

        {/* Inner counter-rotating reticle gimbal */}
        <mesh ref={innerReticleRef} geometry={innerReticleGeo}>
          <meshStandardMaterial
            color={isVerdictVisible ? verdictColor : '#38bdf8'}
            emissive={isVerdictVisible ? verdictColor : '#38bdf8'}
            emissiveIntensity={0.65}
            roughness={0.25}
            metalness={0.7}
            transparent
            opacity={0.75}
          />
        </mesh>

        {/* Top & bottom caliper arc brackets */}
        <mesh geometry={arcBracketGeo} rotation={[0, 0, Math.PI * 0.275]}>
          <meshBasicMaterial
            color={isVerdictVisible ? verdictColor : '#38bdf8'}
            transparent
            opacity={0.55}
          />
        </mesh>
        <mesh geometry={arcBracketGeo} rotation={[0, 0, Math.PI * 1.275]}>
          <meshBasicMaterial
            color={isVerdictVisible ? verdictColor : '#38bdf8'}
            transparent
            opacity={0.55}
          />
        </mesh>

        {/* Magnitude / Balance Caliper Bar (shows relative weight/equality visually) */}
        <group ref={balanceGroupRef}>
          <mesh geometry={balanceBarGeo} rotation={[0, 0, Math.PI / 2]}>
            <meshStandardMaterial
              color={isVerdictVisible ? verdictColor : '#38bdf8'}
              emissive={isVerdictVisible ? verdictColor : '#38bdf8'}
              emissiveIntensity={0.55}
              transparent
              opacity={0.5}
            />
          </mesh>
        </group>

        {/* Faceted Core Crystal */}
        <mesh ref={crystalRef} geometry={verdictCrystalGeo} position={[0, 0, -0.08]}>
          <meshStandardMaterial
            ref={crystalMatRef}
            color="#38bdf8"
            emissive="#38bdf8"
            emissiveIntensity={0.85}
            roughness={0.18}
            metalness={0.5}
            transparent
            opacity={0.55}
          />
        </mesh>

        {/* Comparison Operator Glyph */}
        <Text
          position={[0, isVerdictVisible ? 0.34 : 0, 0.18]}
          fontSize={isVerdictVisible ? 0.28 : 0.42}
          color={isVerdictVisible ? verdictColor : '#38bdf8'}
          anchorX="center"
          anchorY="middle"
          fontWeight="bold"
          renderOrder={120}
          material-depthTest={false}
        >
          {operator}
        </Text>

        {/* Diagnostic Reason Readout (communicates WHY TRUE/FALSE) */}
        {isInspectingOrBeyond && (
          <Text
            position={[0, -0.88, 0.12]}
            fontSize={0.16}
            color={isVerdictVisible ? verdictColor : '#7dd3fc'}
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.05}
            fontWeight="bold"
            renderOrder={115}
            material-depthTest={false}
          >
            {comparisonMetrics.reasonText}
          </Text>
        )}

        {/* Final Verdict Readout (Unboxed glowing text inside reticle) */}
        {isVerdictVisible && (
          <Text
            position={[0, -0.06, 0.22]}
            fontSize={0.34}
            color={verdictColor}
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.08}
            fontWeight="bold"
            renderOrder={130}
            material-depthTest={false}
          >
            {resultValue ? 'TRUE' : 'FALSE'}
          </Text>
        )}

        {/* Optional Target Variable Badge (revealed cleanly after verdict) */}
        {visualStage === 'assigned' && targetVariable?.name && (
          <group position={[0, 1.05, 0.12]}>
            <Text
              fontSize={0.21}
              color="#86efac"
              anchorX="center"
              anchorY="middle"
              letterSpacing={0.06}
              fontWeight="bold"
              renderOrder={130}
              material-depthTest={false}
            >
              {`${targetVariable.name} ← ${resultValue ? 'True' : 'False'}`}
            </Text>
          </group>
        )}
      </group>

      {/* 4. TELEMETRY SCAN BEAMS LINKING ORBS TO CENTRAL INSPECTION POINT */}
      <mesh
        ref={leftBeamRef}
        geometry={scanBeamGeo}
        position={[-0.78, 0.05, 0]}
        rotation={[0, 0, Math.PI / 2]}
        visible={false}
      >
        <meshBasicMaterial
          color={isVerdictVisible ? verdictColor : '#38bdf8'}
          transparent
          opacity={0.42}
        />
      </mesh>
      <mesh
        ref={rightBeamRef}
        geometry={scanBeamGeo}
        position={[0.78, 0.05, 0]}
        rotation={[0, 0, Math.PI / 2]}
        visible={false}
      >
        <meshBasicMaterial
          color={isVerdictVisible ? verdictColor : '#38bdf8'}
          transparent
          opacity={0.42}
        />
      </mesh>

      {/* Traveling scan packets */}
      <mesh ref={leftPulseRef} geometry={pulsePacketGeo} visible={false}>
        <meshBasicMaterial color="#38bdf8" />
      </mesh>
      <mesh ref={rightPulseRef} geometry={pulsePacketGeo} visible={false}>
        <meshBasicMaterial color="#38bdf8" />
      </mesh>
    </group>
  );
};
