import React, { useEffect, useRef, useMemo, useImperativeHandle, forwardRef } from 'react';
import * as THREE from 'three';
import { createDivisionSDFMaterial } from './DivisionSDFMaterial';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';

export interface DivisionBlobRenderState {
  divisorCount: number;
  parentCenter: THREE.Vector3;
  parentRadius: number;
  parentOpacity: number;
  daughterPos: THREE.Vector3[];
  daughterRadius: number[];
  daughterOpacity: number[];
  neckProgress: number[];
  isPinched: number;
  pinchRecoil: number;
  fusionStrength: number;
  divisorPos: THREE.Vector3;
  divisorRadius: number;
  divisorOpacity: number;
  divisorPulse: number;
  attractorPos: THREE.Vector3[];
  attractorIntensity: number;
  selectedDaughterIndex: number;
  selectedGlow: number;
  materialize: number;
}

export interface DivisionBlobRendererHandle {
  updateState: (state: DivisionBlobRenderState, time: number) => void;
  updateTuning: (tuning: LiquidTuningConfig) => void;
}

export interface DivisionBlobRendererProps {
  tuning?: LiquidTuningConfig;
}

const groundRingGeo = new THREE.RingGeometry(0.2, 0.95, 32);
const attractorDotGeo = new THREE.RingGeometry(0.04, 0.12, 24);

export const DivisionBlobRenderer = forwardRef<
  DivisionBlobRendererHandle,
  DivisionBlobRendererProps
>(({ tuning = DEFAULT_LIQUID_TUNING }, ref) => {
  const material = useMemo(() => createDivisionSDFMaterial(DEFAULT_LIQUID_TUNING), []);

  useEffect(() => {
    const u = material.uniforms;
    u.uFresnelStrength.value = tuning.fresnelStrength;
    u.uTransmission.value = tuning.transmission;
    u.uRoughness.value = tuning.roughness;
    u.uIOR.value = tuning.ior;
    u.uEmissiveStrength.value = tuning.emissiveStrength;
  }, [material, tuning]);

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  // Floor glow rings
  const groundGlowDivisorRef = useRef<THREE.Mesh>(null);
  const groundGlowParentRef = useRef<THREE.Mesh>(null);
  const groundGlowDaughterRefs = useRef<(THREE.Mesh | null)[]>([]);

  // Attractor visual nodes
  const attractorNodeRefs = useRef<(THREE.Mesh | null)[]>([]);

  useImperativeHandle(ref, () => ({
    updateState: (state: DivisionBlobRenderState, time: number) => {
      const u = material.uniforms;
      u.uTime.value = time;
      u.uDivisorCount.value = state.divisorCount;

      u.uParentCenter.value.copy(state.parentCenter);
      u.uParentRadius.value = state.parentRadius;
      u.uParentOpacity.value = state.parentOpacity;

      // Update parent ground glow
      if (groundGlowParentRef.current) {
        groundGlowParentRef.current.position.x = state.parentCenter.x;
        groundGlowParentRef.current.position.z = state.parentCenter.z;
        const op = state.parentOpacity * state.materialize * 0.35 * Math.min(1.0, state.parentRadius / 0.5);
        (groundGlowParentRef.current.material as THREE.MeshBasicMaterial).opacity = op;
      }

      // Update daughter droplets and floor rings
      for (let i = 0; i < 8; i++) {
        if (i < state.divisorCount && state.daughterPos[i]) {
          u.uDaughterPos.value[i].copy(state.daughterPos[i]);
          u.uDaughterRadius.value[i] = state.daughterRadius[i];
          u.uDaughterOpacity.value[i] = state.daughterOpacity[i];
          u.uNeckProgress.value[i] = state.neckProgress[i] || 0;

          const mesh = groundGlowDaughterRefs.current[i];
          if (mesh) {
            mesh.position.x = state.daughterPos[i].x;
            mesh.position.z = state.daughterPos[i].z;
            const op = state.daughterOpacity[i] * state.materialize * 0.35;
            (mesh.material as THREE.MeshBasicMaterial).opacity = op;
          }

          // Attractor nodes
          if (state.attractorPos[i]) {
            u.uAttractorPos.value[i].copy(state.attractorPos[i]);
            const attrNode = attractorNodeRefs.current[i];
            if (attrNode) {
              attrNode.position.copy(state.attractorPos[i]);
              const attrOp = state.attractorIntensity * state.materialize * 0.7;
              (attrNode.material as THREE.MeshBasicMaterial).opacity = attrOp;
            }
          }
        } else {
          u.uDaughterOpacity.value[i] = 0;
          const mesh = groundGlowDaughterRefs.current[i];
          if (mesh) {
            (mesh.material as THREE.MeshBasicMaterial).opacity = 0;
          }
          const attrNode = attractorNodeRefs.current[i];
          if (attrNode) {
            (attrNode.material as THREE.MeshBasicMaterial).opacity = 0;
          }
        }
      }

      u.uIsPinched.value = state.isPinched;
      u.uPinchRecoil.value = state.pinchRecoil;
      u.uFusionStrength.value = state.fusionStrength;

      u.uDivisorPos.value.copy(state.divisorPos);
      u.uDivisorRadius.value = state.divisorRadius;
      u.uDivisorOpacity.value = state.divisorOpacity;
      u.uDivisorPulse.value = state.divisorPulse;

      if (groundGlowDivisorRef.current) {
        groundGlowDivisorRef.current.position.x = state.divisorPos.x;
        groundGlowDivisorRef.current.position.z = state.divisorPos.z;
        const divOp = state.divisorOpacity * state.materialize * 0.32;
        (groundGlowDivisorRef.current.material as THREE.MeshBasicMaterial).opacity = divOp;
      }

      u.uAttractorIntensity.value = state.attractorIntensity;
      u.uSelectedDaughterIndex.value = state.selectedDaughterIndex;
      u.uSelectedGlow.value = state.selectedGlow;
      u.uMaterialize.value = state.materialize;
    },

    updateTuning: (newTuning: LiquidTuningConfig) => {
      const u = material.uniforms;
      u.uFresnelStrength.value = newTuning.fresnelStrength;
      u.uTransmission.value = newTuning.transmission;
      u.uRoughness.value = newTuning.roughness;
      u.uIOR.value = newTuning.ior;
      u.uEmissiveStrength.value = newTuning.emissiveStrength;
    },
  }));

  return (
    <group>
      {/* Raymarched liquid volume bounding container */}
      <mesh material={material}>
        <boxGeometry args={[14, 9, 6]} />
      </mesh>

      {/* Floor glow for Parent orb */}
      <mesh
        ref={groundGlowParentRef}
        geometry={groundRingGeo}
        position={[-1.85, -1.35, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <meshBasicMaterial
          color="#00ff73"
          transparent
          opacity={0.35}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {/* Floor glow for Divisor orb */}
      <mesh
        ref={groundGlowDivisorRef}
        geometry={groundRingGeo}
        position={[1.85, -1.35, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <meshBasicMaterial
          color="#00f3ff"
          transparent
          opacity={0.32}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {/* Floor glow for each Daughter droplet */}
      {Array.from({ length: 8 }).map((_, i) => (
        <mesh
          key={`daughter-ground-${i}`}
          ref={(el) => {
            groundGlowDaughterRefs.current[i] = el;
          }}
          geometry={groundRingGeo}
          position={[-1.85, -1.35, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <meshBasicMaterial
            color="#00ff73"
            transparent
            opacity={0}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      ))}

      {/* Luminous spatial nodes for Equalization Field Attractors */}
      {Array.from({ length: 8 }).map((_, i) => (
        <mesh
          key={`attractor-node-${i}`}
          ref={(el) => {
            attractorNodeRefs.current[i] = el;
          }}
          geometry={attractorDotGeo}
          position={[-1.85, 0.1, 0]}
        >
          <meshBasicMaterial
            color="#00f3ff"
            transparent
            opacity={0}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
    </group>
  );
});
