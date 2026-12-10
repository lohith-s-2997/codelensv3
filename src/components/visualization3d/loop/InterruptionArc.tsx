import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ActiveLoopState } from '../../../types/visualization';
import { clampDelta } from '../motion/MotionUtils';
import { getInterruptionArcState, getInterruptionCurve } from './loopTrackMath';

interface InterruptionArcProps {
  kind: 'break' | 'continue';
  isWhileLoop: boolean;
  activeLoop: ActiveLoopState;
  getPhaseProgress?: () => number;
  isPaused?: boolean;
  curveOverride?: THREE.Curve<THREE.Vector3>;
}

const PARTICLE_COUNT = 7;
const _particlePos = new THREE.Vector3();
const _tipPos = new THREE.Vector3();
const _particleDummy = new THREE.Object3D();

const ARC_VERTEX_SHADER = `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;

  void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const ARC_CORE_FRAGMENT_SHADER = `
  uniform float uDrawProgress;
  uniform float uOpacity;
  uniform float uFlowPhase;
  uniform vec3 uColor;
  uniform vec3 uHotColor;

  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;

  void main() {
    if (uDrawProgress <= 0.002 || uOpacity <= 0.002) discard;
    float reveal = 1.0 - smoothstep(max(0.0, uDrawProgress - 0.05), uDrawProgress + 0.005, vUv.x);
    if (reveal <= 0.002) discard;

    float tipCenter = clamp(uDrawProgress - 0.02, 0.0, 1.0);
    float tipGlow = exp(-pow((vUv.x - tipCenter) / 0.055, 2.0)) * (1.0 - smoothstep(0.95, 1.0, uDrawProgress) * 0.55);
    float flowWave = 0.5 + 0.5 * sin(vUv.x * 22.0 - uFlowPhase * 4.8);
    float rim = 1.0 - abs(dot(normalize(vViewPos), normalize(vNormal)));
    float coreMix = clamp(tipGlow * 0.85 + flowWave * 0.20 + (1.0 - rim) * 0.24, 0.0, 1.0);

    vec3 col = mix(uColor, uHotColor, coreMix);
    float startTaper = smoothstep(0.0, 0.025, vUv.x);
    float alpha = reveal * uOpacity * (0.78 + 0.22 * startTaper);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

const ARC_HALO_FRAGMENT_SHADER = `
  uniform float uDrawProgress;
  uniform float uOpacity;
  uniform vec3 uColor;

  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;

  void main() {
    if (uDrawProgress <= 0.002 || uOpacity <= 0.002) discard;
    float reveal = 1.0 - smoothstep(max(0.0, uDrawProgress - 0.075), uDrawProgress + 0.01, vUv.x);
    if (reveal <= 0.002) discard;

    float viewDot = abs(dot(normalize(vViewPos), normalize(vNormal)));
    float softTube = pow(viewDot, 1.35);
    float tipCenter = clamp(uDrawProgress - 0.02, 0.0, 1.0);
    float tipAura = exp(-pow((vUv.x - tipCenter) / 0.075, 2.0)) * 0.35;
    float alpha = reveal * uOpacity * (softTube * 0.34 + tipAura * softTube);
    gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.52));
  }
`;

export const InterruptionArc: React.FC<InterruptionArcProps> = ({
  kind,
  isWhileLoop,
  activeLoop,
  getPhaseProgress,
  isPaused = false,
  curveOverride,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const tipMeshRef = useRef<THREE.Mesh>(null);
  const particlesRef = useRef<THREE.InstancedMesh>(null);
  const flowPhaseRef = useRef<number>(0);

  const curve = useMemo(
    () => curveOverride ?? getInterruptionCurve(kind, isWhileLoop),
    [curveOverride, kind, isWhileLoop]
  );

  const resources = useMemo(() => {
    const baseHex = kind === 'break' ? '#ff3b5c' : '#22d3ee';
    const hotHex = kind === 'break' ? '#ffe4e6' : '#e0f2fe';
    const baseColor = new THREE.Color(baseHex);
    const hotColor = new THREE.Color(hotHex);

    const coreGeo = new THREE.TubeGeometry(curve, 72, 0.036, 12, false);
    const haloGeo = new THREE.TubeGeometry(curve, 72, 0.095, 14, false);
    const tipGeo = new THREE.SphereGeometry(0.068, 16, 16);
    const particleGeo = new THREE.SphereGeometry(0.038, 10, 10);

    const coreMat = new THREE.ShaderMaterial({
      uniforms: {
        uDrawProgress: { value: 0 },
        uOpacity: { value: 0 },
        uFlowPhase: { value: 0 },
        uColor: { value: baseColor },
        uHotColor: { value: hotColor },
      },
      vertexShader: ARC_VERTEX_SHADER,
      fragmentShader: ARC_CORE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const haloMat = new THREE.ShaderMaterial({
      uniforms: {
        uDrawProgress: { value: 0 },
        uOpacity: { value: 0 },
        uColor: { value: baseColor },
      },
      vertexShader: ARC_VERTEX_SHADER,
      fragmentShader: ARC_HALO_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const tipMat = new THREE.MeshBasicMaterial({
      color: hotColor,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const particleMat = new THREE.MeshBasicMaterial({
      color: baseColor,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    return {
      coreGeo,
      haloGeo,
      tipGeo,
      particleGeo,
      coreMat,
      haloMat,
      tipMat,
      particleMat,
    };
  }, [curve, kind]);

  useEffect(() => {
    return () => {
      resources.coreGeo.dispose();
      resources.haloGeo.dispose();
      resources.tipGeo.dispose();
      resources.particleGeo.dispose();
      resources.coreMat.dispose();
      resources.haloMat.dispose();
      resources.tipMat.dispose();
      resources.particleMat.dispose();
    };
  }, [resources]);

  useFrame((_, delta) => {
    const progress = getPhaseProgress ? getPhaseProgress() : activeLoop.progress;
    const arcState = getInterruptionArcState(activeLoop, progress);
    const dt = isPaused ? 0 : clampDelta(delta, 0.05);
    if (dt > 0) {
      flowPhaseRef.current += dt;
    }

    const isVisible =
      arcState.kind === kind && arcState.opacity > 0.002 && arcState.drawProgress > 0.002;

    if (groupRef.current) {
      groupRef.current.visible = isVisible;
    }

    resources.coreMat.uniforms.uDrawProgress.value = arcState.drawProgress;
    resources.coreMat.uniforms.uOpacity.value = arcState.opacity;
    resources.coreMat.uniforms.uFlowPhase.value = flowPhaseRef.current + progress * 1.4;
    resources.haloMat.uniforms.uDrawProgress.value = arcState.drawProgress;
    resources.haloMat.uniforms.uOpacity.value = arcState.opacity;

    if (!isVisible) {
      if (tipMeshRef.current) tipMeshRef.current.visible = false;
      if (particlesRef.current) particlesRef.current.visible = false;
      return;
    }

    if (tipMeshRef.current) {
      const showTip = arcState.drawProgress > 0.015 && arcState.drawProgress < 0.992;
      tipMeshRef.current.visible = showTip;
      if (showTip) {
        curve.getPointAt(arcState.drawProgress, _tipPos);
        tipMeshRef.current.position.copy(_tipPos);
        resources.tipMat.opacity = arcState.opacity * 0.92;
      }
    }

    if (particlesRef.current) {
      particlesRef.current.visible = true;
      resources.particleMat.opacity = arcState.opacity * 0.65;
      const isDrawing = arcState.drawProgress < 0.985;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const slot = i / PARTICLE_COUNT;
        let u: number;
        if (isDrawing) {
          u = arcState.drawProgress - slot * 0.24;
        } else {
          u = ((slot + (flowPhaseRef.current * 0.28 + progress * 0.55)) % 0.92) + 0.04;
        }

        if (u < 0.01 || u > arcState.drawProgress) {
          _particleDummy.position.set(0, -100, 0);
          _particleDummy.scale.setScalar(0.0001);
        } else {
          curve.getPointAt(u, _particlePos);
          const angle = i * 2.1 + flowPhaseRef.current * 2.4;
          const radialOffset = isDrawing ? 0.05 : 0.065;
          _particleDummy.position.set(
            _particlePos.x + Math.cos(angle) * radialOffset * 0.55,
            _particlePos.y + Math.sin(angle) * radialOffset * 0.55 + 0.02,
            _particlePos.z + Math.sin(angle * 0.7) * radialOffset * 0.45
          );
          const scaleEnv = Math.sin(((u / Math.max(0.05, arcState.drawProgress))) * Math.PI);
          _particleDummy.scale.setScalar((0.55 + 0.45 * scaleEnv) * arcState.opacity);
        }

        _particleDummy.updateMatrix();
        particlesRef.current.setMatrixAt(i, _particleDummy.matrix);
      }
      particlesRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group ref={groupRef} name={`interruption-arc-${kind}`} visible={false}>
      <mesh geometry={resources.coreGeo} material={resources.coreMat} renderOrder={45} />
      <mesh geometry={resources.haloGeo} material={resources.haloMat} renderOrder={44} />
      <mesh
        ref={tipMeshRef}
        geometry={resources.tipGeo}
        material={resources.tipMat}
        visible={false}
        renderOrder={46}
      />
      <instancedMesh
        ref={particlesRef}
        args={[resources.particleGeo, resources.particleMat, PARTICLE_COUNT]}
        visible={false}
        frustumCulled={false}
        renderOrder={46}
      />
    </group>
  );
};
