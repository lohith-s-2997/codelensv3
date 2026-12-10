import React, { Suspense, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { Scene } from './Scene';
import { LoopCameraRig } from './loop/LoopCameraRig';
import { SemanticEvent, BranchContextRef } from '../../types';
import {
  VisualObject,
  ActiveAdditionState,
  ActiveSubtractionState,
  ActiveMultiplicationState,
  ActiveDivisionState,
  ActiveComparisonState,
  ActiveBooleanState,
  ActiveConditionalState,
  ActiveLoopState,
  PlaybackStatus,
} from '../../types/visualization';
import { LiquidTuningConfig } from './motion/types';

export interface ThreeVisualizationViewportProps {
  semanticEvents?: SemanticEvent[];
  visualObjects?: VisualObject[];
  activeAddition?: ActiveAdditionState | null;
  activeSubtraction?: ActiveSubtractionState | null;
  activeMultiplication?: ActiveMultiplicationState | null;
  activeDivision?: ActiveDivisionState | null;
  activeComparison?: ActiveComparisonState | null;
  activeBoolean?: ActiveBooleanState | null;
  activeConditional?: ActiveConditionalState | null;
  activeLoop?: ActiveLoopState | null;
  activeBranchStack?: BranchContextRef[];
  isPlaying?: boolean;
  playbackStatus?: PlaybackStatus;
  speed?: number;
  onAnimationComplete?: () => void;
  replayKey?: number;
  runId?: number;
  tuning?: LiquidTuningConfig;
  activeTargetId?: string | null;
  getPhaseProgress?: () => number;
}

export const ThreeVisualizationViewport: React.FC<ThreeVisualizationViewportProps> = ({
  semanticEvents = [],
  visualObjects,
  activeAddition,
  activeSubtraction,
  activeMultiplication,
  activeDivision,
  activeComparison,
  activeBoolean,
  activeConditional,
  activeLoop = null,
  activeBranchStack,
  isPlaying = true,
  playbackStatus = 'idle',
  speed = 1,
  onAnimationComplete,
  replayKey = 0,
  runId = 0,
  tuning,
  activeTargetId = null,
  getPhaseProgress,
}) => {
  const orbitControlsRef = useRef<OrbitControlsImpl | null>(null);

  return (
    <div
      id="three-canvas-container"
      className="relative w-full h-full overflow-hidden bg-[#020403] select-none"
    >
      <Canvas
        camera={{
          position: [0, 0.5, 6.8],
          fov: 45,
          near: 0.1,
          far: 50,
        }}
        gl={{
          antialias: true,
          alpha: false,
          powerPreference: 'high-performance',
        }}
        dpr={[1, 2]}
      >
        <Suspense fallback={null}>
          <Scene
            semanticEvents={semanticEvents}
            visualObjects={visualObjects}
            activeAddition={activeAddition}
            activeSubtraction={activeSubtraction}
            activeMultiplication={activeMultiplication}
            activeDivision={activeDivision}
            activeComparison={activeComparison}
            activeBoolean={activeBoolean}
            activeConditional={activeConditional}
            activeLoop={activeLoop}
            activeBranchStack={activeBranchStack}
            isPlaying={isPlaying}
            playbackStatus={playbackStatus}
            speed={speed}
            onAnimationComplete={onAnimationComplete}
            replayKey={replayKey}
            tuning={tuning}
            activeTargetId={activeTargetId}
            getPhaseProgress={getPhaseProgress}
          />
        </Suspense>

        <LoopCameraRig
          activeLoop={activeLoop}
          activeConditional={activeConditional}
          getPhaseProgress={getPhaseProgress}
          playbackStatus={playbackStatus}
          orbitControlsRef={orbitControlsRef}
          replayKey={replayKey}
          runId={runId}
        />

        {/* Stable manual camera controls: no auto-spin, no camera shake, clamped angles */}
        <OrbitControls
          ref={orbitControlsRef}
          enablePan={false}
          enableZoom={true}
          minDistance={3.5}
          maxDistance={12}
          maxPolarAngle={Math.PI / 2 + 0.05}
          minPolarAngle={Math.PI / 6}
          dampingFactor={0.05}
          enableDamping
          autoRotate={false}
        />
      </Canvas>
    </div>
  );
};
