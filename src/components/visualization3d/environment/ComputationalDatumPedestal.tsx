import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clampDelta } from '../motion/MotionUtils';

export interface ComputationalDatumPedestalProps {
  isPaused?: boolean;
}

/**
 * ComputationalDatumPedestal
 * 
 * Replaces the awkward, generic flat floor grid with a sleek, recessed
 * holographic computation datum disk:
 * - Localized directly beneath the computation focal zone (y = -1.40)
 * - Concentric holographic rings and precision radial crosshair ticks
 * - Ultra-slow hypnotic rotation (0.01 rad/s)
 * - Never extends to the horizon; fades cleanly into the deep void
 */
export const ComputationalDatumPedestal: React.FC<ComputationalDatumPedestalProps> = ({
  isPaused = false,
}) => {
  const rotatingGroupRef = useRef<THREE.Group>(null);
  const counterRotatingRingRef = useRef<THREE.Group>(null);

  // Precision concentric rings and radial ticks geometry
  const datumLinesGeometry = useMemo(() => {
    const points: THREE.Vector3[] = [];
    const segments = 64;

    // 1. Inner Precision Circle (radius = 1.35)
    const rInner = 1.35;
    for (let i = 0; i < segments; i++) {
      const theta1 = (i / segments) * Math.PI * 2;
      const theta2 = ((i + 1) / segments) * Math.PI * 2;
      points.push(
        new THREE.Vector3(Math.cos(theta1) * rInner, 0, Math.sin(theta1) * rInner),
        new THREE.Vector3(Math.cos(theta2) * rInner, 0, Math.sin(theta2) * rInner)
      );
    }

    // 2. Outer Segmented Datum Ring (radius = 2.7, 16 segmented arcs)
    const rOuter = 2.7;
    const numArcs = 16;
    const arcAngle = (Math.PI * 2) / numArcs;
    for (let i = 0; i < numArcs; i++) {
      const startAngle = i * arcAngle;
      const endAngle = startAngle + arcAngle * 0.65; // gap in each segment
      const subSegs = 6;
      for (let j = 0; j < subSegs; j++) {
        const t1 = startAngle + (j / subSegs) * (endAngle - startAngle);
        const t2 = startAngle + ((j + 1) / subSegs) * (endAngle - startAngle);
        points.push(
          new THREE.Vector3(Math.cos(t1) * rOuter, 0, Math.sin(t1) * rOuter),
          new THREE.Vector3(Math.cos(t2) * rOuter, 0, Math.sin(t2) * rOuter)
        );
      }
    }

    // 3. Radial Crosshair Ticks (8 directions)
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const r1 = rInner - 0.15;
      const r2 = rInner + 0.15;
      points.push(
        new THREE.Vector3(Math.cos(angle) * r1, 0, Math.sin(angle) * r1),
        new THREE.Vector3(Math.cos(angle) * r2, 0, Math.sin(angle) * r2)
      );
      // Outer tick extension
      const r3 = rOuter - 0.12;
      const r4 = rOuter + 0.18;
      points.push(
        new THREE.Vector3(Math.cos(angle) * r3, 0, Math.sin(angle) * r3),
        new THREE.Vector3(Math.cos(angle) * r4, 0, Math.sin(angle) * r4)
      );
    }

    const geo = new THREE.BufferGeometry().setFromPoints(points);
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      datumLinesGeometry.dispose();
    };
  }, [datumLinesGeometry]);

  // Extremely slow, smooth rotation in useFrame (freezes cleanly when paused)
  useFrame((_, delta) => {
    if (isPaused) return;
    const dt = clampDelta(delta, 0.05);
    if (rotatingGroupRef.current) {
      rotatingGroupRef.current.rotation.y += dt * 0.012;
    }
    if (counterRotatingRingRef.current) {
      counterRotatingRingRef.current.rotation.y -= dt * 0.007;
    }
  });

  return (
    <group position={[0, -1.40, 0]}>
      {/* 1. Localized Soft Contact Shadow / Radial Gradient Occlusion Disc */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0, 3.4, 48]} />
        <meshBasicMaterial
          color="#010502"
          transparent
          opacity={0.7}
          depthWrite={false}
        />
      </mesh>

      {/* 2. Soft Ambient Ground Aura directly beneath the liquid focus */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.2, 2.2, 32]} />
        <meshBasicMaterial
          color="#00ff66"
          transparent
          opacity={0.06}
          depthWrite={false}
        />
      </mesh>

      {/* 3. Primary Rotating Holographic Datum Lines */}
      <group ref={rotatingGroupRef}>
        <lineSegments geometry={datumLinesGeometry}>
          <lineBasicMaterial
            color="#00ff66"
            transparent
            opacity={0.14}
            depthWrite={false}
          />
        </lineSegments>

        {/* 4. Cardinal Neon-Yellow Calibration Dots */}
        <mesh position={[2.7, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.07, 0.07]} />
          <meshBasicMaterial color="#facc15" transparent opacity={0.3} depthWrite={false} />
        </mesh>
        <mesh position={[-2.7, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.07, 0.07]} />
          <meshBasicMaterial color="#facc15" transparent opacity={0.3} depthWrite={false} />
        </mesh>
        <mesh position={[0, 0.005, 2.7]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.07, 0.07]} />
          <meshBasicMaterial color="#facc15" transparent opacity={0.3} depthWrite={false} />
        </mesh>
        <mesh position={[0, 0.005, -2.7]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.07, 0.07]} />
          <meshBasicMaterial color="#facc15" transparent opacity={0.3} depthWrite={false} />
        </mesh>
      </group>

      {/* 5. Subtle Counter-Rotating Fine Ring (radius = 3.2, 4 fine tick marks) */}
      <group ref={counterRotatingRingRef}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[3.18, 3.20, 48]} />
          <meshBasicMaterial
            color="#00ff66"
            transparent
            opacity={0.05}
            depthWrite={false}
          />
        </mesh>
      </group>
    </group>
  );
};
