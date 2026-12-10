import React, { useEffect, useRef, useMemo, useImperativeHandle, forwardRef } from 'react';
import * as THREE from 'three';
import { createMultiplicationSDFMaterial } from './MultiplicationSDFMaterial';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';

export interface MultiplicationBlobRenderState {
  copyCount: number;
  copyPos: THREE.Vector3[];
  copyRadius: number[];
  copyOpacity: number[];
  fusionStrength: number;
  multiplierPos: THREE.Vector3;
  multiplierRadius: number;
  multiplierOpacity: number;
  multiplierPulse: number;
  buildupEnergy: number;
  materialize: number;
}

export interface MultiplicationBlobRendererHandle {
  updateState: (state: MultiplicationBlobRenderState, time: number) => void;
  updateTuning: (tuning: LiquidTuningConfig) => void;
}

export interface MultiplicationBlobRendererProps {
  tuning?: LiquidTuningConfig;
}

const groundRingGeo = new THREE.RingGeometry(0.2, 0.95, 32);

export const MultiplicationBlobRenderer = forwardRef<
  MultiplicationBlobRendererHandle,
  MultiplicationBlobRendererProps
>(({ tuning = DEFAULT_LIQUID_TUNING }, ref) => {
  const material = useMemo(() => createMultiplicationSDFMaterial(DEFAULT_LIQUID_TUNING), []);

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

  // Ground glow rings for copies and multiplier
  const groundGlowMultiplierRef = useRef<THREE.Mesh>(null);
  const groundGlowCopyRefs = useRef<(THREE.Mesh | null)[]>([]);

  useImperativeHandle(ref, () => ({
    updateState: (state: MultiplicationBlobRenderState, time: number) => {
      const u = material.uniforms;
      u.uTime.value = time;
      u.uCopyCount.value = state.copyCount;

      for (let i = 0; i < 8; i++) {
        if (i < state.copyCount && state.copyPos[i]) {
          u.uCopyPos.value[i].copy(state.copyPos[i]);
          u.uCopyRadius.value[i] = state.copyRadius[i];
          u.uCopyOpacity.value[i] = state.copyOpacity[i];

          const mesh = groundGlowCopyRefs.current[i];
          if (mesh) {
            mesh.position.x = state.copyPos[i].x;
            mesh.position.z = state.copyPos[i].z;
            const op = state.copyOpacity[i] * state.materialize * 0.35;
            (mesh.material as THREE.MeshBasicMaterial).opacity = op;
          }
        } else {
          u.uCopyOpacity.value[i] = 0;
          const mesh = groundGlowCopyRefs.current[i];
          if (mesh) {
            (mesh.material as THREE.MeshBasicMaterial).opacity = 0;
          }
        }
      }

      u.uFusionStrength.value = state.fusionStrength;
      u.uMultiplierPos.value.copy(state.multiplierPos);
      u.uMultiplierRadius.value = state.multiplierRadius;
      u.uMultiplierOpacity.value = state.multiplierOpacity;
      u.uMultiplierPulse.value = state.multiplierPulse;
      u.uBuildupEnergy.value = state.buildupEnergy;
      u.uMaterialize.value = state.materialize;

      if (groundGlowMultiplierRef.current) {
        groundGlowMultiplierRef.current.position.x = state.multiplierPos.x;
        groundGlowMultiplierRef.current.position.z = state.multiplierPos.z;
        const multOp = state.multiplierOpacity * state.materialize * 0.32;
        (groundGlowMultiplierRef.current.material as THREE.MeshBasicMaterial).opacity = multOp;
      }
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
        <boxGeometry args={[12, 8, 6]} />
      </mesh>

      {/* Floor ambient glow rings */}
      <mesh
        ref={groundGlowMultiplierRef}
        geometry={groundRingGeo}
        position={[1.85, -1.35, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <meshBasicMaterial
          color="#00f3ff"
          transparent
          opacity={0.3}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {Array.from({ length: 8 }).map((_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            groundGlowCopyRefs.current[i] = el;
          }}
          geometry={groundRingGeo}
          position={[-1.85, -1.35, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <meshBasicMaterial
            color="#00ff73"
            transparent
            opacity={i === 0 ? 0.35 : 0}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
});

MultiplicationBlobRenderer.displayName = 'MultiplicationBlobRenderer';
