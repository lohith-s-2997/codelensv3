import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { BooleanOperandState, BooleanOperator } from '../../../types';
import { OperationTargetVariable } from '../../../types/visualization';
import { MotionTimeline } from '../motion/MotionTimeline';
import { Easing } from '../motion/Easing';
import { formatVisualValue } from '../../../utils/formatVisualValue';
import { clampDelta, clamp01 } from '../motion/MotionUtils';

export interface BooleanFlowProps {
  operator: BooleanOperator;
  operands: BooleanOperandState[];
  resultValue: any;
  resultTruthiness: boolean;
  shortCircuited: boolean;
  decidingOperandIndex?: number;
  targetVariable?: OperationTargetVariable | null;
  replayKey?: number;
  isPlaying?: boolean;
  isPaused?: boolean;
  speed?: number;
  getProgress?: () => number;
  onAnimationComplete?: () => void;
}

// Shared static geometries
const inputOrbGeo = new THREE.SphereGeometry(0.46, 36, 36);
const inputCoreGeo = new THREE.SphereGeometry(0.22, 24, 24);
const inputRingGeo = new THREE.TorusGeometry(0.54, 0.014, 10, 48);
const outputOrbGeo = new THREE.SphereGeometry(0.66, 48, 48);
const outputCoreGeo = new THREE.SphereGeometry(0.32, 32, 32);
const outputRingGeo = new THREE.TorusGeometry(0.75, 0.018, 12, 64);
const andGateHexGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.14, 6);
const orGateDiamondGeo = new THREE.CylinderGeometry(0.54, 0.54, 0.14, 4);
const notGatePrismGeo = new THREE.OctahedronGeometry(0.42, 0);
const gateRingOuterGeo = new THREE.TorusGeometry(0.64, 0.02, 12, 56);
const gateRingInnerGeo = new THREE.TorusGeometry(0.44, 0.016, 12, 48);
const pulseSphereGeo = new THREE.SphereGeometry(0.08, 16, 16);

interface OperandTrackLayout {
  operand: BooleanOperandState;
  position: THREE.Vector3;
  curve: THREE.CatmullRomCurve3;
  tubeGeo: THREE.TubeGeometry;
  evalStart: number;
  evalEnd: number;
}

export const BooleanFlow: React.FC<BooleanFlowProps> = ({
  operator,
  operands,
  resultValue,
  resultTruthiness,
  shortCircuited,
  decidingOperandIndex,
  targetVariable,
  replayKey = 0,
  isPlaying = true,
  isPaused = false,
  speed = 1,
  getProgress,
  onAnimationComplete,
}) => {
  const timelineRef = useRef<MotionTimeline>(new MotionTimeline(4.4));
  const hasFinishedRef = useRef<boolean>(false);
  const ambientTimeRef = useRef<number>(0);

  // Discrete phase state avoids React churn on every frame while updating text labels cleanly
  const [progressStage, setProgressStage] = useState<number>(0);
  const lastStageRef = useRef<number>(0);

  // Refs for smooth 60fps imperative updates
  const gateGroupRef = useRef<THREE.Group>(null);
  const gateOuterRingRef = useRef<THREE.Mesh>(null);
  const gateInnerRingRef = useRef<THREE.Mesh>(null);
  const notCoreRef = useRef<THREE.Mesh>(null);
  const outputOrbGroupRef = useRef<THREE.Group>(null);
  const outputRingRef = useRef<THREE.Mesh>(null);
  const outputPulseRef = useRef<THREE.Mesh>(null);
  const inputPulseRefs = useRef<(THREE.Mesh | null)[]>([]);
  const inputOrbRefs = useRef<(THREE.Group | null)[]>([]);

  const gatePos = useMemo(() => new THREE.Vector3(0, 0.08, 0), []);
  const outputPos = useMemo(() => new THREE.Vector3(2.05, 0.08, 0), []);

  // Build operand tracks + strictly sequential evaluation windows
  const tracks = useMemo<OperandTrackLayout[]>(() => {
    const count = Math.max(1, operands.length);
    const evaluatedCount = operands.filter((o) => o.evaluated).length || 1;
    const totalEvalSpan = operator === 'not' ? 0.34 : shortCircuited ? 0.34 : 0.56;
    const windowStart = 0.12;
    const sliceWidth = totalEvalSpan / evaluatedCount;

    // Order evaluated slots deterministically by evaluationOrder -> index
    const evalOrderMap = new Map<number, number>();
    const evaluatedSorted = operands
      .filter((o) => o.evaluated)
      .sort((a, b) => (a.evaluationOrder ?? a.index) - (b.evaluationOrder ?? b.index));
    evaluatedSorted.forEach((op, slotIdx) => {
      evalOrderMap.set(op.index, slotIdx);
    });

    return operands.map((op, idx) => {
      let y = 0.08;
      if (count === 2) {
        y = idx === 0 ? 0.82 : -0.66;
      } else if (count > 2) {
        const span = Math.min(2.0, (count - 1) * 0.78);
        y = 0.08 + span / 2 - (idx / (count - 1)) * span;
      }

      const startVec = new THREE.Vector3(operator === 'not' ? -1.95 : -2.15, y, 0);
      const midVec = new THREE.Vector3(
        operator === 'not' ? -0.98 : -1.05,
        THREE.MathUtils.lerp(y, gatePos.y, 0.38),
        0
      );
      const endVec = new THREE.Vector3(gatePos.x - 0.52, THREE.MathUtils.lerp(y, gatePos.y, 0.78), 0);

      const curve = new THREE.CatmullRomCurve3([startVec, midVec, endVec]);
      const tubeGeo = new THREE.TubeGeometry(curve, 28, op.skipped ? 0.015 : 0.024, 8, false);

      const slot = evalOrderMap.get(op.index);
      const evalStart = slot !== undefined ? windowStart + slot * sliceWidth : 1.0;
      const evalEnd = slot !== undefined ? evalStart + sliceWidth * 0.92 : 1.0;

      return {
        operand: op,
        position: startVec,
        curve,
        tubeGeo,
        evalStart,
        evalEnd,
      };
    });
  }, [operands, operator, shortCircuited, gatePos]);

  // Output conduit curve + tube geometry
  const outputConduit = useMemo(() => {
    const start = new THREE.Vector3(gatePos.x + 0.54, gatePos.y, 0);
    const mid = new THREE.Vector3(1.1, gatePos.y, 0);
    const end = new THREE.Vector3(outputPos.x - 0.68, outputPos.y, 0);
    const curve = new THREE.CatmullRomCurve3([start, mid, end]);
    const tubeGeo = new THREE.TubeGeometry(curve, 20, 0.028, 8, false);
    return { curve, tubeGeo };
  }, [gatePos, outputPos]);

  // Dispose procedurally created geometries cleanly on unmount or re-compute
  useEffect(() => {
    return () => {
      tracks.forEach((tr) => tr.tubeGeo.dispose());
    };
  }, [tracks]);

  useEffect(() => {
    return () => {
      outputConduit.tubeGeo.dispose();
    };
  }, [outputConduit]);

  useEffect(() => {
    timelineRef.current.reset();
    hasFinishedRef.current = false;
    lastStageRef.current = 0;
    setProgressStage(0);
  }, [replayKey, operator, operands, resultValue, shortCircuited, targetVariable]);

  // Threshold when gate resolves (earlier if short-circuited or unary NOT)
  const gateResolveAt = operator === 'not' ? 0.46 : shortCircuited ? 0.46 : 0.68;
  const outputRevealAt = operator === 'not' ? 0.72 : shortCircuited ? 0.68 : 0.78;

  // Pre-allocated vector to avoid per-frame allocations inside useFrame
  const tempVec = useMemo(() => new THREE.Vector3(), []);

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

    // Quantize milestone stage for labels:
    // 0: initial materialize
    // 1..N: active operand step
    // 10: gate resolved / short-circuit locked
    // 20: output value revealed
    // 30: target variable assigned
    let stage = 0;
    if (p >= 0.88 && targetVariable?.name) {
      stage = 30;
    } else if (p >= outputRevealAt) {
      stage = 20;
    } else if (p >= gateResolveAt) {
      stage = 10;
    } else {
      for (let i = 0; i < tracks.length; i++) {
        if (tracks[i].operand.evaluated && p >= tracks[i].evalStart) {
          stage = i + 1;
        }
      }
    }
    if (stage !== lastStageRef.current) {
      lastStageRef.current = stage;
      setProgressStage(stage);
    }

    // 1. Update Input Orbs & Traveling Conduit Pulses (evaluated ONLY; skipped never pulse)
    const matScale = Easing.smootherstep(clamp01(p / 0.12));

    tracks.forEach((tr, idx) => {
      const orbGroup = inputOrbRefs.current[idx];
      const pulseMesh = inputPulseRefs.current[idx];

      if (orbGroup) {
        const hover = tr.operand.skipped ? 0 : Math.sin(t * 1.7 + idx * 1.1) * 0.025;
        orbGroup.position.set(tr.position.x, tr.position.y + hover, tr.position.z);

        let focusBoost = 1.0;
        if (tr.operand.evaluated && p >= tr.evalStart && p <= tr.evalEnd + 0.08) {
          focusBoost = 1.08;
        } else if (tr.operand.skipped) {
          focusBoost = 0.86;
        }
        orbGroup.scale.setScalar(Math.max(0.001, matScale * focusBoost));
      }

      if (pulseMesh) {
        // Strictly never animate skipped operands!
        const isTraveling =
          tr.operand.evaluated && p >= tr.evalStart && p <= tr.evalEnd;
        pulseMesh.visible = isTraveling;
        if (isTraveling) {
          const u = Easing.smootherstep(
            clamp01((p - tr.evalStart) / (tr.evalEnd - tr.evalStart))
          );
          tr.curve.getPointAt(u, tempVec);
          pulseMesh.position.copy(tempVec);
        }
      }
    });

    // 2. Central Logic Gate Motion (NOT performs controlled 180-deg phase inversion)
    if (gateOuterRingRef.current) {
      gateOuterRingRef.current.rotation.z = t * (p >= gateResolveAt ? 1.1 : 0.4);
    }
    if (gateInnerRingRef.current) {
      gateInnerRingRef.current.rotation.z = -t * (p >= gateResolveAt ? 1.5 : 0.6);
    }
    if (notCoreRef.current && operator === 'not') {
      const invProgress = Easing.smootherstep(clamp01((p - 0.36) / 0.28));
      notCoreRef.current.rotation.y = invProgress * Math.PI + t * 0.3;
      notCoreRef.current.rotation.z = invProgress * Math.PI;
    }

    // 3. Output Conduit Pulse (from gateResolveAt to outputRevealAt)
    if (outputPulseRef.current) {
      const outTravel = p >= gateResolveAt && p <= outputRevealAt;
      outputPulseRef.current.visible = outTravel;
      if (outTravel) {
        const u = Easing.smootherstep(
          clamp01((p - gateResolveAt) / (outputRevealAt - gateResolveAt))
        );
        outputConduit.curve.getPointAt(u, tempVec);
        outputPulseRef.current.position.copy(tempVec);
      }
    }

    // 4. Output Orb Materialization & Reveal
    if (outputOrbGroupRef.current) {
      const revealBlend =
        p >= outputRevealAt
          ? Easing.smootherstep(clamp01((p - outputRevealAt) / 0.14))
          : 0.22 * matScale;
      const hover = p >= outputRevealAt ? Math.sin(t * 1.9) * 0.03 : 0;
      outputOrbGroupRef.current.position.set(outputPos.x, outputPos.y + hover, outputPos.z);
      outputOrbGroupRef.current.scale.setScalar(Math.max(0.001, revealBlend));
    }
    if (outputRingRef.current) {
      outputRingRef.current.rotation.z = t * 0.7;
      outputRingRef.current.rotation.x = Math.PI * 0.32;
    }
  });

  const verdictColor = resultTruthiness ? '#00ff66' : '#ff4d6d';
  const gateResolved = progressStage >= 10;
  const outputRevealed = progressStage >= 20;
  const targetAssigned = progressStage >= 30;
  const isNonBooleanReturn = typeof resultValue !== 'boolean';

  return (
    <group>
      {/* 1. INPUT OPERAND ORBS & EVALUATION CONDUITS */}
      {tracks.map((tr, idx) => {
        const op = tr.operand;
        const isSkipped = op.skipped || !op.evaluated;
        const isDeciding = decidingOperandIndex === op.index && gateResolved;
        const hasEvaluated = !isSkipped && progressStage >= idx + 1;

        const accentColor = isSkipped
          ? '#475569'
          : !hasEvaluated
            ? '#38bdf8'
            : op.truthiness
              ? '#00ff66'
              : '#ff4d6d';

        const operandTitle = op.name || op.expression || `op ${idx + 1}`;
        const operandValueDisplay = isSkipped
          ? 'SKIPPED'
          : formatVisualValue(op.value);

        return (
          <group key={`bool-op-${op.index}`}>
            {/* Conduit Rail from Input Orb -> Gate */}
            <mesh geometry={tr.tubeGeo}>
              <meshBasicMaterial
                color={isSkipped ? '#334155' : hasEvaluated ? accentColor : '#1e3a2b'}
                transparent
                opacity={isSkipped ? 0.22 : hasEvaluated ? 0.72 : 0.35}
              />
            </mesh>

            {/* Traveling Evaluation Pulse (never rendered for skipped operands) */}
            {!isSkipped && (
              <mesh
                ref={(el) => {
                  inputPulseRefs.current[idx] = el;
                }}
                geometry={pulseSphereGeo}
                visible={false}
              >
                <meshBasicMaterial color={op.truthiness ? '#00ff66' : '#ff4d6d'} />
              </mesh>
            )}

            {/* Input Orb */}
            <group
              ref={(el) => {
                inputOrbRefs.current[idx] = el;
              }}
              position={[tr.position.x, tr.position.y, tr.position.z]}
            >
              <mesh geometry={inputOrbGeo}>
                <meshPhysicalMaterial
                  color={isSkipped ? '#0c1118' : '#041208'}
                  roughness={isSkipped ? 0.55 : 0.14}
                  metalness={0.15}
                  transmission={isSkipped ? 0.15 : 0.62}
                  ior={1.45}
                  thickness={1.4}
                  specularIntensity={isSkipped ? 0.2 : 0.9}
                  specularColor={accentColor}
                  emissive={isSkipped ? '#090d14' : '#001e0b'}
                  emissiveIntensity={isSkipped ? 0.15 : isDeciding ? 0.7 : 0.35}
                  transparent
                  opacity={isSkipped ? 0.38 : 0.95}
                />
              </mesh>

              <mesh geometry={inputCoreGeo}>
                <meshStandardMaterial
                  color={accentColor}
                  emissive={accentColor}
                  emissiveIntensity={isSkipped ? 0.1 : isDeciding ? 1.4 : 0.8}
                  transparent
                  opacity={isSkipped ? 0.12 : 0.42}
                />
              </mesh>

              <mesh geometry={inputRingGeo} rotation={[Math.PI * 0.32, 0, 0]}>
                <meshBasicMaterial
                  color={accentColor}
                  wireframe={isSkipped}
                  transparent
                  opacity={isSkipped ? 0.28 : isDeciding ? 0.9 : 0.5}
                />
              </mesh>

              {/* Variable / Expression Identifier */}
              <Text
                position={[0, 0.72, 0.05]}
                fontSize={0.17}
                color={isSkipped ? '#64748b' : '#86efac'}
                anchorX="center"
                anchorY="middle"
                letterSpacing={0.04}
                fontWeight="bold"
                renderOrder={90}
                material-depthTest={false}
              >
                {operandTitle}
              </Text>

              {/* Runtime Value (or SKIPPED marker if short-circuited) */}
              <Text
                position={[0, 0, 0.12]}
                fontSize={isSkipped ? 0.16 : 0.34}
                color={isSkipped ? '#94a3b8' : '#ffffff'}
                anchorX="center"
                anchorY="middle"
                fontWeight="bold"
                renderOrder={110}
                material-depthTest={false}
              >
                {operandValueDisplay}
              </Text>

              {/* Status & Evaluation Order Subtitle */}
              <Text
                position={[0, -0.68, 0.08]}
                fontSize={0.13}
                color={
                  isSkipped
                    ? '#64748b'
                    : hasEvaluated
                      ? op.truthiness
                        ? '#00ff66'
                        : '#ff4d6d'
                      : '#7dd3fc'
                }
                anchorX="center"
                anchorY="middle"
                letterSpacing={0.05}
                fontWeight="bold"
                renderOrder={100}
                material-depthTest={false}
              >
                {isSkipped
                  ? 'SHORT-CIRCUIT · NOT EVALUATED'
                  : hasEvaluated
                    ? `#${(op.evaluationOrder ?? idx) + 1} · ${op.truthiness ? 'TRUTHY' : 'FALSY'}${
                        isDeciding ? ' (DECIDING)' : ''
                      }`
                    : `INPUT ${idx + 1}`}
              </Text>
            </group>
          </group>
        );
      })}

      {/* 2. CENTRAL LOGICAL GATE (AND / OR / NOT) */}
      <group ref={gateGroupRef} position={[gatePos.x, gatePos.y, gatePos.z]}>
        <mesh ref={gateOuterRingRef} geometry={gateRingOuterGeo}>
          <meshStandardMaterial
            color={gateResolved ? verdictColor : '#38bdf8'}
            emissive={gateResolved ? verdictColor : '#38bdf8'}
            emissiveIntensity={gateResolved ? 1.0 : 0.55}
            metalness={0.7}
            roughness={0.25}
          />
        </mesh>

        <mesh ref={gateInnerRingRef} geometry={gateRingInnerGeo}>
          <meshStandardMaterial
            color={shortCircuited && gateResolved ? '#facc15' : gateResolved ? verdictColor : '#86efac'}
            emissive={shortCircuited && gateResolved ? '#facc15' : gateResolved ? verdictColor : '#86efac'}
            emissiveIntensity={0.65}
            transparent
            opacity={0.7}
          />
        </mesh>

        {operator === 'not' ? (
          <mesh ref={notCoreRef} geometry={notGatePrismGeo}>
            <meshStandardMaterial
              color={gateResolved ? verdictColor : '#a855f7'}
              emissive={gateResolved ? verdictColor : '#a855f7'}
              emissiveIntensity={0.85}
              metalness={0.4}
              roughness={0.2}
              transparent
              opacity={0.48}
            />
          </mesh>
        ) : (
          <mesh
            geometry={operator === 'and' ? andGateHexGeo : orGateDiamondGeo}
            rotation={[Math.PI / 2, 0, operator === 'or' ? Math.PI / 4 : 0]}
          >
            <meshStandardMaterial
              color="#04150a"
              emissive={gateResolved ? verdictColor : '#0c2a1a'}
              emissiveIntensity={gateResolved ? 0.55 : 0.35}
              metalness={0.6}
              roughness={0.22}
              transparent
              opacity={0.85}
            />
          </mesh>
        )}

        <Text
          position={[0, 0, 0.16]}
          fontSize={0.28}
          color={gateResolved ? verdictColor : '#e2e8f0'}
          anchorX="center"
          anchorY="middle"
          letterSpacing={0.08}
          fontWeight="bold"
          renderOrder={120}
          material-depthTest={false}
        >
          {operator.toUpperCase()}
        </Text>

        {/* Gate Mode & Short-Circuit Telemetry */}
        <Text
          position={[0, 0.86, 0.1]}
          fontSize={0.145}
          color={shortCircuited && gateResolved ? '#facc15' : '#7dd3fc'}
          anchorX="center"
          anchorY="middle"
          letterSpacing={0.05}
          fontWeight="bold"
          renderOrder={115}
          material-depthTest={false}
        >
          {operator === 'not'
            ? gateResolved
              ? 'STATE INVERTED'
              : 'PHASE INVERTER'
            : shortCircuited && gateResolved
              ? `SHORT-CIRCUITED (${operator.toUpperCase()})`
              : operator === 'and'
                ? 'ALL TRUTHY REQUIRED'
                : 'FIRST TRUTHY WINS'}
        </Text>
      </group>

      {/* 3. OUTPUT CONDUIT & TRAVELING PULSE */}
      <mesh geometry={outputConduit.tubeGeo}>
        <meshBasicMaterial
          color={gateResolved ? verdictColor : '#1e3a2b'}
          transparent
          opacity={gateResolved ? 0.8 : 0.32}
        />
      </mesh>
      <mesh ref={outputPulseRef} geometry={pulseSphereGeo} visible={false}>
        <meshBasicMaterial color={verdictColor} />
      </mesh>

      {/* 4. OUTPUT RESULT ORB (Preserves exact Python return value) */}
      <group
        ref={outputOrbGroupRef}
        position={[outputPos.x, outputPos.y, outputPos.z]}
      >
        <mesh geometry={outputOrbGeo}>
          <meshPhysicalMaterial
            color="#041208"
            roughness={0.12}
            metalness={0.15}
            transmission={0.65}
            ior={1.48}
            thickness={1.8}
            specularIntensity={1.0}
            specularColor={outputRevealed ? verdictColor : '#38bdf8'}
            clearcoat={1.0}
            clearcoatRoughness={0.06}
            emissive={outputRevealed ? (resultTruthiness ? '#00280f' : '#28070e') : '#001a0b'}
            emissiveIntensity={outputRevealed ? 0.6 : 0.2}
            transparent
            opacity={outputRevealed ? 0.96 : 0.45}
          />
        </mesh>

        <mesh geometry={outputCoreGeo}>
          <meshStandardMaterial
            color={verdictColor}
            emissive={verdictColor}
            emissiveIntensity={outputRevealed ? 1.25 : 0.25}
            transparent
            opacity={outputRevealed ? 0.42 : 0.15}
          />
        </mesh>

        <mesh ref={outputRingRef} geometry={outputRingGeo}>
          <meshBasicMaterial
            color={outputRevealed ? verdictColor : '#334155'}
            transparent
            opacity={outputRevealed ? 0.72 : 0.25}
          />
        </mesh>

        {outputRevealed && (
          <>
            <Text
              position={[0, 0, 0.14]}
              fontSize={0.42}
              color="#ffffff"
              anchorX="center"
              anchorY="middle"
              fontWeight="bold"
              renderOrder={125}
              material-depthTest={false}
            >
              {formatVisualValue(resultValue)}
            </Text>

            <Text
              position={[0, -0.88, 0.1]}
              fontSize={0.14}
              color={verdictColor}
              anchorX="center"
              anchorY="middle"
              letterSpacing={0.05}
              fontWeight="bold"
              renderOrder={120}
              material-depthTest={false}
            >
              {isNonBooleanReturn
                ? `RETURNED VALUE (${resultTruthiness ? 'TRUTHY' : 'FALSY'})`
                : resultTruthiness
                  ? 'BOOLEAN RESULT: TRUE'
                  : 'BOOLEAN RESULT: FALSE'}
            </Text>
          </>
        )}

        {targetAssigned && targetVariable?.name && (
          <Text
            position={[0, 1.04, 0.1]}
            fontSize={0.21}
            color="#86efac"
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.06}
            fontWeight="bold"
            renderOrder={130}
            material-depthTest={false}
          >
            {targetVariable.name}
          </Text>
        )}
      </group>
    </group>
  );
};
