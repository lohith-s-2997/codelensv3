import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Header } from './components/layout/Header';
import { CodeEditor } from './components/editor/CodeEditor';
import { VisualizationViewport } from './components/visualization/VisualizationViewport';
import { OutputPanel } from './components/output/OutputPanel';
import { AppLayout } from './components/layout/AppLayout';
import { VisualizationMode, OutputLogItem, EngineStatus, SemanticEvent } from './types';
import { pythonRunner } from './services/pythonRunner';
import { useVisualizationController } from './hooks/useVisualizationController';

const INITIAL_CODE = `x = 12
y = 4

addition = x + y
subtraction = x - y
multiplication = x * y
division = x / y

print("Addition:", addition)
print("Subtraction:", subtraction)
print("Multiplication:", multiplication)
print("Division:", division)`;

const BOOT_LOGS: OutputLogItem[] = [
  {
    id: 'boot-1',
    type: 'system',
    text: '[SYS.BOOT] CodeLens isolated Pyodide runtime initializing...',
    timestamp: '00:00:01',
  },
  {
    id: 'boot-2',
    type: 'system',
    text: '// Ready. Click RUN // EXEC to execute code in isolated Web Worker.',
    timestamp: '00:00:01',
  },
];

interface ExecutionMetadata {
  stdout: string;
  stderr: string;
  error: string | null;
  executionTimeMs: number;
  timestamp: string;
}

function formatPythonValue(val: unknown): string {
  if (val === null) return 'None';
  if (val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'True' : 'False';
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

export default function App() {
  const [mode, setMode] = useState<VisualizationMode>('3d');
  const [code, setCode] = useState<string>(INITIAL_CODE);
  const [semanticEvents, setSemanticEvents] = useState<SemanticEvent[]>([]);
  const [runId, setRunId] = useState<number>(1);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [engineStatus, setEngineStatus] = useState<EngineStatus>('loading');
  const [engineMessage, setEngineMessage] = useState<string>('INITIALIZING PYTHON ENGINE...');
  const [isOutputCollapsed, setIsOutputCollapsed] = useState<boolean>(false);
  const [execMeta, setExecMeta] = useState<ExecutionMetadata | null>(null);
  const [logsClearedSignature, setLogsClearedSignature] = useState<string | null>(null);

  // Central Visualization Controller hook
  const {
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
    controls,
  } = useVisualizationController(semanticEvents, runId);

  // Subscribe to Python engine status updates
  useEffect(() => {
    const unsubscribe = pythonRunner.subscribeStatus((status, message) => {
      setEngineStatus(status);
      if (message) setEngineMessage(message);
    });
    return unsubscribe;
  }, []);

  const handleCodeChange = (newCode: string) => {
    setCode(newCode);
    // Reset status to ready when user modifies code after a run
    if (engineStatus === 'success' || engineStatus === 'error') {
      setEngineStatus('ready');
      setEngineMessage('ENGINE READY');
    }
  };

  const handleRun = async () => {
    if (isRunning || engineStatus === 'loading') return;

    setIsRunning(true);
    const now = new Date().toTimeString().split(' ')[0];

    // Increment runId to guarantee isolated visual state for every new run
    const nextRunId = runId + 1;
    setRunId(nextRunId);

    // 1. Clear previous output, metadata, and events completely to guarantee run isolation
    setExecMeta(null);
    setLogsClearedSignature(null);
    setSemanticEvents([]);
    controls.reset(nextRunId);

    try {
      // 2. Execute the CURRENT Monaco source in Python
      const result = await pythonRunner.run(code);
      const events = result.events || [];

      setExecMeta({
        stdout: result.stdout || '',
        stderr: result.stderr || '',
        error: result.error || null,
        executionTimeMs: result.executionTimeMs || 1,
        timestamp: now,
      });
      setSemanticEvents(events);

      // Log semantic events to browser console for developer inspection
      if (events.length > 0) {
        console.groupCollapsed(`[CodeLens Trace] Run #${nextRunId} (${events.length} events)`);
        console.table(
          events.map((e) => ({
            id: e.id,
            type: e.type,
            order: e.order,
            sourceLine: e.sourceLine,
            parentEventId: e.parentEventId || '-',
            targetOrVar:
              e.type === 'variableCreate'
                ? e.variable.name
                : e.type === 'assignment'
                ? e.targetVariable.name
                : (e.type === 'binaryOperation' ||
                    e.type === 'comparison' ||
                    e.type === 'booleanOperation') &&
                  e.targetVariable
                ? e.targetVariable.name
                : e.type === 'conditionalStart'
                ? e.headerText
                : e.type === 'conditionEvaluate'
                ? e.conditionText
                : e.type === 'branchEnter'
                ? e.selectedBranchLabel
                : e.type === 'branchExit' || e.type === 'conditionalComplete'
                ? e.reason
                : e.type === 'loopStart'
                ? e.headerText
                : e.type === 'loopIterationStart' ||
                  e.type === 'loopIterationEnd' ||
                  e.type === 'loopBreak' ||
                  e.type === 'loopContinue'
                ? `${e.loopVariable?.name ?? 'while'} (iter ${e.iterationNumber})`
                : e.type === 'loopComplete'
                ? `${e.loopVariable?.name ?? e.terminationReason ?? 'loop'} (done: ${e.completedIterations})`
                : e.type === 'output' && e.source?.kind === 'variable'
                ? e.source.name
                : '-',
            value:
              e.type === 'variableCreate'
                ? e.variable.value
                : e.type === 'assignment'
                ? (e.resultValue !== undefined ? e.resultValue : e.targetVariable.value)
                : e.type === 'binaryOperation' ||
                  e.type === 'comparison' ||
                  e.type === 'booleanOperation'
                ? e.result.value
                : e.type === 'conditionalStart'
                ? e.branches.length
                : e.type === 'conditionEvaluate'
                ? e.result
                : e.type === 'branchEnter'
                ? true
                : e.type === 'branchExit' || e.type === 'conditionalComplete'
                ? '-'
                : e.type === 'loopStart'
                ? e.totalIterations
                : e.type === 'loopIterationStart' ||
                  e.type === 'loopIterationEnd' ||
                  e.type === 'loopBreak' ||
                  e.type === 'loopContinue'
                ? (e.loopVariable?.value ?? '-')
                : e.type === 'loopComplete'
                ? e.completedIterations
                : e.value,
            operator:
              e.type === 'binaryOperation' ||
              e.type === 'comparison' ||
              e.type === 'booleanOperation'
                ? e.operator
                : e.type === 'loopBreak'
                ? 'break'
                : e.type === 'loopContinue'
                ? 'continue'
                : '-',
            outputSourceKind:
              e.type === 'output'
                ? e.source?.kind === 'variable'
                  ? `variable: ${e.source.name}`
                  : e.source?.kind === 'expression'
                  ? `expression: ${e.source.expression || 'expr'}`
                  : 'literal'
                : '-',
          }))
        );
        console.groupEnd();
      }
    } catch (err: any) {
      setExecMeta({
        stdout: '',
        stderr: '',
        error: String(err?.message || err),
        executionTimeMs: 1,
        timestamp: now,
      });
    } finally {
      setIsRunning(false);
    }
  };

  const currentLogSignature = `${runId}-${timelineState.replayKey}-${timelineState.eventIndex}-${timelineState.status}`;

  // Derive terminal output strictly synchronized with the active semantic eventIndex
  const synchronizedLogs: OutputLogItem[] = useMemo(() => {
    if (logsClearedSignature === currentLogSignature) {
      return [];
    }

    if (!execMeta) {
      return isRunning ? [] : BOOT_LOGS;
    }

    const items: OutputLogItem[] = [];
    const ts = execMeta.timestamp;

    if (semanticEvents.length > 0) {
      const visibleEvents = semanticEvents.slice(0, timelineState.eventIndex + 1);
      const printGroups: Array<{ printCallId: string; parts: string[] }> = [];

      visibleEvents.forEach((ev, idx) => {
        if (ev.type === 'output') {
          const text =
            ev.strValue !== undefined ? ev.strValue : formatPythonValue(ev.value);
          const groupId = ev.printCallId || `single:${ev.id || idx}`;
          const lastGroup = printGroups[printGroups.length - 1];
          if (lastGroup && lastGroup.printCallId === groupId) {
            lastGroup.parts.push(text);
          } else {
            printGroups.push({ printCallId: groupId, parts: [text] });
          }
        }
      });

      printGroups.forEach((group, idx) => {
        items.push({
          id: `out-${runId}-${timelineState.replayKey}-${idx}`,
          type: 'stdout',
          text: group.parts.join(' '),
          timestamp: ts,
        });
      });

      const isAtFinalEvent = timelineState.eventIndex >= semanticEvents.length - 1;

      if (execMeta.error && isAtFinalEvent) {
        execMeta.error
          .trim()
          .split('\n')
          .forEach((line, idx) => {
            items.push({
              id: `err-${runId}-${idx}`,
              type: 'stderr',
              text: line,
              timestamp: ts,
            });
          });
      } else if (!execMeta.stdout && !execMeta.error && timelineState.status === 'complete') {
        items.push({
          id: `sys-${runId}`,
          type: 'system',
          text: `// Execution completed in ${execMeta.executionTimeMs}ms (no output produced).`,
          timestamp: ts,
        });
      }
    } else {
      // No semantic events (e.g., syntax error or direct stdout without print AST)
      if (execMeta.stdout) {
        const stdoutLines = execMeta.stdout.endsWith('\n')
          ? execMeta.stdout.slice(0, -1).split('\n')
          : execMeta.stdout.split('\n');
        stdoutLines.forEach((line, idx) => {
          items.push({
            id: `out-${runId}-${idx}`,
            type: 'stdout',
            text: line,
            timestamp: ts,
          });
        });
      }
      if (execMeta.error) {
        execMeta.error
          .trim()
          .split('\n')
          .forEach((line, idx) => {
            items.push({
              id: `err-${runId}-${idx}`,
              type: 'stderr',
              text: line,
              timestamp: ts,
            });
          });
      } else if (!execMeta.stdout) {
        items.push({
          id: `sys-${runId}`,
          type: 'system',
          text: `// Execution completed in ${execMeta.executionTimeMs}ms (no output produced).`,
          timestamp: ts,
        });
      }
    }

    return items;
  }, [
    execMeta,
    isRunning,
    semanticEvents,
    timelineState.eventIndex,
    timelineState.status,
    timelineState.replayKey,
    runId,
    logsClearedSignature,
    currentLogSignature,
  ]);

  const handleClearLogs = () => {
    setLogsClearedSignature(currentLogSignature);
  };

  // Auto-execute initial code on engine startup to instantly populate 3D chamber
  const hasAutoRun = useRef(false);
  useEffect(() => {
    if (engineStatus === 'ready' && !hasAutoRun.current) {
      hasAutoRun.current = true;
      handleRun();
    }
  }, [engineStatus]);

  return (
    <AppLayout
      header={
        <Header
          mode={mode}
          onModeChange={setMode}
          onRun={handleRun}
          isRunning={isRunning}
          engineStatus={engineStatus}
          engineMessage={engineMessage}
        />
      }
      editor={
        <CodeEditor
          code={code}
          onChange={handleCodeChange}
          fileName="main.py"
          language="python"
          activeSourceLine={timelineState.activeSourceLine}
        />
      }
      viewport={
        <VisualizationViewport
          mode={mode}
          semanticEvents={semanticEvents}
          timelineState={timelineState}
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
          getPhaseProgress={getPhaseProgress}
          controls={controls}
          runId={runId}
        />
      }
      output={
        <OutputPanel
          logs={synchronizedLogs}
          onClearLogs={handleClearLogs}
          isCollapsed={isOutputCollapsed}
          onToggleCollapse={() => setIsOutputCollapsed(!isOutputCollapsed)}
        />
      }
    />
  );
}
