import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clampDelta } from '../motion/MotionUtils';

const motesVertexShader = /* glsl */ `
uniform float uTime;
attribute float aPhase;
attribute float aSpeed;
attribute float aSize;
attribute vec3 aColor;

varying vec3 vColor;
varying float vAlpha;

void main() {
  vColor = aColor;

  // Gentle 3D Brownian/sine floating drift
  vec3 pos = position;
  pos.y += sin(uTime * aSpeed * 0.8 + aPhase) * 0.14;
  pos.x += cos(uTime * aSpeed * 0.6 + aPhase) * 0.09;
  pos.z += sin(uTime * aSpeed * 0.5 + aPhase * 1.5) * 0.08;

  // Subtle breathing alpha
  vAlpha = 0.12 + 0.10 * sin(uTime * aSpeed + aPhase);

  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  // Attenuate point size by distance
  gl_PointSize = aSize * (35.0 / -mvPosition.z);
}
`;

const motesFragmentShader = /* glsl */ `
precision highp float;

varying vec3 vColor;
varying float vAlpha;

void main() {
  // Soft circular gaussian falloff from center of point
  vec2 coord = gl_PointCoord - vec2(0.5);
  float dist = length(coord);
  if (dist > 0.5) discard;

  float glow = smoothstep(0.5, 0.0, dist);
  glow = pow(glow, 1.6);

  gl_FragColor = vec4(vColor, vAlpha * glow);
}
`;

export interface AmbientEnergyMotesProps {
  isPaused?: boolean;
}

/**
 * AmbientEnergyMotes
 * 
 * Sparse, ultra-slow floating quantum energy particles suspended in the chamber:
 * - Provides rich 3D depth and parallax as user rotates the camera
 * - Minimalist (42 particles), ultra-low brightness (opacity 0.08–0.22)
 * - Restrained sine drift: never distracting, purely atmospheric
 */
export const AmbientEnergyMotes: React.FC<AmbientEnergyMotesProps> = ({ isPaused = false }) => {
  const pointsRef = useRef<THREE.Points>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const elapsedRef = useRef<number>(0);

  const particleCount = 42;

  const { positions, phases, speeds, sizes, colors } = useMemo(() => {
    const pos = new Float32Array(particleCount * 3);
    const pha = new Float32Array(particleCount);
    const spd = new Float32Array(particleCount);
    const siz = new Float32Array(particleCount);
    const col = new Float32Array(particleCount * 3);

    // Pre-seeded pseudo-random for deterministic chamber layout
    for (let i = 0; i < particleCount; i++) {
      // Bounding box: x: [-5.0, 5.0], y: [-1.6, 2.8], z: [-4.5, 1.2]
      pos[i * 3 + 0] = (Math.sin(i * 1.7) * 4.8);
      pos[i * 3 + 1] = -1.2 + ((i * 3.7) % 4.0);
      pos[i * 3 + 2] = -4.2 + ((i * 2.3) % 5.0);

      pha[i] = (i * 0.65) % (Math.PI * 2);
      spd[i] = 0.5 + (i % 5) * 0.15;
      siz[i] = 2.4 + (i % 3) * 1.2;

      // 85% signature cyber neon green, 15% delicate neon yellow
      if (i % 7 === 0) {
        // Neon yellow (#facc15)
        col[i * 3 + 0] = 0.98;
        col[i * 3 + 1] = 0.80;
        col[i * 3 + 2] = 0.10;
      } else {
        // Cyber neon green (#00ff66)
        col[i * 3 + 0] = 0.0;
        col[i * 3 + 1] = 1.0;
        col[i * 3 + 2] = 0.40;
      }
    }

    return {
      positions: pos,
      phases: pha,
      speeds: spd,
      sizes: siz,
      colors: col,
    };
  }, []);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
    }),
    []
  );

  useFrame((_, delta) => {
    if (!isPaused) {
      elapsedRef.current += clampDelta(delta, 0.05);
    }
    if (materialRef.current) {
      materialRef.current.uniforms.uTime.value = elapsedRef.current;
    }
  });

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          args={[positions, 3]}
        />
        <bufferAttribute
          attach="attributes-aPhase"
          args={[phases, 1]}
        />
        <bufferAttribute
          attach="attributes-aSpeed"
          args={[speeds, 1]}
        />
        <bufferAttribute
          attach="attributes-aSize"
          args={[sizes, 1]}
        />
        <bufferAttribute
          attach="attributes-aColor"
          args={[colors, 3]}
        />
      </bufferGeometry>
      <shaderMaterial
        ref={materialRef}
        vertexShader={motesVertexShader}
        fragmentShader={motesFragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
};
