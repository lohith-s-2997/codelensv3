import React from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  Gauge,
  Activity,
  Code,
} from 'lucide-react';
import {
  SemanticTimelineState,
  PlaybackSpeed,
} from '../../types/visualization';
import { formatVisualValue } from '../../utils/formatVisualValue';

interface PlaybackBarProps {
  timelineState: SemanticTimelineState;
  onPlay: () => void;
  onPause: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onBack: () => void;
  onRestart: () => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
}

const SPEED_OPTIONS: PlaybackSpeed[] = [0.5, 1, 1.5, 2];

const OP_LABELS: Record<string, { tag: string; symbol: string }> = {
  '+': { tag: 'ADD', symbol: '+' },
  '-': { tag: 'SUB', symbol: '-' },
  '*': { tag: 'MUL', symbol: '×' },
  '/': { tag: 'DIV', symbol: '÷' },
};

export const PlaybackBar: React.FC<PlaybackBarProps> = ({
  timelineState,
  onPlay,
  onPause,
  onTogglePlay,
  onNext,
  onBack,
  onRestart,
  onSpeedChange,
}) => {
  const {
    eventIndex,
    totalEvents,
    currentEvent,
    status,
    speed,
    activeSourceLine,
  } = timelineState;

  const isPlaying = status === 'playing';
  const hasEvents = totalEvents > 0;

  const getEventBadgeText = () => {
    if (!currentEvent) return 'STANDBY';
    switch (currentEvent.type) {
      case 'variableCreate':
        return `ALLOC: ${currentEvent.variable.name} = ${formatVisualValue(currentEvent.variable.value)}`;
      case 'binaryOperation': {
        const opInfo = OP_LABELS[currentEvent.operator] || {
          tag: 'OP',
          symbol: currentEvent.operator,
        };
        const leftLabel =
          currentEvent.left.name || formatVisualValue(currentEvent.left.value);
        const rightLabel =
          currentEvent.right.name || formatVisualValue(currentEvent.right.value);
        return `${opInfo.tag}: ${leftLabel} ${opInfo.symbol} ${rightLabel} → ${formatVisualValue(
          currentEvent.result.value
        )}`;
      }
      case 'assignment': {
        const val =
          currentEvent.resultValue !== undefined
            ? currentEvent.resultValue
            : currentEvent.targetVariable.value;
        return `ASSIGN: ${currentEvent.targetVariable.name} = ${formatVisualValue(val)}`;
      }
      case 'comparison': {
        const leftLabel =
          currentEvent.left.name || formatVisualValue(currentEvent.left.value);
        const rightLabel =
          currentEvent.right.name || formatVisualValue(currentEvent.right.value);
        return `CMP: ${leftLabel} ${currentEvent.operator} ${rightLabel} → ${
          currentEvent.result.value ? 'True' : 'False'
        }`;
      }
      case 'booleanOperation': {
        const scTag = currentEvent.shortCircuited ? ' [SC]' : '';
        return `BOOL(${currentEvent.operator.toUpperCase()})${scTag}: → ${formatVisualValue(
          currentEvent.result.value
        )}`;
      }
      case 'conditionalStart':
        return `DECISION: ${currentEvent.headerText}`;
      case 'conditionEvaluate':
        return `${currentEvent.branchKind.toUpperCase()}: ${currentEvent.conditionText} → ${
          currentEvent.result ? 'True' : 'False'
        }`;
      case 'branchEnter':
        return `ENTER: ${currentEvent.selectedBranchLabel}`;
      case 'branchExit':
        return currentEvent.reason === 'branch_completed'
          ? `EXIT: ${currentEvent.selectedBranchKind?.toUpperCase() || 'BRANCH'}`
          : 'COND: NO MATCH';
      case 'conditionalComplete':
        return currentEvent.reason === 'branch_completed'
          ? `DECISION DONE: ${currentEvent.selectedBranchKind?.toUpperCase() || 'BRANCH'}`
          : 'DECISION DONE: BYPASSED';
      case 'loopStart':
        return currentEvent.loopKind === 'while'
          ? `WHILE: ${currentEvent.headerText}`
          : `LOOP: ${currentEvent.headerText}`;
      case 'loopIterationStart': {
        const total = currentEvent.totalIterations;
        const journey = total !== null ? `${currentEvent.iterationNumber}/${total}` : `${currentEvent.iterationNumber}`;
        const varSuffix = currentEvent.loopVariable
          ? ` · ${currentEvent.loopVariable.name}=${formatVisualValue(currentEvent.loopVariable.value)}`
          : ' · TRUE PATH';
        return `JOURNEY ${journey}${varSuffix}`;
      }
      case 'loopBreak':
        return `BREAK: Stopped at iter ${currentEvent.iterationNumber}`;
      case 'loopContinue':
        return `CONTINUE: Skip rest (iter ${currentEvent.iterationNumber})`;
      case 'loopIterationEnd': {
        const total = currentEvent.totalIterations;
        const journey = total !== null ? `${currentEvent.iterationNumber}/${total}` : `${currentEvent.iterationNumber}`;
        if (currentEvent.interruptedBy === 'continue') {
          return currentEvent.nextExecutionTarget === 'condition_check'
            ? `BYPASS ${journey} → CONDITION`
            : `BYPASS ${journey} → NEXT`;
        }
        if (currentEvent.willContinue === null) {
          return `RETURN ${journey} → GATE`;
        }
        return currentEvent.willContinue
          ? `GATE ${journey} → REPEAT`
          : `GATE ${journey} → EXIT`;
      }
      case 'loopComplete':
        return currentEvent.terminationReason === 'break'
          ? `LOOP BROKEN (${currentEvent.completedIterations})`
          : `LOOP COMPLETE (${currentEvent.completedIterations})`;
      case 'output':
        return `OUTPUT: ${formatVisualValue(currentEvent.value)}`;
      default:
        return 'EVENT';
    }
  };

  return (
    <div
      id="semantic-playback-bar"
      className="flex items-center justify-between gap-3 px-3 py-1.5 bg-[#070b09]/95 border border-[#1a2b21] backdrop-blur-md rounded-sm font-mono text-xs text-zinc-300 shadow-[0_4px_20px_rgba(0,0,0,0.6)] z-20 pointer-events-auto"
    >
      {/* Left: Step & Event telemetry */}
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-xs bg-[#0b130e] border border-[#1a2e21] text-[10px] text-zinc-400">
          <Activity className="w-3 h-3 text-[#00ff66]" />
          <span className="font-semibold text-zinc-200">
            STEP {hasEvents ? eventIndex + 1 : 0}/{totalEvents}
          </span>
        </div>

        {activeSourceLine !== null && (
          <div className="hidden sm:flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-[#00ff66]/10 border border-[#00ff66]/30 text-[10px] text-[#00ff66]">
            <Code className="w-2.5 h-2.5" />
            <span>LN {activeSourceLine}</span>
          </div>
        )}

        <div className="hidden md:flex items-center px-2 py-0.5 rounded-xs bg-[#0a100d] border border-[#16251b] text-[10px] text-[#86efac] max-w-[220px] truncate">
          <span className="truncate">{getEventBadgeText()}</span>
        </div>
      </div>

      {/* Center: Playback Controls */}
      <div className="flex items-center gap-1">
        {/* RESTART */}
        <button
          type="button"
          id="btn-playback-restart"
          onClick={onRestart}
          disabled={!hasEvents}
          className="p-1 rounded-xs hover:bg-[#0f1d14] hover:text-[#00ff66] text-zinc-400 disabled:opacity-40 disabled:hover:bg-transparent transition-colors cursor-pointer"
          title="Restart program visualization (Reset to Step 1)"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        {/* BACK */}
        <button
          type="button"
          id="btn-playback-back"
          onClick={onBack}
          disabled={!hasEvents || eventIndex <= 0}
          className="p-1 rounded-xs hover:bg-[#0f1d14] hover:text-[#00ff66] text-zinc-400 disabled:opacity-40 disabled:hover:bg-transparent transition-colors cursor-pointer"
          title="Step Back to previous semantic state"
        >
          <SkipBack className="w-3.5 h-3.5" />
        </button>

        {/* PLAY / PAUSE */}
        <button
          type="button"
          id="btn-playback-toggle-play"
          onClick={onTogglePlay}
          disabled={!hasEvents}
          className={`flex items-center justify-center w-7 h-7 rounded-xs border transition-all cursor-pointer ${
            isPlaying
              ? 'bg-[#00ff66]/20 border-[#00ff66] text-[#00ff66] shadow-[0_0_10px_rgba(0,255,102,0.3)]'
              : 'bg-[#0f1d14] border-[#1f3728] text-zinc-200 hover:border-[#00ff66]/60 hover:text-[#00ff66]'
          } disabled:opacity-40 disabled:cursor-not-allowed`}
          title={isPlaying ? 'Pause timeline' : 'Play timeline'}
        >
          {isPlaying ? (
            <Pause className="w-3.5 h-3.5 fill-current" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          )}
        </button>

        {/* NEXT */}
        <button
          type="button"
          id="btn-playback-next"
          onClick={onNext}
          disabled={!hasEvents || (eventIndex >= totalEvents - 1 && status === 'complete')}
          className="p-1 rounded-xs hover:bg-[#0f1d14] hover:text-[#00ff66] text-zinc-400 disabled:opacity-40 disabled:hover:bg-transparent transition-colors cursor-pointer"
          title="Step Next to next semantic operation"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Right: Speed control & status */}
      <div className="flex items-center gap-1.5">
        <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-[#0b130e] border border-[#1a2e21]">
          <Gauge className="w-3 h-3 text-[#facc15]" />
          <div className="flex items-center gap-0.5">
            {SPEED_OPTIONS.map((s) => (
              <button
                key={s}
                type="button"
                id={`btn-speed-${s}x`}
                onClick={() => onSpeedChange(s)}
                className={`px-1 py-0.2 rounded-xs text-[10px] font-semibold transition-colors cursor-pointer ${
                  speed === s
                    ? 'bg-[#00ff66]/25 text-[#00ff66] border border-[#00ff66]/50'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title={`Playback Speed ${s}x`}
              >
                {s}x
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
