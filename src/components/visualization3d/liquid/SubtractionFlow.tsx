import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { MotionController, MotionSample } from '../motion/MotionController';
import { MotionTimeline } from '../motion/MotionTimeline';
import { Easing } from '../motion/Easing';
import {
  clampDelta,
  setGroupVisibleByOpacity,
  setMaterialOpacity,
  setTextFillOpacity,
} from '../motion/MotionUtils';
import {
  SubtractionBlobRenderer,
  SubtractionBlobRendererHandle,
} from './SubtractionBlobRenderer';
import { OperandReference, OperationTargetVariable } from '../../../types';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';
import { formatVisualValue } from '../../../utils/formatVisualValue';

export interface SubtractionFlowProps {
  leftOperand: OperandReference;
  rightOperand: OperandReference;
  resultValue: unknown;
  targetVariable?: OperationTargetVariable | null;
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

export const SubtractionFlow: React.FC<SubtractionFlowProps> = ({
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
  const rendererRef = useRef<SubtractionBlobRendererHandle>(null);
  const timelineRef = useRef<MotionTimeline>(new MotionTimeline(6.2));
  const hasFinishedRef = useRef<boolean>(false);
  const ambientTimeRef = useRef<number>(0);

  const startPosA = useMemo(() => new THREE.Vector3(-1.65, 0.1, 0), []);
  const startPosB = useMemo(() => new THREE.Vector3(1.65, 0.1, 0), []);
  const targetCenter = useMemo(() => new THREE.Vector3(0, 0.1, 0), []);

  const extractionAxis = useMemo(
    () => new THREE.Vector3().subVectors(startPosB, startPosA).normalize(),
    [startPosA, startPosB]
  );

  const approachTarget = useMemo(
    () =>
      new THREE.Vector3(
        startPosA.x + 1.28 * extractionAxis.x,
        startPosA.y + 1.28 * extractionAxis.y,
        startPosA.z + 1.28 * extractionAxis.z
      ),
    [startPosA, extractionAxis]
  );

  const motionExtractor = useMemo(
    () =>
      new MotionController({
        from: startPosB,
        to: approachTarget,
        pathType: 'curved',
        lateralCurve: -0.08,
        arcHeight: 0.06,
        easing: 'controlledAcceleration',
      }),
    [startPosB, approachTarget]
  );

  const motionSourceCenter = useMemo(
    () =>
      new MotionController({
        from: startPosA,
        to: targetCenter,
        pathType: 'linear',
        easing: 'smootherstep',
      }),
    [startPosA, targetCenter]
  );

  const scratchRef = useRef({
    sampleExtr: createScratchSample(),
    sampleSrc: createScratchSample(),
    posExtractor: new THREE.Vector3(),
    posSource: new THREE.Vector3(),
    posExtracted: new THREE.Vector3(),
  });

  // Imperative refs (zero per-frame React state churn)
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

  const minusGroupRef = useRef<THREE.Group>(null);
  const minusBgMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const minusWireMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const minusTextRef = useRef<THREE.Object3D>(null);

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

  const rSource = 0.82;
  const rExtractor = 0.68;
  const rExtracted = 0.38;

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
    const materialize = Easing.smootherstep(pMat);

    const s = scratchRef.current;

    let extractorProgress = 0;
    if (p >= 0.28) {
      extractorProgress = Math.min(1.0, (p - 0.28) / (0.50 - 0.28));
    }
    motionExtractor.sampleInto(extractorProgress, s.sampleExtr);
    s.posExtractor.copy(s.sampleExtr.position);

    s.posSource.copy(startPosA);
    if (p >= 0.78) {
      const centerProgress = Math.min(1.0, (p - 0.78) / (0.90 - 0.78));
      motionSourceCenter.sampleInto(centerProgress, s.sampleSrc);
      s.posSource.copy(s.sampleSrc.position);
    }

    if (p < 0.28) {
      const floatA = Math.sin(time * 1.5) * 0.025 * materialize;
      const floatB = Math.sin(time * 1.5 + 1.2) * 0.025 * materialize;
      s.posSource.y += floatA;
      s.posExtractor.y += floatB;
    }

    s.posExtracted.copy(s.posSource);
    let extractedOpacity = 0.0;
    let neckStrength = 0.0;
    let sourceBulge = 0.0;
    let sourceStretchAxis = 1.0;
    let sourceSquashPerp = 1.0;

    if (p >= 0.46 && p < 0.68) {
      const pullProgress = (p - 0.46) / (0.68 - 0.46);
      extractedOpacity = Math.min(1.0, pullProgress * 2.2);
      sourceBulge = Math.sin(pullProgress * Math.PI) * 0.24;
      neckStrength = Math.sin(pullProgress * Math.PI) * 0.36;
      const pullDist = THREE.MathUtils.lerp(0.48, 0.95, Easing.easeInOutCubic(pullProgress));
      s.posExtracted.addScaledVector(extractionAxis, pullDist);
    } else if (p >= 0.68 && p < 0.76) {
      const detachProgress = (p - 0.68) / (0.76 - 0.68);
      extractedOpacity = 1.0;
      const detachDist = THREE.MathUtils.lerp(0.95, 1.22, detachProgress);
      s.posExtracted.addScaledVector(extractionAxis, detachDist);
      const osc = Math.sin(detachProgress * Math.PI * 3.5) * (1.0 - detachProgress) * 0.16;
      sourceStretchAxis = 1.0 + osc;
      sourceSquashPerp = 1.0 - osc * 0.5;
    } else if (p >= 0.76 && p < 0.88) {
      const dissipateProgress = (p - 0.76) / (0.88 - 0.76);
      extractedOpacity = Math.max(0, 1.0 - dissipateProgress);
      s.posExtracted.addScaledVector(extractionAxis, 1.22 + dissipateProgress * 0.2);
      const osc =
        Math.sin(dissipateProgress * Math.PI * 2.0) *
        Math.exp(-dissipateProgress * 3.5) *
        0.08;
      sourceStretchAxis = 1.0 + osc;
      sourceSquashPerp = 1.0 - osc * 0.5;
    }

    let extractorOpacity = 1.0;
    if (p >= 0.76) {
      extractorOpacity = Math.max(0, 1.0 - (p - 0.76) / (0.88 - 0.76));
    }

    if (rendererRef.current) {
      rendererRef.current.updateState(
        {
          sourcePos: s.posSource,
          sourceRadius: rSource,
          extractorPos: s.posExtractor,
          extractorRadius: rExtractor,
          extractorOpacity,
          extractedPos: s.posExtracted,
          extractedRadius: rExtracted,
          extractedOpacity,
          extractionAxis,
          neckStrength,
          sourceBulge,
          sourceStretchAxis,
          sourceSquashPerp,
          materialize,
        },
        time
      );
    }

    if (labelGroupARef.current) {
      labelGroupARef.current.position.copy(s.posSource);
    }
    if (labelGroupBRef.current) {
      labelGroupBRef.current.position.copy(s.posExtractor);
    }

    let vNameOp = 0;
    if (p < 0.28) {
      vNameOp = materialize;
    } else if (p < 0.42) {
      vNameOp = Math.max(0, 1.0 - (p - 0.28) / (0.42 - 0.28));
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

    let vValAOp = 0;
    if (p < 0.48) {
      vValAOp = materialize;
    } else if (p < 0.60) {
      vValAOp = Math.max(0, 1.0 - (p - 0.48) / (0.60 - 0.48));
    }
    if (setGroupVisibleByOpacity(valGroupARef.current, vValAOp)) {
      setMaterialOpacity(valBgMatARef.current, 0.55 * vValAOp);
      setTextFillOpacity(valTextARef.current, vValAOp);
    }

    let vValBOp = 0;
    if (p < 0.74) {
      vValBOp = materialize;
    } else if (p < 0.86) {
      vValBOp = Math.max(0, 1.0 - (p - 0.74) / (0.86 - 0.74));
    }
    if (setGroupVisibleByOpacity(valGroupBRef.current, vValBOp)) {
      setMaterialOpacity(valBgMatBRef.current, 0.55 * vValBOp);
      setTextFillOpacity(valTextBRef.current, vValBOp);
    }

    let mOp = 0;
    if (p >= 0.12 && p < 0.28) {
      mOp = Math.min(1.0, (p - 0.12) / 0.12);
    } else if (p >= 0.28 && p < 0.44) {
      mOp = Math.max(0, 1.0 - (p - 0.28) / (0.44 - 0.28));
    }
    if (setGroupVisibleByOpacity(minusGroupRef.current, mOp)) {
      minusGroupRef.current!.scale.setScalar(0.9 + mOp * 0.1);
      setMaterialOpacity(minusBgMatRef.current, 0.7 * mOp);
      setMaterialOpacity(minusWireMatRef.current, 0.3 * mOp);
      setTextFillOpacity(minusTextRef.current, mOp);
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
    if (targetVariable && targetVariable.name && p >= 0.94) {
      tNameOp = Easing.smootherstep(Math.min(1.0, (p - 0.94) / 0.05));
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
      <SubtractionBlobRenderer ref={rendererRef} tuning={tuning} />

      {/* Left Operand Label (Source Droplet x) */}
      <group ref={labelGroupARef} position={[-1.65, 0.1, 0]}>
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

        {/* Result Value */}
        <group
          position={[0, 0, 0.1]}
          userData={{
            semanticId: targetVariable?.id || 'expr:subtraction',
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
              fontSize={formattedResult.length > 3 ? 0.54 : 0.68}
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

        {targetVariable && targetVariable.name && (
          <group ref={targetGroupRef} position={[0, 1.45, 0.1]} visible={false}>
            <mesh position={[0, 0, -0.02]}>
              <planeGeometry
                args={[Math.max(0.6, targetVariable.name.length * 0.18 + 0.3), 0.32]}
              />
              <meshBasicMaterial ref={targetBgMatRef} color="#041209" transparent opacity={0} />
            </mesh>
            <mesh position={[0, 0, -0.01]}>
              <planeGeometry
                args={[Math.max(0.6, targetVariable.name.length * 0.18 + 0.3), 0.32]}
              />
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

      {/* Right Operand Label (Extractor Droplet y) */}
      <group ref={labelGroupBRef} position={[1.65, 0.1, 0]}>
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

      {/* Stationary Operator '-' */}
      <group position={[0, 0.1, 0.1]}>
        <group ref={minusGroupRef} visible={false}>
          <mesh position={[0, 0, -0.02]}>
            <circleGeometry args={[0.3, 32]} />
            <meshBasicMaterial ref={minusBgMatRef} color="#030c05" transparent opacity={0} />
          </mesh>
          <mesh position={[0, 0, -0.01]}>
            <circleGeometry args={[0.3, 32]} />
            <meshBasicMaterial
              ref={minusWireMatRef}
              color="#00ff66"
              wireframe
              transparent
              opacity={0}
            />
          </mesh>
          <Text
            ref={minusTextRef}
            fontSize={0.6}
            color="#00ff66"
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            fillOpacity={0}
            renderOrder={90}
            material-depthTest={false}
          >
            -
          </Text>
        </group>
      </group>
    </group>
  );
};
