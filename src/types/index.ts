/**
 * CodeLens Type Definitions
 * Structured for future integration with Monaco Editor, Pyodide,
 * Semantic Execution Events, React Three Fiber, and 2D Visualization.
 */

export type VisualizationMode = '3d' | '2d';

export type EngineStatus = 'loading' | 'ready' | 'running' | 'success' | 'error';

export * from './semantic';
export * from './visualization';
import { SemanticEvent } from './semantic';

export interface PythonExecutionResult {
  stdout: string;
  stderr: string;
  error: string | null;
  executionTimeMs: number;
  events: SemanticEvent[];
}

export interface CodeEditorState {
  code: string;
  language: string;
  fileName: string;
  isReadOnly?: boolean;
}

export interface OutputLogItem {
  id: string;
  type: 'stdout' | 'stderr' | 'system';
  text: string;
  timestamp: string;
}

/**
 * Semantic execution event interface prepared for Pyodide & 3D visualization engine.
 * Future events will capture variable allocations, stack frames, heap mutations,
 * control flow steps, and object references.
 */
export interface ExecutionEvent {
  stepId: number;
  line: number;
  type: 'step' | 'assign' | 'call' | 'return' | 'loop' | 'error';
  scope?: Record<string, unknown>;
  targetObject?: {
    id: string;
    type: string;
    value: unknown;
  };
  metadata?: Record<string, unknown>;
}
