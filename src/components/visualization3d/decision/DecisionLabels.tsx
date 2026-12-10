import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { clampDelta } from '../motion/MotionUtils';
import { DecisionBranchRouteSpec, DecisionGateSpec } from './decisionTrackMath';

export interface DecisionLabelsProps {
  gates: DecisionGateSpec[];
  routes: DecisionBranchRouteSpec[];
  focusedGateIndex: number;
  selectedBranchId: string | null;
  conditionResult?: boolean;
  evalStage?: 'scanning' | 'verdict';
  evaluatedText?: string | null;
  variableReadout?: string | null;
  phaseLabel?: string | null;
  accentColor?: string;
  opacityScale?: number;
  isSpine?: boolean;
  maxRevealedGateIndex?: number;
  isBypassing?: boolean;
  isElseRevealed?: boolean;
  isPaused?: boolean;
}

const resultHaloGeo = new THREE.TorusGeometry(0.4, 0.013, 12, 48);
const resultArcGeo = new THREE.TorusGeometry(0.49, 0.011, 10, 32, Math.PI * 0.72);

const _col0 = new THREE.Vector3();
const _col2 = new THREE.Vector3();
const _rightXZ = new THREE.Vector3();
const _fwdXZ = new THREE.Vector3();

const BillboardGroup: React.FC<{
  position: [number, number, number];
  children: React.ReactNode;
}> = ({ position, children }) => {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    if (ref.current) {
      ref.current.quaternion.copy(camera.quaternion);
    }
  });
  return (
    <group ref={ref} position={position}>
      {children}
    </group>
  );
};

interface SideResultRevealProps {
  gatePos: THREE.Vector3;
  initialPos: THREE.Vector3;
  conditionResult: boolean;
  evaluatedText: string | null;
  nextCue: string;
  opacityScale: number;
  isPaused: boolean;
}

/**
 * Integrated 3D TRUE / FALSE result reveal dynamically anchored on the camera-facing
 * right side of the active checkpoint using the camera's live right & forward vectors.
 * Never occluded behind the Decision Spine or checkpoint ring.
 */
const CameraSideResultReveal: React.FC<SideResultRevealProps> = ({
  gatePos,
  initialPos,
  conditionResult,
  evaluatedText,
  nextCue,
  opacityScale,
  isPaused,
}) => {
  const rootRef = useRef<THREE.Group>(null);
  const arcRef = useRef<THREE.Mesh>(null);
  const color = conditionResult ? '#00ff66' : '#22d3ee';

  useFrame(({ camera }, delta) => {
    const dt = clampDelta(delta, 0.05);
    if (rootRef.current) {
      _col0.setFromMatrixColumn(camera.matrixWorld, 0);
      _col2.setFromMatrixColumn(camera.matrixWorld, 2);
      _rightXZ.set(_col0.x, 0, _col0.z);
      if (_rightXZ.lengthSq() < 1e-5) _rightXZ.set(1, 0, 0);
      else _rightXZ.normalize();

      _fwdXZ.set(-_col2.x, 0, -_col2.z);
      if (_fwdXZ.lengthSq() < 1e-5) _fwdXZ.set(0, 0, -1);
      else _fwdXZ.normalize();

      rootRef.current.position.set(
        gatePos.x + _rightXZ.x * 1.24 - _fwdXZ.x * 0.28,
        gatePos.y + 0.14,
        gatePos.z + _rightXZ.z * 1.24 - _fwdXZ.z * 0.28
      );
      rootRef.current.quaternion.copy(camera.quaternion);
    }
    if (arcRef.current && !isPaused) {
      arcRef.current.rotation.z += dt * 0.85;
    }
  });

  return (
    <group
      ref={rootRef}
      position={[initialPos.x, initialPos.y + 0.04, initialPos.z]}
      name="decision-side-result-reveal"
    >
      {/* Subtle 3D holographic halo integrating the result physically beside the gate */}
      <mesh geometry={resultHaloGeo}>
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.46 * opacityScale}
          depthWrite={false}
        />
      </mesh>
      <mesh ref={arcRef} geometry={resultArcGeo}>
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.78 * opacityScale}
          depthWrite={false}
        />
      </mesh>

      <Text
        position={[0, 0.09, 0.02]}
        fontSize={0.21}
        color={color}
        anchorX="center"
        anchorY="middle"
        fontWeight="bold"
        letterSpacing={0.14}
        outlineWidth={0.022}
        outlineColor="#020403"
        fillOpacity={opacityScale}
      >
        {conditionResult ? 'TRUE' : 'FALSE'}
      </Text>

      {evaluatedText && (
        <Text
          position={[0, -0.14, 0.02]}
          fontSize={0.138}
          color={conditionResult ? '#dcfce7' : '#cffafe'}
          anchorX="center"
          anchorY="middle"
          fontWeight="bold"
          maxWidth={2.2}
          outlineWidth={0.018}
          outlineColor="#020403"
          fillOpacity={0.96 * opacityScale}
        >
          {evaluatedText}
        </Text>
      )}

      <Text
        position={[0, -0.32, 0.02]}
        fontSize={0.09}
        color={color}
        anchorX="center"
        anchorY="middle"
        letterSpacing={0.12}
        outlineWidth={0.014}
        outlineColor="#020403"
        fillOpacity={0.86 * opacityScale}
      >
        {nextCue}
      </Text>
    </group>
  );
};

/**
 * Floating 3D typography for the Quantum Decision Core & The Decision Spine.
 * Zero rectangular cards or background plates; highlights live values cleanly
 * during condition evaluation and progressively reveals only reached checkpoints.
 */
export const DecisionLabels: React.FC<DecisionLabelsProps> = ({
  gates,
  routes,
  focusedGateIndex,
  selectedBranchId,
  conditionResult,
  evalStage,
  evaluatedText = null,
  variableReadout = null,
  phaseLabel = null,
  accentColor = '#22d3ee',
  opacityScale = 1,
  isSpine = false,
  maxRevealedGateIndex,
  isBypassing = false,
  isElseRevealed = false,
  isPaused = false,
}) => {
  const safeFocusedIdx = Math.max(0, Math.min(gates.length - 1, focusedGateIndex));
  const activeGate = gates[safeFocusedIdx];
  const isEvaluating = evalStage === 'scanning' || conditionResult !== undefined;
  const effectiveMaxRevealed =
    maxRevealedGateIndex !== undefined ? maxRevealedGateIndex : safeFocusedIdx;

  const selectedRoute = selectedBranchId
    ? routes.find((r) => r.branchId === selectedBranchId) || null
    : null;
  const isElseSelected = selectedRoute?.branchKind === 'else';

  if (isSpine) {
    const headerX =
      isElseSelected && selectedRoute
        ? selectedRoute.stationPos.x * 0.45 + (activeGate?.position.x ?? 0) * 0.55
        : (activeGate?.position.x ?? 0) + 0.52;
    const headerZ =
      isElseSelected && selectedRoute
        ? selectedRoute.stationPos.z
        : (activeGate?.position.z ?? 0.5) - 0.15;

    const allTestRejected = isElseSelected || isBypassing;
    const showSideResult =
      !allTestRejected && activeGate && conditionResult !== undefined;
    const falseCue =
      safeFocusedIdx < gates.length - 1
        ? 'NEXT CHECKPOINT'
        : routes.some((r) => r.branchKind === 'else')
        ? 'ENTERING ELSE'
        : 'CONTINUING FLOW';

    return (
      <group name="decision-labels">
        {/* Subtle unboxed stage phase header centered calmly above active focal zone */}
        {phaseLabel && (
          <BillboardGroup position={[headerX, 2.3, headerZ]}>
            <Text
              fontSize={0.13}
              color={accentColor}
              anchorX="center"
              anchorY="middle"
              letterSpacing={0.14}
              outlineWidth={0.018}
              outlineColor="#020403"
              fillOpacity={opacityScale * 0.92}
            >
              {phaseLabel}
            </Text>
          </BillboardGroup>
        )}

        {/* Progressive Checkpoint Typography (ONLY reached checkpoints reveal text) */}
        {gates.map((gate, idx) => {
          // Never display condition text or evaluated values for unreached / preview checkpoints
          if (idx > effectiveMaxRevealed) return null;

          const isActivelyFocused = !allTestRejected && idx === safeFocusedIdx;
          const isPastRejected = allTestRejected || idx < safeFocusedIdx;

          const distanceBehind = allTestRejected
            ? Math.max(0.5, gates.length - 1 - idx + 0.5)
            : Math.max(0, safeFocusedIdx - idx);
          const pastFade = Math.max(0.22, 0.64 - Math.max(0, distanceBehind - 1) * 0.16);

          const exprColor = !isActivelyFocused
            ? '#64748b'
            : conditionResult === true
            ? '#dcfce7'
            : conditionResult === false
            ? '#cffafe'
            : '#f4f4f5';

          return (
            <group
              key={`spine-gate-label-${gate.branchId}`}
              position={[gate.position.x, gate.position.y, gate.position.z]}
            >
              {/* Condition & keyword oriented toward the camera slightly in front of gate top */}
              <BillboardGroup position={[0, 1.04, 0.22]}>
                <Text
                  position={[0, 0.22, 0]}
                  fontSize={isActivelyFocused ? 0.118 : 0.095}
                  color={isActivelyFocused ? accentColor : '#64748b'}
                  anchorX="center"
                  anchorY="middle"
                  letterSpacing={0.14}
                  outlineWidth={0.015}
                  outlineColor="#020403"
                  fillOpacity={(isActivelyFocused ? 0.96 : pastFade * 0.78) * opacityScale}
                >
                  {gate.branchKind === 'if' ? 'IF' : `ELIF ${idx}`}
                </Text>

                <Text
                  position={[0, -0.02, 0]}
                  fontSize={isActivelyFocused ? 0.23 : 0.155}
                  color={exprColor}
                  anchorX="center"
                  anchorY="middle"
                  fontWeight="bold"
                  maxWidth={2.9}
                  outlineWidth={0.022}
                  outlineColor="#020403"
                  fillOpacity={(isActivelyFocused ? 1 : pastFade) * opacityScale}
                >
                  {gate.conditionText}
                </Text>

                {isPastRejected && (
                  <Text
                    position={[0, 0.42, 0]}
                    fontSize={0.1}
                    color="#38bdf8"
                    anchorX="center"
                    anchorY="middle"
                    fontWeight="bold"
                    letterSpacing={0.12}
                    outlineWidth={0.014}
                    outlineColor="#020403"
                    fillOpacity={pastFade * 0.85 * opacityScale}
                  >
                    FALSE
                  </Text>
                )}
              </BillboardGroup>

              {/* Variable value readout highlighted cleanly in front-below the checkpoint */}
              {isActivelyFocused && variableReadout && (
                <BillboardGroup position={[0, -0.78, 0.26]}>
                  <Text
                    fontSize={isEvaluating ? 0.145 : 0.125}
                    color={isEvaluating ? '#e2e8f0' : '#a1a1aa'}
                    anchorX="center"
                    anchorY="middle"
                    fontWeight={isEvaluating ? 'bold' : 'normal'}
                    maxWidth={3.0}
                    outlineWidth={0.016}
                    outlineColor="#020403"
                    fillOpacity={(isEvaluating ? 0.98 : 0.85) * opacityScale}
                  >
                    {variableReadout}
                  </Text>
                </BillboardGroup>
              )}
            </group>
          );
        })}

        {/* Integrated 3D TRUE / FALSE Result Reveal on camera-facing side of active checkpoint */}
        {showSideResult && (
          <CameraSideResultReveal
            gatePos={activeGate.position}
            initialPos={activeGate.resultRevealPos}
            conditionResult={conditionResult}
            evaluatedText={evaluatedText}
            nextCue={conditionResult ? 'OPENING PATH' : falseCue}
            opacityScale={opacityScale}
            isPaused={isPaused}
          />
        )}

        {/* Only show route labels for the unfolding TRUE exit OR revealed ELSE destination */}
        {routes.map((route) => {
          const isTrueRoute = route.branchKind !== 'else';
          const isElseRoute = route.branchKind === 'else';

          const isVisibleTrue =
            isTrueRoute &&
            (selectedBranchId === route.branchId ||
              (conditionResult === true && route.originGateIndex === safeFocusedIdx));
          const isVisibleElse = isElseRoute && isElseRevealed;

          if (!isVisibleTrue && !isVisibleElse) return null;

          const isSelected = selectedBranchId === route.branchId;
          const color = isElseRoute ? '#efe6d5' : '#00ff66';

          return (
            <BillboardGroup
              key={`spine-route-label-${route.branchId}`}
              position={[route.labelPos.x, route.labelPos.y, route.labelPos.z]}
            >
              <Text
                fontSize={isSelected ? 0.175 : 0.15}
                color={color}
                anchorX="center"
                anchorY="middle"
                fontWeight="bold"
                letterSpacing={0.14}
                outlineWidth={0.018}
                outlineColor="#020403"
                fillOpacity={(isSelected ? 0.98 : 0.82) * opacityScale}
              >
                {route.label}
              </Text>
            </BillboardGroup>
          );
        })}
      </group>
    );
  }

  return (
    <group name="decision-labels">
      {/* Subtle unboxed stage phase header well above the gate focal point */}
      {phaseLabel && (
        <Text
          position={[0, 2.28, -1.55]}
          fontSize={0.135}
          color={accentColor}
          anchorX="center"
          anchorY="middle"
          letterSpacing={0.14}
          outlineWidth={0.018}
          outlineColor="#020403"
          fillOpacity={opacityScale * 0.92}
        >
          {phaseLabel}
        </Text>
      )}

      {/* Condition Expression as unmistakable focal point above each Gate */}
      {gates.map((gate, idx) => {
        const isFocused = idx === focusedGateIndex;
        const gateY = gate.position.y;
        const gateX = gate.position.x;
        const gateZ = gate.position.z;

        const exprColor = !isFocused
          ? '#94a3b8'
          : conditionResult === true
          ? '#dcfce7'
          : conditionResult === false
          ? '#cffafe'
          : '#f4f4f5';

        return (
          <group key={`gate-label-${gate.branchId}`} position={[gateX, gateY, gateZ]}>
            {/* Branch keyword tag */}
            <Text
              position={[0, 1.16, 0]}
              fontSize={0.115}
              color={isFocused ? accentColor : '#64748b'}
              anchorX="center"
              anchorY="middle"
              letterSpacing={0.14}
              outlineWidth={0.015}
              outlineColor="#020403"
              fillOpacity={(isFocused ? 0.95 : 0.6) * opacityScale}
            >
              {gate.branchKind === 'if' ? 'QUANTUM DECISION CORE' : `ELIF CORE ${idx}`}
            </Text>

            {/* Primary Condition Expression (focal point, e.g. x > 5) */}
            <Text
              position={[0, 0.92, 0]}
              fontSize={isFocused ? 0.24 : 0.18}
              color={exprColor}
              anchorX="center"
              anchorY="middle"
              fontWeight="bold"
              maxWidth={3.2}
              outlineWidth={0.022}
              outlineColor="#020403"
              fillOpacity={(isFocused ? 1 : 0.65) * opacityScale}
            >
              {gate.conditionText}
            </Text>

            {/* Variable value readout highlighted cleanly during evaluation */}
            {isFocused && variableReadout && (
              <Text
                position={[0, -0.78, 0.14]}
                fontSize={isEvaluating ? 0.145 : 0.125}
                color={isEvaluating ? '#e2e8f0' : '#a1a1aa'}
                anchorX="center"
                anchorY="middle"
                fontWeight={isEvaluating ? 'bold' : 'normal'}
                maxWidth={3.1}
                outlineWidth={0.016}
                outlineColor="#020403"
                fillOpacity={(isEvaluating ? 0.98 : 0.85) * opacityScale}
              >
                {variableReadout}
              </Text>
            )}

            {/* Live substituted condition evaluation (e.g. 10 > 5 -> True) */}
            {isFocused && evaluatedText && (
              <Text
                position={[0, -1.0, 0.16]}
                fontSize={0.165}
                color={
                  conditionResult === true
                    ? '#00ff66'
                    : conditionResult === false
                    ? '#22d3ee'
                    : '#7dd3fc'
                }
                anchorX="center"
                anchorY="middle"
                fontWeight="bold"
                maxWidth={3.4}
                outlineWidth={0.02}
                outlineColor="#020403"
                fillOpacity={opacityScale}
              >
                {evaluatedText}
              </Text>
            )}
          </group>
        );
      })}

      {/* Floating TRUE / FALSE Pathway Labels (ONLY for branches that exist in AST) */}
      {routes.map((route) => {
        const isTrue = route.semanticTone === 'true';
        const isSelected = selectedBranchId === route.branchId;
        const isDimmed = selectedBranchId !== null && !isSelected;
        const baseColor = isTrue ? '#00ff66' : '#22d3ee';

        return (
          <Text
            key={`route-label-${route.branchId}`}
            position={[route.labelPos.x, route.labelPos.y, route.labelPos.z]}
            fontSize={isSelected ? 0.18 : 0.15}
            color={isDimmed ? '#475569' : baseColor}
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.14}
            outlineWidth={0.018}
            outlineColor="#020403"
            fillOpacity={(isDimmed ? 0.28 : 0.96) * opacityScale}
          >
            {route.label}
          </Text>
        );
      })}

      {/* Subtle Verdict Tag above focal gate when decided */}
      {activeGate && conditionResult !== undefined && (
        <Text
          position={[activeGate.position.x, activeGate.position.y + 1.38, activeGate.position.z]}
          fontSize={0.13}
          color={conditionResult ? '#00ff66' : '#22d3ee'}
          anchorX="center"
          anchorY="middle"
          fontWeight="bold"
          letterSpacing={0.11}
          outlineWidth={0.016}
          outlineColor="#020403"
          fillOpacity={opacityScale}
        >
          {conditionResult ? 'TRUE · PATH OPEN' : 'FALSE · DIVERTING'}
        </Text>
      )}
    </group>
  );
};
