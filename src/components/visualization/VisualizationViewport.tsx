import React, { useState, useEffect } from 'react';
import { Maximize2, RotateCcw, Crosshair, Terminal } from 'lucide-react';
import { VisualizationMode, SemanticEvent, BranchContextRef } from '../../types';
import {
  SemanticTimelineState,
  VisualObject,
  ActiveAdditionState,
  ActiveSubtractionState,
  ActiveMultiplicationState,
  ActiveDivisionState,
  ActiveComparisonState,
  ActiveBooleanState,
  ActiveConditionalState,
  ActiveLoopState,
  PlaybackSpeed,
} from '../../types/visualization';
import { SemanticDebugPanel } from './SemanticDebugPanel';
import { PlaybackBar } from './PlaybackBar';
import { ThreeVisualizationViewport } from '../visualization3d/ThreeVisualizationViewport';
import { LiquidTuningPanel } from '../visualization3d/liquid/LiquidTuningPanel';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../visualization3d/motion/types';
import { useVisualizationController } from '../../hooks/useVisualizationController';

interface VisualizationViewportProps {
  mode: VisualizationMode;
  semanticEvents?: SemanticEvent[];
  timelineState?: SemanticTimelineState;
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
  getPhaseProgress?: () => number;
  controls?: {
    play: () => void;
    pause: () => void;
    togglePlay: () => void;
    next: () => void;
    back: () => void;
    restart: () => void;
    setSpeed: (speed: PlaybackSpeed) => void;
    handleAdditionComplete: () => void;
    handleSubtractionComplete?: () => void;
    handleMultiplicationComplete?: () => void;
    handleDivisionComplete?: () => void;
    handleComparisonComplete?: () => void;
    handleBooleanComplete?: () => void;
  };
  runId?: number;
}

export const VisualizationViewport: React.FC<VisualizationViewportProps> = ({
  mode,
  semanticEvents = [],
  timelineState: externalTimelineState,
  visualObjects: externalVisualObjects,
  activeAddition: externalActiveAddition,
  activeSubtraction: externalActiveSubtraction,
  activeMultiplication: externalActiveMultiplication,
  activeDivision: externalActiveDivision,
  activeComparison: externalActiveComparison,
  activeBoolean: externalActiveBoolean,
  activeConditional: externalActiveConditional,
  activeLoop: externalActiveLoop,
  activeBranchStack: externalActiveBranchStack,
  getPhaseProgress: externalGetPhaseProgress,
  controls: externalControls,
  runId = 0,
}) => {
  const [showDebugPanel, setShowDebugPanel] = useState<boolean>(false);
  const [tuning, setTuning] = useState<LiquidTuningConfig>(DEFAULT_LIQUID_TUNING);

  // Fallback controller hook if not supplied by parent
  const fallbackController = useVisualizationController(
    externalTimelineState ? undefined : semanticEvents,
    runId
  );

  const timelineState = externalTimelineState || fallbackController.timelineState;
  const visualObjects = externalVisualObjects || fallbackController.visualObjects;
  const activeAddition =
    externalActiveAddition !== undefined ? externalActiveAddition : fallbackController.activeAddition;
  const activeSubtraction =
    externalActiveSubtraction !== undefined ? externalActiveSubtraction : fallbackController.activeSubtraction;
  const activeMultiplication =
    externalActiveMultiplication !== undefined ? externalActiveMultiplication : fallbackController.activeMultiplication;
  const activeDivision =
    externalActiveDivision !== undefined ? externalActiveDivision : fallbackController.activeDivision;
  const activeComparison =
    externalActiveComparison !== undefined ? externalActiveComparison : fallbackController.activeComparison;
  const activeBoolean =
    externalActiveBoolean !== undefined ? externalActiveBoolean : fallbackController.activeBoolean;
  const activeConditional =
    externalActiveConditional !== undefined ? externalActiveConditional : fallbackController.activeConditional;
  const activeLoop =
    externalActiveLoop !== undefined ? externalActiveLoop : fallbackController.activeLoop;
  const activeBranchStack =
    externalActiveBranchStack !== undefined ? externalActiveBranchStack : fallbackController.activeBranchStack;
  const getPhaseProgress = externalGetPhaseProgress || fallbackController.getPhaseProgress;
  const controls = externalControls || fallbackController.controls;

  const handleReplayClick = () => {
    controls.restart();
  };

  const handleAnimationComplete = () => {
    if (activeAddition) {
      controls.handleAdditionComplete();
    } else if (activeSubtraction && controls.handleSubtractionComplete) {
      controls.handleSubtractionComplete();
    } else if (activeMultiplication && controls.handleMultiplicationComplete) {
      controls.handleMultiplicationComplete();
    } else if (activeDivision && controls.handleDivisionComplete) {
      controls.handleDivisionComplete();
    } else if (activeComparison && controls.handleComparisonComplete) {
      controls.handleComparisonComplete();
    } else if (activeBoolean && controls.handleBooleanComplete) {
      controls.handleBooleanComplete();
    }
  };

  return (
    <div
      id="visualization-viewport"
      className="relative flex-1 h-full w-full bg-[#05070a] overflow-hidden flex flex-col select-none border-l border-[#162019]"
    >
      {/* Subtle Frame Corner Brackets */}
      <div className="absolute top-2 left-2 w-3 h-3 border-t-2 border-l-2 border-[#00ff66]/40 pointer-events-none z-20" />
      <div className="absolute top-2 right-2 w-3 h-3 border-t-2 border-r-2 border-[#00ff66]/40 pointer-events-none z-20" />
      <div className="absolute bottom-8 left-2 w-3 h-3 border-b-2 border-l-2 border-[#00ff66]/40 pointer-events-none z-20" />
      <div className="absolute bottom-8 right-2 w-3 h-3 border-b-2 border-r-2 border-[#00ff66]/40 pointer-events-none z-20" />

      {/* Viewport Overlay Header / Controls */}
      <div
        id="viewport-controls-bar"
        className="absolute top-3 left-4 right-4 z-20 flex items-center justify-between pointer-events-none"
      >
        {/* Stage Type Indicator */}
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-sm bg-[#070b09]/90 border border-[#1a2b21] backdrop-blur-md text-[11px] font-mono text-zinc-200 pointer-events-auto shadow-[0_0_10px_rgba(0,0,0,0.5)]">
          <Crosshair className="w-3.5 h-3.5 text-[#00ff66]" />
          <span className="font-semibold tracking-wider text-zinc-100">VISUAL CORE</span>
          <span className="text-[#3a5242]">//</span>
          <span className="text-[#00ff66] font-medium">
            {mode === '3d' ? '3D SPATIAL STAGE' : '2D PLANAR STAGE'}
          </span>
          {semanticEvents.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowDebugPanel(!showDebugPanel)}
              className="text-[10px] text-[#00ff66] bg-[#00ff66]/15 hover:bg-[#00ff66]/25 px-1.5 py-0.5 rounded-xs border border-[#00ff66]/40 ml-1 flex items-center gap-1 transition-colors cursor-pointer"
              title="Click to toggle Semantic Event Inspector"
            >
              <Terminal className="w-2.5 h-2.5" />
              <span>{semanticEvents.length} EVENTS</span>
            </button>
          ) : (
            <span className="text-[10px] text-[#facc15] bg-[#facc15]/10 px-1 rounded-xs border border-[#facc15]/20 ml-1">
              STANDBY
            </span>
          )}
        </div>

        {/* Viewport Tool Controls */}
        <div className="flex items-center gap-1 p-0.5 rounded-sm bg-[#070b09]/90 border border-[#1a2b21] backdrop-blur-md pointer-events-auto text-zinc-400 font-mono text-xs shadow-[0_0_10px_rgba(0,0,0,0.5)]">
          {semanticEvents.length > 0 && (
            <>
              <button
                type="button"
                id="btn-viewport-replay-animation"
                onClick={handleReplayClick}
                className="px-2 py-1 rounded-xs text-[10px] flex items-center gap-1 bg-[#00ff66]/15 hover:bg-[#00ff66]/25 text-[#00ff66] border border-[#00ff66]/40 transition-colors cursor-pointer"
                title="Restart and Replay 3D Operation Animation"
              >
                <RotateCcw className="w-3 h-3" />
                <span>REPLAY</span>
              </button>
              <button
                type="button"
                id="btn-viewport-toggle-events"
                onClick={() => setShowDebugPanel(!showDebugPanel)}
                className={`px-2 py-1 rounded-xs text-[10px] flex items-center gap-1 transition-colors ${
                  showDebugPanel
                    ? 'bg-[#00ff66]/20 text-[#00ff66] border border-[#00ff66]/40 font-semibold'
                    : 'hover:text-[#00ff66] hover:bg-[#0f1813]'
                }`}
                title="Toggle Semantic Event Inspector"
              >
                <Terminal className="w-3 h-3 text-[#00ff66]" />
                <span>EVENTS</span>
              </button>
            </>
          )}
          <button
            type="button"
            id="btn-viewport-fullscreen"
            className="p-1.5 rounded-xs hover:text-[#00ff66] hover:bg-[#0f1813] transition-colors"
            title="Full Chamber View"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Semantic Debug Inspector (Collapsible development overlay) */}
      {showDebugPanel && (
        <SemanticDebugPanel
          events={semanticEvents}
          activeEventIndex={timelineState.eventIndex}
          onClose={() => setShowDebugPanel(false)}
        />
      )}

      {/* Primary Canvas Container (React Three Fiber) */}
      <div
        id="r3f-canvas-container"
        className="relative flex-1 w-full h-full overflow-hidden"
      >
        <ThreeVisualizationViewport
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
          activeTargetId={timelineState.activeTargetId}
          getPhaseProgress={getPhaseProgress}
          isPlaying={timelineState.status === 'playing'}
          playbackStatus={timelineState.status}
          speed={timelineState.speed}
          onAnimationComplete={handleAnimationComplete}
          replayKey={timelineState.replayKey}
          runId={runId}
          tuning={tuning}
        />

        {/* Real-time Liquid Physics & Optics Tuning Overlay */}
        <LiquidTuningPanel
          tuning={tuning}
          onChange={setTuning}
          onReset={() => setTuning(DEFAULT_LIQUID_TUNING)}
        />

        {/* Cybernetic Semantic Timeline Playback Bar (Floating Center Bottom) */}
        {semanticEvents.length > 0 && (
          <div className="absolute bottom-3 left-4 right-4 flex justify-center pointer-events-none z-20">
            <PlaybackBar
              timelineState={timelineState}
              onPlay={controls.play}
              onPause={controls.pause}
              onTogglePlay={controls.togglePlay}
              onNext={controls.next}
              onBack={controls.back}
              onRestart={controls.restart}
              onSpeedChange={controls.setSpeed}
            />
          </div>
        )}
      </div>

      {/* Viewport Bottom Telemetry Bar */}
      <div
        id="viewport-status-bar"
        className="h-6 px-3 bg-[#05070a] border-t border-[#162019] flex items-center justify-between text-[10px] text-zinc-400 font-mono shrink-0 z-10 select-none"
      >
        <div className="flex items-center gap-3">
          <span className="text-zinc-300">
            MATRIX: <span className="text-[#00ff66]">{mode.toUpperCase()} SPATIAL</span>
          </span>
          <span className="text-[#36493d]">//</span>
          <span>CAM: (0.0, 0.5, 6.8)</span>
          <span className="text-[#36493d] hidden sm:inline">//</span>
          <span className="hidden sm:inline">FOV: 45°</span>
        </div>
        <div className="flex items-center gap-3">
          {semanticEvents.length > 0 && (
            <>
              <span className="text-[#00ff66]">
                EVENTS: <span className="text-zinc-200">{semanticEvents.length}</span>
              </span>
              <span className="text-[#36493d]">//</span>
              <span className="text-[#86efac]">
                STATUS: <span className="uppercase text-[#00ff66]">{timelineState.status}</span>
              </span>
              <span className="text-[#36493d]">//</span>
            </>
          )}
          <span>FPS: <span className="text-[#00ff66]">60.0</span></span>
          <span className="text-[#36493d]">//</span>
          <span className="text-[#facc15]">R3F TARGET MOUNT</span>
        </div>
      </div>
    </div>
  );
};
