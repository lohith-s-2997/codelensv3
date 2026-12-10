import React, { useEffect, useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ValueLabel } from './ValueLabel';
import { clampDelta, dampScalar } from './motion/MotionUtils';

export interface DataOrbProps {
  id: string;
  name?: string;
  value: unknown;
  position: [number, number, number];
  visible?: boolean;
  isHighlighted?: boolean;
  isPaused?: boolean;
  scaleMultiplier?: number;
  getDynamicPosition?: (outPos: THREE.Vector3) => void;
  snapOnMount?: boolean;
  isTraveling?: boolean;
  travelColor?: string;
}

// Shared geometries for optimal GPU reuse
const outerSphereGeo = new THREE.SphereGeometry(0.85, 64, 64);
const innerFluidGeo = new THREE.SphereGeometry(0.68, 40, 40);
const innerCoreGeo = new THREE.SphereGeometry(0.42, 32, 32);
const groundGlowGeo = new THREE.RingGeometry(0.2, 0.95, 32);

const _dynTargetPos = new THREE.Vector3();

const FLUID_VERTEX = `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FLUID_FRAGMENT = `
  uniform float uTime;
  uniform float uActive;
  uniform vec3 uColor;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  void main() {
    if (uActive <= 0.01) discard;
    vec3 viewDir = normalize(-vViewPos);
    float fresnel = pow(1.0 - max(0.0, dot(viewDir, normalize(vNormal))), 2.2);
    float waveA = sin(vLocalPos.y * 6.5 - uTime * 3.4 + vLocalPos.x * 3.2);
    float waveB = cos(vLocalPos.z * 5.8 + uTime * 2.6 - vLocalPos.y * 2.4);
    float fluid = 0.5 + 0.5 * (waveA * 0.55 + waveB * 0.45);
    float alpha = (0.12 + fresnel * 0.34) * (0.65 + 0.35 * fluid) * uActive;
    vec3 col = mix(vec3(0.0, 1.0, 0.4), uColor, 0.55);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.48));
  }
`;

export const DataOrb: React.FC<DataOrbProps> = ({
  name,
  value,
  position,
  visible = true,
  isHighlighted = false,
  isPaused = false,
  scaleMultiplier = 1,
  getDynamicPosition,
  snapOnMount = false,
  isTraveling = false,
  travelColor = '#00ff66',
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const outerMeshRef = useRef<THREE.Mesh>(null);
  const innerCoreRef = useRef<THREE.Mesh>(null);
  const innerMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const currentScale = useRef<number>(
    visible ? (snapOnMount ? scaleMultiplier : 0.08 * scaleMultiplier) : 0.001
  );
  const currentPos = useRef<[number, number, number]>([
    position[0],
    position[1],
    position[2],
  ]);
  const prevValueRef = useRef<unknown>(value);
  const updatePulseRef = useRef<number>(0);
  const ambientTimeRef = useRef<number>(0);
  const fluidActiveRef = useRef<number>(isTraveling ? 1 : 0);

  // Sync initial position cleanly when snapOnMount is requested
  useEffect(() => {
    if (!snapOnMount) return;
    if (getDynamicPosition) {
      getDynamicPosition(_dynTargetPos);
      currentPos.current = [_dynTargetPos.x, _dynTargetPos.y, _dynTargetPos.z];
    } else {
      currentPos.current = [position[0], position[1], position[2]];
    }
    if (groupRef.current) {
      groupRef.current.position.set(
        currentPos.current[0],
        currentPos.current[1],
        currentPos.current[2]
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapOnMount]);

  // Trigger subtle update pulse in effect rather than render body
  useEffect(() => {
    if (prevValueRef.current !== value) {
      prevValueRef.current = value;
      updatePulseRef.current = 1.0;
    }
  }, [value]);

  const fluidMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uActive: { value: 0 },
        uColor: { value: new THREE.Color(travelColor) },
      },
      vertexShader: FLUID_VERTEX,
      fragmentShader: FLUID_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }, []);

  useEffect(() => {
    return () => {
      fluidMaterial.dispose();
    };
  }, [fluidMaterial]);

  useEffect(() => {
    fluidMaterial.uniforms.uColor.value.set(travelColor);
  }, [fluidMaterial, travelColor]);

  // Deterministic seed based on name to offset subtle floating phase
  const phaseOffset = useMemo(() => {
    let hash = 0;
    const str = name || 'orb';
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return ((Math.abs(hash) % 100) / 100) * Math.PI * 2;
  }, [name]);

  // Frame-rate-independent materialization, smooth repositioning, and pause-safe floating
  useFrame((_, delta) => {
    if (!groupRef.current) return;

    const dt = clampDelta(delta, 0.05);
    if (!isPaused) {
      ambientTimeRef.current += dt;
      updatePulseRef.current = dampScalar(updatePulseRef.current, 0, 4.5, dt);
      fluidActiveRef.current = dampScalar(
        fluidActiveRef.current,
        isTraveling ? 1 : 0,
        5.5,
        dt
      );
      fluidMaterial.uniforms.uTime.value = ambientTimeRef.current;
    }
    fluidMaterial.uniforms.uActive.value = fluidActiveRef.current;

    const t = ambientTimeRef.current;

    // Smooth entrance/exit scale transition + subtle pulse when updated or highlighted
    const targetScale = visible
      ? (1.0 + updatePulseRef.current * 0.14 + (isHighlighted ? 0.04 : 0)) * scaleMultiplier
      : 0.001;
    currentScale.current = dampScalar(currentScale.current, targetScale, 6.5, dt);

    const shouldRender = visible || currentScale.current > 0.012;
    groupRef.current.visible = shouldRender;
    if (!shouldRender) return;

    groupRef.current.scale.setScalar(currentScale.current);

    if (getDynamicPosition) {
      getDynamicPosition(_dynTargetPos);
      // Lock closely along deterministic curves during playback, smooth damp on discrete steps
      const posLambda = isPaused ? 12.0 : 28.0;
      currentPos.current[0] = dampScalar(currentPos.current[0], _dynTargetPos.x, posLambda, dt);
      currentPos.current[1] = dampScalar(currentPos.current[1], _dynTargetPos.y, posLambda, dt);
      currentPos.current[2] = dampScalar(currentPos.current[2], _dynTargetPos.z, posLambda, dt);
    } else {
      // Smoothly damp spatial position when layout shifts as variables are created
      currentPos.current[0] = dampScalar(currentPos.current[0], position[0], 7.0, dt);
      currentPos.current[1] = dampScalar(currentPos.current[1], position[1], 7.0, dt);
      currentPos.current[2] = dampScalar(currentPos.current[2], position[2], 7.0, dt);
    }

    // Subtle liquid hover float (freezes cleanly while paused; damped during curved travel)
    const hoverAmp = isTraveling ? 0.016 : 0.04;
    const hoverY = Math.sin(t * 1.6 + phaseOffset) * hoverAmp;
    groupRef.current.position.set(
      currentPos.current[0],
      currentPos.current[1] + hoverY,
      currentPos.current[2]
    );

    // Inner core gentle breathing glow + highlight/update boost
    if (innerCoreRef.current) {
      const pulse =
        1.0 +
        Math.sin(t * 2.2 + phaseOffset) * 0.08 +
        updatePulseRef.current * 0.22 +
        (isHighlighted ? 0.1 : 0);
      innerCoreRef.current.scale.setScalar(pulse);
    }

    if (innerMatRef.current) {
      const targetIntensity =
        0.85 +
        (isHighlighted ? 0.65 : 0) +
        (isTraveling ? 0.35 : 0) +
        updatePulseRef.current * 0.9;
      innerMatRef.current.emissiveIntensity = dampScalar(
        innerMatRef.current.emissiveIntensity,
        targetIntensity,
        8.0,
        dt
      );
    }
  });

  return (
    <group ref={groupRef} position={position}>
      {/* 1. Outer Glass/Liquid Shell (Physically based, spherical silhouette preserved) */}
      <mesh ref={outerMeshRef} geometry={outerSphereGeo} castShadow receiveShadow>
        <meshPhysicalMaterial
          color="#041208"
          roughness={0.12}
          metalness={0.15}
          transmission={0.65}
          ior={1.48}
          thickness={1.8}
          specularIntensity={1.0}
          specularColor="#00ff66"
          clearcoat={1.0}
          clearcoatRoughness={0.06}
          emissive="#00240d"
          emissiveIntensity={isHighlighted ? 0.55 : 0.35}
          transparent
          opacity={0.96}
        />
      </mesh>

      {/* 1B. Restrained Internal Fluid Energy Shimmer (strictly inside glass shell) */}
      <mesh geometry={innerFluidGeo} material={fluidMaterial} />

      {/* 2. Inner Ethereal Neon Energy Core */}
      <mesh ref={innerCoreRef} geometry={innerCoreGeo}>
        <meshStandardMaterial
          ref={innerMatRef}
          color="#00ff66"
          emissive="#00ff66"
          emissiveIntensity={0.85}
          roughness={0.3}
          transparent
          opacity={0.32}
        />
      </mesh>

      {/* 3. Subtle Outer Rim Fresnel Accent Mesh */}
      <mesh geometry={outerSphereGeo} scale={1.002}>
        <meshBasicMaterial
          color="#00ff66"
          wireframe
          transparent
          opacity={0.04}
        />
      </mesh>

      {/* 4. Ground Shadow & Neon Ambient Floor Contact Aura */}
      <mesh
        geometry={groundGlowGeo}
        position={[0, -1.35, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <meshBasicMaterial
          color="#00ff66"
          transparent
          opacity={0.12}
          depthWrite={false}
        />
      </mesh>

      {/* 5. Independent Labels (Name above, Value centered) */}
      <ValueLabel name={name} value={value} />
    </group>
  );
};
