/**
 * Semantic Execution Event Layer for CodeLens
 * Represents the structured semantic actions captured from Python execution.
 */

export interface VariableReference {
  id: string; // e.g. "variable:x"
  name: string; // e.g. "x"
  value: any; // e.g. 10
}

export interface OperandReference {
  id?: string; // "variable:x" if operand is a variable
  name?: string; // "x" if operand is a variable
  value: any; // e.g. 10 or 20
  expressionId?: string; // "expr:2" if operand comes from a nested expression
}

export type ComparisonOperator = '==' | '!=' | '>' | '<' | '>=' | '<=';
export type BooleanOperator = 'and' | 'or' | 'not';

export interface BranchSummary {
  branchId: string; // e.g. "cond:1:branch:0"
  branchKind: 'if' | 'elif' | 'else';
  branchIndex: number;
  conditionText?: string;
  sourceLine: number;
  status?: 'pending' | 'evaluated_false' | 'selected' | 'not_evaluated';
}

export interface BranchContextRef {
  conditionId: string;
  branchId: string;
  branchKind: 'if' | 'elif' | 'else';
  branchLabel?: string;
  depth: number;
}

export type SemanticEventType =
  | 'variableCreate'
  | 'assignment'
  | 'binaryOperation'
  | 'comparison'
  | 'booleanOperation'
  | 'conditionalStart'
  | 'conditionEvaluate'
  | 'branchEnter'
  | 'branchExit'
  | 'conditionalComplete'
  | 'loopStart'
  | 'loopIterationStart'
  | 'loopIterationEnd'
  | 'loopBreak'
  | 'loopContinue'
  | 'loopComplete'
  | 'output';

export interface BaseSemanticEvent {
  id: string; // e.g. "event:0"
  type: SemanticEventType;
  order: number; // 0-based deterministic sequence order
  sourceLine: number; // 1-indexed source code line number
  parentEventId?: string; // enclosing assignment, expression, or output event id
  conditionId?: string; // condition id if conditional or inside a branch
  branchId?: string; // active branch id when inside a branch
  conditionPhase?: 'test'; // marks sub-expression evaluated inside an if/elif condition header
  parentConditionId?: string; // enclosing condition id if nested
  parentBranchId?: string; // enclosing branch id if nested
  depth?: number; // 0 for top-level, >0 when inside conditional branches
  branchStack?: BranchContextRef[]; // active ancestor branches at execution time
  loopId?: string; // active loop identifier when part of or inside a loop
  loopPhase?: 'condition' | 'body'; // marks whether event belongs to loop condition test or loop body
  iterationIndex?: number; // 0-based iteration index inside loop
  iterationNumber?: number; // 1-based human-readable iteration number
  totalIterations?: number | null; // known iteration count (e.g. from range)
  parentLoopId?: string | null; // enclosing parent loop id for nested loops
  loopDepth?: number; // 0-based loop nesting depth (0 = outer, 1 = inner, 2+ = deeper)
  loopType?: 'for' | 'while'; // high-level loop family
  actualIterationValue?: any; // current iteration value at runtime
  entryEventId?: string; // loopStart event id for this loop
  exitEventId?: string; // loopComplete event id for this loop
  controlFlowTargetLoopId?: string; // target loop id for break/continue control transfer
}

export interface VariableCreateEvent extends BaseSemanticEvent {
  type: 'variableCreate';
  variable: VariableReference;
}

export type OutputSource =
  | {
      kind: 'variable';
      id: string;
      name: string;
    }
  | {
      kind: 'expression';
      expression?: string;
      expressionId?: string;
    }
  | {
      kind: 'literal';
    };

export interface AssignmentEvent extends BaseSemanticEvent {
  type: 'assignment';
  sourceVariable?: VariableReference; // present on direct variable assignment (e.g. y = x)
  sourceExpressionId?: string; // present when assigning directly from an expression (e.g. z = x + y)
  targetVariable: VariableReference; // target variable being assigned (e.g. y, z)
  resultValue?: any; // present when assigning from expression (e.g. z = x + y)
  previousValue?: any; // present on variable update/reassignment (e.g. x = 25)
}

export interface BinaryOperationEvent extends BaseSemanticEvent {
  type: 'binaryOperation';
  expressionId?: string; // unique runtime expression id (e.g. "expr:2")
  parentExpressionId?: string; // enclosing expression id if nested
  operator: '+' | '-' | '*' | '/';
  left: OperandReference;
  right: OperandReference;
  result: {
    value: any;
  };
  targetVariable?: {
    id: string;
    name: string;
  };
}

export interface ComparisonEvent extends BaseSemanticEvent {
  type: 'comparison';
  expressionId?: string;
  parentExpressionId?: string;
  operator: ComparisonOperator;
  left: OperandReference;
  right: OperandReference;
  result: {
    value: boolean;
  };
  targetVariable?: {
    id: string;
    name: string;
  };
}

export interface BooleanOperandState {
  index: number;
  id?: string;
  name?: string;
  expression?: string;
  expressionId?: string;
  value?: any;
  truthiness?: boolean;
  evaluated: boolean;
  skipped: boolean;
  evaluationOrder?: number;
}

export interface BooleanOperationEvent extends BaseSemanticEvent {
  type: 'booleanOperation';
  expressionId?: string;
  parentExpressionId?: string;
  operator: BooleanOperator;
  operands: BooleanOperandState[];
  result: {
    value: any; // actual Python result (and/or return operand value, not coerced to bool)
    truthiness: boolean;
  };
  shortCircuited: boolean;
  decidingOperandIndex?: number;
  targetVariable?: {
    id: string;
    name: string;
  };
}

export interface ConditionalStartEvent extends BaseSemanticEvent {
  type: 'conditionalStart';
  conditionId: string;
  headerText: string;
  watchedVariables?: string[];
  variableSnapshot?: Record<string, any>;
  branches: BranchSummary[];
}

export interface ConditionEvaluateEvent extends BaseSemanticEvent {
  type: 'conditionEvaluate';
  conditionId: string;
  branchId: string;
  branchKind: 'if' | 'elif' | 'while';
  branchIndex: number;
  conditionText: string;
  evaluatedText?: string;
  watchedVariables?: string[];
  variableSnapshot?: Record<string, any>;
  sourceExpressionId?: string;
  rawValue: any;
  result: boolean;
  branches: BranchSummary[];
}

export interface BranchEnterEvent extends BaseSemanticEvent {
  type: 'branchEnter';
  conditionId: string;
  selectedBranchId: string;
  selectedBranchKind: 'if' | 'elif' | 'else';
  selectedBranchIndex: number;
  selectedBranchLabel: string;
  conditionResult?: boolean;
  branches: BranchSummary[];
}

export interface BranchExitEvent extends BaseSemanticEvent {
  type: 'branchExit';
  conditionId: string;
  selectedBranchId: string | null;
  selectedBranchKind?: 'if' | 'elif' | 'else' | null;
  selectedBranchIndex?: number | null;
  reason: 'branch_completed' | 'no_matching_branch';
  branches: BranchSummary[];
}

export interface ConditionalCompleteEvent extends BaseSemanticEvent {
  type: 'conditionalComplete';
  conditionId: string;
  selectedBranchId: string | null;
  selectedBranchKind?: 'if' | 'elif' | 'else' | null;
  selectedBranchIndex?: number | null;
  reason: 'branch_completed' | 'no_matching_branch';
  branches: BranchSummary[];
}

export interface LoopRangeSpec {
  start: number;
  stop: number;
  step: number;
}

export interface LoopStartEvent extends BaseSemanticEvent {
  type: 'loopStart';
  loopId: string;
  loopKind: 'for_range' | 'for_iterable' | 'while';
  headerText: string;
  conditionText?: string;
  loopVariable?: {
    id: string;
    name: string;
    value?: any;
  } | null;
  watchedVariables?: string[];
  rangeSpec?: LoopRangeSpec;
  totalIterations: number | null;
}

export interface LoopIterationStartEvent extends BaseSemanticEvent {
  type: 'loopIterationStart';
  loopId: string;
  iterationIndex: number;
  iterationNumber: number;
  totalIterations: number | null;
  loopVariable?: VariableReference | null;
  previousValue?: any;
  variableSnapshot?: Record<string, any>;
}

export interface LoopIterationEndEvent extends BaseSemanticEvent {
  type: 'loopIterationEnd';
  loopId: string;
  iterationIndex: number;
  iterationNumber: number;
  totalIterations: number | null;
  loopVariable?: VariableReference | null;
  willContinue: boolean | null;
  interruptedBy?: 'continue';
  controlTransferType?: 'continue';
  skippedSourceLines?: number[];
  nextExecutionTarget?: 'next_iteration' | 'condition_check' | 'after_loop';
  variableSnapshot?: Record<string, any>;
}

export interface LoopBreakEvent extends BaseSemanticEvent {
  type: 'loopBreak';
  loopId: string;
  loopKind: 'for_range' | 'for_iterable' | 'while';
  iterationIndex: number;
  iterationNumber: number;
  totalIterations: number | null;
  controlTransferType: 'break';
  loopVariable?: VariableReference | null;
  currentVariableState: Record<string, any>;
  skippedSourceLines: number[];
  nextExecutionTarget: 'after_loop';
}

export interface LoopContinueEvent extends BaseSemanticEvent {
  type: 'loopContinue';
  loopId: string;
  loopKind: 'for_range' | 'for_iterable' | 'while';
  iterationIndex: number;
  iterationNumber: number;
  totalIterations: number | null;
  controlTransferType: 'continue';
  loopVariable?: VariableReference | null;
  currentVariableState: Record<string, any>;
  skippedSourceLines: number[];
  nextExecutionTarget: 'next_iteration' | 'condition_check';
}

export interface LoopCompleteEvent extends BaseSemanticEvent {
  type: 'loopComplete';
  loopId: string;
  totalIterations: number | null;
  completedIterations: number;
  terminationReason?: 'exhausted' | 'condition_false' | 'break';
  controlTransferType?: 'break';
  interruptedIterationNumber?: number;
  loopVariable?: {
    id: string;
    name: string;
    value?: any;
  } | null;
  variableSnapshot?: Record<string, any>;
}

export interface OutputEvent extends BaseSemanticEvent {
  type: 'output';
  value: any; // strictly parsed value (number, string, boolean, etc.), never with newline
  strValue?: string; // exact Python str(val) representation for terminal synchronization
  printCallId?: string; // groups multiple args from the same print(...) invocation
  argIndex?: number;
  totalArgs?: number;
  source: OutputSource;
  variable?: VariableReference; // legacy helper for print(variable)
}

export type SemanticEvent =
  | VariableCreateEvent
  | AssignmentEvent
  | BinaryOperationEvent
  | ComparisonEvent
  | BooleanOperationEvent
  | ConditionalStartEvent
  | ConditionEvaluateEvent
  | BranchEnterEvent
  | BranchExitEvent
  | ConditionalCompleteEvent
  | LoopStartEvent
  | LoopIterationStartEvent
  | LoopIterationEndEvent
  | LoopBreakEvent
  | LoopContinueEvent
  | LoopCompleteEvent
  | OutputEvent;
