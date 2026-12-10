import { useState, useEffect, useCallback } from 'react';
import {
  globalVisualizationController,
  VisualizationController,
} from '../controllers/VisualizationController';
import {
  VisualObject,
  SemanticTimelineState,
  ActiveAdditionState,
  ActiveSubtractionState,
  ActiveMultiplicationState,
  ActiveDivisionState,
  ActiveComparisonState,
  ActiveBooleanState,
  ActiveConditionalState,
  ActiveLoopState,
  PlaybackSpeed,
} from '../types/visualization';
import { SemanticEvent, BranchContextRef } from '../types/semantic';

export function useVisualizationController(
  events?: SemanticEvent[],
  runId: number = 0,
  controller: VisualizationController = globalVisualizationController
) {
  const [, setTick] = useState(0);

  // Subscribe to controller changes
  useEffect(() => {
    const unsubscribe = controller.subscribe(() => {
      setTick((t) => t + 1);
    });
    return unsubscribe;
  }, [controller]);

  // Load new program or reset controller when events or runId change
  useEffect(() => {
    if (!events) return;
    controller.loadProgram(events, runId);
  }, [events, runId, controller]);

  const timelineState: SemanticTimelineState = controller.getTimelineState();
  const visualObjects: VisualObject[] = controller.getVisualObjects();
  const activeAddition: ActiveAdditionState | null = controller.getActiveAddition();
  const activeSubtraction: ActiveSubtractionState | null = controller.getActiveSubtraction();
  const activeMultiplication: ActiveMultiplicationState | null = controller.getActiveMultiplication();
  const activeDivision: ActiveDivisionState | null = controller.getActiveDivision();
  const activeComparison: ActiveComparisonState | null = controller.getActiveComparison();
  const activeBoolean: ActiveBooleanState | null = controller.getActiveBoolean();
  const activeConditional: ActiveConditionalState | null = controller.getActiveConditional();
  const activeLoop: ActiveLoopState | null = controller.getActiveLoop();
  const activeBranchStack: BranchContextRef[] = controller.getActiveBranchStack();

  const play = useCallback(() => controller.play(), [controller]);
  const pause = useCallback(() => controller.pause(), [controller]);
  const togglePlay = useCallback(() => controller.togglePlay(), [controller]);
  const next = useCallback(() => controller.next(), [controller]);
  const back = useCallback(() => controller.back(), [controller]);
  const restart = useCallback(() => controller.restart(), [controller]);
  const reset = useCallback((id?: number) => controller.reset(id), [controller]);
  const setSpeed = useCallback((s: PlaybackSpeed) => controller.setSpeed(s), [controller]);
  const getPhaseProgress = useCallback(() => controller.getPhaseProgress(), [controller]);
  const handleAdditionComplete = useCallback(
    () => controller.handleAdditionComplete(),
    [controller]
  );
  const handleSubtractionComplete = useCallback(
    () => controller.handleSubtractionComplete(),
    [controller]
  );
  const handleMultiplicationComplete = useCallback(
    () => controller.handleMultiplicationComplete(),
    [controller]
  );
  const handleDivisionComplete = useCallback(
    () => controller.handleDivisionComplete(),
    [controller]
  );
  const handleComparisonComplete = useCallback(
    () => controller.handleComparisonComplete(),
    [controller]
  );
  const handleBooleanComplete = useCallback(
    () => controller.handleBooleanComplete(),
    [controller]
  );

  return {
    timelineState,
    visualObjects,
    activeAddition,
    activeSubtraction,
    activeMultiplication,
    activeDivision,
    activeComparison,
    activeBoolean,
    activeConditional,
    activeLoop,
    activeBranchStack,
    getPhaseProgress,
    controls: {
      play,
      pause,
      togglePlay,
      next,
      back,
      restart,
      reset,
      setSpeed,
      handleAdditionComplete,
      handleSubtractionComplete,
      handleMultiplicationComplete,
      handleDivisionComplete,
      handleComparisonComplete,
      handleBooleanComplete,
    },
  };
}
