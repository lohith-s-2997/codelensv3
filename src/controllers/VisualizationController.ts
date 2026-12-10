import {
  SemanticEvent,
  BinaryOperationEvent,
  ComparisonEvent,
  BooleanOperationEvent,
  BranchContextRef,
} from '../types/semantic';
import {
  VisualObject,
  SemanticTimelineState,
  PlaybackStatus,
  PlaybackSpeed,
  AnimationFamily,
  ActiveAdditionState,
  ActiveSubtractionState,
  ActiveMultiplicationState,
  ActiveDivisionState,
  ActiveComparisonState,
  ActiveBooleanState,
  ActiveConditionalState,
  DecisionFrameState,
  DecisionConditionDetail,
  ActiveLoopState,
  LoopFrameState,
  LoopTransitionKind,
  LoopBodySummary,
  OperationTargetVariable,
} from '../types/visualization';

export function calculateOrbLayout(
  count: number,
  index: number,
  yOffset: number = 0
): [number, number, number] {
  if (count <= 1) {
    return [0, 0.1 + yOffset, 0];
  }
  if (count === 2) {
    const separation = 1.85;
    return [index === 0 ? -separation : separation, 0.1 + yOffset, 0];
  }
  if (count === 3) {
    const spacing = 2.05;
    const startX = -((count - 1) * spacing) / 2;
    return [startX + index * spacing, 0.1 + yOffset, 0];
  }
  if (count === 4) {
    const spacing = 1.75;
    const startX = -((count - 1) * spacing) / 2;
    return [startX + index * spacing, 0.1 + yOffset, 0];
  }

  // 5+ variables: balanced two-row spatial grid so orbs stay inside the camera frustum
  const topCount = Math.ceil(count / 2);
  const isTopRow = index < topCount;
  const rowCount = isTopRow ? topCount : count - topCount;
  const colIndex = isTopRow ? index : index - topCount;
  const spacing = Math.min(1.85, 6.2 / Math.max(1, rowCount - 1));
  const startX = -((rowCount - 1) * spacing) / 2;
  const y = (isTopRow ? 0.85 : -0.65) + yOffset * 0.65;
  return [startX + colIndex * spacing, y, 0];
}

export type ControllerListener = () => void;

/**
 * Central VisualizationController / SemanticAnimationController
 *
 * Responsibilities:
 * - Sequential whole-program execution starting from eventIndex = 0
 * - Single cancellable RAF playback timer synchronized with 3D flows
 * - Explicit per-event operation-to-target relationships (nested & multi-op safe)
 * - Persistent object identities across statements and conditional branches
 * - Deterministic SemanticTimeline (PLAY, PAUSE, NEXT, BACK, RESTART, SPEED)
 * - Isolated runs with unique runId & replayKey
 */
export class VisualizationController {
  private runId: number = 0;
  private replayKey: number = 0;
  private events: SemanticEvent[] = [];
  private eventIndex: number = 0;
  private phaseProgress: number = 0;
  private status: PlaybackStatus = 'idle';
  private speed: PlaybackSpeed = 1;
  private activeTargetId: string | null = null;
  private activeBranchStack: BranchContextRef[] = [];

  // Single cancellable playback loop
  private rafId: number | null = null;
  private lastFrameTime: number | null = null;

  // Active visual objects registry: Map<semanticId, VisualObject>
  private visualObjectsMap: Map<string, VisualObject> = new Map();

  // Active operation states
  private activeAddition: ActiveAdditionState | null = null;
  private activeSubtraction: ActiveSubtractionState | null = null;
  private activeMultiplication: ActiveMultiplicationState | null = null;
  private activeDivision: ActiveDivisionState | null = null;
  private activeComparison: ActiveComparisonState | null = null;
  private activeBoolean: ActiveBooleanState | null = null;
  private activeConditional: ActiveConditionalState | null = null;
  private activeLoop: ActiveLoopState | null = null;

  // Listeners for reactive updates
  private listeners: Set<ControllerListener> = new Set();

  public subscribe(listener: ControllerListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  public getPhaseProgress(): number {
    return this.phaseProgress;
  }

  public getEventDuration(event: SemanticEvent | null): number {
    if (!event) return 1.0;

    if (event.type === 'loopStart') {
      return (event.loopDepth ?? 0) > 0 || Boolean(event.parentLoopId) ? 2.75 : 2.3;
    }
    if (
      (event.type === 'comparison' || event.type === 'booleanOperation') &&
      event.loopId &&
      event.loopPhase === 'condition'
    ) {
      return (event.iterationIndex ?? 0) === 0 ? 3.2 : 2.5;
    }
    if (event.type === 'conditionEvaluate' && event.branchKind === 'while') {
      return event.result ? 1.25 : 1.65;
    }
    if (event.type === 'loopIterationStart') {
      return (event.iterationIndex ?? 0) === 0 ? 1.85 : 1.35;
    }
    if (event.type === 'loopBreak') return 2.2;
    if (event.type === 'loopContinue') return 2.1;
    if (event.type === 'loopIterationEnd') {
      if (event.interruptedBy === 'continue') return 1.85;
      return (event.iterationIndex ?? 0) === 0 ? 1.65 : 1.35;
    }
    if (event.type === 'loopComplete') {
      return (event.loopDepth ?? 0) > 0 || Boolean(event.parentLoopId) ? 2.65 : 2.5;
    }

    // Rhythmic pacing for body events executing inside Loop World
    if (event.loopId) {
      if (event.type === 'assignment') {
        return 1.55;
      }
      if (
        event.type === 'binaryOperation' ||
        event.type === 'comparison' ||
        event.type === 'booleanOperation'
      ) {
        return 1.45;
      }
      return 1.05;
    }

    // Stage D4: Conditional header test sub-expressions & branch body statements
    if (event.conditionPhase === 'test') {
      if (event.type === 'comparison' || event.type === 'booleanOperation') {
        return 2.35;
      }
      return 1.85;
    }

    if (event.branchId && event.type !== 'conditionalStart' && event.type !== 'conditionEvaluate' && event.type !== 'branchEnter' && event.type !== 'branchExit' && event.type !== 'conditionalComplete') {
      if (event.type === 'binaryOperation' || event.type === 'comparison' || event.type === 'booleanOperation') {
        return 1.95;
      }
      return 1.6;
    }

    switch (event.type) {
      case 'variableCreate':
        return 1.1;
      case 'assignment':
        return 1.0;
      case 'output':
        return 1.0;
      case 'comparison':
        return 4.2;
      case 'booleanOperation':
        return 4.4;
      case 'conditionalStart':
        return 2.15;
      case 'conditionEvaluate':
        return 2.25;
      case 'branchEnter':
        return 2.75;
      case 'branchExit':
        return event.reason === 'no_matching_branch' ? 2.15 : 1.9;
      case 'conditionalComplete':
        return 1.35;
      case 'binaryOperation':
        if (event.operator === '*') return 6.8;
        if (event.operator === '/') return 7.0;
        return 6.2;
      default:
        return 1.0;
    }
  }

  private getPausedProgressForEvent(event: SemanticEvent | null): number {
    if (!event) return 1.0;
    if (event.type === 'loopStart') return 0.85;
    if (
      (event.type === 'comparison' || event.type === 'booleanOperation') &&
      event.loopId &&
      event.loopPhase === 'condition'
    ) {
      return 0.82;
    }
    if (event.type === 'conditionEvaluate' && event.branchKind === 'while') return 0.90;
    if (event.type === 'loopIterationStart') return 0.82;
    if (event.type === 'loopBreak') return 0.78;
    if (event.type === 'loopContinue') return 0.72;
    if (event.type === 'loopIterationEnd') return 0.85;
    if (event.type === 'loopComplete') return 0.92;
    if (event.loopId) return 0.85;

    if (event.conditionPhase === 'test') return 0.75;
    if (event.type === 'conditionalStart') return 0.88;
    if (event.type === 'conditionEvaluate') return 0.90;
    if (event.type === 'branchEnter') return 0.92;
    if (event.type === 'branchExit') return 0.88;
    if (event.type === 'conditionalComplete') return 0.94;
    if (event.branchId) return 0.88;

    switch (event.type) {
      case 'binaryOperation':
        return 0.18;
      case 'comparison':
        return 0.78;
      case 'booleanOperation':
        return 0.80;
      default:
        return 1.0;
    }
  }

  private stopPlaybackLoop() {
    if (this.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
    this.lastFrameTime = null;
  }

  private startPlaybackLoop() {
    this.stopPlaybackLoop();
    if (this.status !== 'playing' || this.events.length === 0) return;
    if (typeof requestAnimationFrame === 'undefined') return;

    this.lastFrameTime = performance.now();

    const tick = (now: number) => {
      if (this.status !== 'playing' || this.events.length === 0) {
        this.stopPlaybackLoop();
        return;
      }

      const prev = this.lastFrameTime ?? now;
      this.lastFrameTime = now;
      const dt = Math.min(0.1, Math.max(0, (now - prev) / 1000));

      const currentEvent = this.events[this.eventIndex] || null;
      const duration = Math.max(0.1, this.getEventDuration(currentEvent));
      this.phaseProgress = Math.min(1.0, this.phaseProgress + (dt * this.speed) / duration);
      this.syncActiveOperationProgress();

      if (this.phaseProgress >= 1.0) {
        if (this.eventIndex < this.events.length - 1) {
          this.reconstructStateAt(this.eventIndex + 1, 0);
        } else {
          this.phaseProgress = 1.0;
          this.syncActiveOperationProgress();
          this.status = 'complete';
          this.stopPlaybackLoop();
          this.notify();
          return;
        }
      }

      if (this.status === 'playing') {
        this.rafId = requestAnimationFrame(tick);
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private syncActiveOperationProgress() {
    const complete = this.phaseProgress >= 1.0;
    if (this.activeAddition) {
      this.activeAddition.progress = this.phaseProgress;
      this.activeAddition.isComplete = complete;
    }
    if (this.activeSubtraction) {
      this.activeSubtraction.progress = this.phaseProgress;
      this.activeSubtraction.isComplete = complete;
    }
    if (this.activeMultiplication) {
      this.activeMultiplication.progress = this.phaseProgress;
      this.activeMultiplication.isComplete = complete;
    }
    if (this.activeDivision) {
      this.activeDivision.progress = this.phaseProgress;
      this.activeDivision.isComplete = complete;
    }
    if (this.activeComparison) {
      this.activeComparison.progress = this.phaseProgress;
      this.activeComparison.isComplete = complete;
    }
    if (this.activeBoolean) {
      this.activeBoolean.progress = this.phaseProgress;
      this.activeBoolean.isComplete = complete;
    }
    if (this.activeConditional) {
      this.activeConditional.progress = this.phaseProgress;
      this.activeConditional.isComplete = complete;
    }
    if (this.activeLoop) {
      this.activeLoop.progress = this.phaseProgress;
      this.activeLoop.isComplete = complete;
    }
  }

  /**
   * Resolves the explicit target variable for a single expression event
   * without using global findIndex or leaking outer targets onto nested sub-expressions.
   */
  private resolveExpressionTarget(
    event: BinaryOperationEvent | ComparisonEvent | BooleanOperationEvent
  ): OperationTargetVariable | null {
    if (event.targetVariable) {
      return {
        id: event.targetVariable.id,
        name: event.targetVariable.name,
      };
    }

    // Nested sub-expression feeding another expression must never preview an outer variable
    if (event.parentExpressionId) {
      return null;
    }

    if (event.parentEventId) {
      const parent = this.events.find((e) => e.id === event.parentEventId);
      if (parent && parent.type === 'assignment' && parent.targetVariable) {
        return {
          id: parent.targetVariable.id,
          name: parent.targetVariable.name,
        };
      }
      return null;
    }

    if (event.expressionId) {
      const matchingAssign = this.events.find(
        (e) => e.type === 'assignment' && e.sourceExpressionId === event.expressionId
      );
      if (matchingAssign && matchingAssign.type === 'assignment' && matchingAssign.targetVariable) {
        return {
          id: matchingAssign.targetVariable.id,
          name: matchingAssign.targetVariable.name,
        };
      }
    }

    return null;
  }

  /**
   * Load and initialize execution events for a new program run.
   * Always begins sequentially from eventIndex = 0 and cancels any previous timer.
   */
  public loadProgram(events: SemanticEvent[], runId: number) {
    this.stopPlaybackLoop();
    this.runId = runId;
    this.replayKey += 1;
    this.events = [...events];
    this.eventIndex = 0;
    this.phaseProgress = 0;
    this.activeTargetId = null;
    this.activeBranchStack = [];
    this.visualObjectsMap.clear();
    this.activeAddition = null;
    this.activeSubtraction = null;
    this.activeMultiplication = null;
    this.activeDivision = null;
    this.activeComparison = null;
    this.activeBoolean = null;
    this.activeConditional = null;
    this.activeLoop = null;

    if (this.events.length === 0) {
      this.status = 'idle';
      this.notify();
      return;
    }

    this.status = 'playing';
    this.reconstructStateAt(0, 0);
    this.startPlaybackLoop();
  }

  /**
   * Clear current run state immediately (e.g., before async execution starts).
   */
  public reset(runId?: number) {
    this.stopPlaybackLoop();
    if (runId !== undefined) {
      this.runId = runId;
    }
    this.replayKey += 1;
    this.events = [];
    this.eventIndex = 0;
    this.phaseProgress = 0;
    this.activeTargetId = null;
    this.activeBranchStack = [];
    this.status = 'idle';
    this.visualObjectsMap.clear();
    this.activeAddition = null;
    this.activeSubtraction = null;
    this.activeMultiplication = null;
    this.activeDivision = null;
    this.activeComparison = null;
    this.activeBoolean = null;
    this.activeConditional = null;
    this.activeLoop = null;
    this.notify();
  }

  /**
   * Returns current active visual objects as an array.
   */
  public getVisualObjects(): VisualObject[] {
    return Array.from(this.visualObjectsMap.values()).filter(
      (obj) => obj.state !== 'consumed'
    );
  }

  public getActiveAddition(): ActiveAdditionState | null {
    return this.activeAddition;
  }

  public getActiveSubtraction(): ActiveSubtractionState | null {
    return this.activeSubtraction;
  }

  public getActiveMultiplication(): ActiveMultiplicationState | null {
    return this.activeMultiplication;
  }

  public getActiveDivision(): ActiveDivisionState | null {
    return this.activeDivision;
  }

  public getActiveComparison(): ActiveComparisonState | null {
    return this.activeComparison;
  }

  public getActiveBoolean(): ActiveBooleanState | null {
    return this.activeBoolean;
  }

  public getActiveConditional(): ActiveConditionalState | null {
    return this.activeConditional;
  }

  public getActiveLoop(): ActiveLoopState | null {
    return this.activeLoop;
  }

  public getActiveBranchStack(): BranchContextRef[] {
    return [...this.activeBranchStack];
  }

  /**
   * Returns complete snapshot of the semantic timeline state.
   */
  public getTimelineState(): SemanticTimelineState {
    const currentEvent = this.events[this.eventIndex] || null;
    let animationFamily: AnimationFamily = 'idle';

    if (currentEvent) {
      if (
        currentEvent.type === 'loopStart' ||
        currentEvent.type === 'loopIterationStart' ||
        currentEvent.type === 'loopIterationEnd' ||
        currentEvent.type === 'loopBreak' ||
        currentEvent.type === 'loopContinue' ||
        currentEvent.type === 'loopComplete' ||
        Boolean(currentEvent.loopId)
      ) {
        animationFamily = 'loop';
      } else {
        switch (currentEvent.type) {
          case 'variableCreate':
            animationFamily = 'variableCreate';
            break;
          case 'binaryOperation':
            if (currentEvent.operator === '+') {
              animationFamily = 'addition';
            } else if (currentEvent.operator === '-') {
              animationFamily = 'subtraction';
            } else if (currentEvent.operator === '*') {
              animationFamily = 'multiplication';
            } else if (currentEvent.operator === '/') {
              animationFamily = 'division';
            }
            break;
          case 'comparison':
            animationFamily = 'comparison';
            break;
          case 'booleanOperation':
            animationFamily = 'boolean';
            break;
          case 'conditionalStart':
          case 'conditionEvaluate':
          case 'branchEnter':
          case 'branchExit':
          case 'conditionalComplete':
            animationFamily = 'conditional';
            break;
          case 'assignment':
            animationFamily = 'assignment';
            break;
          case 'output':
            animationFamily = 'output';
            break;
        }
      }
    }

    let phase = 'stable';
    if (this.activeLoop) {
      phase = this.activeLoop.isComplete ? 'complete' : this.activeLoop.phase;
    } else if (this.activeAddition) {
      phase = this.activeAddition.isComplete ? 'complete' : 'merging';
    } else if (this.activeSubtraction) {
      phase = this.activeSubtraction.isComplete ? 'complete' : 'extracting';
    } else if (this.activeMultiplication) {
      phase = this.activeMultiplication.isComplete ? 'complete' : 'replicating';
    } else if (this.activeDivision) {
      phase = this.activeDivision.isComplete ? 'complete' : 'dividing';
    } else if (this.activeComparison) {
      phase = this.activeComparison.isComplete ? 'complete' : 'comparing';
    } else if (this.activeBoolean) {
      phase = this.activeBoolean.isComplete ? 'complete' : 'evaluating';
    } else if (this.activeConditional) {
      phase = this.activeConditional.isComplete ? 'complete' : this.activeConditional.phase;
    } else if (currentEvent) {
      phase = this.phaseProgress >= 1.0 ? 'complete' : currentEvent.type;
    }

    return {
      runId: this.runId,
      replayKey: this.replayKey,
      eventIndex: this.eventIndex,
      totalEvents: this.events.length,
      currentEvent,
      animationFamily,
      phase,
      phaseProgress: this.phaseProgress,
      status: this.status,
      speed: this.speed,
      activeSourceLine: currentEvent ? currentEvent.sourceLine : null,
      activeTargetId: this.activeTargetId,
      activeBranchStack: [...this.activeBranchStack],
    };
  }

  /**
   * Deterministically reconstructs the visual state from semantic history up to targetIndex.
   * Supports arbitrary forward/backward stepping without premature future values or stale objects.
   */
  public reconstructStateAt(targetIndex: number, initialProgress: number = 0) {
    if (this.events.length === 0) return;

    const clampedIndex = Math.max(0, Math.min(this.events.length - 1, targetIndex));
    this.eventIndex = clampedIndex;
    this.phaseProgress = Math.max(0, Math.min(1, initialProgress));
    this.activeTargetId = null;
    this.activeBranchStack = [];
    this.visualObjectsMap.clear();
    this.activeAddition = null;
    this.activeSubtraction = null;
    this.activeMultiplication = null;
    this.activeDivision = null;
    this.activeComparison = null;
    this.activeBoolean = null;
    this.activeConditional = null;
    this.activeLoop = null;

    // Track cumulative loop stack & nested frames deterministically up to clampedIndex
    const loopRegistry = new Map<string, LoopFrameState>();
    const loopFrameOrder: string[] = [];
    // Track open top-level / nested conditional frames deterministically up to clampedIndex
    const condRegistry = new Map<string, DecisionFrameState>();
    const condFrameOrder: string[] = [];
    const nestedParentConditionIds = new Set<string>();
    for (let eIdx = 0; eIdx < this.events.length; eIdx++) {
      const ev = this.events[eIdx];
      if (ev.type === 'conditionalStart' && ev.parentConditionId) {
        nestedParentConditionIds.add(ev.parentConditionId);
      }
      if (ev.type === 'conditionalStart' && ev.branchStack && ev.branchStack.length > 0) {
        ev.branchStack.forEach((b) => nestedParentConditionIds.add(b.conditionId));
      }
    }

      const buildConditionDetailFromEvent = (
        ev: SemanticEvent,
        includeVerdict: boolean = true
      ): DecisionConditionDetail | null => {
      if (ev.type === 'comparison') {
        const lLabel = ev.left.name ? `${ev.left.name}(${String(ev.left.value)})` : String(ev.left.value);
        const rLabel = ev.right.name ? `${ev.right.name}(${String(ev.right.value)})` : String(ev.right.value);
        const lValStr = String(ev.left.value);
        const rValStr = String(ev.right.value);
        return {
          conditionText: `${ev.left.name ?? lValStr} ${ev.operator} ${ev.right.name ?? rValStr}`,
          evaluatedText: includeVerdict
            ? `${lValStr} ${ev.operator} ${rValStr} → ${ev.result.value ? 'True' : 'False'}`
            : `${lValStr} ${ev.operator} ${rValStr}`,
          operator: ev.operator,
          leftText: lLabel,
          rightText: rLabel,
          leftOperand: ev.left,
          rightOperand: ev.right,
          result: includeVerdict ? ev.result.value : undefined,
        };
      }
      if (ev.type === 'booleanOperation') {
        return {
          conditionText: ev.operator,
          evaluatedText: includeVerdict
            ? `${ev.operator.toUpperCase()} → ${ev.result.truthiness ? 'True' : 'False'}`
            : `SCANNING · ${ev.operator.toUpperCase()}`,
          operator: ev.operator,
          result: includeVerdict ? ev.result.truthiness : undefined,
          shortCircuited: ev.shortCircuited,
          booleanOperands: ev.operands,
        };
      }
      return null;
    };

    const syncActiveConditionalFromFrames = (triggerEventId: string) => {
      if (condFrameOrder.length === 0) {
        this.activeConditional = null;
        return;
      }
      const frames = condFrameOrder
        .map((id) => condRegistry.get(id))
        .filter((f): f is DecisionFrameState => Boolean(f))
        .map((f) => ({
          ...f,
          branches: f.branches.map((b) => ({ ...b })),
        }));
      if (frames.length === 0) {
        this.activeConditional = null;
        return;
      }
      const top = frames[frames.length - 1];
      this.activeConditional = {
        eventId: triggerEventId,
        conditionId: top.conditionId,
        phase: top.phase,
        activeBranchId: top.selectedBranchId ?? top.branches[top.activeBranchIndex]?.branchId ?? null,
        activeBranchIndex: top.selectedBranchIndex ?? top.activeBranchIndex ?? 0,
        activeBranchKind:
          top.selectedBranchKind ??
          (top.branches[top.activeBranchIndex]?.branchKind as 'if' | 'elif' | 'else' | undefined) ??
          null,
        maxRevealedGateIndex: top.maxRevealedGateIndex ?? 0,
        hasTestSubEventForBranch: top.hasTestSubEventForBranch ?? false,
        hasNestedConditionals: top.hasNestedConditionals ?? frames.some((f) => f.hasNestedConditionals) ?? frames.length > 1,
        conditionText: top.conditionText ?? top.branches[top.activeBranchIndex]?.conditionText ?? top.headerText,
        evaluatedText: top.conditionDetail?.evaluatedText,
        conditionResult: top.conditionResult,
        evalStage: top.evalStage,
        conditionDetail: top.conditionDetail ?? null,
        executionSummary: top.executionSummary ?? null,
        variableSnapshot: top.variableSnapshot,
        branches: top.branches,
        branchStack: [...this.activeBranchStack],
        frames,
        activeFrameIndex: frames.length - 1,
        isNested: frames.length > 1,
        progress: this.phaseProgress,
        isComplete: this.phaseProgress >= 1.0,
      };
    };

    const syncActiveLoopFromFrames = (
      targetLoopId: string,
      transitionKind: LoopTransitionKind = 'none',
      extra?: Partial<ActiveLoopState>
    ) => {
      const frames: LoopFrameState[] = loopFrameOrder
        .map((id) => loopRegistry.get(id))
        .filter((f): f is LoopFrameState => Boolean(f))
        .map((f) => ({
          ...f,
          loopVariable: f.loopVariable ? { ...f.loopVariable } : null,
          updatedVariable: f.updatedVariable ? { ...f.updatedVariable } : null,
          bodySummary: f.bodySummary ? { ...f.bodySummary } : null,
          skippedSourceLines: f.skippedSourceLines ? [...f.skippedSourceLines] : undefined,
        }));
      if (frames.length === 0) {
        this.activeLoop = null;
        return;
      }
      const matchedIdx = frames.findIndex((f) => f.loopId === targetLoopId);
      const activeFrameIndex = matchedIdx >= 0 ? matchedIdx : frames.length - 1;
      const top = frames[activeFrameIndex];
      const hasNestedLoops = frames.length > 1 || (top.loopDepth ?? 0) > 0;
      this.activeLoop = {
        ...top,
        ...extra,
        hasNestedLoops,
        loopFrames: frames,
        activeFrameIndex,
        transitionKind,
        progress: this.phaseProgress,
        isComplete: this.phaseProgress >= 1.0,
      };
    };

    const buildBodySummary = (ev: SemanticEvent): LoopBodySummary => {
      switch (ev.type) {
        case 'binaryOperation': {
          const lLabel = ev.left.name ? `${ev.left.name}(${ev.left.value})` : String(ev.left.value);
          const rLabel = ev.right.name ? `${ev.right.name}(${ev.right.value})` : String(ev.right.value);
          return {
            eventId: ev.id,
            type: ev.type,
            operator: ev.operator,
            leftText: lLabel,
            rightText: rLabel,
            resultValue: ev.result.value,
            targetVariableName: ev.targetVariable?.name,
            summaryText: `${lLabel} ${ev.operator} ${rLabel} → ${ev.result.value}`,
          };
        }
        case 'assignment': {
          const val = ev.resultValue !== undefined ? ev.resultValue : ev.targetVariable.value;
          return {
            eventId: ev.id,
            type: ev.type,
            targetVariableName: ev.targetVariable.name,
            resultValue: val,
            summaryText: `${ev.targetVariable.name} = ${String(val)}`,
          };
        }
        case 'variableCreate':
          return {
            eventId: ev.id,
            type: ev.type,
            targetVariableName: ev.variable.name,
            resultValue: ev.variable.value,
            summaryText: `${ev.variable.name} = ${String(ev.variable.value)}`,
          };
        case 'output':
          return {
            eventId: ev.id,
            type: ev.type,
            outputValue: ev.value,
            summaryText: `print → ${ev.strValue !== undefined ? ev.strValue : String(ev.value)}`,
          };
        case 'comparison':
          return {
            eventId: ev.id,
            type: ev.type,
            operator: ev.operator,
            resultValue: ev.result.value,
            summaryText: `${ev.left.name ?? ev.left.value} ${ev.operator} ${ev.right.name ?? ev.right.value} → ${ev.result.value ? 'True' : 'False'}`,
          };
        case 'booleanOperation':
          return {
            eventId: ev.id,
            type: ev.type,
            operator: ev.operator,
            resultValue: ev.result.value,
            summaryText: `${ev.operator.toUpperCase()} → ${String(ev.result.value)}`,
          };
        case 'conditionEvaluate':
          return {
            eventId: ev.id,
            type: ev.type,
            resultValue: ev.result,
            summaryText: `${ev.branchKind} ${ev.conditionText} → ${ev.result ? 'True' : 'False'}`,
          };
        case 'loopBreak':
          return {
            eventId: ev.id,
            type: ev.type,
            summaryText: 'break · Loop stopped',
          };
        case 'loopContinue':
          return {
            eventId: ev.id,
            type: ev.type,
            summaryText: 'continue · Skipping rest',
          };
        case 'conditionalStart':
          return {
            eventId: ev.id,
            type: ev.type,
            summaryText: ev.headerText || 'Evaluating decision',
          };
        case 'branchEnter':
          return {
            eventId: ev.id,
            type: ev.type,
            summaryText: ev.selectedBranchLabel || `${ev.selectedBranchKind} entered`,
          };
        case 'branchExit':
          return {
            eventId: ev.id,
            type: ev.type,
            summaryText:
              ev.reason === 'no_matching_branch'
                ? 'No branch matched'
                : 'Branch complete',
          };
        case 'conditionalComplete':
          return {
            eventId: ev.id,
            type: ev.type,
            summaryText: 'Decision complete',
          };
        default:
          return {
            eventId: ev.id,
            type: ev.type,
            summaryText: ev.type,
          };
      }
    };

    const computeBodySubRange = (
      targetIdx: number,
      loopId: string
    ): { bodySubStartU: number; bodySubEndU: number } => {
      let iterStartIdx = -1;
      for (let j = targetIdx; j >= 0; j--) {
        const ev = this.events[j];
        if (ev.loopId === loopId && (ev.type === 'loopIterationStart' || ev.type === 'loopStart')) {
          iterStartIdx = j;
          break;
        }
      }

      let boundaryIdx = this.events.length;
      let boundaryType: SemanticEvent['type'] | null = null;
      for (let j = Math.max(targetIdx, iterStartIdx + 1); j < this.events.length; j++) {
        const ev = this.events[j];
        if (
          ev.loopId === loopId &&
          (ev.type === 'loopBreak' ||
            ev.type === 'loopContinue' ||
            ev.type === 'loopIterationEnd' ||
            ev.type === 'loopComplete')
        ) {
          boundaryIdx = j;
          boundaryType = ev.type;
          break;
        }
      }

      const spanEndU =
        boundaryType === 'loopContinue'
          ? 0.44
          : boundaryType === 'loopBreak'
          ? 0.48
          : 0.66;
      const spanStartU = 0.36;

      let totalBodySteps = 0;
      let stepOrdinal = -1;
      for (let j = iterStartIdx + 1; j < boundaryIdx; j++) {
        const ev = this.events[j];
        if (ev.loopId === loopId && ev.loopPhase !== 'condition') {
          if (j === targetIdx) {
            stepOrdinal = totalBodySteps;
          }
          totalBodySteps += 1;
        }
      }

      if (targetIdx === boundaryIdx) {
        if (totalBodySteps === 0) {
          return { bodySubStartU: spanStartU, bodySubEndU: spanEndU };
        }
        return { bodySubStartU: spanEndU, bodySubEndU: spanEndU };
      }

      if (totalBodySteps <= 0 || stepOrdinal < 0) {
        return { bodySubStartU: spanStartU, bodySubEndU: spanEndU };
      }

      const bodySubStartU = spanStartU + (stepOrdinal / totalBodySteps) * (spanEndU - spanStartU);
      const bodySubEndU = spanStartU + ((stepOrdinal + 1) / totalBodySteps) * (spanEndU - spanStartU);
      return { bodySubStartU, bodySubEndU };
    };

    // Step through events from 0 up to clampedIndex to construct state
    for (let i = 0; i <= clampedIndex; i++) {
      const event = this.events[i];
      const isInsideTrackedLoop = Boolean(event.loopId && loopRegistry.has(event.loopId));

      switch (event.type) {
        case 'loopStart': {
          const initialLoopVar = event.loopVariable
            ? {
                id: event.loopVariable.id,
                name: event.loopVariable.name,
                value:
                  event.loopVariable.value !== undefined
                    ? event.loopVariable.value
                    : this.visualObjectsMap.get(event.loopVariable.id)?.value,
              }
            : null;

          const resolvedDepth = event.loopDepth ?? loopFrameOrder.length;
          const resolvedParentId =
            event.parentLoopId !== undefined
              ? event.parentLoopId
              : loopFrameOrder.length > 0
              ? loopFrameOrder[loopFrameOrder.length - 1]
              : null;
          const resolvedLoopType: 'for' | 'while' =
            event.loopType ?? (event.loopKind === 'while' ? 'while' : 'for');

          if (resolvedParentId && loopRegistry.has(resolvedParentId)) {
            const parentFrame = loopRegistry.get(resolvedParentId)!;
            parentFrame.phase = 'body';
            parentFrame.updatedVariable = null;
            parentFrame.bodySummary = {
              eventId: event.id,
              type: event.type,
              summaryText: event.headerText,
            };
          }

          const state: LoopFrameState = {
            eventId: event.id,
            loopId: event.loopId,
            parentLoopId: resolvedParentId,
            loopDepth: resolvedDepth,
            loopType: resolvedLoopType,
            loopKind: event.loopKind,
            headerText: event.headerText,
            conditionText: event.conditionText,
            phase: 'establish',
            loopVariable: initialLoopVar,
            actualIterationValue: event.actualIterationValue ?? initialLoopVar?.value,
            watchedVariables: event.watchedVariables,
            rangeSpec: event.rangeSpec,
            iterationIndex: 0,
            iterationNumber: 0,
            totalIterations: event.totalIterations,
            completedIterations: 0,
            willContinue: event.loopKind === 'while' ? null : (event.totalIterations ?? 1) > 0,
            conditionResult: null,
            conditionEvaluationCount: 0,
            gateState: 'neutral',
            updatedVariable: null,
            interruptedBy: null,
            controlTransferType: null,
            controlFlowTargetLoopId: null,
            skippedSourceLines: undefined,
            nextExecutionTarget: null,
            interruptedIterationNumber: null,
            entryEventId: event.entryEventId ?? event.id,
            exitEventId: undefined,
            bodySummary: null,
          };
          loopRegistry.set(event.loopId, state);
          if (!loopFrameOrder.includes(event.loopId)) {
            loopFrameOrder.push(event.loopId);
          }
          if (i === clampedIndex) {
            syncActiveLoopFromFrames(
              event.loopId,
              resolvedDepth > 0 ? 'dive_in' : 'none'
            );
            this.activeTargetId = initialLoopVar?.id ?? null;
          }
          break;
        }

        case 'loopIterationStart': {
          const existingLoop = loopRegistry.get(event.loopId);
          const loopVar = event.loopVariable;
          if (loopVar) {
            const { id, name, value } = loopVar;
            const existingVar = this.visualObjectsMap.get(id);
            if (existingVar) {
              if (value !== undefined) existingVar.value = value;
              existingVar.state = 'active';
              existingVar.sourceLine = event.sourceLine;
              existingVar.sourceEventId = event.id;
            } else if (existingLoop?.loopKind !== 'while' || value !== undefined) {
              this.visualObjectsMap.set(id, {
                semanticId: id,
                type: 'variable',
                name,
                value,
                position: [0, 0.1, 0],
                opacity: 1,
                scale: 1,
                state: 'active',
                sourceLine: event.sourceLine,
                sourceEventId: event.id,
              });
            }
          }

          if (existingLoop) {
            existingLoop.eventId = event.id;
            existingLoop.phase = 'iteration_start';
            existingLoop.iterationIndex = event.iterationIndex;
            existingLoop.iterationNumber = event.iterationNumber;
            existingLoop.totalIterations = event.totalIterations;
            existingLoop.loopVariable = loopVar ? { ...loopVar } : existingLoop.loopVariable;
            existingLoop.actualIterationValue =
              event.actualIterationValue !== undefined
                ? event.actualIterationValue
                : loopVar?.value ?? existingLoop.actualIterationValue;
            existingLoop.willContinue = existingLoop.loopKind === 'while' ? null : true;
            existingLoop.gateState = 'open_loop';
            existingLoop.updatedVariable = null;
            existingLoop.interruptedBy = null;
            existingLoop.controlTransferType = null;
            existingLoop.controlFlowTargetLoopId = null;
            existingLoop.skippedSourceLines = undefined;
            existingLoop.nextExecutionTarget = null;
            existingLoop.interruptedIterationNumber = null;
            existingLoop.bodySubStartU = undefined;
            existingLoop.bodySubEndU = undefined;
            existingLoop.bodySummary = null;
            if (i === clampedIndex) {
              syncActiveLoopFromFrames(event.loopId, 'none');
              this.activeTargetId = loopVar?.id ?? null;
            }
          }
          break;
        }

        case 'loopBreak': {
          const existingLoop = loopRegistry.get(event.loopId);
          if (existingLoop) {
            existingLoop.eventId = event.id;
            existingLoop.phase = 'break';
            existingLoop.iterationIndex = event.iterationIndex;
            existingLoop.iterationNumber = event.iterationNumber;
            existingLoop.totalIterations = event.totalIterations;
            existingLoop.gateState = 'emergency_exit';
            existingLoop.willContinue = false;
            existingLoop.interruptedBy = 'break';
            existingLoop.controlTransferType = 'break';
            existingLoop.controlFlowTargetLoopId = event.controlFlowTargetLoopId ?? event.loopId;
            existingLoop.skippedSourceLines = event.skippedSourceLines;
            existingLoop.nextExecutionTarget = 'after_loop';
            existingLoop.interruptedIterationNumber = event.iterationNumber;
            existingLoop.updatedVariable = null;
            if (event.loopVariable && event.loopVariable.value !== undefined) {
              existingLoop.loopVariable = { ...event.loopVariable };
              existingLoop.actualIterationValue = event.loopVariable.value;
            } else if (existingLoop.loopVariable) {
              const liveObj = this.visualObjectsMap.get(existingLoop.loopVariable.id);
              if (liveObj) {
                existingLoop.loopVariable = {
                  ...existingLoop.loopVariable,
                  value: liveObj.value,
                };
                existingLoop.actualIterationValue = liveObj.value;
              }
            }
            existingLoop.bodySummary = buildBodySummary(event);
            if (i === clampedIndex) {
              const subRange = computeBodySubRange(clampedIndex, event.loopId);
              syncActiveLoopFromFrames(event.loopId, 'none', subRange);
              this.activeTargetId = existingLoop.loopVariable?.id ?? null;
            }
          }
          break;
        }

        case 'loopContinue': {
          const existingLoop = loopRegistry.get(event.loopId);
          if (existingLoop) {
            existingLoop.eventId = event.id;
            existingLoop.phase = 'continue';
            existingLoop.iterationIndex = event.iterationIndex;
            existingLoop.iterationNumber = event.iterationNumber;
            existingLoop.totalIterations = event.totalIterations;
            existingLoop.gateState = 'bypass_active';
            existingLoop.interruptedBy = 'continue';
            existingLoop.controlTransferType = 'continue';
            existingLoop.controlFlowTargetLoopId = event.controlFlowTargetLoopId ?? event.loopId;
            existingLoop.skippedSourceLines = event.skippedSourceLines;
            existingLoop.nextExecutionTarget = event.nextExecutionTarget;
            existingLoop.updatedVariable = null;
            if (event.loopVariable && event.loopVariable.value !== undefined) {
              existingLoop.loopVariable = { ...event.loopVariable };
              existingLoop.actualIterationValue = event.loopVariable.value;
            } else if (existingLoop.loopVariable) {
              const liveObj = this.visualObjectsMap.get(existingLoop.loopVariable.id);
              if (liveObj) {
                existingLoop.loopVariable = {
                  ...existingLoop.loopVariable,
                  value: liveObj.value,
                };
                existingLoop.actualIterationValue = liveObj.value;
              }
            }
            existingLoop.bodySummary = buildBodySummary(event);
            if (i === clampedIndex) {
              const subRange = computeBodySubRange(clampedIndex, event.loopId);
              syncActiveLoopFromFrames(event.loopId, 'none', subRange);
              this.activeTargetId = existingLoop.loopVariable?.id ?? null;
            }
          }
          break;
        }

        case 'loopIterationEnd': {
          const existingLoop = loopRegistry.get(event.loopId);
          if (existingLoop) {
            existingLoop.eventId = event.id;
            existingLoop.phase = 'iteration_end';
            existingLoop.iterationIndex = event.iterationIndex;
            existingLoop.iterationNumber = event.iterationNumber;
            existingLoop.completedIterations = event.iterationNumber;
            existingLoop.willContinue = event.willContinue ?? null;
            existingLoop.interruptedBy = event.interruptedBy ?? null;
            existingLoop.controlTransferType = event.controlTransferType ?? null;
            existingLoop.controlFlowTargetLoopId =
              event.controlFlowTargetLoopId ?? (event.interruptedBy === 'continue' ? event.loopId : null);
            existingLoop.skippedSourceLines = event.skippedSourceLines;
            existingLoop.nextExecutionTarget = event.nextExecutionTarget ?? null;
            existingLoop.bodySubStartU = undefined;
            existingLoop.bodySubEndU = undefined;
            existingLoop.gateState =
              event.interruptedBy === 'continue'
                ? 'bypass_active'
                : existingLoop.loopKind === 'while'
                ? 'neutral'
                : event.willContinue
                ? 'open_loop'
                : 'open_exit';
            existingLoop.updatedVariable = null;
            existingLoop.loopVariable = event.loopVariable
              ? { ...event.loopVariable }
              : existingLoop.loopVariable;
            if (event.actualIterationValue !== undefined) {
              existingLoop.actualIterationValue = event.actualIterationValue;
            } else if (event.loopVariable?.value !== undefined) {
              existingLoop.actualIterationValue = event.loopVariable.value;
            }
            existingLoop.bodySummary = null;
            if (i === clampedIndex) {
              syncActiveLoopFromFrames(event.loopId, 'none');
              this.activeTargetId = event.loopVariable?.id ?? null;
            }
          }
          break;
        }

        case 'loopComplete': {
          const existingLoop = loopRegistry.get(event.loopId);
          if (existingLoop) {
            existingLoop.eventId = event.id;
            existingLoop.phase = 'complete';
            existingLoop.exitEventId = event.exitEventId ?? event.id;
            existingLoop.completedIterations = event.completedIterations;
            existingLoop.totalIterations = event.totalIterations;
            existingLoop.willContinue = false;
            existingLoop.terminationReason = event.terminationReason;
            existingLoop.interruptedBy = event.terminationReason === 'break' ? 'break' : null;
            existingLoop.controlTransferType = event.controlTransferType ?? null;
            existingLoop.controlFlowTargetLoopId =
              event.controlFlowTargetLoopId ?? (event.terminationReason === 'break' ? event.loopId : null);
            existingLoop.interruptedIterationNumber = event.interruptedIterationNumber ?? null;
            existingLoop.gateState =
              event.terminationReason === 'break' ? 'emergency_exit' : 'open_exit';
            existingLoop.updatedVariable = null;
            existingLoop.bodySubStartU = undefined;
            existingLoop.bodySubEndU = undefined;
            existingLoop.bodySummary = null;
            if (event.loopVariable && event.loopVariable.value !== undefined) {
              existingLoop.loopVariable = {
                id: event.loopVariable.id,
                name: event.loopVariable.name,
                value: event.loopVariable.value,
              };
              existingLoop.actualIterationValue = event.loopVariable.value;
            }
            if (i === clampedIndex) {
              const transitionKind: LoopTransitionKind =
                existingLoop.loopDepth > 0 ? 'return_out' : 'none';
              syncActiveLoopFromFrames(event.loopId, transitionKind);
              this.activeTargetId = event.loopVariable?.id ?? null;
            }
            const frameIdx = loopFrameOrder.lastIndexOf(event.loopId);
            if (frameIdx >= 0) {
              loopFrameOrder.splice(frameIdx, 1);
            }
            loopRegistry.delete(event.loopId);
          }
          break;
        }

        case 'variableCreate': {
          const { id, name, value } = event.variable;
          const existing = this.visualObjectsMap.get(id);
          if (existing) {
            existing.value = value;
            existing.state = i === clampedIndex ? 'spawning' : 'active';
            existing.sourceLine = event.sourceLine;
            existing.sourceEventId = event.id;
          } else {
            this.visualObjectsMap.set(id, {
              semanticId: id,
              type: 'variable',
              name,
              value,
              position: [0, 0.1, 0],
              opacity: 1,
              scale: 1,
              state: i === clampedIndex ? 'spawning' : 'active',
              sourceLine: event.sourceLine,
              sourceEventId: event.id,
            });
          }
          if (i === clampedIndex) {
            this.activeTargetId = id;
          }
          break;
        }

        case 'binaryOperation': {
          const isInsideCondStage =
            !isInsideTrackedLoop &&
            condFrameOrder.length > 0 &&
            (event.conditionPhase === 'test' || Boolean(event.branchId));
          if (i === clampedIndex && !isInsideTrackedLoop && !isInsideCondStage) {
            const opTarget = this.resolveExpressionTarget(event);
            const activeState = {
              eventId: event.id,
              leftOperand: event.left,
              rightOperand: event.right,
              resultValue: event.result.value,
              targetVariable: opTarget,
              progress: this.phaseProgress,
              isComplete: this.phaseProgress >= 1.0,
            };

            if (event.operator === '+') {
              this.activeAddition = activeState;
            } else if (event.operator === '-') {
              this.activeSubtraction = activeState;
            } else if (event.operator === '*') {
              this.activeMultiplication = activeState;
            } else if (event.operator === '/') {
              this.activeDivision = activeState;
            }
          }
          break;
        }

        case 'comparison': {
          const isWhileCondition =
            isInsideTrackedLoop && event.loopPhase === 'condition';
          const isInsideCondStage =
            !isInsideTrackedLoop &&
            condFrameOrder.length > 0 &&
            (event.conditionPhase === 'test' || Boolean(event.branchId));

          if (!isInsideTrackedLoop && event.conditionPhase === 'test' && event.conditionId) {
            const frame = condRegistry.get(event.conditionId);
            if (frame) {
              const matchedIdx = frame.branches.findIndex((b) => b.branchId === event.branchId);
              const prevBranchIdx = frame.activeBranchIndex;
              const wasEvaluatingSameBranch =
                matchedIdx >= 0 && prevBranchIdx === matchedIdx && frame.phase === 'evaluating';
              if (matchedIdx >= 0) {
                frame.activeBranchIndex = matchedIdx;
                if (frame.branches[matchedIdx]?.branchKind !== 'else') {
                  frame.maxRevealedGateIndex = Math.max(frame.maxRevealedGateIndex ?? 0, matchedIdx);
                }
              }
              frame.chainArrivedAtBranch = wasEvaluatingSameBranch;
              frame.phase = 'evaluating';
              frame.evalStage = 'scanning';
              frame.hasTestSubEventForBranch = true;
              frame.conditionText =
                frame.branches[frame.activeBranchIndex]?.conditionText ?? frame.conditionText;
              frame.conditionResult = undefined;
              frame.conditionDetail = buildConditionDetailFromEvent(event, false);
              frame.executionSummary = null;
            }
          }

          if (i === clampedIndex && (!isInsideTrackedLoop || isWhileCondition)) {
            if (!isInsideCondStage) {
              const opTarget = this.resolveExpressionTarget(event);
              this.activeComparison = {
                eventId: event.id,
                operator: event.operator,
                leftOperand: event.left,
                rightOperand: event.right,
                resultValue: event.result.value,
                targetVariable: opTarget,
                progress: this.phaseProgress,
                isComplete: this.phaseProgress >= 1.0,
              };
            }
            if (isWhileCondition) {
              const loopState = loopRegistry.get(event.loopId!)!;
              loopState.eventId = event.id;
              loopState.phase = 'condition';
              loopState.gateState = 'neutral';
              loopState.conditionResult = event.result.value;
              loopState.updatedVariable = null;
              loopState.bodySummary = buildBodySummary(event);
              syncActiveLoopFromFrames(event.loopId!, 'none');
            }
          }
          break;
        }

        case 'booleanOperation': {
          const isWhileCondition =
            isInsideTrackedLoop && event.loopPhase === 'condition';
          const isInsideCondStage =
            !isInsideTrackedLoop &&
            condFrameOrder.length > 0 &&
            (event.conditionPhase === 'test' || Boolean(event.branchId));

          if (!isInsideTrackedLoop && event.conditionPhase === 'test' && event.conditionId) {
            const frame = condRegistry.get(event.conditionId);
            if (frame) {
              const matchedIdx = frame.branches.findIndex((b) => b.branchId === event.branchId);
              const prevBranchIdx = frame.activeBranchIndex;
              const wasEvaluatingSameBranch =
                matchedIdx >= 0 && prevBranchIdx === matchedIdx && frame.phase === 'evaluating';
              if (matchedIdx >= 0) {
                frame.activeBranchIndex = matchedIdx;
                if (frame.branches[matchedIdx]?.branchKind !== 'else') {
                  frame.maxRevealedGateIndex = Math.max(frame.maxRevealedGateIndex ?? 0, matchedIdx);
                }
              }
              frame.chainArrivedAtBranch = wasEvaluatingSameBranch;
              frame.phase = 'evaluating';
              frame.evalStage = 'scanning';
              frame.hasTestSubEventForBranch = true;
              frame.conditionText =
                frame.branches[frame.activeBranchIndex]?.conditionText ?? frame.conditionText;
              frame.conditionResult = undefined;
              frame.conditionDetail = buildConditionDetailFromEvent(event, false);
              frame.executionSummary = null;
            }
          }

          if (i === clampedIndex && (!isInsideTrackedLoop || isWhileCondition)) {
            if (!isInsideCondStage) {
              const opTarget = this.resolveExpressionTarget(event);
              this.activeBoolean = {
                eventId: event.id,
                operator: event.operator,
                operands: event.operands,
                resultValue: event.result.value,
                resultTruthiness: event.result.truthiness,
                shortCircuited: event.shortCircuited,
                decidingOperandIndex: event.decidingOperandIndex,
                targetVariable: opTarget,
                progress: this.phaseProgress,
                isComplete: this.phaseProgress >= 1.0,
              };
            }
            if (isWhileCondition) {
              const loopState = loopRegistry.get(event.loopId!)!;
              loopState.eventId = event.id;
              loopState.phase = 'condition';
              loopState.gateState = 'neutral';
              loopState.conditionResult = event.result.truthiness;
              loopState.updatedVariable = null;
              loopState.bodySummary = buildBodySummary(event);
              syncActiveLoopFromFrames(event.loopId!, 'none');
            }
          }
          break;
        }

        case 'conditionalStart': {
          const parentStack = event.branchStack ? [...event.branchStack] : [];
          this.activeBranchStack = parentStack;
          if (!isInsideTrackedLoop) {
            const parentCondId =
              condFrameOrder.length > 0 ? condFrameOrder[condFrameOrder.length - 1] : null;
            const parentBranchId =
              parentStack.length > 0 ? parentStack[parentStack.length - 1].branchId : null;
            const frame: DecisionFrameState = {
              conditionId: event.conditionId,
              depth: condFrameOrder.length,
              sourceLine: event.sourceLine,
              headerText: event.headerText,
              branches: event.branches.map((b) => ({ ...b })),
              activeBranchIndex: 0,
              selectedBranchId: null,
              selectedBranchIndex: null,
              selectedBranchKind: null,
              maxRevealedGateIndex: 0,
              hasTestSubEventForBranch: false,
              chainArrivedAtBranch: false,
              hasNestedConditionals:
                nestedParentConditionIds.has(event.conditionId) || condFrameOrder.length > 0,
              conditionText: event.branches[0]?.conditionText ?? event.headerText,
              conditionResult: undefined,
              evalStage: undefined,
              conditionDetail: null,
              watchedVariables: event.watchedVariables,
              variableSnapshot: event.variableSnapshot ? { ...event.variableSnapshot } : undefined,
              phase: 'opening',
              parentConditionId: parentCondId,
              parentBranchId,
              executionSummary: null,
            };
            condRegistry.set(event.conditionId, frame);
            condFrameOrder.push(event.conditionId);
            if (i === clampedIndex) {
              syncActiveConditionalFromFrames(event.id);
            }
          }
          break;
        }

        case 'conditionEvaluate': {
          if (event.branchKind === 'while') {
            if (isInsideTrackedLoop) {
              const loopState = loopRegistry.get(event.loopId!)!;
              loopState.eventId = event.id;
              loopState.phase = 'condition_verdict';
              loopState.conditionResult = event.result;
              loopState.conditionEvaluationCount = (loopState.conditionEvaluationCount ?? 0) + 1;
              loopState.gateState = event.result ? 'open_loop' : 'open_exit';
              loopState.updatedVariable = null;
              loopState.bodySummary = buildBodySummary(event);
              if (loopState.loopVariable) {
                const liveObj = this.visualObjectsMap.get(loopState.loopVariable.id);
                if (liveObj) {
                  loopState.loopVariable = {
                    ...loopState.loopVariable,
                    value: liveObj.value,
                  };
                  loopState.actualIterationValue = liveObj.value;
                }
              }
              if (i === clampedIndex) {
                syncActiveLoopFromFrames(event.loopId!, 'none');
                this.activeTargetId = loopState.loopVariable?.id ?? null;
              }
            }
            break;
          }

          const parentStack = event.branchStack ? [...event.branchStack] : [];
          this.activeBranchStack = parentStack;
          if (!isInsideTrackedLoop) {
            let frame = condRegistry.get(event.conditionId);
            if (!frame) {
              frame = {
                conditionId: event.conditionId,
                depth: condFrameOrder.length,
                sourceLine: event.sourceLine,
                headerText: `${event.branchKind} ${event.conditionText}`,
                branches: event.branches.map((b) => ({ ...b })),
                activeBranchIndex: event.branchIndex,
                selectedBranchId: null,
                selectedBranchIndex: null,
                selectedBranchKind: null,
                maxRevealedGateIndex: event.branchIndex,
                hasTestSubEventForBranch: false,
                hasNestedConditionals:
                  nestedParentConditionIds.has(event.conditionId) || condFrameOrder.length > 0,
                phase: 'evaluating',
                executionSummary: null,
              };
              condRegistry.set(event.conditionId, frame);
              condFrameOrder.push(event.conditionId);
            }
            const switchedToNewBranch =
              frame.activeBranchIndex !== event.branchIndex || frame.phase !== 'evaluating';
            const hadTestSub = !switchedToNewBranch && Boolean(frame.hasTestSubEventForBranch);
            frame.chainArrivedAtBranch = hadTestSub;
            frame.phase = 'evaluating';
            frame.evalStage = 'verdict';
            frame.activeBranchIndex = event.branchIndex;
            frame.maxRevealedGateIndex = Math.max(frame.maxRevealedGateIndex ?? 0, event.branchIndex);
            frame.hasTestSubEventForBranch = hadTestSub;
            frame.conditionText = event.conditionText;
            frame.conditionResult = event.result;
            frame.branches = event.branches.map((b) => ({ ...b }));
            frame.watchedVariables = event.watchedVariables ?? frame.watchedVariables;
            frame.variableSnapshot = event.variableSnapshot
              ? { ...event.variableSnapshot }
              : frame.variableSnapshot;
            frame.executionSummary = null;
            const prevDetail = switchedToNewBranch ? null : frame.conditionDetail;
            frame.conditionDetail = {
              conditionText: event.conditionText,
              evaluatedText: event.evaluatedText ?? prevDetail?.evaluatedText,
              operator: prevDetail?.operator,
              leftText: prevDetail?.leftText,
              rightText: prevDetail?.rightText,
              leftOperand: prevDetail?.leftOperand,
              rightOperand: prevDetail?.rightOperand,
              rawValue: event.rawValue,
              result: event.result,
              shortCircuited: prevDetail?.shortCircuited,
              booleanOperands: prevDetail?.booleanOperands,
            };
            if (i === clampedIndex) {
              syncActiveConditionalFromFrames(event.id);
            }
          }
          break;
        }

        case 'branchEnter': {
          const parentStack = event.branchStack ? [...event.branchStack] : [];
          const nextStack: BranchContextRef[] = [
            ...parentStack,
            {
              conditionId: event.conditionId,
              branchId: event.selectedBranchId,
              branchKind: event.selectedBranchKind,
              branchLabel: event.selectedBranchLabel,
              depth: parentStack.length,
            },
          ];
          this.activeBranchStack = nextStack;
          if (!isInsideTrackedLoop) {
            const frame = condRegistry.get(event.conditionId);
            if (frame) {
              frame.phase = 'selected';
              frame.evalStage = 'verdict';
              frame.activeBranchIndex = event.selectedBranchIndex;
              frame.selectedBranchId = event.selectedBranchId;
              frame.selectedBranchIndex = event.selectedBranchIndex;
              frame.selectedBranchKind = event.selectedBranchKind;
              if (event.selectedBranchKind !== 'else') {
                frame.maxRevealedGateIndex = Math.max(
                  frame.maxRevealedGateIndex ?? 0,
                  event.selectedBranchIndex
                );
              }
              frame.hasTestSubEventForBranch = false;
              frame.conditionText = event.selectedBranchLabel;
              frame.conditionResult = event.conditionResult;
              frame.branches = event.branches.map((b) => ({ ...b }));
              frame.executionSummary = null;
            }
            if (i === clampedIndex) {
              syncActiveConditionalFromFrames(event.id);
            }
          }
          break;
        }

        case 'branchExit': {
          const restoredStack = event.branchStack ? [...event.branchStack] : [];
          this.activeBranchStack = restoredStack;
          if (!isInsideTrackedLoop) {
            const frame = condRegistry.get(event.conditionId);
            if (frame) {
              frame.phase =
                event.reason === 'no_matching_branch' ? 'bypass' : 'exiting';
              frame.selectedBranchId = event.selectedBranchId;
              frame.selectedBranchIndex = event.selectedBranchIndex ?? null;
              frame.selectedBranchKind = event.selectedBranchKind ?? null;
              frame.branches = event.branches.map((b) => ({ ...b }));
              frame.executionSummary = null;
            }
            if (i === clampedIndex) {
              syncActiveConditionalFromFrames(event.id);
            }
          }
          break;
        }

        case 'conditionalComplete': {
          const restoredStack = event.branchStack ? [...event.branchStack] : [];
          this.activeBranchStack = restoredStack;
          if (!isInsideTrackedLoop) {
            const frame = condRegistry.get(event.conditionId);
            if (frame) {
              frame.phase = 'completed';
              frame.selectedBranchId = event.selectedBranchId;
              frame.selectedBranchIndex = event.selectedBranchIndex ?? null;
              frame.selectedBranchKind = event.selectedBranchKind ?? null;
              frame.branches = event.branches.map((b) => ({ ...b }));
              frame.executionSummary = null;
            }
            if (i === clampedIndex) {
              syncActiveConditionalFromFrames(event.id);
            }
            const idx = condFrameOrder.lastIndexOf(event.conditionId);
            if (idx >= 0) {
              condFrameOrder.splice(idx, 1);
            }
            condRegistry.delete(event.conditionId);
          }
          break;
        }

        case 'assignment': {
          const target = event.targetVariable;
          if (target) {
            const assignedValue =
              event.resultValue !== undefined ? event.resultValue : target.value;
            const existing = this.visualObjectsMap.get(target.id);
            const prevVal =
              event.previousValue !== undefined ? event.previousValue : existing?.value;
            if (existing) {
              existing.value = assignedValue;
              existing.state = 'settled';
              existing.sourceLine = event.sourceLine;
              existing.sourceEventId = event.id;
            } else {
              this.visualObjectsMap.set(target.id, {
                semanticId: target.id,
                type: 'variable',
                name: target.name,
                value: assignedValue,
                position: [0, 0.1, 0],
                opacity: 1,
                scale: 1,
                state: 'settled',
                sourceLine: event.sourceLine,
                sourceEventId: event.id,
              });
            }
            if (isInsideTrackedLoop) {
              const loopState = loopRegistry.get(event.loopId!)!;
              if (loopState.loopVariable?.id === target.id) {
                loopState.loopVariable = {
                  ...loopState.loopVariable,
                  value: assignedValue,
                };
                loopState.actualIterationValue = assignedValue;
              }
              if (i === clampedIndex && loopState.loopKind === 'while') {
                const subRange = computeBodySubRange(clampedIndex, event.loopId!);
                loopState.eventId = event.id;
                loopState.phase = 'variable_update';
                loopState.updatedVariable = {
                  id: target.id,
                  name: target.name,
                  previousValue: prevVal,
                  newValue: assignedValue,
                };
                loopState.bodySummary = buildBodySummary(event);
                syncActiveLoopFromFrames(event.loopId!, 'none', subRange);
              }
            }
            if (i === clampedIndex) {
              this.activeTargetId = target.id;
            }
          }
          break;
        }

        case 'output': {
          if (i === clampedIndex && event.source?.kind === 'variable') {
            this.activeTargetId = event.source.id;
          }
          break;
        }
      }

      // If this step is a body statement inside an active loop, project it into Loop World!
      const alreadyHandledLoopStep =
        event.type === 'loopStart' ||
        event.type === 'loopIterationStart' ||
        event.type === 'loopIterationEnd' ||
        event.type === 'loopBreak' ||
        event.type === 'loopContinue' ||
        event.type === 'loopComplete' ||
        event.loopPhase === 'condition' ||
        (event.type === 'assignment' &&
          isInsideTrackedLoop &&
          loopRegistry.get(event.loopId!)?.loopKind === 'while');

      if (i === clampedIndex && isInsideTrackedLoop && !alreadyHandledLoopStep) {
        const loopState = loopRegistry.get(event.loopId!)!;
        const subRange = computeBodySubRange(clampedIndex, event.loopId!);
        loopState.eventId = event.id;
        loopState.phase = 'body';
        loopState.updatedVariable = null;
        loopState.bodySummary = buildBodySummary(event);
        syncActiveLoopFromFrames(event.loopId!, 'none', subRange);
      }

      // If this step is a test sub-expression or branch body statement inside a top-level conditional,
      // project it seamlessly into the Decision Universe stage!
      const isConditionalLifecycleEvent =
        event.type === 'conditionalStart' ||
        event.type === 'conditionEvaluate' ||
        event.type === 'branchEnter' ||
        event.type === 'branchExit' ||
        event.type === 'conditionalComplete';

      const alreadyHandledCondTest =
        (event.type === 'comparison' || event.type === 'booleanOperation') &&
        event.conditionPhase === 'test';

      if (
        !isInsideTrackedLoop &&
        condFrameOrder.length > 0 &&
        !isConditionalLifecycleEvent &&
        !alreadyHandledCondTest
      ) {
        const topCondId = condFrameOrder[condFrameOrder.length - 1];
        const topFrame = condRegistry.get(topCondId);
        if (topFrame) {
          if (event.conditionPhase === 'test') {
            const matchedIdx = event.branchId
              ? topFrame.branches.findIndex((b) => b.branchId === event.branchId)
              : topFrame.activeBranchIndex;
            const resolvedIdx = matchedIdx >= 0 ? matchedIdx : topFrame.activeBranchIndex;
            const wasEvaluatingSameBranch =
              topFrame.activeBranchIndex === resolvedIdx && topFrame.phase === 'evaluating';
            if (matchedIdx >= 0) {
              topFrame.activeBranchIndex = matchedIdx;
              if (topFrame.branches[matchedIdx]?.branchKind !== 'else') {
                topFrame.maxRevealedGateIndex = Math.max(
                  topFrame.maxRevealedGateIndex ?? 0,
                  matchedIdx
                );
              }
            }
            topFrame.chainArrivedAtBranch = wasEvaluatingSameBranch;
            topFrame.phase = 'evaluating';
            topFrame.evalStage = 'scanning';
            topFrame.hasTestSubEventForBranch = true;
            topFrame.conditionText =
              topFrame.branches[topFrame.activeBranchIndex]?.conditionText ?? topFrame.conditionText;
            topFrame.conditionResult = undefined;
            if (i === clampedIndex) {
              syncActiveConditionalFromFrames(event.id);
            }
          } else if (topFrame.selectedBranchId !== null) {
            topFrame.phase = 'executing';
            topFrame.executionSummary = buildBodySummary(event);
            if (i === clampedIndex) {
              syncActiveConditionalFromFrames(event.id);
            }
          }
        }
      }
    }

    // Re-calculate positions for active visible objects to maintain balanced spacing.
    const yOffset = 0;
    const activeList = Array.from(this.visualObjectsMap.values()).filter(
      (obj) => obj.state !== 'consumed'
    );
    activeList.forEach((obj, idx) => {
      obj.position = calculateOrbLayout(activeList.length, idx, yOffset);
    });

    this.notify();
  }

  /**
   * Kept for backwards compatibility if a caller triggers completion manually.
   */
  public handleAdditionComplete() {
    if (this.activeAddition && !this.activeAddition.isComplete) {
      this.advanceFromActiveOperation();
    }
  }

  public handleSubtractionComplete() {
    if (this.activeSubtraction && !this.activeSubtraction.isComplete) {
      this.advanceFromActiveOperation();
    }
  }

  public handleMultiplicationComplete() {
    if (this.activeMultiplication && !this.activeMultiplication.isComplete) {
      this.advanceFromActiveOperation();
    }
  }

  public handleDivisionComplete() {
    if (this.activeDivision && !this.activeDivision.isComplete) {
      this.advanceFromActiveOperation();
    }
  }

  public handleComparisonComplete() {
    if (this.activeComparison && !this.activeComparison.isComplete) {
      this.advanceFromActiveOperation();
    }
  }

  public handleBooleanComplete() {
    if (this.activeBoolean && !this.activeBoolean.isComplete) {
      this.advanceFromActiveOperation();
    }
  }

  private advanceFromActiveOperation() {
    const nextIdx = this.eventIndex + 1;
    if (nextIdx < this.events.length) {
      this.reconstructStateAt(nextIdx, 0);
    } else {
      this.stopPlaybackLoop();
      this.phaseProgress = 1.0;
      this.syncActiveOperationProgress();
      this.status = 'complete';
      this.notify();
    }
  }

  // ==========================================
  // PLAYBACK CONTROL METHODS
  // ==========================================

  public play() {
    if (this.events.length === 0) return;

    if (
      this.status === 'complete' ||
      (this.eventIndex >= this.events.length - 1 && this.phaseProgress >= 1.0)
    ) {
      this.restart();
      return;
    }

    this.status = 'playing';
    this.startPlaybackLoop();
    this.notify();
  }

  public pause() {
    this.stopPlaybackLoop();
    if (this.status === 'playing') {
      this.status = 'paused';
    }
    this.notify();
  }

  public togglePlay() {
    if (this.status === 'playing') {
      this.pause();
    } else {
      this.play();
    }
  }

  public setSpeed(speed: PlaybackSpeed) {
    this.speed = speed;
    this.notify();
  }

  /**
   * NEXT: Deterministically advances exactly one semantic event.
   */
  public next() {
    if (this.events.length === 0) return;

    if (this.eventIndex < this.events.length - 1) {
      const nextIdx = this.eventIndex + 1;
      const nextEvent = this.events[nextIdx];
      const wasPlaying = this.status === 'playing';

      if (wasPlaying) {
        this.reconstructStateAt(nextIdx, 0);
        this.startPlaybackLoop();
      } else {
        this.stopPlaybackLoop();
        this.status = 'paused';
        const pausedProgress = this.getPausedProgressForEvent(nextEvent);
        this.reconstructStateAt(nextIdx, pausedProgress);
      }
    } else {
      this.stopPlaybackLoop();
      this.phaseProgress = 1.0;
      this.syncActiveOperationProgress();
      this.status = 'complete';
      this.notify();
    }
  }

  /**
   * BACK: Moves to the previous semantic event and remains paused.
   */
  public back() {
    if (this.events.length === 0) return;

    this.stopPlaybackLoop();
    this.status = 'paused';

    const prevIdx = Math.max(0, this.eventIndex - 1);
    const prevEvent = this.events[prevIdx];
    const pausedProgress = this.getPausedProgressForEvent(prevEvent);
    this.reconstructStateAt(prevIdx, pausedProgress);
  }

  /**
   * RESTART: Restores the complete initial program state and begins from the first event.
   */
  public restart() {
    if (this.events.length === 0) return;

    this.stopPlaybackLoop();
    this.replayKey += 1;
    this.status = 'playing';
    this.reconstructStateAt(0, 0);
    this.startPlaybackLoop();
  }
}

// Singleton controller instance for clean decoupled access
export const globalVisualizationController = new VisualizationController();
