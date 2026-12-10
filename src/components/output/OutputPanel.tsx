import React from 'react';
import { Terminal, Trash2, ChevronDown, ChevronUp } from 'lucide-react';
import { OutputLogItem } from '../../types';

interface OutputPanelProps {
  logs: OutputLogItem[];
  onClearLogs?: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const OutputPanel: React.FC<OutputPanelProps> = ({
  logs,
  onClearLogs,
  isCollapsed = false,
  onToggleCollapse,
}) => {
  const scrollRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs]);

  return (
    <div
      id="program-output-panel"
      className="flex flex-col bg-[#05070a] border-t border-[#162019] select-none transition-all duration-150 shrink-0 font-mono relative"
      style={{ height: isCollapsed ? '32px' : '160px' }}
    >
      {/* Top thin technical accent line */}
      <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-[#00ff66]/30 to-transparent pointer-events-none" />

      {/* Output Panel Header */}
      <div
        id="output-panel-header"
        className="h-8 px-3 bg-[#080c0f] border-b border-[#162019] flex items-center justify-between text-xs shrink-0"
      >
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 rounded-xs bg-[#0b100d] border border-[#1b2b20] flex items-center justify-center text-[#00ff66]">
            <Terminal className="w-2.5 h-2.5" />
          </div>
          <span className="font-semibold text-zinc-200 text-[11px] tracking-wider uppercase">
            RUNTIME OUTPUT <span className="text-[#4d6b56] font-normal">// TERMINAL</span>
          </span>
          <span className="text-[10px] text-[#00ff66] px-1.5 py-0.2 rounded-xs bg-[#09120c] border border-[#162d1d] ml-1">
            STDOUT
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {onClearLogs && (
            <button
              type="button"
              onClick={onClearLogs}
              id="btn-clear-output"
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-zinc-400 hover:text-[#facc15] hover:bg-[#12160e] border border-transparent hover:border-[#facc15]/30 transition-colors text-[10px]"
              title="Clear terminal buffer"
            >
              <Trash2 className="w-3 h-3" />
              <span>CLEAR</span>
            </button>
          )}

          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              id="btn-toggle-output"
              className="p-1 rounded-xs text-zinc-400 hover:text-[#00ff66] hover:bg-[#0d1410] border border-transparent hover:border-[#00ff66]/30 transition-colors"
              title={isCollapsed ? 'Expand Terminal' : 'Collapse Terminal'}
            >
              {isCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Terminal Console Stream Area */}
      {!isCollapsed && (
        <div
          id="output-log-container"
          ref={scrollRef}
          className="flex-1 overflow-auto p-3 text-xs leading-relaxed space-y-1 select-text bg-[#05070a]"
        >
          {logs.length === 0 ? (
            <div className="text-[#4b6354] italic text-[11px] flex items-center gap-2">
              <span className="text-[#00ff66] font-bold">&gt;</span>
              <span>// No runtime data. Waiting for execution trigger.</span>
            </div>
          ) : (
            logs.map((log) => (
              <div key={log.id} className="flex items-start gap-2.5 font-mono text-xs">
                <span className="text-[#3a4f42] text-[10px] shrink-0 select-none pt-0.5">
                  [{log.timestamp}]
                </span>
                <span className="text-[#00ff66]/70 select-none font-bold text-[11px] pt-0.5">
                  &gt;
                </span>
                <span
                  className={
                    log.type === 'stderr'
                      ? 'text-rose-400 font-mono whitespace-pre-wrap'
                      : log.type === 'system'
                      ? 'text-[#00ff66] font-medium font-mono'
                      : 'text-zinc-100 font-mono whitespace-pre-wrap'
                  }
                >
                  {log.text}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
