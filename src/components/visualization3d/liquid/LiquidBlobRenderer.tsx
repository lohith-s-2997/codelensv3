import React, { useEffect, useRef, useMemo, useImperativeHandle, forwardRef } from 'react';
import * as THREE from 'three';
import { createLiquidSDFMaterial } from './LiquidSDFMaterial';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';

export interface LiquidBlobRenderState {
  blob1Pos: THREE.Vector3;
  blob1Radius: number;
  blob2Pos: THREE.Vector3;
  blob2Radius: number;
  mergeAxis: THREE.Vector3;
  stretchAlongAxis: number;
  squashPerpAxis: number;
  facingBulgeA: number;
  facingBulgeB: number;
  mergeStrength: number;
  materialize: number;
}

export interface LiquidBlobRendererHandle {
  updateState: (state: LiquidBlobRenderState, time: number) => void;
  updateTuning: (tuning: LiquidTuningConfig) => void;
}

export interface LiquidBlobRendererProps {
  tuning?: LiquidTuningConfig;
}

const groundRingGeo = new THREE.RingGeometry(0.2, 0.95, 32);

export const LiquidBlobRenderer = forwardRef<LiquidBlobRendererHandle, LiquidBlobRendererProps>(
  ({ tuning = DEFAULT_LIQUID_TUNING }, ref) => {
    const material = useMemo(() => createLiquidSDFMaterial(DEFAULT_LIQUID_TUNING), []);
    const groundGlow1Ref = useRef<THREE.Mesh>(null);
    const groundGlow2Ref = useRef<THREE.Mesh>(null);
    const groundCenterRef = useRef<THREE.Mesh>(null);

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

    useImperativeHandle(ref, () => ({
      updateState: (state: LiquidBlobRenderState, time: number) => {
        // Update GPU Shader Uniforms directly
        const u = material.uniforms;
        u.uTime.value = time;
        u.uBlob1Pos.value.copy(state.blob1Pos);
        u.uBlob1Radius.value = state.blob1Radius;

        u.uBlob2Pos.value.copy(state.blob2Pos);
        u.uBlob2Radius.value = state.blob2Radius;

        u.uMergeAxis.value.copy(state.mergeAxis);
        u.uStretchAlongAxis.value = state.stretchAlongAxis;
        u.uSquashPerpAxis.value = state.squashPerpAxis;
        u.uFacingBulgeA.value = state.facingBulgeA;
        u.uFacingBulgeB.value = state.facingBulgeB;

        u.uMergeStrength.value = state.mergeStrength;
        u.uMaterialize.value = state.materialize;

        // Ground Contact Glow Aura updates
        const mat = state.materialize;
        const merge = Math.min(1.0, state.mergeStrength / 0.85);

        if (groundGlow1Ref.current) {
          groundGlow1Ref.current.position.set(state.blob1Pos.x, -1.35, state.blob1Pos.z);
          const s1 = Math.max(0.001, (1.0 - merge * 0.8) * mat * (state.blob1Radius / 0.82));
          groundGlow1Ref.current.scale.set(s1, s1, s1);
          (groundGlow1Ref.current.material as THREE.MeshBasicMaterial).opacity = 0.12 * (1 - merge) * mat;
        }

        if (groundGlow2Ref.current) {
          groundGlow2Ref.current.position.set(state.blob2Pos.x, -1.35, state.blob2Pos.z);
          const s2 = Math.max(0.001, (1.0 - merge * 0.8) * mat * (state.blob2Radius / 0.82));
          groundGlow2Ref.current.scale.set(s2, s2, s2);
          (groundGlow2Ref.current.material as THREE.MeshBasicMaterial).opacity = 0.12 * (1 - merge) * mat;
        }

        if (groundCenterRef.current) {
          const midX = (state.blob1Pos.x + state.blob2Pos.x) * 0.5;
          const midZ = (state.blob1Pos.z + state.blob2Pos.z) * 0.5;
          groundCenterRef.current.position.set(midX, -1.35, midZ);
          const sC = THREE.MathUtils.lerp(0.001, 1.25, merge) * mat;
          groundCenterRef.current.scale.set(sC, sC, sC);
          (groundCenterRef.current.material as THREE.MeshBasicMaterial).opacity = 0.15 * merge * mat;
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
        {/* Raymarched Liquid Bounding Box */}
        <mesh position={[0, 0, 0]} material={material}>
          <boxGeometry args={[10, 6, 6]} />
        </mesh>

        {/* Dynamic Ground Auras */}
        <mesh
          ref={groundGlow1Ref}
          geometry={groundRingGeo}
          position={[-1.85, -1.35, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <meshBasicMaterial color="#00ff66" transparent opacity={0.12} depthWrite={false} />
        </mesh>

        <mesh
          ref={groundGlow2Ref}
          geometry={groundRingGeo}
          position={[1.85, -1.35, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <meshBasicMaterial color="#00ff66" transparent opacity={0.12} depthWrite={false} />
        </mesh>

        <mesh
          ref={groundCenterRef}
          geometry={groundRingGeo}
          position={[0, -1.35, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <meshBasicMaterial color="#00ff66" transparent opacity={0.0} depthWrite={false} />
        </mesh>
      </group>
    );
  }
);
