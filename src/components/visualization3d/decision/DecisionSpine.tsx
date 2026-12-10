import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clampDelta, dampScalar } from '../motion/MotionUtils';
import {
  CheckpointVisualStatus,
  ConditionCheckpoint,
} from './ConditionCheckpoint';
import { DecisionGateSpec } from './decisionTrackMath';

export interface DecisionSpineProps {
  spineCurve: THREE.CatmullRomCurve3;
  checkpoints: DecisionGateSpec[];
  focusedIndex: number;
  maxRevealedIndex: number;
  isEvaluating: boolean;
  evalStage?: 'scanning' | 'verdict';
  conditionResult?: boolean;
  selectedGateIndex: number | null;
  selectedBranchKind?: 'if' | 'elif' | 'else' | null;
  isBypassing?: boolean;
  hasElse: boolean;
  elseStationPos?: THREE.Vector3 | null;
  isElseRevealed?: boolean;
  isPaused?: boolean;
  getLiveProgress: () => number;
  getLiveOrbSpineState: () => {
    spineU: number;
    onSpine: boolean;
    revealingProgress: number;
  };
}

const RIBBON_VERTEX = `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalView = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const RIBBON_FRAGMENT = `
  uniform vec3 uBaseColor;
  uniform vec3 uAccentColor;
  uniform float uRevealU;
  uniform float uActiveU;
  uniform float uSelectedU;
  uniform float uHasSelection;
  uniform float uWaveU;
  uniform float uWaveStrength;
  uniform float uOrbU;
  uniform float uOrbActive;
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewPos;

  void main() {
    // Progressive spine revelation (hide unreached future segments cleanly)
    float revealMask = 1.0 - smoothstep(max(0.0, uRevealU - 0.055), uRevealU + 0.005, vUv.x);
    if (revealMask <= 0.01) discard;

    vec3 N = normalize(vNormalView);
    vec3 V = normalize(vViewPos);
    float fresnel = pow(1.0 - abs(dot(N, V)), 2.2);

    // Subtle liquid ribbon caustic shimmer along the glass surface
    float edgeHighlight = smoothstep(0.32, 0.5, abs(vUv.y - 0.5)) * 0.45;
    float caustic = 0.5 + 0.5 * sin(vUv.x * 28.0 - uTime * 2.2 + sin(vUv.y * 6.2831));

    // Past segments gently subdued; future past selected exit stays dim
    float pastFade = 1.0 - 0.42 * smoothstep(0.04, 0.34, uActiveU - vUv.x);
    float postSelectDim = uHasSelection > 0.5
      ? mix(1.0, 0.18, smoothstep(uSelectedU - 0.01, uSelectedU + 0.04, vUv.x))
      : 1.0;

    // Traveling FALSE continuation wave & Orb wake
    float waveBand = exp(-pow((vUv.x - uWaveU) * 26.0, 2.0)) * uWaveStrength;
    float orbProx = exp(-pow((vUv.x - uOrbU) * 18.0, 2.0)) * uOrbActive;

    float activeBoost = exp(-pow((vUv.x - uActiveU) * 12.0, 2.0)) * 0.38;
    vec3 col = mix(uBaseColor, uAccentColor, clamp(fresnel * 0.72 + waveBand + orbProx + activeBoost, 0.0, 1.0));
    col += uAccentColor * (caustic * 0.14 + edgeHighlight * 0.32 + waveBand * 0.65 + orbProx * 0.55);

    float alpha = revealMask * uOpacity * pastFade * postSelectDim * (0.18 + fresnel * 0.54 + edgeHighlight * 0.25 + waveBand * 0.3 + orbProx * 0.28);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.88));
  }
`;

const CORE_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CORE_FRAGMENT = `
  uniform vec3 uAccentColor;
  uniform vec3 uFalseColor;
  uniform float uRevealU;
  uniform float uActiveU;
  uniform float uSelectedU;
  uniform float uHasSelection;
  uniform float uWaveU;
  uniform float uWaveStrength;
  uniform float uOrbU;
  uniform float uOrbActive;
  uniform float uFlowPhase;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    float revealMask = 1.0 - smoothstep(max(0.0, uRevealU - 0.045), uRevealU + 0.005, vUv.x);
    if (revealMask <= 0.01) discard;

    float postSelectDim = uHasSelection > 0.5
      ? mix(1.0, 0.16, smoothstep(uSelectedU - 0.01, uSelectedU + 0.035, vUv.x))
      : 1.0;

    // Continuous directional liquid flow inside the spine core
    float flowPulse = smoothstep(0.28, 0.0, fract(vUv.x * 3.0 - uFlowPhase)) * 0.42;

    // Thin luminous FALSE continuation wave sweeping forward along the spine
    float waveFront = exp(-pow((vUv.x - uWaveU) * 28.0, 2.0)) * uWaveStrength;
    float waveTail = smoothstep(uWaveU - 0.14, uWaveU, vUv.x) * (1.0 - smoothstep(uWaveU, uWaveU + 0.02, vUv.x)) * uWaveStrength * 0.55;

    // Orb localized response
    float orbGlow = exp(-pow((vUv.x - uOrbU) * 20.0, 2.0)) * uOrbActive;

    float pastFade = 1.0 - 0.45 * smoothstep(0.05, 0.35, uActiveU - vUv.x);
    vec3 col = mix(uAccentColor, uFalseColor, clamp(waveFront * 0.85, 0.0, 1.0));
    col = col * (0.65 + flowPulse + waveFront * 1.15 + waveTail + orbGlow * 0.95);

    float alpha = revealMask * uOpacity * pastFade * postSelectDim * (0.42 + flowPulse * 0.35 + waveFront * 0.6 + orbGlow * 0.45);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
  }
`;

function buildSculptedRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  segments: number
): THREE.BufferGeometry {
  const ringPts = 14;
  const halfW = 0.33;
  const halfH = 0.044;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const vPos = new THREE.Vector3();
  const vNorm = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    curve.getPointAt(u, pt);
    curve.getTangentAt(u, tan).normalize();

    right.crossVectors(tan, worldUp);
    if (right.lengthSq() < 1e-5) {
      right.set(1, 0, 0);
    } else {
      right.normalize();
    }
    up.crossVectors(right, tan).normalize();

    // Gentle aerodynamic feathering at start and nose of the spine
    const endTaper =
      THREE.MathUtils.smoothstep(u, 0.0, 0.05) *
      THREE.MathUtils.smoothstep(u, 1.0, 0.92);
    const widthScale = 0.45 + 0.55 * endTaper;
    const heightScale = 0.5 + 0.5 * endTaper;

    for (let j = 0; j <= ringPts; j++) {
      const theta = (j / ringPts) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Lenticular diamond-softened cross section (sleek blade edges, convex core)
      const w = Math.sign(cosT) * Math.pow(Math.abs(cosT), 0.78) * halfW * widthScale;
      const h = Math.sign(sinT) * Math.pow(Math.abs(sinT), 1.15) * halfH * heightScale;

      vPos
        .copy(pt)
        .addScaledVector(right, w)
        .addScaledVector(up, h);

      vNorm
        .set(0, 0, 0)
        .addScaledVector(right, cosT / Math.max(0.05, halfW))
        .addScaledVector(up, sinT / Math.max(0.02, halfH))
        .normalize();

      positions.push(vPos.x, vPos.y, vPos.z);
      normals.push(vNorm.x, vNorm.y, vNorm.z);
      uvs.push(u, j / ringPts);
    }
  }

  const stride = ringPts + 1;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < ringPts; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function buildRailCurve(
  curve: THREE.CatmullRomCurve3,
  segments: number,
  sideSign: number
): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    curve.getPointAt(u, pt);
    curve.getTangentAt(u, tan).normalize();
    right.crossVectors(tan, worldUp);
    if (right.lengthSq() < 1e-5) right.set(1, 0, 0);
    else right.normalize();
    const endTaper =
      THREE.MathUtils.smoothstep(u, 0.0, 0.05) *
      THREE.MathUtils.smoothstep(u, 1.0, 0.92);
    const offset = 0.31 * (0.45 + 0.55 * endTaper) * sideSign;
    pts.push(pt.clone().addScaledVector(right, offset));
  }
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.45);
}

const elseHaloOuterGeo = new THREE.TorusGeometry(0.62, 0.016, 12, 56);
const elseHaloInnerGeo = new THREE.TorusGeometry(0.44, 0.012, 10, 48);
const elseDiscGeo = new THREE.CylinderGeometry(0.46, 0.54, 0.04, 36);

/**
 * Stage D4.4 — THE DECISION SPINE
 * One continuous sculptural glass ribbon with flowing internal liquid energy,
 * integrated elliptical checkpoints revealed progressively one condition at a time,
 * and a distinct warm-white ELSE fallback sanctuary when applicable.
 */
export const DecisionSpine: React.FC<DecisionSpineProps> = ({
  spineCurve,
  checkpoints,
  focusedIndex,
  maxRevealedIndex,
  isEvaluating,
  evalStage,
  conditionResult,
  selectedGateIndex,
  selectedBranchKind,
  isBypassing = false,
  hasElse,
  elseStationPos = null,
  isElseRevealed = false,
  isPaused = false,
  getLiveProgress,
  getLiveOrbSpineState,
}) => {
  const flowPhaseRef = useRef<number>(0);
  const timeRef = useRef<number>(0);
  const revealURef = useRef<number>(0.25);
  const waveURef = useRef<number>(0);
  const waveStrengthRef = useRef<number>(0);
  const accentColorRef = useRef<THREE.Color>(new THREE.Color('#22d3ee'));
  const targetColorRef = useRef<THREE.Color>(new THREE.Color('#22d3ee'));
  const elseHaloRef = useRef<THREE.Mesh>(null);

  const spineGeometries = useMemo(() => {
    const segs = Math.min(300, Math.max(96, checkpoints.length * 60));
    const ribbon = buildSculptedRibbonGeometry(spineCurve, segs);
    const coreTube = new THREE.TubeGeometry(spineCurve, segs, 0.022, 12, false);
    const leftRailCurve = buildRailCurve(spineCurve, Math.min(120, segs), -1);
    const rightRailCurve = buildRailCurve(spineCurve, Math.min(120, segs), 1);
    const leftRail = new THREE.TubeGeometry(leftRailCurve, segs, 0.0085, 8, false);
    const rightRail = new THREE.TubeGeometry(rightRailCurve, segs, 0.0085, 8, false);
    return { ribbon, coreTube, leftRail, rightRail };
  }, [spineCurve, checkpoints.length]);

  useEffect(() => {
    return () => {
      spineGeometries.ribbon.dispose();
      spineGeometries.coreTube.dispose();
      spineGeometries.leftRail.dispose();
      spineGeometries.rightRail.dispose();
    };
  }, [spineGeometries]);

  const ribbonShader = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uBaseColor: { value: new THREE.Color('#0c2832') },
        uAccentColor: { value: new THREE.Color('#22d3ee') },
        uRevealU: { value: 0.35 },
        uActiveU: { value: 0.15 },
        uSelectedU: { value: 1.0 },
        uHasSelection: { value: 0.0 },
        uWaveU: { value: 0.0 },
        uWaveStrength: { value: 0.0 },
        uOrbU: { value: 0.0 },
        uOrbActive: { value: 0.0 },
        uTime: { value: 0.0 },
        uOpacity: { value: 0.92 },
      },
      vertexShader: RIBBON_VERTEX,
      fragmentShader: RIBBON_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }, []);

  const coreShader = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uAccentColor: { value: new THREE.Color('#22d3ee') },
        uFalseColor: { value: new THREE.Color('#38bdf8') },
        uRevealU: { value: 0.35 },
        uActiveU: { value: 0.15 },
        uSelectedU: { value: 1.0 },
        uHasSelection: { value: 0.0 },
        uWaveU: { value: 0.0 },
        uWaveStrength: { value: 0.0 },
        uOrbU: { value: 0.0 },
        uOrbActive: { value: 0.0 },
        uFlowPhase: { value: 0.0 },
        uOpacity: { value: 0.92 },
      },
      vertexShader: CORE_VERTEX,
      fragmentShader: CORE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }, []);

  const railShader = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uAccentColor: { value: new THREE.Color('#22d3ee') },
        uFalseColor: { value: new THREE.Color('#38bdf8') },
        uRevealU: { value: 0.35 },
        uActiveU: { value: 0.15 },
        uSelectedU: { value: 1.0 },
        uHasSelection: { value: 0.0 },
        uWaveU: { value: 0.0 },
        uWaveStrength: { value: 0.0 },
        uOrbU: { value: 0.0 },
        uOrbActive: { value: 0.0 },
        uFlowPhase: { value: 0.0 },
        uOpacity: { value: 0.56 },
      },
      vertexShader: CORE_VERTEX,
      fragmentShader: CORE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }, []);

  useEffect(() => {
    return () => {
      ribbonShader.dispose();
      coreShader.dispose();
      railShader.dispose();
    };
  }, [ribbonShader, coreShader, railShader]);

  // Compute desired progressive reveal target along the spine
  const activeCp = checkpoints[Math.max(0, Math.min(checkpoints.length - 1, focusedIndex))];
  const nextCp =
    focusedIndex + 1 < checkpoints.length ? checkpoints[focusedIndex + 1] : null;

  const hasTrueSelection =
    selectedGateIndex !== null && selectedBranchKind !== 'else' && !isBypassing;
  const selectedCp =
    selectedGateIndex !== null
      ? checkpoints[Math.max(0, Math.min(checkpoints.length - 1, selectedGateIndex))]
      : null;

  const isFalseVerdict =
    isEvaluating && evalStage === 'verdict' && conditionResult === false;
  const isTrueVerdict =
    isEvaluating && evalStage === 'verdict' && conditionResult === true;

  // Target accent color for the continuous spine
  const targetHex = hasTrueSelection || isTrueVerdict
    ? '#00ff66'
    : selectedBranchKind === 'else'
    ? '#efe6d5'
    : '#22d3ee';
  targetColorRef.current.set(targetHex);

  const getCheckpointEmergence = useMemo(
    () => (idx: number) => {
      return () => {
        if (idx === focusedIndex && idx > 0 && isEvaluating) {
          return getLiveOrbSpineState().revealingProgress;
        }
        return 1;
      };
    },
    [focusedIndex, isEvaluating, getLiveOrbSpineState]
  );

  const emergenceCallbacks = useMemo(
    () => checkpoints.map((_, idx) => getCheckpointEmergence(idx)),
    [checkpoints, getCheckpointEmergence]
  );

  useFrame((_, delta) => {
    const dt = clampDelta(delta, 0.05);
    const liveP = getLiveProgress();
    const orbSpine = getLiveOrbSpineState();

    if (!isPaused) {
      timeRef.current += dt;
      flowPhaseRef.current = (flowPhaseRef.current + dt * 0.44) % 1;
      if (elseHaloRef.current) {
        elseHaloRef.current.rotation.z += dt * 0.38;
      }
    }

    // Progressive revelation along the Decision Spine:
    // Reveals cleanly just past the active checkpoint, extending forward when FALSE triggers next
    const activeU = activeCp ? activeCp.spineU : 0.2;
    let targetRevealU = Math.min(1, activeU + 0.07);
    if (isFalseVerdict) {
      if (nextCp) {
        targetRevealU = THREE.MathUtils.lerp(activeU + 0.07, nextCp.spineU + 0.05, Math.min(1, liveP * 1.1));
      } else {
        targetRevealU = Math.min(1, activeU + 0.14);
      }
    } else if (focusedIndex === checkpoints.length - 1 && (selectedBranchKind === 'else' || isBypassing)) {
      targetRevealU = 1.0;
    } else if (hasTrueSelection && selectedCp) {
      targetRevealU = Math.min(1, selectedCp.spineU + 0.06);
    }

    revealURef.current = dampScalar(revealURef.current, targetRevealU, 8.5, dt);

    // FALSE continuation luminous wave advancing forward along the spine
    let desiredWaveU = activeU;
    let desiredWaveStrength = 0;
    if (isFalseVerdict && nextCp) {
      desiredWaveU = THREE.MathUtils.lerp(activeU, nextCp.spineU, Math.min(1, liveP));
      desiredWaveStrength = Math.sin(Math.min(1, liveP) * Math.PI) * 1.05;
    } else if (isEvaluating && focusedIndex > 0 && orbSpine.onSpine) {
      desiredWaveU = orbSpine.spineU;
      desiredWaveStrength = 0.88;
    }
    waveURef.current = dampScalar(waveURef.current, desiredWaveU, 14.0, dt);
    waveStrengthRef.current = dampScalar(waveStrengthRef.current, desiredWaveStrength, 10.0, dt);

    accentColorRef.current.lerp(targetColorRef.current, Math.min(1, dt * 6.0));

    // Sync uniforms cleanly across ribbon, core, and side rails
    ribbonShader.uniforms.uAccentColor.value.copy(accentColorRef.current);
    ribbonShader.uniforms.uRevealU.value = revealURef.current;
    ribbonShader.uniforms.uActiveU.value = activeU;
    ribbonShader.uniforms.uSelectedU.value = selectedCp ? selectedCp.spineU : 1.0;
    ribbonShader.uniforms.uHasSelection.value = hasTrueSelection ? 1.0 : 0.0;
    ribbonShader.uniforms.uWaveU.value = waveURef.current;
    ribbonShader.uniforms.uWaveStrength.value = waveStrengthRef.current;
    ribbonShader.uniforms.uOrbU.value = orbSpine.spineU;
    ribbonShader.uniforms.uOrbActive.value = orbSpine.onSpine ? 1.0 : 0.0;
    ribbonShader.uniforms.uTime.value = timeRef.current;

    for (const sh of [coreShader, railShader]) {
      sh.uniforms.uAccentColor.value.copy(accentColorRef.current);
      sh.uniforms.uRevealU.value = revealURef.current;
      sh.uniforms.uActiveU.value = activeU;
      sh.uniforms.uSelectedU.value = selectedCp ? selectedCp.spineU : 1.0;
      sh.uniforms.uHasSelection.value = hasTrueSelection ? 1.0 : 0.0;
      sh.uniforms.uWaveU.value = waveURef.current;
      sh.uniforms.uWaveStrength.value = waveStrengthRef.current;
      sh.uniforms.uOrbU.value = orbSpine.spineU;
      sh.uniforms.uOrbActive.value = orbSpine.onSpine ? 1.0 : 0.0;
      sh.uniforms.uFlowPhase.value = flowPhaseRef.current;
    }
  });

  return (
    <group name="decision-spine">
      {/* Continuous Translucent Sculpted Glass Ribbon */}
      <mesh geometry={spineGeometries.ribbon} material={ribbonShader} />

      {/* Internal Liquid Energy Core Filament */}
      <mesh geometry={spineGeometries.coreTube} material={coreShader} />

      {/* Delicate Illuminated Edge Rails */}
      <mesh geometry={spineGeometries.leftRail} material={railShader} />
      <mesh geometry={spineGeometries.rightRail} material={railShader} />

      {/* Integrated Elliptical Condition Checkpoints (strictly progressive revelation) */}
      {checkpoints.map((cp, idx) => {
        let status: CheckpointVisualStatus = 'hidden';

        if (idx < focusedIndex) {
          // Previously rejected checkpoints remain dim in the background
          status = 'dimmed';
        } else if (idx === focusedIndex) {
          if (hasTrueSelection && selectedGateIndex === idx) {
            status = 'true';
          } else if (selectedBranchKind === 'else' || isBypassing) {
            status = 'dimmed';
          } else if (isEvaluating) {
            if (evalStage === 'verdict' && conditionResult !== undefined) {
              status = conditionResult ? 'true' : 'false';
            } else {
              status = 'scanning';
            }
          } else {
            status = 'approaching';
          }
        } else if (
          idx === focusedIndex + 1 &&
          idx <= maxRevealedIndex + 1 &&
          isFalseVerdict &&
          !hasTrueSelection
        ) {
          // Next checkpoint may emerge as a subtle outline ONLY once current condition rejects FALSE
          status = 'preview';
        } else if (idx <= maxRevealedIndex && !hasTrueSelection) {
          status = 'dimmed';
        }

        if (status === 'hidden') return null;

        const distanceBehind = Math.max(0, focusedIndex - idx);
        const cpOpacityScale =
          status === 'preview'
            ? 0.55
            : distanceBehind === 0
            ? 1
            : distanceBehind === 1
            ? 0.52
            : Math.max(0.14, 0.34 - (distanceBehind - 1) * 0.12);

        return (
          <ConditionCheckpoint
            key={cp.branchId}
            position={[cp.position.x, cp.position.y, cp.position.z]}
            quaternion={cp.quaternion}
            status={status}
            isFocused={idx === focusedIndex}
            opacityScale={cpOpacityScale}
            getLiveProgress={getLiveProgress}
            getLiveEmergence={emergenceCallbacks[idx]}
            isPaused={isPaused}
          />
        );
      })}

      {/* Distinct Warm-White ELSE Fallback Destination (ONLY when AST has `else` & final checkpoint failed) */}
      {hasElse && elseStationPos && isElseRevealed && (
        <group
          name="decision-else-sanctuary"
          position={[elseStationPos.x, elseStationPos.y - 0.18, elseStationPos.z]}
        >
          <mesh geometry={elseDiscGeo}>
            <meshStandardMaterial
              color="#141311"
              emissive="#efe6d5"
              emissiveIntensity={selectedBranchKind === 'else' ? 0.58 : 0.22}
              metalness={0.8}
              roughness={0.28}
              transparent
              opacity={selectedBranchKind === 'else' ? 0.94 : 0.65}
            />
          </mesh>
          <mesh
            ref={elseHaloRef}
            geometry={elseHaloOuterGeo}
            position={[0, 0.04, 0]}
            rotation={[Math.PI / 2, 0, 0]}
          >
            <meshBasicMaterial
              color="#efe6d5"
              transparent
              opacity={selectedBranchKind === 'else' ? 0.78 : 0.42}
              depthWrite={false}
            />
          </mesh>
          <mesh
            geometry={elseHaloInnerGeo}
            position={[0, 0.05, 0]}
            rotation={[Math.PI / 2, 0, 0]}
          >
            <meshBasicMaterial
              color="#fef3c7"
              transparent
              opacity={selectedBranchKind === 'else' ? 0.52 : 0.24}
              depthWrite={false}
            />
          </mesh>
        </group>
      )}
    </group>
  );
};
