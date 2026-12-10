import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clampDelta, dampScalar } from '../motion/MotionUtils';

export type CheckpointVisualStatus =
  | 'hidden'
  | 'preview'
  | 'approaching'
  | 'scanning'
  | 'true'
  | 'false'
  | 'dimmed';

export interface ConditionCheckpointProps {
  position: [number, number, number];
  quaternion: [number, number, number, number];
  status: CheckpointVisualStatus;
  isFocused: boolean;
  opacityScale?: number;
  getLiveProgress?: () => number;
  getLiveEmergence?: () => number;
  isPaused?: boolean;
}

// Smooth elliptical aperture geometries (integrated along the Decision Spine; NOT circular portals or diamonds)
const outerEllipseGeo = new THREE.TorusGeometry(0.56, 0.022, 16, 64);
const innerIrisGeo = new THREE.TorusGeometry(0.44, 0.015, 14, 56);
const saddleArcGeo = new THREE.TorusGeometry(0.64, 0.018, 12, 32, Math.PI * 0.42);
const apertureFieldGeo = new THREE.CircleGeometry(0.45, 56);

const STATUS_COLORS: Record<CheckpointVisualStatus, string> = {
  hidden: '#162833',
  preview: '#264d5e',
  approaching: '#38bdf8',
  scanning: '#38bdf8',
  true: '#00ff66',
  false: '#22d3ee',
  dimmed: '#1a3544',
};

const LENS_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LENS_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uScanY;
  uniform float uScanStrength;
  uniform float uFieldGlow;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec2 centered = (vUv - 0.5) * 2.0;
    float r = length(centered);
    if (r > 1.0) discard;

    // Subtle iris rim shimmer + vertical scanning wave inside the elliptical aperture
    float rim = smoothstep(0.62, 0.98, r) * (1.0 - smoothstep(0.96, 1.0, r));
    float innerMist = (1.0 - smoothstep(0.0, 0.95, r)) * (0.14 + 0.05 * sin(uTime * 2.2 - r * 5.0));

    float scanDist = abs(vUv.y - uScanY);
    float scanLine = exp(-pow(scanDist * 13.0, 2.0)) * uScanStrength;
    float scanHalo = exp(-pow(scanDist * 4.5, 2.0)) * 0.25 * uScanStrength;

    float alpha = (rim * (0.36 + uFieldGlow * 0.44) + innerMist * uFieldGlow + scanLine * 0.65 + scanHalo) * uOpacity;
    vec3 col = uColor * (0.85 + scanLine * 0.9 + uFieldGlow * 0.35);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.82));
  }
`;

/**
 * Reusable Elliptical Condition Checkpoint integrated seamlessly into the Decision Spine.
 * - Oriented perpendicular to the spine tangent so the DataOrb glides cleanly through it.
 * - Smoothly contracts its inner iris when rejected FALSE, flares neon lime on TRUE,
 *   and displays subtle outline preview for an emerging next checkpoint.
 */
export const ConditionCheckpoint: React.FC<ConditionCheckpointProps> = ({
  position,
  quaternion,
  status,
  isFocused,
  opacityScale = 1,
  getLiveProgress,
  getLiveEmergence,
  isPaused = false,
}) => {
  const rootRef = useRef<THREE.Group>(null);
  const irisGroupRef = useRef<THREE.Group>(null);
  const outerMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const irisMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const saddleTopMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const saddleBotMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const timeRef = useRef<number>(0);
  const scanStrengthRef = useRef<number>(0);
  const fieldGlowRef = useRef<number>(0);

  const colorHex = STATUS_COLORS[status];

  const lensMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uTime: { value: 0 },
        uScanY: { value: 0.5 },
        uScanStrength: { value: 0 },
        uFieldGlow: { value: 0.3 },
        uOpacity: { value: opacityScale },
      },
      vertexShader: LENS_VERTEX,
      fragmentShader: LENS_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
  }, []);

  useEffect(() => {
    return () => {
      lensMaterial.dispose();
    };
  }, [lensMaterial]);

  useEffect(() => {
    lensMaterial.uniforms.uColor.value.set(colorHex);
    lensMaterial.uniforms.uOpacity.value = opacityScale;
  }, [lensMaterial, colorHex, opacityScale]);

  useFrame((_, delta) => {
    const dt = clampDelta(delta, 0.05);
    const liveP = getLiveProgress ? getLiveProgress() : 0.5;
    const emergence = getLiveEmergence ? getLiveEmergence() : 1;

    if (!isPaused) {
      timeRef.current += dt;
      lensMaterial.uniforms.uTime.value = timeRef.current;
    }

    const isScanning = status === 'scanning';
    const isVerdictTrue = status === 'true';
    const isVerdictFalse = status === 'false';
    const isPreview = status === 'preview';
    const isDimmed = status === 'dimmed';

    // 1. Controlled scanning sweep inside the elliptical aperture
    const targetScan = isScanning
      ? 0.92
      : (isVerdictTrue || isVerdictFalse) && isFocused && liveP < 0.36
      ? (1 - liveP / 0.36) * 0.65
      : 0;
    scanStrengthRef.current = dampScalar(scanStrengthRef.current, targetScan, 9.0, dt);
    lensMaterial.uniforms.uScanStrength.value = scanStrengthRef.current;
    lensMaterial.uniforms.uScanY.value = isScanning
      ? 0.14 + 0.72 * (0.5 - 0.5 * Math.cos(liveP * Math.PI * 2.0))
      : 0.5;

    const targetGlow = isVerdictTrue
      ? 0.95
      : isScanning
      ? 0.72
      : status === 'approaching'
      ? 0.55
      : isVerdictFalse
      ? 0.45
      : isPreview
      ? 0.14
      : 0.08;
    fieldGlowRef.current = dampScalar(fieldGlowRef.current, targetGlow, 7.0, dt);
    lensMaterial.uniforms.uFieldGlow.value = fieldGlowRef.current;

    // 2. Inner elliptical aperture iris contraction on FALSE vs expansion on TRUE
    if (irisGroupRef.current) {
      const targetIrisScale = isVerdictTrue
        ? 1.1
        : isVerdictFalse
        ? 0.78 - 0.1 * Math.min(1, liveP)
        : isDimmed
        ? 0.68
        : isPreview
        ? 0.84
        : 1.0;
      const s = dampScalar(irisGroupRef.current.scale.x, targetIrisScale, 7.5, dt);
      irisGroupRef.current.scale.setScalar(s);
    }

    // 3. Root emergence scale from the spine
    if (rootRef.current) {
      const clampedEm = Math.max(0.01, Math.min(1, emergence));
      const targetRootScale =
        (isPreview ? 0.86 : 0.4 + 0.6 * clampedEm) * (isFocused ? 1.04 : 0.94);
      const nextScale = dampScalar(rootRef.current.scale.x, targetRootScale, 9.5, dt);
      rootRef.current.scale.setScalar(nextScale);
    }

    // 4. Smooth material emissive & opacity transitions
    const targetOpacity =
      (isPreview ? 0.24 : isDimmed ? 0.34 : isFocused ? 0.94 : 0.62) *
      opacityScale *
      emergence;
    const targetEmissive = isVerdictTrue
      ? 1.25
      : isScanning
      ? 0.95
      : status === 'approaching'
      ? 0.72
      : isVerdictFalse
      ? 0.68
      : isPreview
      ? 0.22
      : 0.14;

    if (outerMatRef.current) {
      outerMatRef.current.opacity = dampScalar(outerMatRef.current.opacity, targetOpacity, 7.5, dt);
      outerMatRef.current.emissiveIntensity = dampScalar(
        outerMatRef.current.emissiveIntensity,
        targetEmissive * 0.75,
        7.5,
        dt
      );
    }
    if (irisMatRef.current) {
      irisMatRef.current.opacity = dampScalar(
        irisMatRef.current.opacity,
        targetOpacity * 0.95,
        7.5,
        dt
      );
      irisMatRef.current.emissiveIntensity = dampScalar(
        irisMatRef.current.emissiveIntensity,
        targetEmissive * 1.15,
        7.5,
        dt
      );
    }
    if (saddleTopMatRef.current) {
      saddleTopMatRef.current.opacity = dampScalar(
        saddleTopMatRef.current.opacity,
        targetOpacity * 0.88,
        7.5,
        dt
      );
    }
    if (saddleBotMatRef.current) {
      saddleBotMatRef.current.opacity = dampScalar(
        saddleBotMatRef.current.opacity,
        targetOpacity * 0.88,
        7.5,
        dt
      );
    }
  });

  if (status === 'hidden') return null;

  const initialEm = getLiveEmergence ? getLiveEmergence() : 1;
  const initialScale =
    (status === 'preview' ? 0.86 : 0.4 + 0.6 * Math.max(0.01, Math.min(1, initialEm))) *
    (isFocused ? 1.04 : 0.94);

  return (
    <group
      ref={rootRef}
      position={position}
      quaternion={quaternion}
      scale={initialScale}
      name="condition-checkpoint"
    >
      {/* Elliptical outer housing oriented perpendicular to the spine tangent */}
      <mesh geometry={outerEllipseGeo} scale={[0.84, 1.32, 1]}>
        <meshStandardMaterial
          ref={outerMatRef}
          color="#0a161b"
          emissive={colorHex}
          emissiveIntensity={0.45}
          metalness={0.86}
          roughness={0.22}
          transparent
          opacity={0.85 * opacityScale}
        />
      </mesh>

      {/* Contracting / expanding inner elliptical iris ring + translucent scanning lens */}
      <group ref={irisGroupRef}>
        <mesh geometry={innerIrisGeo} scale={[0.84, 1.32, 1]}>
          <meshStandardMaterial
            ref={irisMatRef}
            color={colorHex}
            emissive={colorHex}
            emissiveIntensity={0.85}
            metalness={0.42}
            roughness={0.18}
            transparent
            opacity={0.85 * opacityScale}
          />
        </mesh>
        <mesh
          geometry={apertureFieldGeo}
          material={lensMaterial}
          scale={[0.82, 1.28, 1]}
        />
      </group>

      {/* Top & bottom structural saddle arcs clasping the checkpoint onto the glass ribbon */}
      <mesh
        geometry={saddleArcGeo}
        position={[0, 0.04, 0]}
        rotation={[0, 0, Math.PI * 0.29]}
        scale={[0.84, 1.32, 1]}
      >
        <meshStandardMaterial
          ref={saddleTopMatRef}
          color="#0d1d22"
          emissive={colorHex}
          emissiveIntensity={0.35}
          metalness={0.88}
          roughness={0.24}
          transparent
          opacity={0.78 * opacityScale}
        />
      </mesh>
      <mesh
        geometry={saddleArcGeo}
        position={[0, -0.04, 0]}
        rotation={[0, 0, -Math.PI * 0.71]}
        scale={[0.84, 1.32, 1]}
      >
        <meshStandardMaterial
          ref={saddleBotMatRef}
          color="#0d1d22"
          emissive={colorHex}
          emissiveIntensity={0.35}
          metalness={0.88}
          roughness={0.24}
          transparent
          opacity={0.78 * opacityScale}
        />
      </mesh>
    </group>
  );
};
