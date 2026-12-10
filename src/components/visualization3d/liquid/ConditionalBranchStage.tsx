import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { BranchContextRef, BranchSummary } from '../../../types';
import { ActiveConditionalState } from '../../../types/visualization';
import { clampDelta } from '../motion/MotionUtils';

export interface ConditionalBranchStageProps {
  activeConditional: ActiveConditionalState | null;
  branchStack: BranchContextRef[];
  isPaused?: boolean;
}

// Shared static geometries
const hubDiamondGeo = new THREE.OctahedronGeometry(0.14, 0);
const branchNodeRingGeo = new THREE.TorusGeometry(0.18, 0.016, 10, 32);
const branchNodeCoreGeo = new THREE.SphereGeometry(0.08, 18, 18);
const hierarchyDotGeo = new THREE.SphereGeometry(0.055, 16, 16);
const dropAnchorGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.55, 8);

interface BranchRailLayout {
  branch: BranchSummary;
  x: number;
  y: number;
  tubeGeo: THREE.TubeGeometry;
}

export const ConditionalBranchStage: React.FC<ConditionalBranchStageProps> = ({
  activeConditional,
  branchStack,
  isPaused = false,
}) => {
  const hubRef = useRef<THREE.Mesh>(null);
  const activeRingRef = useRef<THREE.Mesh>(null);
  const ambientTimeRef = useRef<number>(0);

  const branches = activeConditional?.branches || [];

  // When a full branch canopy is open, place parent hierarchy cleanly above it;
  // when executing inner statements inside a branch, render a sleek pinned hierarchy bar at y = 1.62.
  const hasActiveCanopy = Boolean(activeConditional && branches.length > 0);
  const canopyCenterY = 1.42;
  const hubPos = useMemo(
    () => new THREE.Vector3(0, canopyCenterY + 0.44, -0.2),
    [canopyCenterY]
  );

  // Build spatial branch tracks fanned evenly across horizontal stage
  const branchRails = useMemo<BranchRailLayout[]>(() => {
    if (!hasActiveCanopy) return [];
    const count = branches.length;
    const spacing = count <= 1 ? 0 : Math.min(1.95, 4.4 / Math.max(1, count - 1));
    const startX = -((count - 1) * spacing) / 2;
    const nodeY = canopyCenterY - 0.08;

    return branches.map((branch, idx) => {
      const targetX = startX + idx * spacing;
      const midX = THREE.MathUtils.lerp(hubPos.x, targetX, 0.55);
      const midY = THREE.MathUtils.lerp(hubPos.y, nodeY, 0.35);

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(hubPos.x, hubPos.y - 0.1, hubPos.z),
        new THREE.Vector3(midX, midY, -0.2),
        new THREE.Vector3(targetX, nodeY + 0.18, -0.2),
      ]);
      const isSelected = branch.branchId === activeConditional?.activeBranchId;
      const tubeGeo = new THREE.TubeGeometry(
        curve,
        20,
        isSelected ? 0.022 : 0.013,
        8,
        false
      );

      return {
        branch,
        x: targetX,
        y: nodeY,
        tubeGeo,
      };
    });
  }, [hasActiveCanopy, branches, hubPos, canopyCenterY, activeConditional?.activeBranchId]);

  useEffect(() => {
    return () => {
      branchRails.forEach((rail) => rail.tubeGeo.dispose());
    };
  }, [branchRails]);

  useFrame((_, delta) => {
    const dt = clampDelta(delta, 0.05);
    if (!isPaused) {
      ambientTimeRef.current += dt;
    }
    const t = ambientTimeRef.current;
    if (hubRef.current) {
      hubRef.current.rotation.y = t * 1.1;
    }
    if (activeRingRef.current) {
      activeRingRef.current.rotation.z = t * 1.5;
    }
  });

  if (!hasActiveCanopy && branchStack.length === 0) {
    return null;
  }

  // Ancestor stack to display for nested conditions (or currently entered branch context)
  const hierarchyItems = branchStack;
  const hierarchyY = hasActiveCanopy ? 2.18 : 1.58;

  return (
    <group>
      {/* 1. NESTED CONDITION / ACTIVE BRANCH HIERARCHY RAIL */}
      {hierarchyItems.length > 0 && (
        <group position={[0, hierarchyY, -0.15]}>
          <Text
            position={[0, 0.22, 0]}
            fontSize={0.12}
            color="#86efac"
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.08}
            fontWeight="bold"
            renderOrder={95}
            material-depthTest={false}
          >
            {hierarchyItems.length > 1
              ? `NESTED EXECUTION SCOPE · DEPTH ${hierarchyItems.length}`
              : 'ACTIVE BRANCH SCOPE'}
          </Text>

          {/* Sleek breadcrumb nodes across horizontal axis */}
          {hierarchyItems.map((ctx, idx) => {
            const count = hierarchyItems.length;
            const spacing = 2.15;
            const xPos = (idx - (count - 1) / 2) * spacing;
            const isDeepest = idx === count - 1;
            const label = ctx.branchLabel || ctx.branchKind.toUpperCase();

            return (
              <group key={`${ctx.conditionId}-${ctx.branchId}`} position={[xPos, 0, 0]}>
                <mesh geometry={hierarchyDotGeo} position={[-0.78, 0, 0]}>
                  <meshStandardMaterial
                    color={isDeepest ? '#00ff66' : '#38bdf8'}
                    emissive={isDeepest ? '#00ff66' : '#38bdf8'}
                    emissiveIntensity={isDeepest ? 1.2 : 0.7}
                  />
                </mesh>

                <Text
                  position={[0.08, 0, 0.02]}
                  fontSize={0.155}
                  color={isDeepest ? '#00ff66' : '#7dd3fc'}
                  anchorX="center"
                  anchorY="middle"
                  letterSpacing={0.04}
                  fontWeight="bold"
                  maxWidth={1.7}
                  renderOrder={100}
                  material-depthTest={false}
                >
                  {`L${idx + 1}: ${label}`}
                </Text>

                {/* Connector thread between nested depths */}
                {idx < count - 1 && (
                  <Text
                    position={[spacing / 2, 0, 0]}
                    fontSize={0.18}
                    color="#475569"
                    anchorX="center"
                    anchorY="middle"
                    renderOrder={95}
                    material-depthTest={false}
                  >
                    ▸
                  </Text>
                )}
              </group>
            );
          })}

          {/* Subtle downward anchor ray linking active branch scope to lower persistent stage */}
          {!hasActiveCanopy && (
            <mesh geometry={dropAnchorGeo} position={[0, -0.38, 0]}>
              <meshBasicMaterial color="#00ff66" transparent opacity={0.28} />
            </mesh>
          )}
        </group>
      )}

      {/* 2. BRANCH DECISION CANOPY (if / elif / else tracks) */}
      {hasActiveCanopy && activeConditional && (
        <group>
          {/* Central Decision Hub */}
          <group position={[hubPos.x, hubPos.y, hubPos.z]}>
            <mesh ref={hubRef} geometry={hubDiamondGeo}>
              <meshStandardMaterial
                color={
                  activeConditional.phase === 'evaluating'
                    ? activeConditional.conditionResult
                      ? '#00ff66'
                      : '#ff4d6d'
                    : '#00ff66'
                }
                emissive={
                  activeConditional.phase === 'evaluating'
                    ? activeConditional.conditionResult
                      ? '#00ff66'
                      : '#ff4d6d'
                    : '#00ff66'
                }
                emissiveIntensity={0.95}
                metalness={0.45}
                roughness={0.2}
              />
            </mesh>

            <Text
              position={[0, 0.25, 0.05]}
              fontSize={0.155}
              color="#e2e8f0"
              anchorX="center"
              anchorY="middle"
              letterSpacing={0.06}
              fontWeight="bold"
              renderOrder={110}
              material-depthTest={false}
            >
              {activeConditional.phase === 'evaluating'
                ? `EVALUATING ${activeConditional.activeBranchKind?.toUpperCase() || 'IF'}: ${
                    activeConditional.conditionText || ''
                  } → ${activeConditional.conditionResult ? 'TRUE' : 'FALSE'}`
                : activeConditional.phase === 'selected'
                  ? `BRANCH ACTIVE: ${activeConditional.conditionText || activeConditional.activeBranchKind || ''}`
                  : activeConditional.activeBranchId
                    ? 'CONDITIONAL BRANCH COMPLETE'
                    : 'NO MATCHING BRANCH EXECUTED'}
            </Text>
          </group>

          {/* Distinct Spatial Paths per Branch */}
          {branchRails.map(({ branch, x, y, tubeGeo }) => {
            const isCurrentTarget = branch.branchId === activeConditional.activeBranchId;
            const isSelected =
              branch.status === 'selected' ||
              (activeConditional.phase === 'selected' && isCurrentTarget);
            const isEvalTrue =
              activeConditional.phase === 'evaluating' &&
              isCurrentTarget &&
              activeConditional.conditionResult === true;
            const isEvalFalse =
              branch.status === 'evaluated_false' ||
              (activeConditional.phase === 'evaluating' &&
                isCurrentTarget &&
                activeConditional.conditionResult === false);

            const pathColor =
              isSelected || isEvalTrue
                ? '#00ff66'
                : isEvalFalse
                  ? '#ff4d6d'
                  : '#475569';

            const pathOpacity =
              isSelected || isEvalTrue ? 0.92 : isEvalFalse ? 0.42 : 0.25;

            const branchHeading =
              branch.branchKind === 'else'
                ? 'else'
                : `${branch.branchKind} ${branch.conditionText || ''}`.trim();

            const statusLabel = isSelected
              ? 'SELECTED'
              : isEvalTrue
                ? 'TRUE'
                : isEvalFalse
                  ? 'FALSE'
                  : branch.status === 'not_evaluated'
                    ? 'SKIPPED'
                    : 'PENDING';

            return (
              <group key={branch.branchId}>
                {/* Conduit Track from Hub to Branch Node */}
                <mesh geometry={tubeGeo}>
                  <meshBasicMaterial
                    color={pathColor}
                    transparent
                    opacity={pathOpacity}
                  />
                </mesh>

                {/* Branch Path Node */}
                <group position={[x, y, -0.2]}>
                  <mesh
                    ref={isSelected || isEvalTrue ? activeRingRef : undefined}
                    geometry={branchNodeRingGeo}
                    scale={isSelected || isEvalTrue ? 1.15 : 0.85}
                  >
                    <meshStandardMaterial
                      color={pathColor}
                      emissive={pathColor}
                      emissiveIntensity={isSelected || isEvalTrue ? 1.15 : 0.25}
                      transparent
                      opacity={pathOpacity}
                    />
                  </mesh>

                  <mesh
                    geometry={branchNodeCoreGeo}
                    scale={isSelected || isEvalTrue ? 1.1 : 0.75}
                  >
                    <meshStandardMaterial
                      color={pathColor}
                      emissive={pathColor}
                      emissiveIntensity={isSelected || isEvalTrue ? 1.35 : 0.2}
                      transparent
                      opacity={pathOpacity}
                    />
                  </mesh>

                  {/* Branch Header (e.g. "if score >= 90", "elif score >= 75", "else") */}
                  <Text
                    position={[0, -0.30, 0.05]}
                    fontSize={isSelected || isEvalTrue ? 0.16 : 0.135}
                    color={isSelected || isEvalTrue ? '#ffffff' : isEvalFalse ? '#fda4af' : '#94a3b8'}
                    anchorX="center"
                    anchorY="middle"
                    fontWeight="bold"
                    maxWidth={1.75}
                    renderOrder={110}
                    material-depthTest={false}
                  >
                    {branchHeading}
                  </Text>

                  {/* Branch Verdict Tag */}
                  <Text
                    position={[0, -0.50, 0.05]}
                    fontSize={0.115}
                    color={pathColor}
                    anchorX="center"
                    anchorY="middle"
                    letterSpacing={0.07}
                    fontWeight="bold"
                    renderOrder={110}
                    material-depthTest={false}
                  >
                    {statusLabel}
                  </Text>
                </group>
              </group>
            );
          })}
        </group>
      )}
    </group>
  );
};
