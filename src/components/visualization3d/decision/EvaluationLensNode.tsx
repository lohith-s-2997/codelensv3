import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';
import { DecisionConditionDetail } from '../../../types/visualization';
import { formatVisualValue } from '../../../utils/formatVisualValue';
import { Easing } from '../motion/Easing';
import {
  clamp01,
  clampDelta,
  dampScalar,
  setGroupVisibleByOpacity,
  setTextFillOpacity,
} from '../motion/MotionUtils';

export type LensVisualStatus =
  | 'pending'
  | 'evaluating'
  | 'true'
  | 'false'
  | 'dimmed';

export interface EvaluationLensNodeProps {
  position: [number, number, number];
  nodeScale?: number;
  branchKind: 'if' | 'elif';
  gateNumber: number;
  conditionText: string;
  status: LensVisualStatus;
  evalStage?: 'scanning' | 'verdict';
  hasTestSubEventForBranch?: boolean;
  conditionDetail?: DecisionConditionDetail | null;
  conditionResult?: boolean;
  isFocused: boolean;
  isSelectedWinner?: boolean;
  isRejectedHistory?: boolean;
  isResultCrystalFocused?: boolean;
  formationProgress?: number;
  getLiveFormationProgress?: () => number;
  opacityScale?: number;
  isPaused?: boolean;
  getLiveProgress?: () => number;
}

// Shared sculptural geometry (allocated once per module)
const lensCoreGeo = new THREE.OctahedronGeometry(0.42, 0);
const lensCoreEdgesGeo = new THREE.EdgesGeometry(lensCoreGeo, 15);
const scanDiscGeo = new THREE.PlaneGeometry(0.92, 0.88);
const bracketArcGeo = new THREE.TorusGeometry(0.62, 0.022, 14, 48, Math.PI * 0.68);
const innerIrisRingGeo = new THREE.TorusGeometry(0.5, 0.015, 12, 48);
const datumRingGeo = new THREE.TorusGeometry(0.36, 0.011, 10, 40);
const operandCrystalGeo = new THREE.OctahedronGeometry(0.11, 0);
const resultGemGeo = new THREE.OctahedronGeometry(0.2, 0);
const resultGemEdgesGeo = new THREE.EdgesGeometry(resultGemGeo, 12);
const resultHaloGeo = new THREE.TorusGeometry(0.31, 0.014, 12, 42);

const STATUS_COLORS: Record<LensVisualStatus, string> = {
  pending: '#22d3ee',
  evaluating: '#38bdf8',
  true: '#00ff66',
  false: '#22d3ee',
  dimmed: '#1e3a4c',
};

const LENS_SCAN_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LENS_SCAN_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uScanX;
  uniform float uStrength;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    if (uStrength <= 0.01) discard;
    vec2 centered = vUv - 0.5;
    float r = length(centered) * 2.0;
    if (r > 0.96) discard;
    float sweepDist = abs(vUv.x - uScanX);
    float beam = exp(-pow(sweepDist * 11.5, 2.0));
    float rim = smoothstep(0.62, 0.94, r) * 0.35;
    float alpha = (beam * 0.82 + rim * 0.45) * (1.0 - smoothstep(0.75, 0.98, r)) * uStrength * uOpacity;
    gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.82));
  }
`;

const RESULT_AURA_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RESULT_AURA_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    if (uOpacity <= 0.01) discard;
    float r = length(vUv - 0.5) * 2.0;
    float ring = smoothstep(1.0, 0.38, r) * smoothstep(0.18, 0.48, r);
    float pulse = 0.78 + 0.22 * sin(uTime * 2.4 - r * 5.0);
    gl_FragColor = vec4(uColor, clamp(ring * pulse * uOpacity * 0.65, 0.0, 0.75));
  }
`;

const resultAuraDiscGeo = new THREE.RingGeometry(0.16, 0.42, 40);

/**
 * Crystalline Evaluation Lens (Stage D4.4 — The Living Decision Tree)
 * - Suspended sculptural dark metallic cradle + translucent biconvex crystalline lens.
 * - Executes the 4-phase Thinking Sequence cleanly during scanning & evaluation:
 *   1. Operand extraction -> 2. Converging operand crystals & crisp operator ->
 *   3. Luminous scan across lens -> 4. Holographic Result Crystal unfolding strictly on
 *   the camera-facing RIGHT side (never behind the node or occluded).
 * - All typography faces the camera cleanly via live quaternion billboarding.
 */
export const EvaluationLensNode: React.FC<EvaluationLensNodeProps> = ({
  position,
  nodeScale = 1,
  branchKind,
  gateNumber,
  conditionText,
  status,
  evalStage,
  hasTestSubEventForBranch = false,
  conditionDetail = null,
  conditionResult,
  isFocused,
  isSelectedWinner = false,
  isRejectedHistory = false,
  isResultCrystalFocused = false,
  formationProgress = 1,
  getLiveFormationProgress,
  opacityScale = 1,
  isPaused = false,
  getLiveProgress,
}) => {
  const rootRef = useRef<THREE.Group>(null);
  const hudBillboardRef = useRef<THREE.Group>(null);
  const irisRingRef = useRef<THREE.Mesh>(null);
  const lensMeshRef = useRef<THREE.Mesh>(null);
  const irisMatRef = useRef<THREE.MeshStandardMaterial>(null);

  // Thinking sequence refs (animated cleanly at 60fps with zero React re-renders)
  const operandsGroupRef = useRef<THREE.Group>(null);
  const leftCrystalGroupRef = useRef<THREE.Group>(null);
  const rightCrystalGroupRef = useRef<THREE.Group>(null);
  const operatorTextRef = useRef<THREE.Object3D & { fillOpacity?: number }>(null);
  const leftLabelRef = useRef<THREE.Object3D & { fillOpacity?: number }>(null);
  const rightLabelRef = useRef<THREE.Object3D & { fillOpacity?: number }>(null);
  const leftCrystalMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const rightCrystalMatRef = useRef<THREE.MeshStandardMaterial>(null);

  // Camera-facing RIGHT Result Crystal refs
  const resultRigRef = useRef<THREE.Group>(null);
  const resultGemRef = useRef<THREE.Mesh>(null);
  const resultHaloRef = useRef<THREE.Mesh>(null);
  const resultGemMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const resultHaloMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const resultTitleRef = useRef<THREE.Object3D & { fillOpacity?: number }>(null);
  const resultEvalRef = useRef<THREE.Object3D & { fillOpacity?: number }>(null);

  const timeRef = useRef<number>(0);
  const scanStrengthRef = useRef<number>(0);

  const colorHex = STATUS_COLORS[status];

  const tokenInfo = useMemo(() => {
    const detail = conditionDetail;
    if (detail?.booleanOperands && detail.booleanOperands.length > 0) {
      const ops = detail.booleanOperands;
      const op0 = ops[0];
      const op1 = ops.length > 1 ? ops[ops.length - 1] : null;
      const formatBoolOp = (op: typeof op0) => {
        const namePart = op.expression || op.name || 'expr';
        if (op.skipped) return `${namePart}\n(skipped)`;
        if (op.value !== undefined) return `${namePart}\n= ${formatVisualValue(op.value)}`;
        return namePart;
      };
      return {
        hasBinaryPair: Boolean(op1),
        leftText: formatBoolOp(op0),
        rightText: op1 ? formatBoolOp(op1) : '',
        operatorText: detail.operator || '',
        rightSkipped: Boolean(op1?.skipped),
      };
    }

    if (detail && (detail.leftText !== undefined || detail.rightText !== undefined)) {
      const lName = detail.leftOperand?.name;
      const lVal = detail.leftText ?? formatVisualValue(detail.leftOperand?.value);
      const rName = detail.rightOperand?.name;
      const rVal = detail.rightText ?? formatVisualValue(detail.rightOperand?.value);
      return {
        hasBinaryPair: Boolean(rVal || rName),
        leftText: lName && lName !== lVal ? `${lName} = ${lVal}` : lVal,
        rightText: rName && rName !== rVal ? `${rName} = ${rVal}` : rVal,
        operatorText: detail.operator || '',
        rightSkipped: false,
      };
    }

    // Single callable/truthiness token (e.g. `check()` or `is_active`)
    const rawStr =
      detail?.rawValue !== undefined
        ? `${conditionText}\n= ${formatVisualValue(detail.rawValue)}`
        : conditionText;
    return {
      hasBinaryPair: false,
      leftText: rawStr,
      rightText: '',
      operatorText: '',
      rightSkipped: false,
    };
  }, [conditionDetail, conditionText]);

  const verdictLabel = useMemo(() => {
    if (conditionResult === true) return 'TRUE';
    if (conditionResult === false) return 'FALSE';
    return '';
  }, [conditionResult]);

  const verdictColor = conditionResult === true ? '#00ff66' : '#22d3ee';

  const evaluatedText = useMemo(() => {
    if (conditionDetail?.evaluatedText) return conditionDetail.evaluatedText;
    if (conditionResult === undefined) return '';
    return `${conditionText} → ${conditionResult ? 'True' : 'False'}`;
  }, [conditionDetail?.evaluatedText, conditionResult, conditionText]);

  const scanMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uScanX: { value: 0.5 },
        uStrength: { value: 0 },
        uOpacity: { value: opacityScale },
      },
      vertexShader: LENS_SCAN_VERTEX,
      fragmentShader: LENS_SCAN_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
  }, []);

  const resultAuraMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(verdictColor) },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
      },
      vertexShader: RESULT_AURA_VERTEX,
      fragmentShader: RESULT_AURA_FRAGMENT,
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
      opacity: 0.45,
    });
  }, []);

  const resultGemEdgeMaterial = useMemo(() => {
    return new THREE.LineBasicMaterial({
      color: new THREE.Color(verdictColor),
      transparent: true,
      opacity: 0.72,
    });
  }, []);

  useEffect(() => {
    return () => {
      scanMaterial.dispose();
      resultAuraMaterial.dispose();
      edgeMaterial.dispose();
      resultGemEdgeMaterial.dispose();
    };
  }, [scanMaterial, resultAuraMaterial, edgeMaterial, resultGemEdgeMaterial]);

  useEffect(() => {
    scanMaterial.uniforms.uColor.value.set(colorHex);
    scanMaterial.uniforms.uOpacity.value = opacityScale;
    edgeMaterial.color.set(colorHex);
    edgeMaterial.opacity =
      (status === 'dimmed' ? 0.16 : isFocused ? 0.62 : 0.34) * opacityScale;

    resultAuraMaterial.uniforms.uColor.value.set(verdictColor);
    resultGemEdgeMaterial.color.set(verdictColor);
  }, [
    scanMaterial,
    edgeMaterial,
    resultAuraMaterial,
    resultGemEdgeMaterial,
    colorHex,
    verdictColor,
    status,
    isFocused,
    opacityScale,
  ]);

  useFrame((state, delta) => {
    const dt = clampDelta(delta, 0.05);
    const liveProgress = getLiveProgress ? getLiveProgress() : 0.5;
    const hasVerdict = conditionResult !== undefined && evalStage === 'verdict';

    // Determine local progress within this node's thinking/verdict sequence
    // Wait until chain travel window (~0.26) finishes on elif gates (gateNumber > 0)
    const chainOffset = gateNumber > 0 ? 0.25 : 0;
    const localP = clamp01((liveProgress - chainOffset) / (1 - chainOffset));

    // When test sub-events run (`comparison`/`booleanOperation`), Phases 1-3 play during `scanning`
    // and Phase 4 Result Crystal plays during `verdict`.
    // When no test sub-event runs (`check()` / single condition), Phases 1-3 play in [0..0.46]
    // and Phase 4 Result Crystal unfolds cleanly in [0.46..1.0].
    const isThinkingActive =
      isFocused &&
      (status === 'evaluating' || evalStage === 'scanning') &&
      (!hasVerdict || (!hasTestSubEventForBranch && localP < 0.48));

    const thinkingP =
      evalStage === 'scanning'
        ? localP
        : !hasTestSubEventForBranch && hasVerdict
        ? clamp01(localP / 0.46)
        : 1;

    const isScanningBeam =
      isFocused &&
      ((evalStage === 'scanning' && thinkingP >= 0.55) ||
        (!hasTestSubEventForBranch && hasVerdict && localP >= 0.18 && localP < 0.52));

    const showResultPhase =
      (isFocused &&
        hasVerdict &&
        (hasTestSubEventForBranch || localP >= 0.42)) ||
      isResultCrystalFocused;

    const resultAppear = !showResultPhase
      ? 0
      : hasVerdict && isFocused
      ? hasTestSubEventForBranch
        ? Easing.smootherstep(clamp01(liveProgress / 0.42))
        : Easing.smootherstep(clamp01((localP - 0.42) / 0.34))
      : 0.72;

    if (!isPaused) {
      timeRef.current += dt;
      resultAuraMaterial.uniforms.uTime.value = timeRef.current;

      if (irisRingRef.current) {
        const spin = isScanningBeam ? 1.15 : isFocused ? 0.36 : 0.16;
        irisRingRef.current.rotation.z += dt * spin;
      }
      if (lensMeshRef.current) {
        const pulse =
          1 + Math.sin(timeRef.current * (isScanningBeam ? 3.8 : 2.1)) * (isScanningBeam ? 0.05 : 0.025);
        lensMeshRef.current.scale.set(pulse, pulse, pulse * 0.44);
      }
      if (resultGemRef.current && showResultPhase) {
        resultGemRef.current.rotation.y += dt * 0.75;
      }
      if (resultHaloRef.current && showResultPhase) {
        resultHaloRef.current.rotation.z -= dt * 0.5;
      }
    }

    // Billboard entire typography & camera-right rig so text/result NEVER mirror or hide behind lens
    if (hudBillboardRef.current) {
      hudBillboardRef.current.quaternion.copy(state.camera.quaternion);
    }

    // Scan shader wave sweeping left-to-right across the crystalline lens
    const targetScan = isScanningBeam ? 0.95 : 0;
    scanStrengthRef.current = dampScalar(scanStrengthRef.current, targetScan, 9.0, dt);
    scanMaterial.uniforms.uStrength.value = scanStrengthRef.current;
    scanMaterial.uniforms.uScanX.value =
      evalStage === 'scanning'
        ? 0.12 + 0.76 * clamp01((thinkingP - 0.58) / 0.4)
        : 0.12 + 0.76 * clamp01((localP - 0.2) / 0.28);

    // Phase 1-3: Converging Operand Crystals inside billboarded lens HUD
    if (operandsGroupRef.current) {
      const operandOpacity = isThinkingActive
        ? Easing.smoothstep(clamp01(thinkingP / 0.2)) * opacityScale
        : 0;
      const showOps = setGroupVisibleByOpacity(operandsGroupRef.current, operandOpacity);
      if (showOps) {
        const convergeT = Easing.smootherstep(clamp01((thinkingP - 0.26) / 0.4));
        const flashGlow =
          thinkingP >= 0.65
            ? 0.9 + 0.5 * Math.sin(((thinkingP - 0.65) / 0.35) * Math.PI)
            : 0.65;

        if (tokenInfo.hasBinaryPair) {
          const offsetX = THREE.MathUtils.lerp(0.94, 0.46, convergeT);
          if (leftCrystalGroupRef.current) {
            leftCrystalGroupRef.current.position.set(-offsetX, 0.08, 0.28);
            leftCrystalGroupRef.current.scale.setScalar(0.86 + convergeT * 0.14);
          }
          if (rightCrystalGroupRef.current) {
            rightCrystalGroupRef.current.visible = true;
            rightCrystalGroupRef.current.position.set(offsetX, 0.08, 0.28);
            rightCrystalGroupRef.current.scale.setScalar(
              tokenInfo.rightSkipped ? 0.76 : 0.86 + convergeT * 0.14
            );
          }
          const opT = Easing.smoothstep(clamp01((thinkingP - 0.22) / 0.25));
          setTextFillOpacity(operatorTextRef.current, opT * operandOpacity);
          setTextFillOpacity(leftLabelRef.current, operandOpacity);
          setTextFillOpacity(
            rightLabelRef.current,
            (tokenInfo.rightSkipped ? 0.52 : 1) * operandOpacity
          );
        } else {
          const offsetX = THREE.MathUtils.lerp(0.56, 0.0, convergeT);
          if (leftCrystalGroupRef.current) {
            leftCrystalGroupRef.current.position.set(-offsetX, 0.08, 0.32);
            leftCrystalGroupRef.current.scale.setScalar(0.9 + convergeT * 0.12);
          }
          if (rightCrystalGroupRef.current) {
            rightCrystalGroupRef.current.visible = false;
          }
          setTextFillOpacity(operatorTextRef.current, 0);
          setTextFillOpacity(leftLabelRef.current, operandOpacity);
        }

        if (leftCrystalMatRef.current) {
          leftCrystalMatRef.current.emissiveIntensity = flashGlow;
          leftCrystalMatRef.current.opacity = operandOpacity * 0.9;
        }
        if (rightCrystalMatRef.current) {
          rightCrystalMatRef.current.emissiveIntensity = tokenInfo.rightSkipped
            ? 0.2
            : flashGlow;
          rightCrystalMatRef.current.opacity =
            (tokenInfo.rightSkipped ? 0.4 : 0.9) * operandOpacity;
        }
      }
    }

    // Phase 4: Holographic Result Crystal positioned strictly on the camera-facing RIGHT
    if (resultRigRef.current) {
      const targetResultOpacity =
        (isResultCrystalFocused && !isFocused ? 0.42 : resultAppear) * opacityScale;
      const visibleRes = setGroupVisibleByOpacity(resultRigRef.current, targetResultOpacity);
      if (visibleRes) {
        const targetScale = 0.28 + 0.72 * resultAppear;
        resultRigRef.current.scale.setScalar(
          dampScalar(resultRigRef.current.scale.x, targetScale, 11.0, dt)
        );
        resultAuraMaterial.uniforms.uOpacity.value = targetResultOpacity;
        if (resultGemMatRef.current) {
          resultGemMatRef.current.opacity = 0.88 * targetResultOpacity;
          resultGemMatRef.current.emissiveIntensity = isFocused ? 1.15 : 0.55;
        }
        if (resultHaloMatRef.current) {
          resultHaloMatRef.current.opacity = 0.72 * targetResultOpacity;
        }
        resultGemEdgeMaterial.opacity = 0.78 * targetResultOpacity;
        setTextFillOpacity(resultTitleRef.current, targetResultOpacity);
        setTextFillOpacity(resultEvalRef.current, targetResultOpacity * 0.95);
      }
    }

    if (irisMatRef.current) {
      const targetEmissive = isScanningBeam
        ? 1.25
        : status === 'true' || status === 'false'
        ? 0.95
        : status === 'dimmed'
        ? 0.16
        : 0.48;
      irisMatRef.current.emissiveIntensity = dampScalar(
        irisMatRef.current.emissiveIntensity,
        targetEmissive,
        8.0,
        dt
      );
    }

    if (rootRef.current) {
      const liveForm = getLiveFormationProgress
        ? getLiveFormationProgress()
        : formationProgress;
      const clampedForm = clamp01(liveForm);
      const focusScale = isFocused ? 1.04 : isSelectedWinner ? 0.98 : 0.9;
      const targetScale = (0.35 + 0.65 * clampedForm) * focusScale * nodeScale;
      rootRef.current.scale.setScalar(
        dampScalar(rootRef.current.scale.x, targetScale, 10.0, dt)
      );
    }
  });

  const initialForm = getLiveFormationProgress
    ? getLiveFormationProgress()
    : formationProgress;
  const initialFocusScale = isFocused ? 1.04 : isSelectedWinner ? 0.98 : 0.9;
  const initialScale =
    (0.35 + 0.65 * clamp01(initialForm)) * initialFocusScale * nodeScale;

  const frameOpacity =
    (status === 'dimmed' ? 0.28 : isFocused ? 0.94 : 0.58) * opacityScale;
  const emissiveIntensity =
    status === 'dimmed' ? 0.14 : isFocused ? 0.75 : 0.36;

  const nodeKeywordTitle =
    branchKind === 'if' ? 'IF CONDITION' : `ELIF ${gateNumber} CONDITION`;

  return (
    <group
      ref={rootRef}
      position={position}
      scale={initialScale}
      name={`evaluation-lens-${branchKind}-${gateNumber}`}
    >
      {/* Translucent Biconvex Crystalline Lens Core */}
      <mesh
        ref={lensMeshRef}
        geometry={lensCoreGeo}
        scale={[1, 1, 0.44]}
      >
        <meshPhysicalMaterial
          color="#041510"
          roughness={0.07}
          metalness={0.08}
          transmission={0.76}
          ior={1.52}
          thickness={0.75}
          specularIntensity={0.95}
          specularColor={colorHex}
          clearcoat={1.0}
          clearcoatRoughness={0.05}
          emissive={colorHex}
          emissiveIntensity={emissiveIntensity * 0.28}
          transparent
          opacity={(status === 'dimmed' ? 0.34 : 0.82) * opacityScale}
          depthWrite={false}
        />
      </mesh>

      {/* Faceted Crystalline Edge Highlights */}
      <lineSegments
        geometry={lensCoreEdgesGeo}
        material={edgeMaterial}
        scale={[1, 1, 0.44]}
      />

      {/* Sleek Dual Metallic Bracket Arcs cradling the Crystalline Lens */}
      <mesh geometry={bracketArcGeo} rotation={[0, 0, Math.PI * 0.66]}>
        <meshStandardMaterial
          color="#0e1e19"
          emissive={colorHex}
          emissiveIntensity={emissiveIntensity * 0.58}
          metalness={0.86}
          roughness={0.2}
          transparent
          opacity={frameOpacity}
        />
      </mesh>
      <mesh geometry={bracketArcGeo} rotation={[0, 0, -Math.PI * 0.34]}>
        <meshStandardMaterial
          color="#0e1e19"
          emissive={colorHex}
          emissiveIntensity={emissiveIntensity * 0.58}
          metalness={0.86}
          roughness={0.2}
          transparent
          opacity={frameOpacity}
        />
      </mesh>

      {/* Single Inner Iris Focal Ring */}
      <mesh ref={irisRingRef} geometry={innerIrisRingGeo}>
        <meshStandardMaterial
          ref={irisMatRef}
          color={colorHex}
          emissive={colorHex}
          emissiveIntensity={emissiveIntensity * 0.9}
          metalness={0.55}
          roughness={0.2}
          transparent
          opacity={frameOpacity * 0.9}
        />
      </mesh>

      {/* Subtle Suspended Anchor Ring (connects lens into tree stem without heavy blocks) */}
      <mesh
        geometry={datumRingGeo}
        position={[0, -0.48, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      >
        <meshBasicMaterial
          color={colorHex}
          transparent
          opacity={frameOpacity * 0.46}
          depthWrite={false}
        />
      </mesh>

      {/* Camera-Facing Billboard HUD: Typography + Converging Operands + Right-Side Result Crystal */}
      <group ref={hudBillboardRef}>
        {/* Luminous Scan Wave Overlay aligned directly to camera plane */}
        <mesh geometry={scanDiscGeo} position={[0, 0, 0.22]} material={scanMaterial} />

        {/* Node Keyword Tag */}
        <Text
          position={[0, 0.94, 0.04]}
          fontSize={0.11}
          color={isFocused ? colorHex : '#64748b'}
          anchorX="center"
          anchorY="middle"
          letterSpacing={0.14}
          outlineWidth={0.015}
          outlineColor="#020403"
          fillOpacity={(isFocused ? 0.94 : 0.72) * opacityScale}
        >
          {nodeKeywordTitle}
        </Text>

        {/* Primary Python Condition Expression */}
        <Text
          position={[0, 0.74, 0.06]}
          fontSize={isFocused ? 0.205 : 0.165}
          color={
            !isFocused
              ? '#94a3b8'
              : conditionResult === true
              ? '#dcfce7'
              : conditionResult === false
              ? '#cffafe'
              : '#f4f4f5'
          }
          anchorX="center"
          anchorY="middle"
          fontWeight="bold"
          maxWidth={2.3}
          outlineWidth={0.02}
          outlineColor="#020403"
          fillOpacity={(isFocused ? 1 : 0.78) * opacityScale}
        >
          {conditionText}
        </Text>

        {/* Past Rejected Indicator on Dimmed Ancestor / Prior Nodes */}
        {!isFocused && isRejectedHistory && (
          <Text
            position={[0, 1.12, 0.04]}
            fontSize={0.105}
            color="#22d3ee"
            anchorX="center"
            anchorY="middle"
            letterSpacing={0.12}
            outlineWidth={0.014}
            outlineColor="#020403"
            fillOpacity={0.72 * opacityScale}
          >
            FALSE · SKIPPED
          </Text>
        )}

        {/* Thinking Sequence Phases 1-3: Extracted & Converging Operand Crystals */}
        <group ref={operandsGroupRef} visible={false}>
          <group ref={leftCrystalGroupRef} position={[-0.9, 0.08, 0.28]}>
            <mesh geometry={operandCrystalGeo}>
              <meshStandardMaterial
                ref={leftCrystalMatRef}
                color="#09241b"
                emissive="#38bdf8"
                emissiveIntensity={0.8}
                metalness={0.4}
                roughness={0.18}
                transparent
                opacity={0.9}
              />
            </mesh>
            <Text
              ref={leftLabelRef}
              position={[0, -0.22, 0.04]}
              fontSize={0.125}
              color="#e0f2fe"
              anchorX="center"
              anchorY="top"
              textAlign="center"
              maxWidth={1.35}
              outlineWidth={0.016}
              outlineColor="#020403"
            >
              {tokenInfo.leftText}
            </Text>
          </group>

          <group ref={rightCrystalGroupRef} position={[0.9, 0.08, 0.28]}>
            <mesh geometry={operandCrystalGeo}>
              <meshStandardMaterial
                ref={rightCrystalMatRef}
                color="#09241b"
                emissive={tokenInfo.rightSkipped ? '#334155' : '#22d3ee'}
                emissiveIntensity={0.8}
                metalness={0.4}
                roughness={0.18}
                transparent
                opacity={0.9}
              />
            </mesh>
            <Text
              ref={rightLabelRef}
              position={[0, -0.22, 0.04]}
              fontSize={0.125}
              color={tokenInfo.rightSkipped ? '#94a3b8' : '#cffafe'}
              anchorX="center"
              anchorY="top"
              textAlign="center"
              maxWidth={1.35}
              outlineWidth={0.016}
              outlineColor="#020403"
            >
              {tokenInfo.rightText}
            </Text>
          </group>

          {tokenInfo.operatorText && (
            <Text
              ref={operatorTextRef}
              position={[0, 0.08, 0.34]}
              fontSize={0.18}
              color="#f8fafc"
              anchorX="center"
              anchorY="middle"
              fontWeight="bold"
              outlineWidth={0.02}
              outlineColor="#020403"
            >
              {tokenInfo.operatorText}
            </Text>
          )}
        </group>

        {/* Thinking Sequence Phase 4: Holographic Result Crystal — Strictly Camera-Facing RIGHT */}
        <group
          ref={resultRigRef}
          position={[1.18, 0.06, 0.26]}
          scale={0.28}
          visible={false}
          name="evaluation-result-crystal"
        >
          <mesh geometry={resultAuraDiscGeo} material={resultAuraMaterial} />

          <mesh ref={resultGemRef} geometry={resultGemGeo}>
            <meshStandardMaterial
              ref={resultGemMatRef}
              color={conditionResult === true ? '#072b16' : '#082530'}
              emissive={verdictColor}
              emissiveIntensity={1.05}
              metalness={0.35}
              roughness={0.16}
              transparent
              opacity={0.88}
            />
          </mesh>

          <lineSegments
            geometry={resultGemEdgesGeo}
            material={resultGemEdgeMaterial}
          />

          <mesh ref={resultHaloRef} geometry={resultHaloGeo}>
            <meshBasicMaterial
              ref={resultHaloMatRef}
              color={verdictColor}
              transparent
              opacity={0.72}
              depthWrite={false}
            />
          </mesh>

          <Text
            ref={resultTitleRef}
            position={[0, 0.42, 0.04]}
            fontSize={0.175}
            color={verdictColor}
            anchorX="center"
            anchorY="middle"
            fontWeight="bold"
            letterSpacing={0.14}
            outlineWidth={0.02}
            outlineColor="#020403"
          >
            {verdictLabel}
          </Text>

          <Text
            ref={resultEvalRef}
            position={[0, -0.44, 0.04]}
            fontSize={0.13}
            color="#f4f4f5"
            anchorX="center"
            anchorY="middle"
            textAlign="center"
            maxWidth={1.85}
            outlineWidth={0.017}
            outlineColor="#020403"
          >
            {evaluatedText}
          </Text>
        </group>
      </group>
    </group>
  );
};
