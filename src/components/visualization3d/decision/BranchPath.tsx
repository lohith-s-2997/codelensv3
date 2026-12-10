import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { clampDelta, dampScalar } from '../motion/MotionUtils';

export type PathwayVisualState = 'pending' | 'active' | 'dimmed';
export type PathwayTone = 'true' | 'false' | 'bypass' | 'else';

export interface OrbInteractionState {
  active: boolean;
  u: number;
}

export interface BranchPathProps {
  curve: THREE.Curve<THREE.Vector3>;
  stationPos?: THREE.Vector3 | null;
  tone: PathwayTone;
  visualState: PathwayVisualState;
  formationProgress?: number;
  getFormationProgress?: () => number;
  activationProgress?: number;
  getWaveProgress?: () => number;
  getOrbInteraction?: () => OrbInteractionState;
  opacityScale?: number;
  isPaused?: boolean;
  executionSummaryText?: string | null;
  isOutputPulse?: boolean;
}

const stationPadGeo = new THREE.CylinderGeometry(0.42, 0.52, 0.05, 32);
const stationHaloGeo = new THREE.TorusGeometry(0.56, 0.015, 12, 48);
const pulseRingGeo = new THREE.TorusGeometry(0.38, 0.014, 10, 36);

const TONE_COLORS: Record<PathwayTone, string> = {
  true: '#00ff66',
  false: '#ff4d6d',
  bypass: '#38bdf8',
  else: '#ff4d6d',
};

const PATH_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PATH_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uFormation;
  uniform float uWaveProgress;
  uniform float uFlowPhase;
  uniform float uOpacity;
  uniform float uActivation;
  uniform float uOrbU;
  uniform float uOrbActive;
  varying vec2 vUv;
  void main() {
    float head = clamp(uFormation, 0.0, 1.0);
    float mask = 1.0 - smoothstep(max(0.0, head - 0.04), head + 0.01, vUv.x);
    if (mask <= 0.01) discard;

    // Layer B1: Progressive awakening wave advancing from DecisionGate along selected path
    float waveFront = clamp(uWaveProgress, 0.0, 1.0);
    float awakened = 1.0 - smoothstep(max(0.0, waveFront - 0.14), waveFront + 0.03, vUv.x);
    float leadingCrest = exp(-pow((vUv.x - waveFront) * 14.0, 2.0)) * step(0.01, waveFront) * (1.0 - step(0.99, waveFront));

    // Layer B2: Continuous directional flow moving toward branch execution
    float pulseWave = 0.0;
    if (uActivation > 0.05) {
      float dist = fract(vUv.x - uFlowPhase);
      pulseWave = smoothstep(0.24, 0.0, dist) * 0.45 * uActivation * awakened;
    }

    // Layer C: Localized responsive energy glow & gentle wake coupled to traveling DataOrb
    float orbProx = exp(-pow((vUv.x - uOrbU) * 9.0, 2.0));
    float orbWake = smoothstep(uOrbU - 0.18, uOrbU, vUv.x) * (1.0 - smoothstep(uOrbU, uOrbU + 0.03, vUv.x));
    float orbInteraction = uOrbActive * (orbProx * 0.95 + orbWake * 0.35);

    float activeGain = mix(0.28, 1.0, awakened * uActivation);
    vec3 col = uColor * (0.65 * activeGain + pulseWave + leadingCrest * 0.75 + orbInteraction);
    float alpha = mask * uOpacity * (0.45 + 0.55 * awakened + leadingCrest * 0.35 + pulseWave * 0.25 + orbInteraction * 0.45);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
  }
`;

/**
 * Curved 3D Decision Branch Conduit (Stage D4.2 + D4.3)
 * Layer A: Translucent glass TubeGeometry sleeve with smooth emissive/dimming transitions.
 * Layer B: Progressive awakening wave + directional energy flow along execution curve.
 * Layer C: Real-time localized energy response tracking the traveling DataOrb.
 */
export const BranchPath: React.FC<BranchPathProps> = ({
  curve,
  stationPos = null,
  tone,
  visualState,
  formationProgress = 1,
  getFormationProgress,
  activationProgress,
  getWaveProgress,
  getOrbInteraction,
  opacityScale = 1,
  isPaused = false,
  executionSummaryText = null,
  isOutputPulse = false,
}) => {
  const flowPhaseRef = useRef<number>(0);
  const stationHaloRef = useRef<THREE.Mesh>(null);
  const outputBeaconRef = useRef<THREE.Mesh>(null);
  const summaryGroupRef = useRef<THREE.Group>(null);
  const casingMatRef = useRef<THREE.MeshPhysicalMaterial>(null);
  const padMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const smoothActivationRef = useRef<number>(visualState === 'active' ? 1 : 0.25);
  const smoothOpacityRef = useRef<number>(
    visualState === 'active' ? 0.9 : visualState === 'pending' ? 0.48 : 0.15
  );

  const resolvedActivation =
    activationProgress !== undefined
      ? activationProgress
      : visualState === 'active'
      ? 1
      : visualState === 'pending'
      ? 0.25
      : 0;

  const colorHex = visualState === 'dimmed' ? '#19303a' : TONE_COLORS[tone];

  const geometries = useMemo(() => {
    const core = new THREE.TubeGeometry(curve, 84, 0.028, 12, false);
    const casing = new THREE.TubeGeometry(curve, 84, 0.072, 14, false);
    return { core, casing };
  }, [curve]);

  useEffect(() => {
    return () => {
      geometries.core.dispose();
      geometries.casing.dispose();
    };
  }, [geometries]);

  const coreShader = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uFormation: { value: formationProgress },
        uWaveProgress: { value: getWaveProgress ? getWaveProgress() : 1 },
        uFlowPhase: { value: 0 },
        uOpacity: { value: 0.72 },
        uActivation: { value: resolvedActivation },
        uOrbU: { value: 0 },
        uOrbActive: { value: 0 },
      },
      vertexShader: PATH_VERTEX,
      fragmentShader: PATH_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }, []);

  useEffect(() => {
    return () => {
      coreShader.dispose();
    };
  }, [coreShader]);

  useEffect(() => {
    coreShader.uniforms.uColor.value.set(colorHex);
    coreShader.uniforms.uFormation.value = formationProgress;
  }, [coreShader, colorHex, formationProgress]);

  useFrame(({ camera }, delta) => {
    const dt = clampDelta(delta, 0.05);

    if (summaryGroupRef.current) {
      summaryGroupRef.current.quaternion.copy(camera.quaternion);
    }

    if (!isPaused) {
      if (resolvedActivation > 0.05) {
        flowPhaseRef.current = (flowPhaseRef.current + dt * 0.46) % 1;
        coreShader.uniforms.uFlowPhase.value = flowPhaseRef.current;
      }
      if (stationHaloRef.current) {
        stationHaloRef.current.rotation.z +=
          dt * (visualState === 'active' ? 0.65 : 0.22);
      }
      if (outputBeaconRef.current && isOutputPulse) {
        const pulse = 1 + Math.sin(flowPhaseRef.current * Math.PI * 2) * 0.12;
        outputBeaconRef.current.scale.setScalar(pulse);
      }
    }

    // Progressive formation & branch wave (awakens from checkpoint outward on selected branch)
    if (getFormationProgress) {
      coreShader.uniforms.uFormation.value = getFormationProgress();
    }
    const waveP = getWaveProgress
      ? getWaveProgress()
      : visualState === 'active'
      ? 1
      : 1;
    coreShader.uniforms.uWaveProgress.value =
      visualState === 'active' ? waveP : 1.0;

    // Layer C: Synchronized Orb proximity + wake interaction
    if (getOrbInteraction) {
      const orbInt = getOrbInteraction();
      coreShader.uniforms.uOrbActive.value = dampScalar(
        coreShader.uniforms.uOrbActive.value,
        orbInt.active ? 1 : 0,
        12.0,
        dt
      );
      if (orbInt.active) {
        coreShader.uniforms.uOrbU.value = orbInt.u;
      }
    } else {
      coreShader.uniforms.uOrbActive.value = 0;
    }

    // Smooth material transitions for Layer A (Main Path awakening & unselected dimming)
    const targetOpacity =
      (visualState === 'active' ? 0.92 : visualState === 'pending' ? 0.48 : 0.14) *
      opacityScale;
    smoothOpacityRef.current = dampScalar(
      smoothOpacityRef.current,
      targetOpacity,
      6.5,
      dt
    );
    smoothActivationRef.current = dampScalar(
      smoothActivationRef.current,
      resolvedActivation,
      6.5,
      dt
    );

    coreShader.uniforms.uOpacity.value = smoothOpacityRef.current;
    coreShader.uniforms.uActivation.value = smoothActivationRef.current;

    if (casingMatRef.current) {
      const targetCasingOpacity =
        (visualState === 'active'
          ? 0.24 + 0.18 * waveP
          : visualState === 'pending'
          ? 0.2
          : 0.06) * opacityScale;
      const targetCasingEmissive =
        visualState === 'active'
          ? 0.14 + 0.24 * waveP
          : visualState === 'pending'
          ? 0.1
          : 0.02;
      casingMatRef.current.opacity = dampScalar(
        casingMatRef.current.opacity,
        targetCasingOpacity,
        6.5,
        dt
      );
      casingMatRef.current.emissiveIntensity = dampScalar(
        casingMatRef.current.emissiveIntensity,
        targetCasingEmissive,
        6.5,
        dt
      );
    }

    const targetStationOpacity =
      (visualState === 'active' ? 0.94 : visualState === 'pending' ? 0.56 : 0.18) *
      opacityScale;
    if (padMatRef.current) {
      padMatRef.current.opacity = dampScalar(
        padMatRef.current.opacity,
        targetStationOpacity,
        6.5,
        dt
      );
      padMatRef.current.emissiveIntensity = dampScalar(
        padMatRef.current.emissiveIntensity,
        visualState === 'active' ? 0.52 : visualState === 'pending' ? 0.16 : 0.04,
        6.5,
        dt
      );
    }
    if (haloMatRef.current) {
      haloMatRef.current.opacity = dampScalar(
        haloMatRef.current.opacity,
        targetStationOpacity * 0.72,
        6.5,
        dt
      );
    }
  });

  const initialStationOpacity =
    (visualState === 'active' ? 0.92 : visualState === 'pending' ? 0.56 : 0.18) *
    opacityScale;

  return (
    <group name={`branch-path-${tone}`}>
      {/* Layer A: Outer Translucent Glass Conduit */}
      <mesh geometry={geometries.casing}>
        <meshPhysicalMaterial
          ref={casingMatRef}
          color={visualState === 'dimmed' ? '#091318' : '#061914'}
          emissive={colorHex}
          emissiveIntensity={visualState === 'active' ? 0.28 : 0.1}
          roughness={0.14}
          metalness={0.08}
          transmission={0.62}
          ior={1.45}
          thickness={0.35}
          transparent
          opacity={
            (visualState === 'active' ? 0.34 : visualState === 'pending' ? 0.2 : 0.06) *
            opacityScale
          }
          depthWrite={false}
        />
      </mesh>

      {/* Layers B & C: Luminous Internal Energy Flow + Orb Interaction Filament */}
      <mesh geometry={geometries.core} material={coreShader} />

      {/* Execution Station Anchor Pad along the Branch */}
      {stationPos && (
        <group position={[stationPos.x, stationPos.y - 0.18, stationPos.z]}>
          <mesh geometry={stationPadGeo}>
            <meshStandardMaterial
              ref={padMatRef}
              color="#07120e"
              emissive={colorHex}
              emissiveIntensity={visualState === 'active' ? 0.45 : 0.16}
              metalness={0.82}
              roughness={0.26}
              transparent
              opacity={initialStationOpacity}
            />
          </mesh>

          <mesh
            ref={stationHaloRef}
            geometry={stationHaloGeo}
            position={[0, 0.04, 0]}
            rotation={[Math.PI / 2, 0, 0]}
          >
            <meshBasicMaterial
              ref={haloMatRef}
              color={colorHex}
              transparent
              opacity={initialStationOpacity * 0.72}
              depthWrite={false}
            />
          </mesh>

          {isOutputPulse && visualState === 'active' && (
            <mesh
              ref={outputBeaconRef}
              geometry={pulseRingGeo}
              position={[0, 0.34, 0]}
              rotation={[Math.PI / 2, 0, 0]}
            >
              <meshBasicMaterial
                color={colorHex}
                transparent
                opacity={0.68 * opacityScale}
                depthWrite={false}
              />
            </mesh>
          )}

          {executionSummaryText && visualState === 'active' && (
            <group ref={summaryGroupRef} position={[0, 0.72, 0]}>
              <Text
                fontSize={0.155}
                color="#f4f4f5"
                anchorX="center"
                anchorY="middle"
                maxWidth={2.9}
                outlineWidth={0.02}
                outlineColor="#020403"
                fillOpacity={opacityScale}
              >
                {executionSummaryText}
              </Text>
            </group>
          )}
        </group>
      )}
    </group>
  );
};
