import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clampDelta } from '../motion/MotionUtils';

const traceLineVertexShader = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const traceLineFragmentShader = /* glsl */ `
precision highp float;

varying vec2 vUv;
uniform float uTime;
uniform float uSpeed;
uniform float uOffset;
uniform vec3 uBaseColor;
uniform vec3 uPulseColor;

void main() {
  // Normalized coordinate along the line [0, 1]
  float x = vUv.x;

  // Base faint baseline opacity
  float baseAlpha = 0.035;

  // Moving energy pulse packet
  float pulsePos = fract(uTime * uSpeed + uOffset);
  float distToPulse = abs(x - pulsePos);
  // Also wrap-around handling
  distToPulse = min(distToPulse, 1.0 - distToPulse);

  float pulse = exp(-distToPulse * distToPulse * 64.0); // Gaussian pulse packet
  float alpha = baseAlpha + pulse * 0.16;

  vec3 color = mix(uBaseColor, uPulseColor, pulse);

  // Fade near the left and right ends of the line
  float edgeFade = smoothstep(0.0, 0.12, x) * smoothstep(1.0, 0.88, x);
  alpha *= edgeFade;

  gl_FragColor = vec4(color, alpha);
}
`;

interface TraceLineProps {
  position: [number, number, number];
  length: number;
  speed: number;
  offset: number;
  baseColor?: string;
  pulseColor?: string;
  isPaused?: boolean;
}

const SingleTraceLine: React.FC<TraceLineProps> = ({
  position,
  length,
  speed,
  offset,
  baseColor = '#00ff66',
  pulseColor = '#86efac',
  isPaused = false,
}) => {
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const elapsedRef = useRef<number>(0);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSpeed: { value: speed },
      uOffset: { value: offset },
      uBaseColor: { value: new THREE.Color(baseColor) },
      uPulseColor: { value: new THREE.Color(pulseColor) },
    }),
    [speed, offset, baseColor, pulseColor]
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
    <mesh position={position}>
      <planeGeometry args={[length, 0.02]} />
      <shaderMaterial
        ref={materialRef}
        vertexShader={traceLineVertexShader}
        fragmentShader={traceLineFragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
      />
    </mesh>
  );
};

export interface DataFlowTraceLinesProps {
  isPaused?: boolean;
}

/**
 * DataFlowTraceLines
 * 
 * Thin, atmospheric data-flow streaks running through the chamber mid-ground:
 * - Subtle pulses traveling horizontally across the lines
 * - Demonstrates live semantic bus activity in the digital environment
 * - Kept strictly in low brightness hierarchy (peak opacity ~0.18)
 */
export const DataFlowTraceLines: React.FC<DataFlowTraceLinesProps> = ({ isPaused = false }) => {
  return (
    <group>
      {/* Upper Data Bus at y = 2.1 */}
      <SingleTraceLine
        position={[0, 2.1, -4.0]}
        length={10.5}
        speed={0.09}
        offset={0.15}
        baseColor="#00ff66"
        pulseColor="#86efac"
        isPaused={isPaused}
      />

      {/* Mid-Lower Data Bus at y = -0.7 */}
      <SingleTraceLine
        position={[-0.5, -0.7, -3.8]}
        length={9.2}
        speed={0.12}
        offset={0.62}
        baseColor="#00ff66"
        pulseColor="#facc15"
        isPaused={isPaused}
      />

      {/* Deep Background Data Bus at y = 0.9 */}
      <SingleTraceLine
        position={[0.8, 0.9, -4.6]}
        length={11.0}
        speed={0.07}
        offset={0.40}
        baseColor="#00ff66"
        pulseColor="#00ff66"
        isPaused={isPaused}
      />
    </group>
  );
};
