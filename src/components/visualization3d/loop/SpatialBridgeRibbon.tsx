import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LoopTransitionKind } from '../../../types/visualization';
import { Easing } from '../motion/Easing';
import { clampDelta } from '../motion/MotionUtils';
import { buildSpatialBridgeCurve } from './nestedLoopTrackMath';

interface SpatialBridgeRibbonProps {
  childDepth: number;
  isActiveTransition: boolean;
  transitionKind: LoopTransitionKind;
  getPhaseProgress?: () => number;
  fallbackProgress?: number;
  isPaused?: boolean;
}

const BRIDGE_VERTEX_SHADER = `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;

  void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BRIDGE_FRAGMENT_SHADER = `
  uniform float uRevealStart;
  uniform float uRevealEnd;
  uniform float uOpacity;
  uniform float uFlowPhase;
  uniform float uFlowDir;
  uniform vec3 uColorA;
  uniform vec3 uColorB;

  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;

  void main() {
    if (uOpacity <= 0.002) discard;
    float inStart = smoothstep(uRevealStart - 0.04, uRevealStart + 0.02, vUv.x);
    float inEnd = 1.0 - smoothstep(uRevealEnd - 0.02, uRevealEnd + 0.04, vUv.x);
    float mask = inStart * inEnd;
    if (mask <= 0.002) discard;

    float wave = 0.5 + 0.5 * sin(vUv.x * 26.0 - uFlowPhase * 4.2 * uFlowDir);
    float rim = 1.0 - abs(dot(normalize(vViewPos), normalize(vNormal)));
    vec3 col = mix(uColorA, uColorB, clamp(vUv.x * 0.6 + wave * 0.35, 0.0, 1.0));
    float alpha = mask * uOpacity * (0.48 + 0.38 * wave + 0.14 * (1.0 - rim));
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

const BRIDGE_PARTICLE_COUNT = 6;
const _bridgePos = new THREE.Vector3();
const _bridgeDummy = new THREE.Object3D();

export const SpatialBridgeRibbon: React.FC<SpatialBridgeRibbonProps> = ({
  childDepth,
  isActiveTransition,
  transitionKind,
  getPhaseProgress,
  fallbackProgress = 1,
  isPaused = false,
}) => {
  const particlesRef = useRef<THREE.InstancedMesh>(null);
  const flowPhaseRef = useRef<number>(0);

  const entryCurve = useMemo(
    () => buildSpatialBridgeCurve(childDepth, 'entry'),
    [childDepth]
  );
  const returnCurve = useMemo(
    () => buildSpatialBridgeCurve(childDepth, 'return'),
    [childDepth]
  );

  const activeCurve =
    isActiveTransition && transitionKind === 'return_out' ? returnCurve : entryCurve;

  const resources = useMemo(() => {
    const coreGeo = new THREE.TubeGeometry(activeCurve, 64, 0.032, 12, false);
    const casingGeo = new THREE.TubeGeometry(activeCurve, 64, 0.088, 14, false);
    const particleGeo = new THREE.SphereGeometry(0.045, 10, 10);

    const coreMat = new THREE.ShaderMaterial({
      uniforms: {
        uRevealStart: { value: 0 },
        uRevealEnd: { value: 1 },
        uOpacity: { value: 0.45 },
        uFlowPhase: { value: 0 },
        uFlowDir: { value: 1 },
        uColorA: { value: new THREE.Color('#00ff66') },
        uColorB: { value: new THREE.Color('#22d3ee') },
      },
      vertexShader: BRIDGE_VERTEX_SHADER,
      fragmentShader: BRIDGE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const casingMat = new THREE.MeshPhysicalMaterial({
      color: '#041815',
      roughness: 0.16,
      metalness: 0.1,
      transmission: 0.55,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });

    const particleMat = new THREE.MeshBasicMaterial({
      color: '#67e8f9',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    return {
      coreGeo,
      casingGeo,
      particleGeo,
      coreMat,
      casingMat,
      particleMat,
    };
  }, [activeCurve]);

  useEffect(() => {
    return () => {
      resources.coreGeo.dispose();
      resources.casingGeo.dispose();
      resources.particleGeo.dispose();
      resources.coreMat.dispose();
      resources.casingMat.dispose();
      resources.particleMat.dispose();
    };
  }, [resources]);

  useFrame((_, delta) => {
    const p = Math.max(
      0,
      Math.min(1, getPhaseProgress ? getPhaseProgress() : fallbackProgress)
    );
    const dt = isPaused ? 0 : clampDelta(delta, 0.05);
    if (dt > 0) {
      flowPhaseRef.current += dt;
    }

    let revealStart = 0;
    let revealEnd = 1;
    let targetOpacity = 0.36;
    let targetCasingOpacity = 0.16;

    if (isActiveTransition && transitionKind === 'dive_in') {
      revealStart = 0;
      revealEnd = Easing.easeInOutCubic(Math.min(1, p / 0.78));
      targetOpacity = 0.92;
      targetCasingOpacity = 0.32;
    } else if (isActiveTransition && transitionKind === 'return_out') {
      revealStart = 0;
      revealEnd = 1;
      targetOpacity = 0.88 * (1 - Easing.smootherstep(Math.max(0, (p - 0.72) / 0.28)) * 0.45);
      targetCasingOpacity = 0.28;
    }

    resources.coreMat.uniforms.uRevealStart.value = revealStart;
    resources.coreMat.uniforms.uRevealEnd.value = revealEnd;
    resources.coreMat.uniforms.uOpacity.value = THREE.MathUtils.damp(
      resources.coreMat.uniforms.uOpacity.value,
      targetOpacity,
      8.0,
      dt || 0.016
    );
    resources.coreMat.uniforms.uFlowPhase.value = flowPhaseRef.current + p * 1.6;
    resources.coreMat.uniforms.uFlowDir.value = 1.0;
    resources.casingMat.opacity = THREE.MathUtils.damp(
      resources.casingMat.opacity,
      targetCasingOpacity,
      7.0,
      dt || 0.016
    );

    if (particlesRef.current) {
      const showParticles = isActiveTransition && revealEnd > 0.05;
      particlesRef.current.visible = showParticles;
      if (showParticles) {
        for (let i = 0; i < BRIDGE_PARTICLE_COUNT; i++) {
          const slot = i / BRIDGE_PARTICLE_COUNT;
          const u = ((slot + flowPhaseRef.current * 0.38 + p * 0.65) % 0.94) + 0.03;
          if (u > revealEnd) {
            _bridgeDummy.position.set(0, -100, 0);
            _bridgeDummy.scale.setScalar(0.0001);
          } else {
            activeCurve.getPointAt(u, _bridgePos);
            _bridgeDummy.position.copy(_bridgePos);
            const env = Math.sin(u * Math.PI);
            _bridgeDummy.scale.setScalar(0.55 + 0.55 * env);
          }
          _bridgeDummy.updateMatrix();
          particlesRef.current.setMatrixAt(i, _bridgeDummy.matrix);
        }
        particlesRef.current.instanceMatrix.needsUpdate = true;
      }
    }
  });

  return (
    <group name={`spatial-bridge-ribbon-depth-${childDepth}`}>
      <mesh geometry={resources.coreGeo} material={resources.coreMat} renderOrder={42} />
      <mesh geometry={resources.casingGeo} material={resources.casingMat} renderOrder={41} />
      <instancedMesh
        ref={particlesRef}
        args={[resources.particleGeo, resources.particleMat, BRIDGE_PARTICLE_COUNT]}
        visible={false}
        frustumCulled={false}
        renderOrder={43}
      />
    </group>
  );
};
