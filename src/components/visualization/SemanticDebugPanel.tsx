import React, { useState } from 'react';
import { Copy, Check, ChevronDown, ChevronRight, Terminal, Brackets } from 'lucide-react';
import { SemanticEvent } from '../../types';

interface SemanticDebugPanelProps {
  events: SemanticEvent[];
  activeEventIndex?: number;
  onClose?: () => void;
}

export const SemanticDebugPanel: React.FC<SemanticDebugPanelProps> = ({
  events,
  activeEventIndex = -1,
  onClose,
}) => {
  const [copied, setCopied] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'table' | 'cards' | 'raw'>('table');

  const handleCopy = () => {
    navigator.clipboard.writeText(JSON.stringify(events, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getBadgeColor = (type: SemanticEvent['type']) => {
    switch (type) {
      case 'variableCreate':
        return 'text-[#00ff66] bg-[#00ff66]/10 border-[#00ff66]/30';
      case 'assignment':
        return 'text-[#38bdf8] bg-[#38bdf8]/10 border-[#38bdf8]/30';
      case 'binaryOperation':
        return 'text-[#facc15] bg-[#facc15]/10 border-[#facc15]/30';
      case 'comparison':
        return 'text-[#22d3ee] bg-[#22d3ee]/10 border-[#22d3ee]/30';
      case 'booleanOperation':
        return 'text-[#c084fc] bg-[#c084fc]/10 border-[#c084fc]/30';
      case 'conditionalStart':
      case 'conditionEvaluate':
      case 'branchEnter':
      case 'branchExit':
      case 'conditionalComplete':
        return 'text-[#34d399] bg-[#34d399]/10 border-[#34d399]/30';
      case 'loopStart':
      case 'loopIterationStart':
      case 'loopIterationEnd':
      case 'loopContinue':
      case 'loopComplete':
        return 'text-[#22d3ee] bg-[#22d3ee]/10 border-[#22d3ee]/30';
      case 'loopBreak':
        return 'text-[#ff4d6d] bg-[#ff4d6d]/10 border-[#ff4d6d]/35';
      case 'output':
        return 'text-[#ec4899] bg-[#ec4899]/10 border-[#ec4899]/30';
      default:
        return 'text-zinc-400 bg-zinc-800/40 border-zinc-700';
    }
  };

  const getEventSummary = (e: SemanticEvent) => {
    let objectId = e.id || '-';
    let varName = '-';
    let value: any = '-';
    let operator = '-';
    let outputSourceKind = '-';

    if (e.type === 'variableCreate') {
      objectId = e.variable.id;
      varName = e.variable.name;
      value = e.variable.value;
    } else if (e.type === 'assignment') {
      objectId = e.targetVariable.id;
      varName = e.targetVariable.name;
      value = e.resultValue !== undefined ? e.resultValue : e.targetVariable.value;
    } else if (e.type === 'binaryOperation') {
      operator = e.operator;
      value = e.result.value;
      const leftPart = e.left.name ? `${e.left.name} (${JSON.stringify(e.left.value)})` : JSON.stringify(e.left.value);
      const rightPart = e.right.name ? `${e.right.name} (${JSON.stringify(e.right.value)})` : JSON.stringify(e.right.value);
      varName = `${leftPart} ${e.operator} ${rightPart}`;
    } else if (e.type === 'comparison') {
      objectId = e.expressionId || e.id;
      operator = e.operator;
      value = e.result.value;
      const leftPart = e.left.name ? `${e.left.name} (${JSON.stringify(e.left.value)})` : JSON.stringify(e.left.value);
      const rightPart = e.right.name ? `${e.right.name} (${JSON.stringify(e.right.value)})` : JSON.stringify(e.right.value);
      varName = `${leftPart} ${e.operator} ${rightPart}`;
    } else if (e.type === 'booleanOperation') {
      objectId = e.expressionId || e.id;
      operator = e.operator;
      value = e.result.value;
      varName = e.operands
        .map((op) =>
          op.skipped
            ? `[SKIP: ${op.expression || op.name || 'expr'}]`
            : `${op.name || op.expression || 'op'}=${JSON.stringify(op.value)}`
        )
        .join(` ${e.operator} `);
      outputSourceKind = e.shortCircuited ? 'short-circuited' : 'full-eval';
    } else if (e.type === 'conditionalStart') {
      objectId = e.conditionId;
      operator = 'decision';
      varName = e.headerText;
      value = `${e.branches.length} path${e.branches.length === 1 ? '' : 's'}`;
      outputSourceKind = `depth:${e.depth ?? 0}`;
    } else if (e.type === 'conditionEvaluate') {
      objectId = e.branchId;
      operator = e.branchKind;
      varName = e.conditionText;
      value = e.result;
      outputSourceKind = e.conditionId;
    } else if (e.type === 'branchEnter') {
      objectId = e.selectedBranchId;
      operator = e.selectedBranchKind;
      varName = e.selectedBranchLabel;
      value = true;
      outputSourceKind = `depth:${e.depth ?? 0}`;
    } else if (e.type === 'branchExit') {
      objectId = e.selectedBranchId || e.conditionId;
      operator = e.selectedBranchKind || '-';
      varName = e.reason;
      value = '-';
      outputSourceKind = e.conditionId;
    } else if (e.type === 'conditionalComplete') {
      objectId = e.conditionId;
      operator = e.selectedBranchKind || 'complete';
      varName = e.reason;
      value = e.selectedBranchKind ? 'taken' : 'bypass';
      outputSourceKind = e.conditionId;
    } else if (e.type === 'loopStart') {
      objectId = e.loopId;
      operator = e.loopKind;
      varName = e.headerText;
      value = e.totalIterations ?? 'while';
      outputSourceKind = e.loopVariable?.id ?? e.conditionText ?? '-';
    } else if (e.type === 'loopIterationStart') {
      objectId = e.loopVariable?.id ?? e.loopId;
      operator = `iter ${e.iterationNumber}${e.totalIterations !== null ? '/' + e.totalIterations : ''}`;
      varName = e.loopVariable?.name ?? '-';
      value = e.loopVariable?.value ?? '-';
      outputSourceKind = e.loopId;
    } else if (e.type === 'loopBreak') {
      objectId = e.loopId;
      operator = 'break';
      varName = e.loopVariable?.name ?? 'loop';
      value = e.loopVariable?.value ?? e.iterationNumber;
      outputSourceKind = `${e.nextExecutionTarget} (skip:${e.skippedSourceLines.length})`;
    } else if (e.type === 'loopContinue') {
      objectId = e.loopId;
      operator = 'continue';
      varName = e.loopVariable?.name ?? 'loop';
      value = e.loopVariable?.value ?? e.iterationNumber;
      outputSourceKind = `${e.nextExecutionTarget} (skip:${e.skippedSourceLines.length})`;
    } else if (e.type === 'loopIterationEnd') {
      objectId = e.loopId;
      operator =
        e.interruptedBy === 'continue'
          ? 'bypass_continue'
          : e.willContinue === null
          ? 'check_gate'
          : e.willContinue
          ? 'repeat'
          : 'exit';
      varName = e.loopVariable?.name ?? '-';
      value = e.loopVariable?.value ?? '-';
      outputSourceKind = e.interruptedBy === 'continue'
        ? `done:${e.iterationNumber} (${e.nextExecutionTarget ?? 'bypass'})`
        : `done:${e.iterationNumber}`;
    } else if (e.type === 'loopComplete') {
      objectId = e.loopId;
      operator = 'complete';
      varName = e.loopVariable?.name ?? e.terminationReason ?? '-';
      value = e.completedIterations;
      outputSourceKind = e.terminationReason || 'exit_path';
    } else if (e.type === 'output') {
      value = e.value;
      if (e.source) {
        if (e.source.kind === 'variable') {
          outputSourceKind = `variable: ${e.source.name}`;
          varName = e.source.name;
          objectId = e.source.id;
        } else if (e.source.kind === 'expression') {
          outputSourceKind = `expression: ${e.source.expression || 'expr'}`;
        } else {
          outputSourceKind = 'literal';
        }
      }
    }

    return { objectId, varName, value, operator, outputSourceKind };
  };

  return (
    <div
      id="semantic-debug-panel"
      className="absolute inset-0 z-30 bg-[#05070a]/95 backdrop-blur-md flex flex-col font-mono text-xs border-l border-[#162019] select-text"
    >
      {/* Panel Header */}
      <div className="h-10 px-4 border-b border-[#1a2b21] flex items-center justify-between bg-[#070b09] shrink-0">
        <div className="flex items-center gap-2">
          <Terminal className="w-3.5 h-3.5 text-[#00ff66]" />
          <span className="text-zinc-200 font-bold tracking-wider uppercase text-[11px]">
            Semantic Event Stream
          </span>
          <span className="text-[#3a5242]">//</span>
          <span className="text-[10px] text-[#00ff66] px-1.5 py-0.5 rounded-xs bg-[#00ff66]/10 border border-[#00ff66]/30">
            {events.length} {events.length === 1 ? 'EVENT' : 'EVENTS'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* View toggle */}
          <div className="flex items-center bg-[#0d1410] border border-[#1a2b21] rounded-xs p-0.5 text-[10px]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-2 py-0.5 rounded-xs transition-colors ${
                viewMode === 'table'
                  ? 'bg-[#00ff66]/20 text-[#00ff66] font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              TABLE
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`px-2 py-0.5 rounded-xs transition-colors ${
                viewMode === 'cards'
                  ? 'bg-[#00ff66]/20 text-[#00ff66] font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              CARDS
            </button>
            <button
              type="button"
              onClick={() => setViewMode('raw')}
              className={`px-2 py-0.5 rounded-xs transition-colors ${
                viewMode === 'raw'
                  ? 'bg-[#00ff66]/20 text-[#00ff66] font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              RAW JSON
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-2 py-1 text-[10px] text-zinc-300 hover:text-[#00ff66] bg-[#0d1410] hover:bg-[#121c16] border border-[#1a2b21] rounded-xs transition-colors"
            title="Copy Events JSON"
          >
            {copied ? <Check className="w-3 h-3 text-[#00ff66]" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'COPIED' : 'COPY'}</span>
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="text-zinc-400 hover:text-zinc-100 px-2 py-1 text-[10px] bg-[#0d1410] border border-[#1a2b21] rounded-xs transition-colors"
            >
              CLOSE [ESC]
            </button>
          )}
        </div>
      </div>

      {/* Content Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2.5 custom-scrollbar">
        {events.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-zinc-500 py-12">
            <Brackets className="w-8 h-8 text-[#1b2b20] mb-2" />
            <p className="text-zinc-400 font-semibold">// NO SEMANTIC EVENTS RECORDED</p>
            <p className="text-[11px] text-zinc-600 mt-1 max-w-xs">
              Execute Python code to capture semantic execution events.
            </p>
          </div>
        ) : viewMode === 'raw' ? (
          <pre className="p-3 bg-[#030504] border border-[#142017] rounded-xs text-[11px] text-[#00ff66] leading-relaxed whitespace-pre-wrap">
            {JSON.stringify(events, null, 2)}
          </pre>
        ) : viewMode === 'table' ? (
          <div className="overflow-x-auto border border-[#16241b] rounded-xs bg-[#070b08]">
            <table className="w-full text-left text-[11px] border-collapse">
              <thead>
                <tr className="border-b border-[#16241b] bg-[#0a100c] text-zinc-400">
                  <th className="py-2 px-3 font-semibold text-zinc-500">ORDER</th>
                  <th className="py-2 px-3 font-semibold text-zinc-500">LINE</th>
                  <th className="py-2 px-3 font-semibold">TYPE</th>
                  <th className="py-2 px-3 font-semibold">OBJECT ID</th>
                  <th className="py-2 px-3 font-semibold">VARIABLE NAME</th>
                  <th className="py-2 px-3 font-semibold">VALUE</th>
                  <th className="py-2 px-3 font-semibold">OPERATOR</th>
                  <th className="py-2 px-3 font-semibold">OUTPUT SOURCE KIND</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#131d16]">
                {events.map((event, idx) => {
                  const summary = getEventSummary(event);
                  return (
                    <tr
                      key={event.id || idx}
                      className={`transition-colors ${
                        idx === activeEventIndex
                          ? 'bg-[#00ff66]/10'
                          : 'hover:bg-[#0c140f]'
                      }`}
                    >
                      <td className="py-2 px-3 text-zinc-500 font-bold">#{event.order}</td>
                      <td className="py-2 px-3 text-zinc-400">L{event.sourceLine}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`px-1.5 py-0.5 rounded-xs border text-[10px] font-semibold uppercase tracking-wider ${getBadgeColor(
                            event.type
                          )}`}
                        >
                          {event.type}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-zinc-400 font-mono text-[10px]">{summary.objectId}</td>
                      <td className="py-2 px-3 text-[#00ff66] font-medium">{summary.varName}</td>
                      <td className="py-2 px-3 text-amber-300 font-mono">
                        {summary.value === null
                          ? 'null'
                          : typeof summary.value === 'object'
                          ? JSON.stringify(summary.value)
                          : String(summary.value)}
                      </td>
                      <td className="py-2 px-3 text-[#facc15] font-bold">{summary.operator}</td>
                      <td className="py-2 px-3 text-pink-400 font-mono text-[10px]">
                        {summary.outputSourceKind}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          events.map((event, idx) => (
            <div
              key={event.id || idx}
              className="p-3 rounded-xs bg-[#070b08] border border-[#16241b] hover:border-[#22392b] transition-colors"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className="text-zinc-500 font-bold text-[10px]">#{event.order}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-xs border text-[10px] font-semibold uppercase tracking-wider ${getBadgeColor(
                      event.type
                    )}`}
                  >
                    {event.type}
                  </span>
                </div>
                <span className="text-zinc-500 text-[10px]">line {event.sourceLine}</span>
              </div>

              {/* Event Specific Body */}
              {event.type === 'variableCreate' && (
                <div className="text-zinc-200 text-xs flex items-center gap-2">
                  <span className="text-[#00ff66] font-semibold">{event.variable.name}</span>
                  <span className="text-zinc-500">=</span>
                  <span className="text-amber-300 font-mono">
                    {JSON.stringify(event.variable.value)}
                  </span>
                  <span className="text-zinc-600 text-[10px] ml-auto">
                    ({event.variable.id})
                  </span>
                </div>
              )}

              {event.type === 'assignment' && (
                <div className="text-zinc-200 text-xs flex items-center gap-2 flex-wrap">
                  <span className="text-[#38bdf8] font-semibold">
                    {event.targetVariable.name}
                  </span>
                  <span className="text-zinc-500">=</span>
                  {event.sourceVariable ? (
                    <>
                      <span className="text-zinc-300">{event.sourceVariable.name}</span>
                      <span className="text-zinc-500">
                        ({JSON.stringify(event.sourceVariable.value)})
                      </span>
                    </>
                  ) : (
                    <span className="text-amber-300 font-mono">
                      {JSON.stringify(event.resultValue ?? event.targetVariable.value)}
                    </span>
                  )}
                  {event.previousValue !== undefined && (
                    <span className="text-zinc-500 text-[10px]">
                      (prev: {JSON.stringify(event.previousValue)})
                    </span>
                  )}
                  <span className="text-zinc-600 text-[10px] ml-auto">
                    ({event.targetVariable.id})
                  </span>
                </div>
              )}

              {event.type === 'binaryOperation' && (
                <div className="text-zinc-200 text-xs flex items-center gap-2 flex-wrap">
                  <span className="text-zinc-300">
                    {event.left.name ? (
                      <span className="text-[#00ff66] font-medium">{event.left.name}</span>
                    ) : null}
                    <span className="text-amber-300 ml-1">
                      {JSON.stringify(event.left.value)}
                    </span>
                  </span>
                  <span className="text-[#facc15] font-bold">{event.operator}</span>
                  <span className="text-zinc-300">
                    {event.right.name ? (
                      <span className="text-[#00ff66] font-medium">{event.right.name}</span>
                    ) : null}
                    <span className="text-amber-300 ml-1">
                      {JSON.stringify(event.right.value)}
                    </span>
                  </span>
                  <span className="text-zinc-500">→</span>
                  <span className="text-[#00ff66] font-bold font-mono">
                    {JSON.stringify(event.result.value)}
                  </span>
                </div>
              )}

              {event.type === 'comparison' && (
                <div className="text-zinc-200 text-xs flex items-center gap-2 flex-wrap">
                  <span className="text-zinc-300">
                    {event.left.name && (
                      <span className="text-[#00ff66] font-medium mr-1">{event.left.name}</span>
                    )}
                    <span className="text-amber-300">{JSON.stringify(event.left.value)}</span>
                  </span>
                  <span className="text-cyan-300 font-bold">{event.operator}</span>
                  <span className="text-zinc-300">
                    {event.right.name && (
                      <span className="text-[#00ff66] font-medium mr-1">{event.right.name}</span>
                    )}
                    <span className="text-amber-300">{JSON.stringify(event.right.value)}</span>
                  </span>
                  <span className="text-zinc-500">→</span>
                  <span
                    className={`font-bold font-mono ${
                      event.result.value ? 'text-[#00ff66]' : 'text-rose-400'
                    }`}
                  >
                    {event.result.value ? 'True' : 'False'}
                  </span>
                </div>
              )}

              {event.type === 'booleanOperation' && (
                <div className="text-zinc-200 text-xs flex items-center gap-2 flex-wrap">
                  <span className="text-purple-300 font-bold uppercase">{event.operator}</span>
                  <span className="text-zinc-400">
                    [
                    {event.operands
                      .map((op) =>
                        op.skipped
                          ? `${op.expression || op.name || 'op'}: SKIPPED`
                          : `${op.name || op.expression || 'op'}=${JSON.stringify(op.value)}`
                      )
                      .join(', ')}
                    ]
                  </span>
                  <span className="text-zinc-500">→</span>
                  <span className="text-amber-300 font-bold font-mono">
                    {JSON.stringify(event.result.value)}
                  </span>
                  {event.shortCircuited && (
                    <span className="text-yellow-300 text-[10px] px-1 rounded-xs bg-yellow-400/10 border border-yellow-400/30">
                      SHORT-CIRCUITED
                    </span>
                  )}
                </div>
              )}

              {(event.type === 'conditionalStart' ||
                event.type === 'conditionEvaluate' ||
                event.type === 'branchEnter' ||
                event.type === 'branchExit' ||
                event.type === 'conditionalComplete') && (
                <div className="text-zinc-200 text-xs flex items-center gap-2 flex-wrap">
                  {event.type === 'conditionalStart' && (
                    <>
                      <span className="text-[#00ff66] font-bold">DECISION</span>
                      <span className="text-zinc-200">{event.headerText}</span>
                      <span className="text-zinc-500 text-[10px]">
                        ({event.branches.length} {event.branches.length === 1 ? 'path' : 'paths'})
                      </span>
                    </>
                  )}
                  {event.type === 'conditionEvaluate' && (
                    <>
                      <span className="text-emerald-300 font-bold uppercase">
                        {event.branchKind}
                      </span>
                      <span className="text-zinc-300">{event.conditionText}</span>
                      <span className="text-zinc-500">→</span>
                      <span
                        className={`font-bold ${
                          event.result ? 'text-[#00ff66]' : 'text-rose-400'
                        }`}
                      >
                        {event.result ? 'True' : 'False'}
                      </span>
                    </>
                  )}
                  {event.type === 'branchEnter' && (
                    <>
                      <span className="text-[#00ff66] font-bold">ENTER</span>
                      <span className="text-zinc-200">{event.selectedBranchLabel}</span>
                    </>
                  )}
                  {event.type === 'branchExit' && (
                    <>
                      <span className="text-zinc-400 font-bold">EXIT</span>
                      <span className="text-zinc-300">{event.reason}</span>
                    </>
                  )}
                  {event.type === 'conditionalComplete' && (
                    <>
                      <span className="text-cyan-300 font-bold">COMPLETE</span>
                      <span className="text-zinc-300">{event.reason}</span>
                    </>
                  )}
                </div>
              )}

              {(event.type === 'loopStart' ||
                event.type === 'loopIterationStart' ||
                event.type === 'loopIterationEnd' ||
                event.type === 'loopBreak' ||
                event.type === 'loopContinue' ||
                event.type === 'loopComplete') && (
                <div className="text-zinc-200 text-xs flex items-center gap-2 flex-wrap">
                  {event.type === 'loopStart' && (
                    <>
                      <span className="text-cyan-300 font-bold">LOOP START</span>
                      <span className="text-zinc-200">{event.headerText}</span>
                      {event.totalIterations !== null && (
                        <span className="text-amber-300 text-[10px]">
                          ({event.totalIterations} iterations)
                        </span>
                      )}
                    </>
                  )}
                  {event.type === 'loopIterationStart' && (
                    <>
                      <span className="text-[#00ff66] font-bold">
                        JOURNEY {event.iterationNumber}
                        {event.totalIterations !== null ? `/${event.totalIterations}` : ''}
                      </span>
                      {event.loopVariable && (
                        <>
                          <span className="text-zinc-300">{event.loopVariable.name} =</span>
                          <span className="text-amber-300 font-mono">
                            {JSON.stringify(event.loopVariable.value)}
                          </span>
                        </>
                      )}
                    </>
                  )}
                  {event.type === 'loopBreak' && (
                    <>
                      <span className="text-rose-400 font-bold">BREAK</span>
                      <span className="text-zinc-300">
                        stopped at journey {event.iterationNumber} → {event.nextExecutionTarget}
                      </span>
                      {event.skippedSourceLines.length > 0 && (
                        <span className="text-zinc-500 text-[10px]">
                          (skipped L{event.skippedSourceLines.join(', L')})
                        </span>
                      )}
                    </>
                  )}
                  {event.type === 'loopContinue' && (
                    <>
                      <span className="text-cyan-300 font-bold">CONTINUE</span>
                      <span className="text-zinc-300">
                        bypass rest of journey {event.iterationNumber} → {event.nextExecutionTarget}
                      </span>
                      {event.skippedSourceLines.length > 0 && (
                        <span className="text-zinc-500 text-[10px]">
                          (skipped L{event.skippedSourceLines.join(', L')})
                        </span>
                      )}
                    </>
                  )}
                  {event.type === 'loopIterationEnd' && (
                    <>
                      <span className="text-sky-300 font-bold">
                        {event.interruptedBy === 'continue' ? 'BYPASS END' : 'GATE CHECK'}
                      </span>
                      <span className="text-zinc-300">
                        after journey {event.iterationNumber} →{' '}
                        {event.interruptedBy === 'continue'
                          ? event.nextExecutionTarget === 'condition_check'
                            ? 'RECHECK CONDITION'
                            : 'NEXT ITERATION'
                          : event.willContinue === null
                          ? 'RETURN TO GATE'
                          : event.willContinue
                          ? 'CONTINUE'
                          : 'EXIT'}
                      </span>
                    </>
                  )}
                  {event.type === 'loopComplete' && (
                    <>
                      <span
                        className={`font-bold ${
                          event.terminationReason === 'break' ? 'text-rose-400' : 'text-cyan-300'
                        }`}
                      >
                        {event.terminationReason === 'break' ? 'LOOP STOPPED (BREAK)' : 'LOOP COMPLETE'}
                      </span>
                      <span className="text-zinc-300">
                        {event.completedIterations} completed
                      </span>
                    </>
                  )}
                </div>
              )}

              {event.type === 'output' && (
                <div className="text-zinc-200 text-xs flex items-center gap-2 flex-wrap">
                  <span className="text-zinc-400 text-[11px]">PRINT:</span>
                  {event.source?.kind === 'variable' && (
                    <span className="text-[#00ff66] font-medium">
                      variable [{event.source.name}] (val:{' '}
                      <span className="text-amber-300">{JSON.stringify(event.value)}</span>)
                    </span>
                  )}
                  {event.source?.kind === 'expression' && (
                    <span className="text-pink-400 font-medium">
                      expression [{event.source.expression || 'expr'}] →{' '}
                      <span className="text-amber-300">{JSON.stringify(event.value)}</span>
                    </span>
                  )}
                  {event.source?.kind === 'literal' && (
                    <span className="text-amber-300 font-mono">
                      literal [{JSON.stringify(event.value)}]
                    </span>
                  )}
                  {!event.source && (
                    <span className="text-amber-300 font-mono">
                      {JSON.stringify(event.value)}
                    </span>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
