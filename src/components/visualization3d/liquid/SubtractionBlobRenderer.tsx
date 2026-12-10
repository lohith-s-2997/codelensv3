import React, { useEffect, useRef, useMemo, useImperativeHandle, forwardRef } from 'react';
import * as THREE from 'three';
import { createSubtractionSDFMaterial } from './SubtractionSDFMaterial';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';

export interface SubtractionBlobRenderState {
  sourcePos: THREE.Vector3;
  sourceRadius: number;
  extractorPos: THREE.Vector3;
  extractorRadius: number;
  extractorOpacity: number;
  extractedPos: THREE.Vector3;
  extractedRadius: number;
  extractedOpacity: number;
  extractionAxis: THREE.Vector3;
  neckStrength: number;
  sourceBulge: number;
  sourceStretchAxis: number;
  sourceSquashPerp: number;
  materialize: number;
}

export interface SubtractionBlobRendererHandle {
  updateState: (state: SubtractionBlobRenderState, time: number) => void;
  updateTuning: (tuning: LiquidTuningConfig) => void;
}

export interface SubtractionBlobRendererProps {
  tuning?: LiquidTuningConfig;
}

const groundRingGeo = new THREE.RingGeometry(0.2, 0.95, 32);

export const SubtractionBlobRenderer = forwardRef<
  SubtractionBlobRendererHandle,
  SubtractionBlobRendererProps
>(({ tuning = DEFAULT_LIQUID_TUNING }, ref) => {
  const material = useMemo(() => createSubtractionSDFMaterial(DEFAULT_LIQUID_TUNING), []);
  const groundGlowSourceRef = useRef<THREE.Mesh>(null);
  const groundGlowExtractorRef = useRef<THREE.Mesh>(null);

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
    updateState: (state: SubtractionBlobRenderState, time: number) => {
      const u = material.uniforms;
      u.uTime.value = time;
      u.uSourcePos.value.copy(state.sourcePos);
      u.uSourceRadius.value = state.sourceRadius;

      u.uExtractorPos.value.copy(state.extractorPos);
      u.uExtractorRadius.value = state.extractorRadius;
      u.uExtractorOpacity.value = state.extractorOpacity;

      u.uExtractedPos.value.copy(state.extractedPos);
      u.uExtractedRadius.value = state.extractedRadius;
      u.uExtractedOpacity.value = state.extractedOpacity;

      u.uExtractionAxis.value.copy(state.extractionAxis);
      u.uNeckStrength.value = state.neckStrength;
      u.uSourceBulge.value = state.sourceBulge;
      u.uSourceStretchAxis.value = state.sourceStretchAxis;
      u.uSourceSquashPerp.value = state.sourceSquashPerp;
      u.uMaterialize.value = state.materialize;

      // Ground Contact Glow Aura
      const mat = state.materialize;

      if (groundGlowSourceRef.current) {
        groundGlowSourceRef.current.position.set(state.sourcePos.x, -1.35, state.sourcePos.z);
        const s = Math.max(0.001, mat * (state.sourceRadius / 0.82));
        groundGlowSourceRef.current.scale.set(s, s, s);
        (groundGlowSourceRef.current.material as THREE.MeshBasicMaterial).opacity = 0.12 * mat;
      }

      if (groundGlowExtractorRef.current) {
        groundGlowExtractorRef.current.position.set(state.extractorPos.x, -1.35, state.extractorPos.z);
        const s = Math.max(0.001, mat * state.extractorOpacity * (state.extractorRadius / 0.70));
        groundGlowExtractorRef.current.scale.set(s, s, s);
        (groundGlowExtractorRef.current.material as THREE.MeshBasicMaterial).opacity =
          0.10 * mat * state.extractorOpacity;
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
        <boxGeometry args={[12, 6, 6]} />
      </mesh>

      {/* Ground Contact Glow Auras */}
      <mesh
        ref={groundGlowSourceRef}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={groundRingGeo}
      >
        <meshBasicMaterial
          color="#00ff66"
          transparent
          opacity={0.12}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      <mesh
        ref={groundGlowExtractorRef}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={groundRingGeo}
      >
        <meshBasicMaterial
          color="#00ff66"
          transparent
          opacity={0.10}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
});
