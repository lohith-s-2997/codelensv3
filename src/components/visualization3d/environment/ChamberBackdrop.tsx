import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clampDelta } from '../motion/MotionUtils';
import { getLoopWorldTransform } from '../loop/nestedLoopTrackMath';

const backdropVertexShader = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const backdropFragmentShader = /* glsl */ `
precision highp float;

varying vec2 vUv;
uniform float uTime;

void main() {
  // Center coordinates [-1, 1]
  vec2 p = vUv * 2.0 - 1.0;
  p.x *= 1.5; // Aspect ratio adjustment

  float dist = length(p);

  // Near-black void and deep emerald computation chamber tones
  vec3 deepBlack = vec3(0.008, 0.015, 0.010);      // #020403
  vec3 chamberGreen = vec3(0.012, 0.032, 0.020);   // Deep emerald dark
  vec3 coreAura = vec3(0.018, 0.055, 0.032);       // Soft computational center glow

  // Vignette gradient
  float vignette = smoothstep(1.35, 0.2, dist);
  float innerGlow = smoothstep(0.75, 0.0, dist);

  vec3 color = mix(deepBlack, chamberGreen, vignette * 0.75);
  // Breathing center aura
  color += coreAura * innerGlow * (0.85 + 0.15 * sin(uTime * 0.5));

  // Subtle horizontal computation scan lines (slow, elegant, non-distracting)
  float scan = sin(vUv.y * 160.0 - uTime * 0.35);
  color += vec3(0.0, 0.009, 0.004) * (scan * 0.5 + 0.5) * vignette;

  // Tiny horizontal raster wave
  float wave = sin(vUv.y * 5.0 + uTime * 0.18) * 0.003;
  color += vec3(0.0, wave, wave * 0.5);

  gl_FragColor = vec4(color, 1.0);
}
`;

export interface ChamberBackdropProps {
  isPaused?: boolean;
  nestedDepth?: number;
}

export const ChamberBackdrop: React.FC<ChamberBackdropProps> = ({
  isPaused = false,
  nestedDepth = 0,
}) => {
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const elapsedRef = useRef<number>(0);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
    }),
    []
  );

  const backdropPlacement = useMemo(() => {
    if (nestedDepth <= 0) {
      return {
        position: [0, 0.5, -7.5] as [number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      };
    }
    const tf = getLoopWorldTransform(nestedDepth);
    return {
      position: [tf.origin.x, tf.origin.y + 0.5, tf.origin.z - 8.5] as [number, number, number],
      scale: [1.35, 1.35, 1] as [number, number, number],
    };
  }, [nestedDepth]);

  useFrame((_, delta) => {
    if (!isPaused) {
      elapsedRef.current += clampDelta(delta, 0.05);
    }
    if (materialRef.current) {
      materialRef.current.uniforms.uTime.value = elapsedRef.current;
    }
  });

  return (
    <mesh position={backdropPlacement.position} scale={backdropPlacement.scale}>
      <planeGeometry args={[28, 17]} />
      <shaderMaterial
        ref={materialRef}
        vertexShader={backdropVertexShader}
        fragmentShader={backdropFragmentShader}
        uniforms={uniforms}
        depthWrite={false}
      />
    </mesh>
  );
};
