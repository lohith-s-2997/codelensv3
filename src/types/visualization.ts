import {
  SemanticEvent,
  OperandReference,
  VariableReference,
  ComparisonOperator,
  BooleanOperator,
  BooleanOperandState,
  BranchSummary,
  BranchContextRef,
  LoopRangeSpec,
} from './semantic';

export type VisualObjectType = 'variable' | 'expressionResult';

export type VisualObjectState =
  | 'spawning'
  | 'active'
  | 'merging'
  | 'settled'
  | 'consumed';

export interface VisualObject {
  semanticId: string; // e.g. "variable:x", "variable:y", "variable:z", "expr:0"
  type: VisualObjectType;
  name?: string; // e.g. "x", "y", "z" (undefined if anonymous expression)
  value: any; // runtime value (e.g. 10, 20, 30)
  position: [number, number, number];
  opacity: number;
  scale: number;
  state: VisualObjectState;
  sourceLine?: number;
  sourceEventId?: string;
}

export type PlaybackStatus = 'idle' | 'playing' | 'paused' | 'complete';
export type PlaybackSpeed = 0.5 | 1 | 1.5 | 2;

export type AnimationFamily =
  | 'variableCreate'
  | 'addition'
  | 'subtraction'
  | 'multiplication'
  | 'division'
  | 'comparison'
  | 'boolean'
  | 'conditional'
  | 'loop'
  | 'assignment'
  | 'output'
  | 'idle';

export interface OperationTargetVariable {
  id: string;
  name: string;
}

export type AdditionTargetVariable = OperationTargetVariable;

export interface ActiveAdditionState {
  eventId: string;
  leftOperand: OperandReference;
  rightOperand: OperandReference;
  resultValue: any;
  targetVariable?: AdditionTargetVariable | null;
  progress: number; // 0 to 1
  isComplete: boolean;
}

export interface ActiveSubtractionState {
  eventId: string;
  leftOperand: OperandReference;
  rightOperand: OperandReference;
  resultValue: any;
  targetVariable?: OperationTargetVariable | null;
  progress: number; // 0 to 1
  isComplete: boolean;
}

export interface ActiveMultiplicationState {
  eventId: string;
  leftOperand: OperandReference;
  rightOperand: OperandReference;
  resultValue: any;
  targetVariable?: OperationTargetVariable | null;
  progress: number; // 0 to 1
  isComplete: boolean;
}

export interface ActiveDivisionState {
  eventId: string;
  leftOperand: OperandReference;
  rightOperand: OperandReference;
  resultValue: any;
  targetVariable?: OperationTargetVariable | null;
  progress: number; // 0 to 1
  isComplete: boolean;
}

export interface ActiveComparisonState {
  eventId: string;
  operator: ComparisonOperator;
  leftOperand: OperandReference;
  rightOperand: OperandReference;
  resultValue: boolean;
  targetVariable?: OperationTargetVariable | null;
  progress: number; // 0 to 1
  isComplete: boolean;
}

export interface ActiveBooleanState {
  eventId: string;
  operator: BooleanOperator;
  operands: BooleanOperandState[];
  resultValue: any;
  resultTruthiness: boolean;
  shortCircuited: boolean;
  decidingOperandIndex?: number;
  targetVariable?: OperationTargetVariable | null;
  progress: number; // 0 to 1
  isComplete: boolean;
}

export type DecisionPhase =
  | 'opening'
  | 'evaluating'
  | 'selected'
  | 'executing'
  | 'exiting'
  | 'bypass'
  | 'completed';

export interface DecisionConditionDetail {
  conditionText: string;
  evaluatedText?: string;
  operator?: string;
  leftText?: string;
  rightText?: string;
  leftOperand?: OperandReference;
  rightOperand?: OperandReference;
  rawValue?: unknown;
  result?: boolean;
  shortCircuited?: boolean;
  booleanOperands?: BooleanOperandState[];
}

export interface DecisionExecutionSummary {
  eventId: string;
  type: SemanticEvent['type'];
  summaryText: string;
  operator?: string;
  leftText?: string;
  rightText?: string;
  resultValue?: unknown;
  targetVariableName?: string;
  outputValue?: unknown;
}

export interface DecisionFrameState {
  conditionId: string;
  depth: number;
  sourceLine: number;
  headerText: string;
  branches: BranchSummary[];
  activeBranchIndex: number;
  selectedBranchId: string | null;
  selectedBranchIndex: number | null;
  selectedBranchKind?: 'if' | 'elif' | 'else' | null;
  conditionText?: string;
  conditionResult?: boolean;
  evalStage?: 'scanning' | 'verdict';
  conditionDetail?: DecisionConditionDetail | null;
  watchedVariables?: string[];
  variableSnapshot?: Record<string, unknown>;
  phase: DecisionPhase;
  maxRevealedGateIndex?: number;
  hasTestSubEventForBranch?: boolean;
  chainArrivedAtBranch?: boolean;
  hasNestedConditionals?: boolean;
  parentConditionId?: string | null;
  parentBranchId?: string | null;
  executionSummary?: DecisionExecutionSummary | null;
}

export interface ActiveConditionalState {
  eventId: string;
  conditionId: string;
  phase: DecisionPhase;
  activeBranchId: string | null;
  activeBranchIndex: number | null;
  activeBranchKind?: 'if' | 'elif' | 'else' | null;
  maxRevealedGateIndex?: number;
  hasTestSubEventForBranch?: boolean;
  hasNestedConditionals?: boolean;
  conditionText?: string;
  evaluatedText?: string;
  conditionResult?: boolean;
  evalStage?: 'scanning' | 'verdict';
  conditionDetail?: DecisionConditionDetail | null;
  executionSummary?: DecisionExecutionSummary | null;
  variableSnapshot?: Record<string, unknown>;
  branches: BranchSummary[];
  branchStack: BranchContextRef[];
  frames?: DecisionFrameState[];
  activeFrameIndex?: number;
  isNested?: boolean;
  progress: number; // 0 to 1
  isComplete: boolean;
}

export interface LoopBodySummary {
  eventId: string;
  type: SemanticEvent['type'];
  summaryText: string;
  operator?: string;
  leftText?: string;
  rightText?: string;
  resultValue?: unknown;
  targetVariableName?: string;
  outputValue?: unknown;
}

export type LoopVisualizationPhase =
  | 'establish'
  | 'condition'
  | 'condition_verdict'
  | 'iteration_start'
  | 'body'
  | 'variable_update'
  | 'break'
  | 'continue'
  | 'iteration_end'
  | 'complete';

export interface LoopVariableChange {
  id: string;
  name: string;
  previousValue: unknown;
  newValue: unknown;
}

export type LoopTransitionKind = 'none' | 'dive_in' | 'return_out';

export interface LoopFrameState {
  eventId: string;
  loopId: string;
  parentLoopId: string | null;
  loopDepth: number;
  loopType: 'for' | 'while';
  loopKind: 'for_range' | 'for_iterable' | 'while';
  headerText: string;
  conditionText?: string;
  phase: LoopVisualizationPhase;
  loopVariable: VariableReference | null;
  actualIterationValue?: unknown;
  watchedVariables?: string[];
  rangeSpec?: LoopRangeSpec;
  iterationIndex: number;
  iterationNumber: number;
  totalIterations: number | null;
  completedIterations: number;
  willContinue: boolean | null;
  conditionResult?: boolean | null;
  conditionEvaluationCount?: number;
  gateState: 'neutral' | 'open_loop' | 'open_exit' | 'emergency_exit' | 'bypass_active';
  updatedVariable?: LoopVariableChange | null;
  terminationReason?: 'exhausted' | 'condition_false' | 'break';
  interruptedBy?: 'break' | 'continue' | null;
  controlTransferType?: 'break' | 'continue' | null;
  controlFlowTargetLoopId?: string | null;
  skippedSourceLines?: number[];
  nextExecutionTarget?: 'next_iteration' | 'condition_check' | 'after_loop' | null;
  interruptedIterationNumber?: number | null;
  entryEventId?: string;
  exitEventId?: string;
  bodySubStartU?: number;
  bodySubEndU?: number;
  bodySummary: LoopBodySummary | null;
}

export interface ActiveLoopState {
  eventId: string;
  loopId: string;
  parentLoopId?: string | null;
  loopDepth?: number;
  loopType?: 'for' | 'while';
  loopKind: 'for_range' | 'for_iterable' | 'while';
  headerText: string;
  conditionText?: string;
  phase: LoopVisualizationPhase;
  loopVariable: VariableReference | null;
  actualIterationValue?: unknown;
  watchedVariables?: string[];
  rangeSpec?: LoopRangeSpec;
  iterationIndex: number;
  iterationNumber: number;
  totalIterations: number | null;
  completedIterations: number;
  willContinue: boolean | null;
  conditionResult?: boolean | null;
  conditionEvaluationCount?: number;
  gateState: 'neutral' | 'open_loop' | 'open_exit' | 'emergency_exit' | 'bypass_active';
  updatedVariable?: LoopVariableChange | null;
  terminationReason?: 'exhausted' | 'condition_false' | 'break';
  interruptedBy?: 'break' | 'continue' | null;
  controlTransferType?: 'break' | 'continue' | null;
  controlFlowTargetLoopId?: string | null;
  skippedSourceLines?: number[];
  nextExecutionTarget?: 'next_iteration' | 'condition_check' | 'after_loop' | null;
  interruptedIterationNumber?: number | null;
  entryEventId?: string;
  exitEventId?: string;
  bodySubStartU?: number;
  bodySubEndU?: number;
  bodySummary: LoopBodySummary | null;
  hasNestedLoops?: boolean;
  loopFrames?: LoopFrameState[];
  activeFrameIndex?: number;
  transitionKind?: LoopTransitionKind;
  progress: number; // 0 to 1
  isComplete: boolean;
}

export interface SemanticTimelineState {
  runId: number;
  replayKey: number;
  eventIndex: number;
  totalEvents: number;
  currentEvent: SemanticEvent | null;
  animationFamily: AnimationFamily;
  phase: string;
  phaseProgress: number; // 0 to 1
  status: PlaybackStatus;
  speed: PlaybackSpeed;
  activeSourceLine: number | null;
  activeTargetId: string | null;
  activeBranchStack: BranchContextRef[];
}
