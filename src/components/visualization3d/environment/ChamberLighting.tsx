import React, { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clampDelta } from '../motion/MotionUtils';

export interface ChamberLightingProps {
  isPaused?: boolean;
}

/**
 * ChamberLighting
 * 
 * Physically inspired, multi-point cinematic lighting designed to:
 * 1. Complement the liquid shader's studio environment reflections
 * 2. Cast elegant rim glints and specular highlights on liquid orbs
 * 3. Provide soft atmospheric breathing to make the computation space feel alive
 */
export const ChamberLighting: React.FC<ChamberLightingProps> = ({ isPaused = false }) => {
  const centerAuraRef = useRef<THREE.PointLight>(null);
  const leftConduitLightRef = useRef<THREE.PointLight>(null);
  const rightAccentLightRef = useRef<THREE.PointLight>(null);
  const elapsedRef = useRef<number>(0);

  useFrame((_, delta) => {
    if (!isPaused) {
      elapsedRef.current += clampDelta(delta, 0.05);
    }
    const t = elapsedRef.current;
    // Gentle atmospheric breathing of central computation aura
    if (centerAuraRef.current) {
      centerAuraRef.current.intensity = 0.95 + Math.sin(t * 0.85) * 0.22;
    }
    // Subtle breathing of lateral specular conduits
    if (leftConduitLightRef.current) {
      leftConduitLightRef.current.intensity = 1.35 + Math.sin(t * 0.6 + 1.2) * 0.2;
    }
    if (rightAccentLightRef.current) {
      rightAccentLightRef.current.intensity = 0.65 + Math.sin(t * 0.7 + 2.5) * 0.15;
    }
  });

  return (
    <group>
      {/* 1. Deep Oceanic/Slate Ambient Fill - keeps darks rich and preserves contrast */}
      <ambientLight color="#041208" intensity={0.75} />

      {/* 2. Key Directional Light - crisp cool mint-white for primary specular glints */}
      <directionalLight
        position={[3.2, 5.8, 4.0]}
        intensity={1.5}
        color="#e8fff4"
      />

      {/* 3. Rim Directional Light - signature neon green rim edge */}
      <directionalLight
        position={[-4.2, 3.2, -3.2]}
        intensity={2.0}
        color="#00ff66"
      />

      {/* 4. Left Specular Strip Light - aligns with lateral conduit at x = -5.2 */}
      <pointLight
        ref={leftConduitLightRef}
        position={[-5.2, 0.8, -1.8]}
        intensity={1.35}
        color="#00ff66"
        distance={12}
        decay={2}
      />

      {/* 5. Right Warm Specular Touch Light - delicate neon yellow kicker */}
      <pointLight
        ref={rightAccentLightRef}
        position={[4.8, -0.6, -1.8]}
        intensity={0.65}
        color="#facc15"
        distance={10}
        decay={2}
      />

      {/* 6. Central Atmospheric Glow Light - subtle breathing focal illumination */}
      <pointLight
        ref={centerAuraRef}
        position={[0, 0.3, 0.8]}
        intensity={0.95}
        color="#00ff66"
        distance={8}
        decay={2}
      />

      {/* 7. Under-bounce floor illumination */}
      <pointLight
        position={[0, -2.2, 0.6]}
        intensity={0.4}
        color="#0a2a16"
        distance={6}
        decay={2}
      />
    </group>
  );
};
