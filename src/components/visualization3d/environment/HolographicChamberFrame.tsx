import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clampDelta } from '../motion/MotionUtils';

export interface HolographicChamberFrameProps {
  isPaused?: boolean;
}

/**
 * HolographicChamberFrame
 * 
 * Architectural holographic line framing that defines the computation chamber:
 * - Rear floating boundary portal frame with sci-fi corner bracket reticles
 * - Lateral vertical specular light conduits at x = ±5.2 that reflect on the orbs
 * - Subtle neon-yellow telemetry calibration markers
 */
export const HolographicChamberFrame: React.FC<HolographicChamberFrameProps> = ({
  isPaused = false,
}) => {
  const leftConduitRef = useRef<THREE.Mesh>(null);
  const rightConduitRef = useRef<THREE.Mesh>(null);
  const elapsedRef = useRef<number>(0);

  // Construct rear rectangular frame with corner brackets
  const frameGeometry = useMemo(() => {
    const w = 5.6; // half-width
    const h = 3.2; // half-height
    const c = 0.55; // corner bracket segment length
    const points: THREE.Vector3[] = [];

    // Top-Left corner L-bracket
    points.push(new THREE.Vector3(-w, h, 0), new THREE.Vector3(-w + c, h, 0));
    points.push(new THREE.Vector3(-w, h, 0), new THREE.Vector3(-w, h - c, 0));

    // Top-Right corner L-bracket
    points.push(new THREE.Vector3(w, h, 0), new THREE.Vector3(w - c, h, 0));
    points.push(new THREE.Vector3(w, h, 0), new THREE.Vector3(w, h - c, 0));

    // Bottom-Left corner L-bracket
    points.push(new THREE.Vector3(-w, -h, 0), new THREE.Vector3(-w + c, -h, 0));
    points.push(new THREE.Vector3(-w, -h, 0), new THREE.Vector3(-w, -h + c, 0));

    // Bottom-Right corner L-bracket
    points.push(new THREE.Vector3(w, -h, 0), new THREE.Vector3(w - c, -h, 0));
    points.push(new THREE.Vector3(w, -h, 0), new THREE.Vector3(w, -h + c, 0));

    // Midpoint datum tick marks
    points.push(new THREE.Vector3(0, h + 0.1, 0), new THREE.Vector3(0, h - 0.1, 0));
    points.push(new THREE.Vector3(0, -h + 0.1, 0), new THREE.Vector3(0, -h - 0.1, 0));
    points.push(new THREE.Vector3(-w - 0.1, 0, 0), new THREE.Vector3(-w + 0.1, 0, 0));
    points.push(new THREE.Vector3(w - 0.1, 0, 0), new THREE.Vector3(w + 0.1, 0, 0));

    // Distant faint top and bottom boundary guidelines
    points.push(new THREE.Vector3(-w * 1.3, h, 0), new THREE.Vector3(w * 1.3, h, 0));
    points.push(new THREE.Vector3(-w * 1.3, -h, 0), new THREE.Vector3(w * 1.3, -h, 0));

    const geo = new THREE.BufferGeometry().setFromPoints(points);
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      frameGeometry.dispose();
    };
  }, [frameGeometry]);

  // Subtle breathing pulse for vertical light conduits
  useFrame((_, delta) => {
    if (!isPaused) {
      elapsedRef.current += clampDelta(delta, 0.05);
    }
    const t = elapsedRef.current;
    if (leftConduitRef.current) {
      const mat = leftConduitRef.current.material as THREE.MeshBasicMaterial;
      if (mat) mat.opacity = 0.22 + Math.sin(t * 0.7) * 0.05;
    }
    if (rightConduitRef.current) {
      const mat = rightConduitRef.current.material as THREE.MeshBasicMaterial;
      if (mat) mat.opacity = 0.22 + Math.sin(t * 0.7 + 1.5) * 0.05;
    }
  });

  return (
    <group>
      {/* 1. Rear Floating Portal Frame at z = -4.5 */}
      <group position={[0, 0.2, -4.5]}>
        <lineSegments geometry={frameGeometry}>
          <lineBasicMaterial
            color="#00ff66"
            transparent
            opacity={0.12}
            depthWrite={false}
          />
        </lineSegments>

        {/* Tiny Neon-Yellow Telemetry Notches at Corners */}
        <mesh position={[-5.6, 3.2, 0.01]}>
          <planeGeometry args={[0.08, 0.08]} />
          <meshBasicMaterial color="#facc15" transparent opacity={0.25} depthWrite={false} />
        </mesh>
        <mesh position={[5.6, 3.2, 0.01]}>
          <planeGeometry args={[0.08, 0.08]} />
          <meshBasicMaterial color="#facc15" transparent opacity={0.25} depthWrite={false} />
        </mesh>
        <mesh position={[-5.6, -3.2, 0.01]}>
          <planeGeometry args={[0.08, 0.08]} />
          <meshBasicMaterial color="#facc15" transparent opacity={0.25} depthWrite={false} />
        </mesh>
        <mesh position={[5.6, -3.2, 0.01]}>
          <planeGeometry args={[0.08, 0.08]} />
          <meshBasicMaterial color="#facc15" transparent opacity={0.25} depthWrite={false} />
        </mesh>
      </group>

      {/* 2. Left Lateral Specular Light Conduit at x = -5.2, z = -2.0 */}
      <group position={[-5.2, 0.4, -2.0]}>
        {/* Core luminous vertical strip */}
        <mesh ref={leftConduitRef}>
          <planeGeometry args={[0.04, 6.4]} />
          <meshBasicMaterial color="#00ff66" transparent opacity={0.22} depthWrite={false} />
        </mesh>
        {/* Soft outer glow ribbon */}
        <mesh position={[0, 0, -0.01]}>
          <planeGeometry args={[0.22, 6.4]} />
          <meshBasicMaterial color="#00ff66" transparent opacity={0.05} depthWrite={false} />
        </mesh>
      </group>

      {/* 3. Right Lateral Specular Light Conduit at x = +5.2, z = -2.0 */}
      <group position={[5.2, 0.4, -2.0]}>
        {/* Core luminous vertical strip */}
        <mesh ref={rightConduitRef}>
          <planeGeometry args={[0.04, 6.4]} />
          <meshBasicMaterial color="#00ff66" transparent opacity={0.22} depthWrite={false} />
        </mesh>
        {/* Soft outer glow ribbon */}
        <mesh position={[0, 0, -0.01]}>
          <planeGeometry args={[0.22, 6.4]} />
          <meshBasicMaterial color="#00ff66" transparent opacity={0.05} depthWrite={false} />
        </mesh>
        {/* Tiny neon yellow calibration notches */}
        <mesh position={[0, 1.2, 0.01]}>
          <planeGeometry args={[0.12, 0.03]} />
          <meshBasicMaterial color="#facc15" transparent opacity={0.35} depthWrite={false} />
        </mesh>
        <mesh position={[0, -1.2, 0.01]}>
          <planeGeometry args={[0.12, 0.03]} />
          <meshBasicMaterial color="#facc15" transparent opacity={0.35} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
};
