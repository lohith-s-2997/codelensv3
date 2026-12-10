import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clampDelta, dampScalar } from '../motion/MotionUtils';

export type GateVisualStatus =
  | 'pending'
  | 'evaluating'
  | 'true'
  | 'false'
  | 'dimmed';

export interface DecisionGateProps {
  position: [number, number, number];
  branchKind: 'if' | 'elif';
  conditionText?: string;
  status: GateVisualStatus;
  evalStage?: 'scanning' | 'verdict';
  isFocused: boolean;
  formationProgress?: number;
  getLiveFormationProgress?: () => number;
  activationProgress?: number;
  opacityScale?: number;
  isPaused?: boolean;
  getLiveProgress?: () => number;
}

// Layer A: Outer Geometric Glass Prism & Curved Metallic Cradle Arcs (non-diamond holographic silhouette)
const glassPrismGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.68, 6, 1, false);
const glassPrismEdgesGeo = new THREE.EdgesGeometry(glassPrismGeo, 18);
const scanSleeveGeo = new THREE.CylinderGeometry(0.41, 0.41, 0.62, 24, 1, true);
const prismRimTopGeo = new THREE.TorusGeometry(0.46, 0.015, 12, 6);
const prismRimBottomGeo = new THREE.TorusGeometry(0.46, 0.015, 12, 6);
const outerCradleArcGeo = new THREE.TorusGeometry(0.74, 0.022, 16, 48, Math.PI * 0.64);
const pedestalBaseGeo = new THREE.CylinderGeometry(0.54, 0.64, 0.05, 36);
const floorDatumRingGeo = new THREE.TorusGeometry(0.62, 0.014, 12, 48);

// Layer B: Single Refined Inner Energy Ring & Evaluation Core
const innerEnergyRingGeo = new THREE.TorusGeometry(0.56, 0.017, 14, 56);
const innerCoreSphereGeo = new THREE.SphereGeometry(0.16, 28, 28);
const coreAuraDiscGeo = new THREE.RingGeometry(0.2, 0.44, 48);

const STATUS_COLORS: Record<GateVisualStatus, string> = {
  pending: '#22d3ee',
  evaluating: '#38bdf8',
  true: '#00ff66',
  false: '#ff4d6d',
  dimmed: '#1e3a4c',
};

const AURA_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AURA_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uOpacity;
  uniform float uScanPulse;
  varying vec2 vUv;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float wave = 0.72 + 0.28 * sin(uTime * 2.1 - r * (5.5 + uScanPulse * 3.0));
    float edge = smoothstep(1.0, 0.36, r) * smoothstep(0.16, 0.44, r);
    float alpha = edge * wave * uIntensity * uOpacity;
    gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.78));
  }
`;

const SCAN_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SCAN_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uScanY;
  uniform float uStrength;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    if (uStrength <= 0.01) discard;
    float dist = abs(vUv.y - uScanY);
    float band = exp(-pow(dist * 10.5, 2.0));
    float halo = exp(-pow(dist * 3.8, 2.0)) * 0.28;
    float alpha = (band * 0.75 + halo) * uStrength * uOpacity;
    gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.72));
  }
`;

/**
 * Quantum Decision Core (Stage D4.2 + D4.3)
 * Layer A: Floating translucent glass/metallic holographic prism housing with controlled scan sweep.
 * Layer B: Single refined luminous inner energy ring surrounding the evaluation core.
 * Layer C: Central condition typography handled cleanly by DecisionLabels.
 */
export const DecisionGate: React.FC<DecisionGateProps> = ({
  position,
  status,
  evalStage,
  isFocused,
  formationProgress = 1,
  getLiveFormationProgress,
  activationProgress = 0,
  opacityScale = 1,
  isPaused = false,
  getLiveProgress,
}) => {
  const rootRef = useRef<THREE.Group>(null);
  const innerRingRef = useRef<THREE.Mesh>(null);
  const innerRingMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const coreMeshRef = useRef<THREE.Mesh>(null);
  const coreMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const timeRef = useRef<number>(0);
  const scanStrengthRef = useRef<number>(0);

  const colorHex = STATUS_COLORS[status];

  const auraMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uTime: { value: 0 },
        uIntensity: { value: isFocused ? 0.65 : 0.3 },
        uOpacity: { value: opacityScale },
        uScanPulse: { value: 0 },
      },
      vertexShader: AURA_VERTEX,
      fragmentShader: AURA_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
  }, []);

  const scanMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uScanY: { value: 0.5 },
        uStrength: { value: 0 },
        uOpacity: { value: opacityScale },
      },
      vertexShader: SCAN_VERTEX,
      fragmentShader: SCAN_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
  }, []);

  const edgeMaterial = useMemo(() => {
    return new THREE.LineBasicMaterial({
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.42,
    });
  }, []);

  useEffect(() => {
    return () => {
      auraMaterial.dispose();
      scanMaterial.dispose();
      edgeMaterial.dispose();
    };
  }, [auraMaterial, scanMaterial, edgeMaterial]);

  useEffect(() => {
    const activeGlow =
      status === 'dimmed'
        ? 0.12
        : isFocused
        ? 0.58 + Math.min(1, Math.max(0, activationProgress)) * 0.25
        : 0.28;
    auraMaterial.uniforms.uColor.value.set(colorHex);
    auraMaterial.uniforms.uIntensity.value = activeGlow;
    auraMaterial.uniforms.uOpacity.value = opacityScale;

    scanMaterial.uniforms.uColor.value.set(colorHex);
    scanMaterial.uniforms.uOpacity.value = opacityScale;

    edgeMaterial.color.set(colorHex);
    edgeMaterial.opacity =
      (status === 'dimmed' ? 0.16 : isFocused ? 0.54 : 0.3) * opacityScale;
  }, [
    auraMaterial,
    scanMaterial,
    edgeMaterial,
    colorHex,
    status,
    isFocused,
    activationProgress,
    opacityScale,
  ]);

  useFrame((_, delta) => {
    const dt = clampDelta(delta, 0.05);
    const liveProgress = getLiveProgress ? getLiveProgress() : 0.5;
    const isScanning =
      isFocused && (status === 'evaluating' || evalStage === 'scanning');

    if (!isPaused) {
      timeRef.current += dt;
      auraMaterial.uniforms.uTime.value = timeRef.current;

      if (innerRingRef.current) {
        const speedMul = isScanning ? 0.72 : isFocused ? 0.32 : 0.18;
        innerRingRef.current.rotation.z += dt * speedMul;
      }
      if (coreMeshRef.current) {
        const pulseAmp = isScanning ? 0.08 : 0.045;
        const pulseFreq = isScanning ? 3.4 : 2.2;
        const pulse = 1 + Math.sin(timeRef.current * pulseFreq) * pulseAmp;
        coreMeshRef.current.scale.setScalar(pulse);
      }
    }

    // Controlled luminous scanning wave across the prism during condition evaluation
    const targetScanStrength = isScanning
      ? 0.88
      : isFocused && (status === 'true' || status === 'false') && liveProgress < 0.38
      ? (1 - liveProgress / 0.38) * 0.62
      : 0;
    scanStrengthRef.current = dampScalar(
      scanStrengthRef.current,
      targetScanStrength,
      8.0,
      dt
    );
    scanMaterial.uniforms.uStrength.value = scanStrengthRef.current;
    scanMaterial.uniforms.uScanY.value = isScanning
      ? 0.16 + 0.68 * (0.5 - 0.5 * Math.cos(liveProgress * Math.PI * 2.0))
      : 0.5 + Math.sin(liveProgress * Math.PI) * 0.35;

    auraMaterial.uniforms.uScanPulse.value = scanStrengthRef.current;

    if (coreMatRef.current) {
      const targetCoreEmissive = isScanning
        ? 1.25
        : status === 'true' || status === 'false'
        ? 1.05
        : status === 'dimmed'
        ? 0.18
        : 0.65;
      coreMatRef.current.emissiveIntensity = dampScalar(
        coreMatRef.current.emissiveIntensity,
        targetCoreEmissive,
        7.5,
        dt
      );
    }

    if (innerRingMatRef.current) {
      const targetRingEmissive = isScanning
        ? 1.05
        : status === 'true' || status === 'false'
        ? 0.92
        : status === 'dimmed'
        ? 0.15
        : 0.45;
      innerRingMatRef.current.emissiveIntensity = dampScalar(
        innerRingMatRef.current.emissiveIntensity,
        targetRingEmissive,
        7.5,
        dt
      );
    }

    if (rootRef.current) {
      const liveForm = getLiveFormationProgress
        ? getLiveFormationProgress()
        : formationProgress;
      const clampedForm = Math.max(0, Math.min(1, liveForm));
      const targetScale =
        (0.32 + 0.68 * clampedForm) * (isFocused ? 1.03 : 0.92);
      rootRef.current.scale.setScalar(
        dampScalar(rootRef.current.scale.x, targetScale, 10.0, dt)
      );
    }
  });

  const initialForm = getLiveFormationProgress
    ? getLiveFormationProgress()
    : formationProgress;
  const initialScale =
    (0.32 + 0.68 * Math.max(0, Math.min(1, initialForm))) *
    (isFocused ? 1.03 : 0.92);

  const frameOpacity =
    (status === 'dimmed' ? 0.26 : isFocused ? 0.92 : 0.56) * opacityScale;
  const emissiveIntensity =
    status === 'dimmed' ? 0.14 : isFocused ? 0.72 : 0.36;

  return (
    <group
      ref={rootRef}
      position={position}
      scale={initialScale}
      name="quantum-decision-core"
    >
      {/* LAYER A: Outer Translucent Glass Prism Housing & Curved Metallic Cradle */}
      <group>
        {/* Translucent Faceted Hexagonal Glass Housing */}
        <mesh geometry={glassPrismGeo} rotation={[0, Math.PI / 6, 0]}>
          <meshPhysicalMaterial
            color="#04130d"
            roughness={0.09}
            metalness={0.08}
            transmission={0.72}
            ior={1.48}
            thickness={0.95}
            specularIntensity={0.9}
            specularColor={colorHex}
            clearcoat={1.0}
            clearcoatRoughness={0.06}
            emissive={colorHex}
            emissiveIntensity={emissiveIntensity * 0.18}
            transparent
            opacity={(status === 'dimmed' ? 0.35 : 0.78) * opacityScale}
            depthWrite={false}
          />
        </mesh>

        {/* Controlled Holographic Scanning Sweep Layer inside the Glass Prism */}
        <mesh geometry={scanSleeveGeo} material={scanMaterial} />

        {/* Subtle Metallic Edge Highlights on Prism */}
        <lineSegments
          geometry={glassPrismEdgesGeo}
          material={edgeMaterial}
          rotation={[0, Math.PI / 6, 0]}
        />

        {/* Metallic Top & Bottom Prism Rim Collars */}
        <mesh
          geometry={prismRimTopGeo}
          position={[0, 0.34, 0]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <meshStandardMaterial
            color="#0d1b16"
            emissive={colorHex}
            emissiveIntensity={emissiveIntensity * 0.55}
            metalness={0.85}
            roughness={0.22}
            transparent
            opacity={frameOpacity}
          />
        </mesh>
        <mesh
          geometry={prismRimBottomGeo}
          position={[0, -0.34, 0]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <meshStandardMaterial
            color="#0d1b16"
            emissive={colorHex}
            emissiveIntensity={emissiveIntensity * 0.55}
            metalness={0.85}
            roughness={0.22}
            transparent
            opacity={frameOpacity}
          />
        </mesh>

        {/* Left & Right Curved Holographic Cradle Arcs (sculpted silhouette) */}
        <mesh
          geometry={outerCradleArcGeo}
          rotation={[0, 0, Math.PI * 0.68]}
        >
          <meshStandardMaterial
            color="#10211b"
            emissive={colorHex}
            emissiveIntensity={emissiveIntensity * 0.65}
            metalness={0.8}
            roughness={0.22}
            transparent
            opacity={frameOpacity}
          />
        </mesh>
        <mesh
          geometry={outerCradleArcGeo}
          rotation={[0, 0, -Math.PI * 0.32]}
        >
          <meshStandardMaterial
            color="#10211b"
            emissive={colorHex}
            emissiveIntensity={emissiveIntensity * 0.65}
            metalness={0.8}
            roughness={0.22}
            transparent
            opacity={frameOpacity}
          />
        </mesh>
      </group>

      {/* LAYER B: Single Refined Inner Energy Ring + Calm Evaluation Core */}
      <mesh
        ref={innerRingRef}
        geometry={innerEnergyRingGeo}
        rotation={[0.14, 0, 0]}
      >
        <meshStandardMaterial
          ref={innerRingMatRef}
          color={colorHex}
          emissive={colorHex}
          emissiveIntensity={emissiveIntensity * 0.95}
          metalness={0.5}
          roughness={0.2}
          transparent
          opacity={frameOpacity * 0.92}
        />
      </mesh>

      <mesh geometry={coreAuraDiscGeo} material={auraMaterial} />

      <mesh ref={coreMeshRef} geometry={innerCoreSphereGeo}>
        <meshStandardMaterial
          ref={coreMatRef}
          color="#d8fff0"
          emissive={colorHex}
          emissiveIntensity={status === 'evaluating' ? 1.15 : emissiveIntensity * 1.05}
          roughness={0.16}
          metalness={0.2}
          transparent
          opacity={(status === 'dimmed' ? 0.35 : 0.88) * opacityScale}
        />
      </mesh>

      {/* Sleek Pedestal & Floor Datum Ring */}
      <mesh geometry={pedestalBaseGeo} position={[0, -0.45, 0]}>
        <meshStandardMaterial
          color="#08120e"
          metalness={0.78}
          roughness={0.3}
          transparent
          opacity={frameOpacity * 0.9}
        />
      </mesh>
      <mesh
        geometry={floorDatumRingGeo}
        position={[0, -0.43, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      >
        <meshBasicMaterial
          color={colorHex}
          transparent
          opacity={frameOpacity * 0.42}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
};
