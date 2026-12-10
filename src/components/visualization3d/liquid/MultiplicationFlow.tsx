import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { MotionTimeline } from '../motion/MotionTimeline';
import { Easing } from '../motion/Easing';
import {
  clampDelta,
  setGroupVisibleByOpacity,
  setMaterialOpacity,
  setTextFillOpacity,
} from '../motion/MotionUtils';
import {
  MultiplicationBlobRenderer,
  MultiplicationBlobRendererHandle,
} from './MultiplicationBlobRenderer';
import { OperandReference } from '../../../types';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';
import { OperationTargetVariable } from '../../../types/visualization';
import { formatVisualValue } from '../../../utils/formatVisualValue';

export interface MultiplicationFlowProps {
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

function calculateCopySpreadPositions(count: number): THREE.Vector3[] {
  const center = new THREE.Vector3(-1.85, 0.1, 0);
  if (count <= 1) return [center.clone()];
  if (count === 2) {
    return [new THREE.Vector3(-1.85, 0.68, 0), new THREE.Vector3(-1.85, -0.48, 0)];
  }
  if (count === 3) {
    return [
      new THREE.Vector3(-1.85, 0.95, 0),
      new THREE.Vector3(-2.55, -0.45, 0),
      new THREE.Vector3(-1.15, -0.45, 0),
    ];
  }
  if (count === 4) {
    return [
      new THREE.Vector3(-1.85, 1.05, 0),
      new THREE.Vector3(-2.65, 0.1, 0),
      new THREE.Vector3(-1.05, 0.1, 0),
      new THREE.Vector3(-1.85, -0.85, 0),
    ];
  }
  const positions: THREE.Vector3[] = [];
  const radius = 1.15;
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

export const MultiplicationFlow: React.FC<MultiplicationFlowProps> = ({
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
  const rendererRef = useRef<MultiplicationBlobRendererHandle>(null);
  const timelineRef = useRef<MotionTimeline>(new MotionTimeline(6.8));
  const hasFinishedRef = useRef<boolean>(false);
  const ambientTimeRef = useRef<number>(0);

  const copyCount = useMemo(() => {
    const num = Number(rightOperand.value);
    if (isNaN(num) || num < 1) return 1;
    return Math.min(8, Math.max(1, Math.round(num)));
  }, [rightOperand.value]);

  const startSourcePos = useMemo(() => new THREE.Vector3(-1.85, 0.1, 0), []);
  const multiplierPos = useMemo(() => new THREE.Vector3(1.85, 0.1, 0), []);
  const targetCenter = useMemo(() => new THREE.Vector3(0, 0.1, 0), []);

  const spreadPositions = useMemo(
    () => calculateCopySpreadPositions(copyCount),
    [copyCount]
  );

  // Pre-allocated scratch buffers (zero per-frame allocations)
  const scratchRef = useRef({
    currentMultPos: new THREE.Vector3(),
    copyPositions: Array.from({ length: 8 }, () => new THREE.Vector3()),
    copyRadii: new Array<number>(8).fill(0),
    copyOpacities: new Array<number>(8).fill(0),
  });

  // Imperative refs
  const copyLabelRefs = useRef<(THREE.Group | null)[]>([]);
  const copyBgMatRefs = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const copyValTextRefs = useRef<(THREE.Object3D | null)[]>([]);

  const sourceNameGroupRef = useRef<THREE.Group>(null);
  const sourceNameBgMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const sourceNameTextRef = useRef<THREE.Object3D>(null);

  const multiplierLabelRef = useRef<THREE.Group>(null);
  const multBgMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const multNameTextRef = useRef<THREE.Object3D>(null);
  const multValTextRef = useRef<THREE.Object3D>(null);

  const operatorLabelRef = useRef<THREE.Group>(null);
  const operatorTextRef = useRef<THREE.Object3D>(null);

  const resultLabelRef = useRef<THREE.Group>(null);
  const resultLensMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const resultTextRef = useRef<THREE.Object3D>(null);

  const targetLabelRef = useRef<THREE.Group>(null);
  const targetBgMatRef = useRef<THREE.MeshBasicMaterial>(null);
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
    s.currentMultPos.copy(multiplierPos);
    if (p < 0.68) {
      s.currentMultPos.y += Math.sin(time * 1.5 + 1.2) * 0.025 * materialize;
    }

    let multiplierPulse = 0;
    let buildupEnergy = 0;
    let sourceTremorX = 0;
    let sourceTremorY = 0;

    if (p >= 0.22 && p < 0.38) {
      const pCharge = (p - 0.22) / (0.38 - 0.22);
      multiplierPulse = Math.sin(pCharge * Math.PI * 3) * 0.5 + 0.5;
      buildupEnergy = pCharge;
      sourceTremorX = Math.sin(time * 36.0) * 0.025 * pCharge;
      sourceTremorY = Math.cos(time * 42.0) * 0.025 * pCharge;
    } else if (p >= 0.38 && p < 0.46) {
      buildupEnergy = 1.0 - (p - 0.38) / 0.08;
    }

    const baseRadius = 0.82;
    const finalRadius = 0.96;

    for (let i = 0; i < copyCount; i++) {
      const targetSpread = spreadPositions[i];
      const pos = s.copyPositions[i];
      pos.copy(startSourcePos);

      if (i === 0) {
        pos.x += sourceTremorX;
        pos.y += sourceTremorY;

        if (p < 0.38) {
          pos.y += Math.sin(time * 1.5) * 0.025 * materialize;
        } else if (p >= 0.38 && p < 0.52) {
          const t = Easing.easeInOutCubic((p - 0.38) / (0.52 - 0.38));
          pos.lerpVectors(startSourcePos, targetSpread, t);
        } else if (p >= 0.52 && p < 0.68) {
          pos.copy(targetSpread);
          pos.y += Math.sin(time * 1.4 + i * 0.8) * 0.015;
        } else if (p >= 0.68 && p < 0.82) {
          const t = Easing.easeInOutCubic((p - 0.68) / (0.82 - 0.68));
          pos.lerpVectors(targetSpread, targetCenter, t);
        } else {
          pos.copy(targetCenter);
        }

        s.copyRadii[i] = p >= 0.82 ? finalRadius : baseRadius;
        s.copyOpacities[i] = materialize;
      } else {
        let op = 0;
        if (p < 0.38) {
          pos.copy(startSourcePos);
          op = 0;
        } else if (p >= 0.38 && p < 0.52) {
          const pBurst = (p - 0.38) / (0.52 - 0.38);
          op = Math.min(1.0, pBurst / 0.35);
          const t = Easing.easeInOutCubic(pBurst);
          pos.lerpVectors(startSourcePos, targetSpread, t);
          pos.y += Math.sin(pBurst * Math.PI) * 0.22;
        } else if (p >= 0.52 && p < 0.68) {
          pos.copy(targetSpread);
          pos.y += Math.sin(time * 1.4 + i * 0.8) * 0.015;
          op = 1.0;
        } else if (p >= 0.68 && p < 0.82) {
          const pConv = (p - 0.68) / (0.82 - 0.68);
          const t = Easing.easeInOutCubic(pConv);
          pos.lerpVectors(targetSpread, targetCenter, t);
          op = 1.0 - Math.pow(pConv, 2.0);
        } else {
          pos.copy(targetCenter);
          op = 0;
        }

        s.copyRadii[i] = baseRadius;
        s.copyOpacities[i] = op;
      }
    }

    let fusionStrength = 0;
    if (p >= 0.78 && p < 0.88) {
      const pComp = (p - 0.78) / (0.88 - 0.78);
      fusionStrength = Math.sin(pComp * Math.PI) * 1.25;
    }

    let currentMultOpacity = materialize;
    if (p >= 0.68) {
      currentMultOpacity = Math.max(0, 1.0 - (p - 0.68) / (0.82 - 0.68));
    }

    if (rendererRef.current) {
      rendererRef.current.updateState(
        {
          copyCount,
          copyPos: s.copyPositions,
          copyRadius: s.copyRadii,
          copyOpacity: s.copyOpacities,
          fusionStrength,
          multiplierPos: s.currentMultPos,
          multiplierRadius: baseRadius,
          multiplierOpacity: currentMultOpacity,
          multiplierPulse,
          buildupEnergy,
          materialize,
        },
        time
      );
    }

    let sNameOp = 0;
    if (p < 0.22) {
      sNameOp = materialize;
    } else if (p < 0.34) {
      sNameOp = Math.max(0, 1.0 - (p - 0.22) / (0.34 - 0.22));
    }
    if (setGroupVisibleByOpacity(sourceNameGroupRef.current, sNameOp)) {
      setMaterialOpacity(sourceNameBgMatRef.current, sNameOp * 0.88);
      setTextFillOpacity(sourceNameTextRef.current, sNameOp);
    }

    let cValOp = 0;
    if (p < 0.68) {
      cValOp = materialize;
    } else if (p < 0.76) {
      cValOp = Math.max(0, 1.0 - (p - 0.68) / (0.76 - 0.68));
    }

    for (let i = 0; i < copyCount; i++) {
      const grp = copyLabelRefs.current[i];
      if (grp) {
        grp.position.copy(s.copyPositions[i]);
        const visible = s.copyOpacities[i] > 0.01 && cValOp > 0.01;
        grp.visible = visible;
        if (visible) {
          const op = cValOp * s.copyOpacities[i];
          setMaterialOpacity(copyBgMatRefs.current[i], op * 0.72);
          setTextFillOpacity(copyValTextRefs.current[i], op);
        }
      }
    }

    let mLabelOp = 0;
    if (p < 0.68) {
      mLabelOp = materialize;
    } else if (p < 0.78) {
      mLabelOp = Math.max(0, 1.0 - (p - 0.68) / (0.78 - 0.68));
    }
    if (multiplierLabelRef.current) {
      multiplierLabelRef.current.position.copy(s.currentMultPos);
      if (setGroupVisibleByOpacity(multiplierLabelRef.current, mLabelOp)) {
        setMaterialOpacity(multBgMatRef.current, mLabelOp * 0.88);
        setTextFillOpacity(multNameTextRef.current, mLabelOp);
        setTextFillOpacity(multValTextRef.current, mLabelOp);
      }
    }

    let opOp = 0;
    if (p >= 0.1 && p < 0.2) {
      opOp = (p - 0.1) / 0.1;
    } else if (p >= 0.2 && p < 0.64) {
      opOp = 1.0;
    } else if (p >= 0.64 && p < 0.72) {
      opOp = Math.max(0, 1.0 - (p - 0.64) / (0.72 - 0.64));
    }
    if (setGroupVisibleByOpacity(operatorLabelRef.current, opOp)) {
      setTextFillOpacity(operatorTextRef.current, opOp * 0.9);
    }

    const resText = p >= 0.9 ? Math.min(1.0, (p - 0.9) / 0.05) : 0;
    if (setGroupVisibleByOpacity(resultLabelRef.current, resText)) {
      resultLabelRef.current!.scale.setScalar(0.88 + resText * 0.12);
      setMaterialOpacity(resultLensMatRef.current, resText * 0.58);
      setTextFillOpacity(resultTextRef.current, resText);
    }

    const tgtOp = targetVariable && p >= 0.92 ? Math.min(1.0, (p - 0.92) / 0.05) : 0;
    if (setGroupVisibleByOpacity(targetLabelRef.current, tgtOp)) {
      setMaterialOpacity(targetBgMatRef.current, tgtOp * 0.9);
      setTextFillOpacity(targetTextRef.current, tgtOp);
    }
  });

  const sourceName = leftOperand?.name || '';
  const sourceValueStr = formatVisualValue(leftOperand?.value);
  const multiplierName = rightOperand?.name || '';
  const multiplierValueStr = formatVisualValue(rightOperand?.value);
  const resultStr = formatVisualValue(resultValue);

  return (
    <group>
      <MultiplicationBlobRenderer ref={rendererRef} tuning={tuning} />

      {/* Operator Glyph '×' */}
      <group ref={operatorLabelRef} position={[0, 0.1, 0.1]} visible={false}>
        <Text
          ref={operatorTextRef}
          fontSize={0.52}
          color="#00ff73"
          anchorX="center"
          anchorY="middle"
          fillOpacity={0}
        >
          ×
        </Text>
      </group>

      {/* Multiplier Controller Labels */}
      <group ref={multiplierLabelRef} position={[1.85, 0.1, 0]} visible={false}>
        {multiplierName && (
          <group position={[0, 1.35, 0.1]}>
            <mesh position={[0, 0, -0.01]}>
              <planeGeometry args={[Math.max(0.6, multiplierName.length * 0.18 + 0.3), 0.36]} />
              <meshBasicMaterial ref={multBgMatRef} color="#020804" transparent opacity={0} />
            </mesh>
            <Text
              ref={multNameTextRef}
              fontSize={0.24}
              color="#00f3ff"
              anchorX="center"
              anchorY="middle"
              fillOpacity={0}
            >
              {multiplierName}
            </Text>
          </group>
        )}

        <Text
          ref={multValTextRef}
          position={[0, 0, 0.2]}
          fontSize={0.56}
          color="#ffffff"
          anchorX="center"
          anchorY="middle"
          fillOpacity={0}
        >
          {multiplierValueStr}
        </Text>
      </group>

      {/* Replicated Copies Labels */}
      {Array.from({ length: copyCount }).map((_, i) => (
        <group
          key={i}
          ref={(el) => {
            copyLabelRefs.current[i] = el;
          }}
          position={[-1.85, 0.1, 0]}
          visible={false}
        >
          {i === 0 && sourceName && (
            <group ref={sourceNameGroupRef} position={[0, 1.35, 0.1]} visible={false}>
              <mesh position={[0, 0, -0.01]}>
                <planeGeometry args={[Math.max(0.6, sourceName.length * 0.18 + 0.3), 0.36]} />
                <meshBasicMaterial
                  ref={sourceNameBgMatRef}
                  color="#020804"
                  transparent
                  opacity={0}
                />
              </mesh>
              <Text
                ref={sourceNameTextRef}
                fontSize={0.24}
                color="#00ff73"
                anchorX="center"
                anchorY="middle"
                fillOpacity={0}
              >
                {sourceName}
              </Text>
            </group>
          )}

          <group position={[0, 0, 0.2]}>
            <mesh position={[0, 0, -0.01]}>
              <circleGeometry args={[0.42, 32]} />
              <meshBasicMaterial
                ref={(el) => {
                  copyBgMatRefs.current[i] = el;
                }}
                color="#020804"
                transparent
                opacity={0}
              />
            </mesh>
            <Text
              ref={(el) => {
                copyValTextRefs.current[i] = el;
              }}
              fontSize={0.52}
              color="#ffffff"
              anchorX="center"
              anchorY="middle"
              fillOpacity={0}
            >
              {sourceValueStr}
            </Text>
          </group>
        </group>
      ))}

      {/* Settled Result at Center [0, 0.1, 0] — circular contrast lens (zero rectangular box artifact) */}
      <group ref={resultLabelRef} position={[0, 0.1, 0.1]} visible={false}>
        <mesh position={[0, 0, -0.02]}>
          <circleGeometry args={[0.52, 32]} />
          <meshBasicMaterial ref={resultLensMatRef} color="#020804" transparent opacity={0} />
        </mesh>
        <Text
          ref={resultTextRef}
          position={[0, 0, 0.12]}
          fontSize={0.62}
          color="#ffffff"
          anchorX="center"
          anchorY="middle"
          fontWeight="bold"
          fillOpacity={0}
          renderOrder={120}
          material-depthTest={false}
        >
          {resultStr}
        </Text>
      </group>

      {/* Target Variable Assignment Badge */}
      {targetVariable && (
        <group ref={targetLabelRef} position={[0, 1.45, 0.1]} visible={false}>
          <mesh position={[0, 0, -0.01]}>
            <planeGeometry
              args={[Math.max(0.6, targetVariable.name.length * 0.18 + 0.3), 0.36]}
            />
            <meshBasicMaterial ref={targetBgMatRef} color="#020804" transparent opacity={0} />
          </mesh>
          <Text
            ref={targetTextRef}
            fontSize={0.26}
            color="#00ff73"
            anchorX="center"
            anchorY="middle"
            fillOpacity={0}
          >
            {targetVariable.name}
          </Text>
        </group>
      )}
    </group>
  );
};
