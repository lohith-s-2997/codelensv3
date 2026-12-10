import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { MotionTimeline } from '../motion/MotionTimeline';
import { Easing } from '../motion/Easing';
import {
  clampDelta,
  setGroupVisibleByOpacity,
  setTextFillOpacity,
} from '../motion/MotionUtils';
import {
  DivisionBlobRenderer,
  DivisionBlobRendererHandle,
} from './DivisionBlobRenderer';
import { OperandReference } from '../../../types';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';
import { OperationTargetVariable } from '../../../types/visualization';
import { formatVisualValue } from '../../../utils/formatVisualValue';

export interface DivisionFlowProps {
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

function calculateAttractorPositions(count: number): THREE.Vector3[] {
  const center = new THREE.Vector3(-1.85, 0.1, 0);
  if (count <= 1) return [center.clone()];
  if (count === 2) {
    return [new THREE.Vector3(-1.85, 0.98, 0), new THREE.Vector3(-1.85, -0.78, 0)];
  }
  if (count === 3) {
    return [
      new THREE.Vector3(-1.85, 1.05, 0),
      new THREE.Vector3(-2.67, -0.38, 0),
      new THREE.Vector3(-1.03, -0.38, 0),
    ];
  }
  if (count === 4) {
    return [
      new THREE.Vector3(-1.85, 1.02, 0),
      new THREE.Vector3(-2.77, 0.1, 0),
      new THREE.Vector3(-0.93, 0.1, 0),
      new THREE.Vector3(-1.85, -0.82, 0),
    ];
  }
  const positions: THREE.Vector3[] = [];
  const radius = 1.05;
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    positions.push(
      new THREE.Vector3(
        center.x + Math.cos(angle) * radius,
        center.y + Math.sin(angle) * (radius * 0.9),
        0
      )
    );
  }
  return positions;
}

export const DivisionFlow: React.FC<DivisionFlowProps> = ({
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
  const rendererRef = useRef<DivisionBlobRendererHandle>(null);
  const timelineRef = useRef<MotionTimeline>(new MotionTimeline(7.0));
  const hasFinishedRef = useRef<boolean>(false);
  const ambientTimeRef = useRef<number>(0);

  const divisorCount = useMemo(() => {
    const num = Number(rightOperand.value);
    if (isNaN(num) || num === 0) return 1;
    return Math.min(8, Math.max(1, Math.abs(Math.round(num))));
  }, [rightOperand.value]);

  const daughterConservedRadius = useMemo(
    () => 0.85 / Math.cbrt(divisorCount),
    [divisorCount]
  );

  const parentStartPos = useMemo(() => new THREE.Vector3(-1.85, 0.1, 0), []);
  const divisorPos = useMemo(() => new THREE.Vector3(1.85, 0.1, 0), []);
  const stageCenter = useMemo(() => new THREE.Vector3(0, 0.1, 0), []);

  const attractorPositions = useMemo(
    () => calculateAttractorPositions(divisorCount),
    [divisorCount]
  );

  // Pre-allocated scratch buffers (zero per-frame allocations)
  const scratchRef = useRef({
    currentDivPos: new THREE.Vector3(),
    daughterPositions: Array.from({ length: 8 }, () => new THREE.Vector3()),
    daughterRadii: new Array<number>(8).fill(0),
    daughterOpacities: new Array<number>(8).fill(0),
    neckProgress: new Array<number>(8).fill(0),
  });

  // Imperative refs
  const daughterLabelRefs = useRef<(THREE.Group | null)[]>([]);
  const daughterTextRefs = useRef<(THREE.Object3D | null)[]>([]);
  const quotientLabelRef = useRef<THREE.Group>(null);
  const targetTextRef = useRef<THREE.Object3D>(null);
  const resultTextRef = useRef<THREE.Object3D>(null);

  const parentNameTextRef = useRef<THREE.Object3D>(null);
  const parentValTextRef = useRef<THREE.Object3D>(null);
  const divisorNameTextRef = useRef<THREE.Object3D>(null);
  const divisorValTextRef = useRef<THREE.Object3D>(null);
  const operatorTextRef = useRef<THREE.Object3D>(null);

  useEffect(() => {
    timelineRef.current.reset();
    hasFinishedRef.current = false;
  }, [replayKey, leftOperand, rightOperand, resultValue, targetVariable]);

  useEffect(() => {
    if (rendererRef.current) {
      rendererRef.current.updateTuning(tuning);
    }
  }, [tuning]);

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

    const pMat = Math.min(1.0, p / 0.12);
    const materialize = Easing.smootherstep(pMat);

    const s = scratchRef.current;
    s.currentDivPos.copy(divisorPos);
    if (p < 0.75) {
      s.currentDivPos.y += Math.sin(time * 1.5 + 1.2) * 0.025 * materialize;
    }

    let divisorPulse = 0;
    let attractorIntensity = 0;
    if (p >= 0.18 && p < 0.58) {
      const pPulse = Math.min(1.0, (p - 0.18) / 0.12);
      divisorPulse = Math.sin(pPulse * Math.PI);
      attractorIntensity = Easing.easeInOutCubic(Math.min(1.0, (p - 0.18) / 0.1));
      if (p > 0.48) {
        attractorIntensity *= 1.0 - (p - 0.48) / 0.1;
      }
    }

    const isPinched = p >= 0.56 ? 1.0 : 0.0;
    let pinchRecoil = 0;
    if (p >= 0.56 && p < 0.66) {
      const pPinch = (p - 0.56) / 0.1;
      pinchRecoil = Math.max(0, Math.exp(-pPinch * 5.0) * Math.sin(pPinch * Math.PI * 2.0));
    }

    let parentRadius = 0.85;
    let parentOpacity = materialize;
    if (p >= 0.26 && p < 0.56) {
      const pDeform = (p - 0.26) / 0.3;
      parentRadius = Math.max(0.01, 0.85 * (1.0 - Easing.easeInOutCubic(pDeform)));
      parentOpacity = Math.max(0, 1.0 - pDeform * 0.8);
    } else if (p >= 0.56) {
      parentRadius = 0.0;
      parentOpacity = 0.0;
    }

    const selectedIdx = 0;
    const selectedGlow =
      p >= 0.72 ? Easing.easeInOutCubic(Math.min(1.0, (p - 0.72) / 0.12)) : 0;
    const otherDaughterFade = p >= 0.74 ? Math.max(0, 1.0 - (p - 0.74) / 0.12) : 1.0;

    let divisorOpacity = materialize;
    if (p >= 0.74) {
      divisorOpacity = Math.max(0, 1.0 - (p - 0.74) / 0.12);
    }

    for (let i = 0; i < divisorCount; i++) {
      const attr = attractorPositions[i];
      const pos = s.daughterPositions[i];
      pos.copy(parentStartPos);
      let r = 0.001;
      let op = 0;
      let neckP = 0;

      if (p >= 0.26 && p < 0.56) {
        const pPull = Easing.easeInOutCubic((p - 0.26) / 0.3);
        pos.lerpVectors(parentStartPos, attr, pPull);
        r = daughterConservedRadius * Math.min(1.0, pPull * 1.15);
        op = materialize;
        neckP = pPull;
      } else if (p >= 0.56 && p < 0.74) {
        pos.copy(attr);
        if (p < 0.68) {
          const pRecoil = (p - 0.56) / 0.12;
          pos.y += Math.sin(pRecoil * Math.PI * 3.0) * Math.exp(-pRecoil * 3.5) * 0.035;
        }
        r = daughterConservedRadius;
        op = materialize;
        neckP = 1.0;
      } else if (p >= 0.74) {
        if (i === selectedIdx) {
          const pMove = Easing.easeInOutCubic(Math.min(1.0, (p - 0.74) / 0.16));
          pos.lerpVectors(attr, stageCenter, pMove);
          r = daughterConservedRadius;
          op = materialize;
        } else {
          pos.copy(attr);
          r = daughterConservedRadius;
          op = otherDaughterFade * materialize;
        }
        neckP = 1.0;
      }

      s.daughterRadii[i] = r;
      s.daughterOpacities[i] = op;
      s.neckProgress[i] = neckP;

      const labelRef = daughterLabelRefs.current[i];
      if (labelRef) {
        labelRef.position.set(pos.x, pos.y + 0.02, pos.z + 0.45);
      }
    }

    let fusionStrength = 0.42;
    if (p >= 0.26 && p < 0.56) {
      fusionStrength = THREE.MathUtils.lerp(0.42, 0.08, (p - 0.26) / 0.3);
    } else if (p >= 0.56) {
      fusionStrength = 0.0;
    }

    if (rendererRef.current) {
      rendererRef.current.updateState(
        {
          divisorCount,
          parentCenter: parentStartPos,
          parentRadius,
          parentOpacity,
          daughterPos: s.daughterPositions,
          daughterRadius: s.daughterRadii,
          daughterOpacity: s.daughterOpacities,
          neckProgress: s.neckProgress,
          isPinched,
          pinchRecoil,
          fusionStrength,
          divisorPos: s.currentDivPos,
          divisorRadius: 0.55,
          divisorOpacity,
          divisorPulse,
          attractorPos: attractorPositions,
          attractorIntensity,
          selectedDaughterIndex: selectedIdx,
          selectedGlow,
          materialize,
        },
        time
      );
    }

    let pNameOp = 0;
    let pValOp = 0;
    let dNameOp = 0;
    let dValOp = 0;
    let opOp = 0;

    if (p < 0.18) {
      pNameOp = materialize;
      pValOp = materialize;
      dNameOp = materialize;
      dValOp = materialize;
      opOp = materialize;
    } else if (p < 0.26) {
      pNameOp = Math.max(0, 1.0 - (p - 0.18) / 0.08);
      pValOp = 1.0;
      dNameOp = 1.0;
      dValOp = 1.0;
      opOp = 1.0;
    } else if (p < 0.4) {
      const pFadeOp = (p - 0.26) / 0.14;
      pValOp = Math.max(0, 1.0 - pFadeOp);
      opOp = Math.max(0, 1.0 - pFadeOp);
      dNameOp = 1.0;
      dValOp = 1.0;
    } else {
      dNameOp = divisorOpacity;
      dValOp = divisorOpacity;
    }

    setTextFillOpacity(parentNameTextRef.current, pNameOp);
    setTextFillOpacity(parentValTextRef.current, pValOp);
    setTextFillOpacity(divisorNameTextRef.current, dNameOp);
    setTextFillOpacity(divisorValTextRef.current, dValOp);
    setTextFillOpacity(operatorTextRef.current, opOp);

    let eqSharesOp = 0;
    if (p >= 0.63 && p < 0.74) {
      eqSharesOp = Easing.smoothstep(Math.min(1.0, (p - 0.63) / 0.07));
    } else if (p >= 0.74) {
      eqSharesOp = otherDaughterFade;
    }

    for (let i = 0; i < divisorCount; i++) {
      setGroupVisibleByOpacity(daughterLabelRefs.current[i], eqSharesOp);
      setTextFillOpacity(daughterTextRefs.current[i], eqSharesOp);
    }

    const resValOp =
      p >= 0.84 ? Easing.smoothstep(Math.min(1.0, (p - 0.84) / 0.08)) : 0;
    const tgtNameOp =
      p >= 0.84 && targetVariable
        ? Easing.smoothstep(Math.min(1.0, (p - 0.88) / 0.08))
        : 0;

    if (quotientLabelRef.current) {
      const selectedPos = s.daughterPositions[selectedIdx] || stageCenter;
      quotientLabelRef.current.position.set(selectedPos.x, selectedPos.y, selectedPos.z + 0.5);
      setGroupVisibleByOpacity(quotientLabelRef.current, resValOp);
      setTextFillOpacity(resultTextRef.current, resValOp);
      setTextFillOpacity(targetTextRef.current, tgtNameOp);
    }
  });

  return (
    <group>
      <DivisionBlobRenderer ref={rendererRef} tuning={tuning} />

      <group position={[-1.85, 0.1, 0]}>
        {leftOperand.name && (
          <Text
            ref={parentNameTextRef}
            position={[0, 0.95, 0.3]}
            fontSize={0.28}
            color="#00f3ff"
            anchorX="center"
            anchorY="middle"
            fillOpacity={0}
          >
            {leftOperand.name}
          </Text>
        )}
        <Text
          ref={parentValTextRef}
          position={[0, 0, 0.45]}
          fontSize={0.48}
          color="#00ff73"
          anchorX="center"
          anchorY="middle"
          fillOpacity={0}
        >
          {formatVisualValue(leftOperand.value)}
        </Text>
      </group>

      <group position={[0, 0.1, 0]}>
        <Text
          ref={operatorTextRef}
          position={[0, 0, 0.3]}
          fontSize={0.52}
          color="#ffffff"
          anchorX="center"
          anchorY="middle"
          fillOpacity={0}
        >
          ÷
        </Text>
      </group>

      <group position={[1.85, 0.1, 0]}>
        {rightOperand.name && (
          <Text
            ref={divisorNameTextRef}
            position={[0, 0.78, 0.3]}
            fontSize={0.26}
            color="#00f3ff"
            anchorX="center"
            anchorY="middle"
            fillOpacity={0}
          >
            {rightOperand.name}
          </Text>
        )}
        <Text
          ref={divisorValTextRef}
          position={[0, 0, 0.4]}
          fontSize={0.42}
          color="#00f3ff"
          anchorX="center"
          anchorY="middle"
          fillOpacity={0}
        >
          {formatVisualValue(rightOperand.value)}
        </Text>
      </group>

      {Array.from({ length: divisorCount }).map((_, i) => (
        <group
          key={`daughter-label-${i}`}
          ref={(el) => {
            daughterLabelRefs.current[i] = el;
          }}
          position={[-1.85, 0.1, 0]}
          visible={false}
        >
          <Text
            ref={(el) => {
              daughterTextRefs.current[i] = el;
            }}
            position={[0, 0, 0]}
            fontSize={0.34}
            color="#00ff73"
            anchorX="center"
            anchorY="middle"
            fillOpacity={0}
          >
            {formatVisualValue(resultValue)}
          </Text>
        </group>
      ))}

      <group ref={quotientLabelRef} position={[0, 0.1, 0]} visible={false}>
        {targetVariable && (
          <Text
            ref={targetTextRef}
            position={[0, 0.88, 0]}
            fontSize={0.32}
            color="#00f3ff"
            anchorX="center"
            anchorY="middle"
            fillOpacity={0}
          >
            {targetVariable.name}
          </Text>
        )}
        <Text
          ref={resultTextRef}
          position={[0, 0, 0]}
          fontSize={0.52}
          color="#00ff73"
          anchorX="center"
          anchorY="middle"
          fillOpacity={0}
        >
          {formatVisualValue(resultValue)}
        </Text>
      </group>
    </group>
  );
};
