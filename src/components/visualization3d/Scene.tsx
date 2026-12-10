import React from 'react';
import { Environment } from './Environment';
import { DataOrb } from './DataOrb';
import { AdditionFlow } from './liquid/AdditionFlow';
import { SubtractionFlow } from './liquid/SubtractionFlow';
import { MultiplicationFlow } from './liquid/MultiplicationFlow';
import { DivisionFlow } from './liquid/DivisionFlow';
import { ComparisonFlow } from './liquid/ComparisonFlow';
import { BooleanFlow } from './liquid/BooleanFlow';
import { ConditionalBranchStage } from './liquid/ConditionalBranchStage';
import { LoopWorldStage } from './loop/LoopWorldStage';
import { DecisionUniverseStage } from './decision/DecisionUniverseStage';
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
import { calculateOrbLayout } from '../../controllers/VisualizationController';

export interface SceneProps {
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
  semanticEvents?: SemanticEvent[];
  replayKey?: number;
  tuning?: LiquidTuningConfig;
  activeTargetId?: string | null;
  getPhaseProgress?: () => number;
}

export { calculateOrbLayout };

export const Scene: React.FC<SceneProps> = ({
  visualObjects = [],
  activeAddition,
  activeSubtraction,
  activeMultiplication,
  activeDivision,
  activeComparison,
  activeBoolean,
  activeConditional = null,
  activeLoop = null,
  activeBranchStack = [],
  isPlaying = true,
  playbackStatus = 'idle',
  speed = 1,
  onAnimationComplete,
  replayKey = 0,
  tuning,
  activeTargetId = null,
  getPhaseProgress,
}) => {
  const isPaused = playbackStatus === 'paused';

  const renderStage = () => {
    // 0. Loop World Stage (Stage D1-D3: cinematic loop circuit + Condition Gate + companion variables)
    if (activeLoop) {
      return (
        <LoopWorldStage
          activeLoop={activeLoop}
          visualObjects={visualObjects}
          activeComparison={activeComparison}
          activeBoolean={activeBoolean}
          activeBranchStack={activeBranchStack}
          activeTargetId={activeTargetId}
          getPhaseProgress={getPhaseProgress}
          isPlaying={isPlaying}
          isPaused={isPaused}
          speed={speed}
          replayKey={replayKey}
        />
      );
    }

    // 0.5. Decision Universe Stage (Stage D4: futuristic DecisionGate + true/false pathways)
    if (activeConditional) {
      return (
        <DecisionUniverseStage
          activeConditional={activeConditional}
          visualObjects={visualObjects}
          activeTargetId={activeTargetId}
          getPhaseProgress={getPhaseProgress}
          isPlaying={isPlaying}
          isPaused={isPaused}
          speed={speed}
          replayKey={replayKey}
        />
      );
    }

    // 1. Comparison Flow (separate non-merging orbs + central stationary inspection reticle)
    if (activeComparison) {
      const excludedIds = new Set<string>(
        [activeComparison.leftOperand.id, activeComparison.rightOperand.id].filter(
          (id): id is string => Boolean(id)
        )
      );
      const backgroundOrbs = visualObjects.filter(
        (obj) => obj.state !== 'consumed' && !excludedIds.has(obj.semanticId)
      );

      return (
        <>
          {activeBranchStack.length > 0 && (
            <ConditionalBranchStage
              activeConditional={activeConditional}
              branchStack={activeBranchStack}
              isPaused={isPaused}
            />
          )}

          <ComparisonFlow
            key={`${activeComparison.eventId}-${replayKey}`}
            operator={activeComparison.operator}
            leftOperand={activeComparison.leftOperand}
            rightOperand={activeComparison.rightOperand}
            resultValue={activeComparison.resultValue}
            targetVariable={activeComparison.targetVariable}
            isPlaying={isPlaying}
            isPaused={isPaused}
            speed={speed}
            onAnimationComplete={onAnimationComplete}
            replayKey={replayKey}
            getProgress={getPhaseProgress}
          />

          {backgroundOrbs.length > 0 && (
            <group position={[0, 0, 0]}>
              {backgroundOrbs.map((variable, idx) => {
                const shelfPos = calculateOrbLayout(backgroundOrbs.length, idx, -1.35);
                return (
                  <DataOrb
                    key={variable.semanticId}
                    id={variable.semanticId}
                    name={variable.name || ''}
                    value={variable.value}
                    position={[shelfPos[0] * 0.8, shelfPos[1], -1.25]}
                    visible={true}
                    isHighlighted={variable.semanticId === activeTargetId}
                    isPaused={isPaused}
                    scaleMultiplier={0.52}
                  />
                );
              })}
            </group>
          )}
        </>
      );
    }

    // 2. Boolean Logic Gate Flow (AND / OR / NOT + short-circuit dormant paths)
    if (activeBoolean) {
      const excludedIds = new Set<string>(
        activeBoolean.operands
          .map((op) => op.id)
          .filter((id): id is string => Boolean(id))
      );
      const backgroundOrbs = visualObjects.filter(
        (obj) => obj.state !== 'consumed' && !excludedIds.has(obj.semanticId)
      );

      return (
        <>
          {activeBranchStack.length > 0 && (
            <ConditionalBranchStage
              activeConditional={activeConditional}
              branchStack={activeBranchStack}
              isPaused={isPaused}
            />
          )}

          <BooleanFlow
            key={`${activeBoolean.eventId}-${replayKey}`}
            operator={activeBoolean.operator}
            operands={activeBoolean.operands}
            resultValue={activeBoolean.resultValue}
            resultTruthiness={activeBoolean.resultTruthiness}
            shortCircuited={activeBoolean.shortCircuited}
            decidingOperandIndex={activeBoolean.decidingOperandIndex}
            targetVariable={activeBoolean.targetVariable}
            isPlaying={isPlaying}
            isPaused={isPaused}
            speed={speed}
            onAnimationComplete={onAnimationComplete}
            replayKey={replayKey}
            getProgress={getPhaseProgress}
          />

          {backgroundOrbs.length > 0 && (
            <group position={[0, 0, 0]}>
              {backgroundOrbs.map((variable, idx) => {
                const shelfPos = calculateOrbLayout(backgroundOrbs.length, idx, -1.35);
                return (
                  <DataOrb
                    key={variable.semanticId}
                    id={variable.semanticId}
                    name={variable.name || ''}
                    value={variable.value}
                    position={[shelfPos[0] * 0.8, shelfPos[1], -1.25]}
                    visible={true}
                    isHighlighted={variable.semanticId === activeTargetId}
                    isPaused={isPaused}
                    scaleMultiplier={0.52}
                  />
                );
              })}
            </group>
          )}
        </>
      );
    }

    // 3. Liquid Addition Flow
    if (activeAddition) {
      return (
        <>
          {activeBranchStack.length > 0 && (
            <ConditionalBranchStage
              activeConditional={activeConditional}
              branchStack={activeBranchStack}
              isPaused={isPaused}
            />
          )}
          <AdditionFlow
            key={`${activeAddition.eventId}-${replayKey}`}
            leftOperand={activeAddition.leftOperand}
            rightOperand={activeAddition.rightOperand}
            resultValue={activeAddition.resultValue}
            targetVariable={activeAddition.targetVariable}
            isPlaying={isPlaying}
            isPaused={isPaused}
            speed={speed}
            onAnimationComplete={onAnimationComplete}
            replayKey={replayKey}
            tuning={tuning}
            getProgress={getPhaseProgress}
          />
        </>
      );
    }

    // 4. Liquid Subtraction Flow
    if (activeSubtraction) {
      return (
        <>
          {activeBranchStack.length > 0 && (
            <ConditionalBranchStage
              activeConditional={activeConditional}
              branchStack={activeBranchStack}
              isPaused={isPaused}
            />
          )}
          <SubtractionFlow
            key={`${activeSubtraction.eventId}-${replayKey}`}
            leftOperand={activeSubtraction.leftOperand}
            rightOperand={activeSubtraction.rightOperand}
            resultValue={activeSubtraction.resultValue}
            targetVariable={activeSubtraction.targetVariable}
            isPlaying={isPlaying}
            isPaused={isPaused}
            speed={speed}
            onAnimationComplete={onAnimationComplete}
            replayKey={replayKey}
            tuning={tuning}
            getProgress={getPhaseProgress}
          />
        </>
      );
    }

    // 5. Liquid Multiplication Flow
    if (activeMultiplication) {
      return (
        <>
          {activeBranchStack.length > 0 && (
            <ConditionalBranchStage
              activeConditional={activeConditional}
              branchStack={activeBranchStack}
              isPaused={isPaused}
            />
          )}
          <MultiplicationFlow
            key={`${activeMultiplication.eventId}-${replayKey}`}
            leftOperand={activeMultiplication.leftOperand}
            rightOperand={activeMultiplication.rightOperand}
            resultValue={activeMultiplication.resultValue}
            targetVariable={activeMultiplication.targetVariable}
            isPlaying={isPlaying}
            isPaused={isPaused}
            speed={speed}
            onAnimationComplete={onAnimationComplete}
            replayKey={replayKey}
            tuning={tuning}
            getProgress={getPhaseProgress}
          />
        </>
      );
    }

    // 6. Liquid Division Flow
    if (activeDivision) {
      return (
        <>
          {activeBranchStack.length > 0 && (
            <ConditionalBranchStage
              activeConditional={activeConditional}
              branchStack={activeBranchStack}
              isPaused={isPaused}
            />
          )}
          <DivisionFlow
            key={`${activeDivision.eventId}-${replayKey}`}
            leftOperand={activeDivision.leftOperand}
            rightOperand={activeDivision.rightOperand}
            resultValue={activeDivision.resultValue}
            targetVariable={activeDivision.targetVariable}
            isPlaying={isPlaying}
            isPaused={isPaused}
            speed={speed}
            onAnimationComplete={onAnimationComplete}
            replayKey={replayKey}
            tuning={tuning}
            getProgress={getPhaseProgress}
          />
        </>
      );
    }

    // 7. Persistent Variables + Conditional Branch Canopy / Scope Hierarchy
    return (
      <>
        {(activeConditional || activeBranchStack.length > 0) && (
          <ConditionalBranchStage
            activeConditional={activeConditional}
            branchStack={activeBranchStack}
            isPaused={isPaused}
          />
        )}

        {visualObjects.length > 0 && (
          <group position={[0, 0, 0]}>
            {visualObjects.map((variable) => (
              <DataOrb
                key={variable.semanticId}
                id={variable.semanticId}
                name={variable.name || ''}
                value={variable.value}
                position={variable.position}
                visible={variable.state !== 'consumed'}
                isHighlighted={variable.semanticId === activeTargetId}
                isPaused={isPaused}
              />
            ))}
          </group>
        )}
      </>
    );
  };

  return (
    <>
      <Environment isPaused={isPaused} nestedDepth={activeLoop?.loopDepth ?? 0} />
      {renderStage()}
    </>
  );
};
