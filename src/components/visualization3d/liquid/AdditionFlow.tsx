import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { MotionController, MotionSample } from '../motion/MotionController';
import { MotionTimeline } from '../motion/MotionTimeline';
import { DeformationController } from '../motion/DeformationController';
import { Easing } from '../motion/Easing';
import {
  clampDelta,
  setGroupVisibleByOpacity,
  setMaterialOpacity,
  setTextFillOpacity,
} from '../motion/MotionUtils';
import { LiquidBlobRenderer, LiquidBlobRendererHandle } from './LiquidBlobRenderer';
import { OperandReference } from '../../../types';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';
import { formatVisualValue } from '../../../utils/formatVisualValue';

export interface AdditionTargetVariable {
  id: string;
  name: string;
}

export interface AdditionFlowProps {
  leftOperand: OperandReference;
  rightOperand: OperandReference;
  resultValue: unknown;
  targetVariable?: AdditionTargetVariable | null;
  onAnimationComplete?: () => void;
  replayKey?: number;
  tuning?: LiquidTuningConfig;
  isPlaying?: boolean;
  isPaused?: boolean;
  speed?: number;
  getProgress?: () => number;
}

function createScratchSample(): MotionSample {
  return {
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    stretch: new THREE.Vector3(1, 1, 1),
    rotation: new THREE.Quaternion(),
    tangent: new THREE.Vector3(),
  };
}

export const AdditionFlow: React.FC<AdditionFlowProps> = ({
  leftOperand,
  rightOperand,
  resultValue,
  targetVariable,
  onAnimationComplete,
  replayKey = 0,
  tuning = DEFAULT_LIQUID_TUNING,
  isPlaying = true,
  isPaused = false,
  speed = 1,
  getProgress,
}) => {
  const rendererRef = useRef<LiquidBlobRendererHandle>(null);
  const timelineRef = useRef<MotionTimeline>(new MotionTimeline(6.2));
  const hasFinishedRef = useRef<boolean>(false);
  const ambientTimeRef = useRef<number>(0);

  // Initial and Target Positions in 3D Space
  const startPosA = useMemo(() => new THREE.Vector3(-1.85, 0.1, 0), []);
  const startPosB = useMemo(() => new THREE.Vector3(1.85, 0.1, 0), []);
  const targetCenter = useMemo(() => new THREE.Vector3(0, 0.1, 0), []);

  // Pre-allocated scratch buffers for zero-GC useFrame execution
  const scratchRef = useRef({
    sampleA: createScratchSample(),
    sampleB: createScratchSample(),
    posA: new THREE.Vector3(),
    posB: new THREE.Vector3(),
    mergeAxis: new THREE.Vector3(1, 0, 0),
  });

  // Motion controllers for arbitrary 3D trajectories
  const motionA = useMemo(
    () =>
      new MotionController({
        from: startPosA,
        to: targetCenter,
        pathType: 'curved',
        lateralCurve: 0.1,
        arcHeight: 0.08,
        easing: 'controlledAcceleration',
      }),
    [startPosA, targetCenter]
  );

  const motionB = useMemo(
    () =>
      new MotionController({
        from: startPosB,
        to: targetCenter,
        pathType: 'curved',
        lateralCurve: -0.1,
        arcHeight: 0.08,
        easing: 'controlledAcceleration',
      }),
    [startPosB, targetCenter]
  );

  // Imperative 3D transform & opacity refs (zero per-frame React setState)
  const labelGroupARef = useRef<THREE.Group>(null);
  const labelGroupBRef = useRef<THREE.Group>(null);
  const nameGroupARef = useRef<THREE.Group>(null);
  const nameBgMatARef = useRef<THREE.MeshBasicMaterial>(null);
  const nameWireMatARef = useRef<THREE.MeshBasicMaterial>(null);
  const nameTextARef = useRef<THREE.Object3D>(null);

  const valGroupARef = useRef<THREE.Group>(null);
  const valBgMatARef = useRef<THREE.MeshBasicMaterial>(null);
  const valTextARef = useRef<THREE.Object3D>(null);

  const nameGroupBRef = useRef<THREE.Group>(null);
  const nameBgMatBRef = useRef<THREE.MeshBasicMaterial>(null);
  const nameWireMatBRef = useRef<THREE.MeshBasicMaterial>(null);
  const nameTextBRef = useRef<THREE.Object3D>(null);

  const valGroupBRef = useRef<THREE.Group>(null);
  const valBgMatBRef = useRef<THREE.MeshBasicMaterial>(null);
  const valTextBRef = useRef<THREE.Object3D>(null);

  const plusGroupRef = useRef<THREE.Group>(null);
  const plusBgMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const plusWireMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const plusTextRef = useRef<THREE.Object3D>(null);

  const resultGlowMeshRef = useRef<THREE.Mesh>(null);
  const resultGlowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const resultContentGroupRef = useRef<THREE.Group>(null);
  const resultBgMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const resultTextRef = useRef<THREE.Object3D>(null);

  const targetGroupRef = useRef<THREE.Group>(null);
  const targetBgMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const targetWireMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const targetTextRef = useRef<THREE.Object3D>(null);

  useEffect(() => {
    timelineRef.current.reset();
    hasFinishedRef.current = false;
  }, [replayKey, leftOperand, rightOperand, resultValue, targetVariable]);

  useEffect(() => {
    if (rendererRef.current) {
      rendererRef.current.updateTuning(tuning);
    }
  }, [tuning]);

  const r0 = 0.82;
  const finalRadius = useMemo(
    () => DeformationController.calculateVolumePreservedRadius(r0, r0),
    [r0]
  );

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
    const time = ambientTimeRef.current;

    const pMat = timeline.getPhaseProgress('materialize');
    const pRest = timeline.getPhaseProgress('rest');
    const materialize = Easing.smootherstep(pMat);

    let trajectoryProgress = 0;
    if (p >= 0.26) {
      trajectoryProgress = Math.min(1.0, (p - 0.26) / (0.78 - 0.26));
    }

    const s = scratchRef.current;
    motionA.sampleInto(trajectoryProgress, s.sampleA);
    motionB.sampleInto(trajectoryProgress, s.sampleB);
    s.posA.copy(s.sampleA.position);
    s.posB.copy(s.sampleB.position);

    if (trajectoryProgress < 0.05) {
      const floatA = Math.sin(time * 1.5) * 0.025 * materialize;
      const floatB = Math.sin(time * 1.5 + 1.2) * 0.025 * materialize;
      s.posA.y += floatA;
      s.posB.y += floatB;
    }

    DeformationController.calculateMergeAxisInto(s.posA, s.posB, s.mergeAxis);
    const currentDist = s.posA.distanceTo(s.posB);

    let stretchAlongAxis = 1.0;
    let squashPerpAxis = 1.0;
    let facingBulgeA = 0.0;
    let facingBulgeB = 0.0;
    let mergeStrength = 0.0;
    let currentRadius = r0;

    if (p >= 0.26 && p < 0.52) {
      const bulges = DeformationController.calculatePreContactBulge(
        currentDist,
        r0,
        r0,
        tuning
      );
      facingBulgeA = bulges.facingBulgeA;
      facingBulgeB = bulges.facingBulgeB;
    }

    if (p >= 0.52 && p < 0.78) {
      const mergeProgress = (p - 0.52) / (0.78 - 0.52);
      const neck = DeformationController.calculateDynamicNeck(
        currentDist,
        mergeProgress,
        r0,
        r0,
        tuning
      );
      mergeStrength = neck.neckStrength;
      const volProgress = Easing.smootherstep(mergeProgress);
      currentRadius = THREE.MathUtils.lerp(r0, finalRadius, volProgress);
    }

    if (p >= 0.78) {
      mergeStrength = 1.25;
      currentRadius = finalRadius;
      if (p < 0.92) {
        const settleProgress = (p - 0.78) / (0.92 - 0.78);
        const osc = DeformationController.calculatePostMergeOscillation(settleProgress, tuning);
        stretchAlongAxis = osc.stretchAlongAxis;
        squashPerpAxis = osc.squashPerpAxis;
      }
    }

    if (rendererRef.current) {
      rendererRef.current.updateState(
        {
          blob1Pos: s.posA,
          blob1Radius: currentRadius,
          blob2Pos: s.posB,
          blob2Radius: currentRadius,
          mergeAxis: s.mergeAxis,
          stretchAlongAxis,
          squashPerpAxis,
          facingBulgeA,
          facingBulgeB,
          mergeStrength,
          materialize,
        },
        time
      );
    }

    if (labelGroupARef.current) {
      labelGroupARef.current.position.copy(s.posA);
    }
    if (labelGroupBRef.current) {
      labelGroupBRef.current.position.copy(s.posB);
    }

    // Imperative opacity & visibility updates (zero React re-renders)
    let vNameOp = 0;
    if (p < 0.28) {
      vNameOp = materialize;
    } else if (p < 0.44) {
      vNameOp = Math.max(0, 1.0 - (p - 0.28) / (0.44 - 0.28));
    }

    if (setGroupVisibleByOpacity(nameGroupARef.current, vNameOp)) {
      setMaterialOpacity(nameBgMatARef.current, 0.85 * vNameOp);
      setMaterialOpacity(nameWireMatARef.current, 0.35 * vNameOp);
      setTextFillOpacity(nameTextARef.current, vNameOp);
    }
    if (setGroupVisibleByOpacity(nameGroupBRef.current, vNameOp)) {
      setMaterialOpacity(nameBgMatBRef.current, 0.85 * vNameOp);
      setMaterialOpacity(nameWireMatBRef.current, 0.35 * vNameOp);
      setTextFillOpacity(nameTextBRef.current, vNameOp);
    }

    let vValOp = 0;
    if (p < 0.44) {
      vValOp = materialize;
    } else if (p < 0.54) {
      vValOp = Math.max(0, 1.0 - (p - 0.44) / (0.54 - 0.44));
    }

    if (setGroupVisibleByOpacity(valGroupARef.current, vValOp)) {
      setMaterialOpacity(valBgMatARef.current, 0.55 * vValOp);
      setTextFillOpacity(valTextARef.current, vValOp);
    }
    if (setGroupVisibleByOpacity(valGroupBRef.current, vValOp)) {
      setMaterialOpacity(valBgMatBRef.current, 0.55 * vValOp);
      setTextFillOpacity(valTextBRef.current, vValOp);
    }

    let pOp = 0;
    if (p >= 0.14 && p < 0.26) {
      pOp = pRest;
    } else if (p >= 0.26 && p < 0.48) {
      pOp = 1.0;
    } else if (p >= 0.48 && p < 0.54) {
      pOp = Math.max(0, 1.0 - (p - 0.48) / (0.54 - 0.48));
    }

    if (setGroupVisibleByOpacity(plusGroupRef.current, pOp)) {
      plusGroupRef.current!.scale.setScalar(0.9 + pOp * 0.1);
      setMaterialOpacity(plusBgMatRef.current, 0.7 * pOp);
      setMaterialOpacity(plusWireMatRef.current, 0.3 * pOp);
      setTextFillOpacity(plusTextRef.current, pOp);
    }

    const resGlow = p >= 0.88 ? Math.min(1.0, (p - 0.88) / 0.05) : 0;
    const resText = p >= 0.91 ? Math.min(1.0, (p - 0.91) / 0.04) : 0;

    if (setGroupVisibleByOpacity(resultGlowMeshRef.current, resGlow)) {
      setMaterialOpacity(resultGlowMatRef.current, 0.12 * resGlow);
    }
    if (setGroupVisibleByOpacity(resultContentGroupRef.current, resText)) {
      resultContentGroupRef.current!.scale.setScalar(0.88 + resText * 0.12);
      setMaterialOpacity(resultBgMatRef.current, 0.65 * resText);
      setTextFillOpacity(resultTextRef.current, resText);
    }

    let tNameOp = 0;
    if (targetVariable && targetVariable.name && p >= 0.95) {
      tNameOp = Easing.smootherstep(Math.min(1.0, (p - 0.95) / 0.05));
    }
    if (setGroupVisibleByOpacity(targetGroupRef.current, tNameOp)) {
      targetGroupRef.current!.scale.setScalar(0.92 + tNameOp * 0.08);
      setMaterialOpacity(targetBgMatRef.current, 0.85 * tNameOp);
      setMaterialOpacity(targetWireMatRef.current, 0.45 * tNameOp);
      setTextFillOpacity(targetTextRef.current, tNameOp);
    }
  });

  const formattedNameA = leftOperand.name || '';
  const formattedValA = formatVisualValue(leftOperand.value);
  const formattedNameB = rightOperand.name || '';
  const formattedValB = formatVisualValue(rightOperand.value);
  const formattedResult = formatVisualValue(resultValue);

  return (
    <group>
      <LiquidBlobRenderer ref={rendererRef} tuning={tuning} />

      {/* Left Operand Label */}
      <group ref={labelGroupARef} position={[-1.85, 0.1, 0]}>
        {formattedNameA && (
          <group ref={nameGroupARef} position={[0, 1.35, 0]} visible={false}>
            <mesh position={[0, 0, -0.02]}>
              <planeGeometry args={[Math.max(0.6, formattedNameA.length * 0.18 + 0.3), 0.32]} />
              <meshBasicMaterial ref={nameBgMatARef} color="#041209" transparent opacity={0} />
            </mesh>
            <mesh position={[0, 0, -0.01]}>
              <planeGeometry args={[Math.max(0.6, formattedNameA.length * 0.18 + 0.3), 0.32]} />
              <meshBasicMaterial
                ref={nameWireMatARef}
                color="#00ff66"
                wireframe
                transparent
                opacity={0}
              />
            </mesh>
            <Text
              ref={nameTextARef}
              fontSize={0.22}
              color="#86efac"
              anchorX="center"
              anchorY="middle"
              letterSpacing={0.06}
              fontWeight="bold"
              fillOpacity={0}
              renderOrder={60}
              material-depthTest={false}
            >
              {formattedNameA}
            </Text>
          </group>
        )}

        <group ref={valGroupARef} position={[0, 0, 0.1]} visible={false}>
          <mesh position={[0, 0, -0.02]}>
            <circleGeometry args={[0.42, 32]} />
            <meshBasicMaterial ref={valBgMatARef} color="#020804" transparent opacity={0} />
          </mesh>
          <Text
            ref={valTextARef}
            fontSize={0.52}
            color="#ffffff"
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.02}
            fillOpacity={0}
            renderOrder={100}
            material-depthTest={false}
          >
            {formattedValA}
          </Text>
        </group>
      </group>

      {/* Right Operand Label */}
      <group ref={labelGroupBRef} position={[1.85, 0.1, 0]}>
        {formattedNameB && (
          <group ref={nameGroupBRef} position={[0, 1.35, 0]} visible={false}>
            <mesh position={[0, 0, -0.02]}>
              <planeGeometry args={[Math.max(0.6, formattedNameB.length * 0.18 + 0.3), 0.32]} />
              <meshBasicMaterial ref={nameBgMatBRef} color="#041209" transparent opacity={0} />
            </mesh>
            <mesh position={[0, 0, -0.01]}>
              <planeGeometry args={[Math.max(0.6, formattedNameB.length * 0.18 + 0.3), 0.32]} />
              <meshBasicMaterial
                ref={nameWireMatBRef}
                color="#00ff66"
                wireframe
                transparent
                opacity={0}
              />
            </mesh>
            <Text
              ref={nameTextBRef}
              fontSize={0.22}
              color="#86efac"
              anchorX="center"
              anchorY="middle"
              letterSpacing={0.06}
              fontWeight="bold"
              fillOpacity={0}
              renderOrder={60}
              material-depthTest={false}
            >
              {formattedNameB}
            </Text>
          </group>
        )}

        <group ref={valGroupBRef} position={[0, 0, 0.1]} visible={false}>
          <mesh position={[0, 0, -0.02]}>
            <circleGeometry args={[0.42, 32]} />
            <meshBasicMaterial ref={valBgMatBRef} color="#020804" transparent opacity={0} />
          </mesh>
          <Text
            ref={valTextBRef}
            fontSize={0.52}
            color="#ffffff"
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.02}
            fillOpacity={0}
            renderOrder={100}
            material-depthTest={false}
          >
            {formattedValB}
          </Text>
        </group>
      </group>

      {/* Semantic Operator '+' */}
      <group position={[0, 0.1, 0.1]}>
        <group ref={plusGroupRef} visible={false}>
          <mesh position={[0, 0, -0.02]}>
            <circleGeometry args={[0.3, 32]} />
            <meshBasicMaterial ref={plusBgMatRef} color="#030c05" transparent opacity={0} />
          </mesh>
          <mesh position={[0, 0, -0.01]}>
            <circleGeometry args={[0.3, 32]} />
            <meshBasicMaterial
              ref={plusWireMatRef}
              color="#00ff66"
              wireframe
              transparent
              opacity={0}
            />
          </mesh>
          <Text
            ref={plusTextRef}
            fontSize={0.55}
            color="#00ff66"
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            fillOpacity={0}
            renderOrder={90}
            material-depthTest={false}
          >
            +
          </Text>
        </group>
      </group>

      {/* Settled Result Value */}
      <group
        position={[0, 0.1, 0.1]}
        userData={{
          semanticId: targetVariable?.id || 'expr:addition',
          variableName: targetVariable?.name,
          value: resultValue,
        }}
      >
        <mesh ref={resultGlowMeshRef} position={[0, 0, -0.04]} visible={false}>
          <circleGeometry args={[0.55, 32]} />
          <meshBasicMaterial ref={resultGlowMatRef} color="#00ff66" transparent opacity={0} />
        </mesh>

        <group ref={resultContentGroupRef} visible={false}>
          <mesh position={[0, 0, -0.02]}>
            <circleGeometry args={[0.52, 32]} />
            <meshBasicMaterial ref={resultBgMatRef} color="#020804" transparent opacity={0} />
          </mesh>
          <Text
            ref={resultTextRef}
            fontSize={0.68}
            color="#ffffff"
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.02}
            fillOpacity={0}
            renderOrder={120}
            material-depthTest={false}
          >
            {formattedResult}
          </Text>
        </group>
      </group>

      {/* Target Variable Label */}
      {targetVariable && targetVariable.name && (
        <group ref={targetGroupRef} position={[0, 1.45, 0.1]} visible={false}>
          <mesh position={[0, 0, -0.02]}>
            <planeGeometry args={[Math.max(0.6, targetVariable.name.length * 0.18 + 0.3), 0.32]} />
            <meshBasicMaterial ref={targetBgMatRef} color="#041209" transparent opacity={0} />
          </mesh>
          <mesh position={[0, 0, -0.01]}>
            <planeGeometry args={[Math.max(0.6, targetVariable.name.length * 0.18 + 0.3), 0.32]} />
            <meshBasicMaterial
              ref={targetWireMatRef}
              color="#00ff66"
              wireframe
              transparent
              opacity={0}
            />
          </mesh>
          <Text
            ref={targetTextRef}
            fontSize={0.24}
            color="#86efac"
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.06}
            fontWeight="bold"
            fillOpacity={0}
            renderOrder={70}
            material-depthTest={false}
          >
            {targetVariable.name}
          </Text>
        </group>
      )}
    </group>
  );
};
