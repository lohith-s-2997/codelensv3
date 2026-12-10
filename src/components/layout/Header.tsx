import React from 'react';
import { Play, Layers, Box, Terminal, Cpu, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { VisualizationMode, EngineStatus } from '../../types';

interface HeaderProps {
  mode: VisualizationMode;
  onModeChange: (mode: VisualizationMode) => void;
  onRun: () => void;
  isRunning?: boolean;
  engineStatus?: EngineStatus;
  engineMessage?: string;
}

export const Header: React.FC<HeaderProps> = ({
  mode,
  onModeChange,
  onRun,
  isRunning = false,
  engineStatus = 'ready',
  engineMessage = 'ENGINE READY',
}) => {
  const isEngineLoading = engineStatus === 'loading';
  const isEngineRunning = isRunning || engineStatus === 'running';

  const getRunButtonText = () => {
    if (isEngineLoading) return 'INITIALIZING...';
    if (isEngineRunning) return 'RUNNING...';
    if (engineStatus === 'success') return 'SUCCESS // RUN';
    if (engineStatus === 'error') return 'ERROR // RETRY';
    return 'RUN // EXEC';
  };
  return (
    <header
      id="codelens-header"
      className="h-13 px-4 bg-[#07090b] border-b border-[#162019] flex items-center justify-between shrink-0 select-none z-20 relative"
    >
      {/* Top subtle technical edge accent */}
      <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-[#00ff66]/40 to-transparent pointer-events-none" />

      {/* Brand Logo & Title */}
      <div className="flex items-center gap-4" id="header-brand">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-sm bg-[#0a0e0c] border border-[#00ff66]/40 flex items-center justify-center text-[#00ff66] shadow-[0_0_8px_rgba(0,255,102,0.15)]">
            <Box className="w-4 h-4 stroke-[2]" />
          </div>
          <div className="flex items-baseline gap-2 font-mono">
            <span className="font-bold text-sm tracking-widest text-zinc-100 flex items-center">
              CODELENS<span className="text-[#00ff66] font-extrabold animate-terminal-blink">_</span>
            </span>
            <span className="text-[10px] text-[#4d6b56] tracking-wider hidden sm:inline">
              // SYSTEM
            </span>
          </div>
        </div>

        {/* Language Selector Pill */}
        <div
          id="header-language-pill"
          className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-sm bg-[#0c100e] border border-[#1a2820] text-zinc-400 font-mono text-xs"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#00ff66] shadow-[0_0_4px_#00ff66]" />
          <span className="text-zinc-300 font-medium text-[11px] tracking-wide">PYTHON 3.11</span>
          <span className="text-[10px] text-[#facc15] bg-[#facc15]/10 px-1 py-0.2 rounded-xs border border-[#facc15]/20 font-mono">
            ACTIVE
          </span>
        </div>
      </div>

      {/* Center / Mode Switcher */}
      <div className="flex items-center gap-2" id="header-mode-switch-wrapper">
        <div className="flex items-center p-0.5 bg-[#090d0b] border border-[#18261e] rounded-sm text-xs font-mono">
          <button
            type="button"
            id="mode-switch-3d"
            onClick={() => onModeChange('3d')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-xs font-medium transition-all ${
              mode === '3d'
                ? 'bg-[#101813] text-[#00ff66] border border-[#00ff66]/50 shadow-[0_0_8px_rgba(0,255,102,0.2)]'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#0c120e]'
            }`}
            title="Switch to 3D Spatial View"
          >
            <Box className="w-3.5 h-3.5" />
            <span className="tracking-wider text-[11px]">3D SPATIAL</span>
          </button>

          <button
            type="button"
            id="mode-switch-2d"
            onClick={() => onModeChange('2d')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-xs font-medium transition-all ${
              mode === '2d'
                ? 'bg-[#101813] text-[#00ff66] border border-[#00ff66]/50 shadow-[0_0_8px_rgba(0,255,102,0.2)]'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#0c120e]'
            }`}
            title="Switch to 2D Planar View"
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="tracking-wider text-[11px]">2D PLANAR</span>
          </button>
        </div>
      </div>

      {/* Right Controls: System Status & Hacker Run Button */}
      <div className="flex items-center gap-3.5" id="header-actions">
        {/* System Telemetry Status */}
        <div className="hidden lg:flex items-center gap-2 text-[11px] font-mono text-zinc-400 px-2.5 py-1 rounded-sm bg-[#090d0b] border border-[#18261e]">
          <span className="relative flex h-2 w-2">
            {isEngineRunning ? (
              <>
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#00ff66] opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#00ff66]" />
              </>
            ) : isEngineLoading ? (
              <>
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#facc15] opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#facc15]" />
              </>
            ) : engineStatus === 'error' ? (
              <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
            ) : (
              <>
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#00ff66] opacity-40" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#00ff66]" />
              </>
            )}
          </span>
          <span className="text-zinc-300">
            ENGINE:{' '}
            <span
              className={
                isEngineLoading
                  ? 'text-[#facc15]'
                  : engineStatus === 'error'
                  ? 'text-rose-400'
                  : 'text-[#00ff66]'
              }
            >
              {engineMessage}
            </span>
          </span>
        </div>

        {/* Hacker RUN Button */}
        <button
          type="button"
          id="btn-run-code"
          onClick={onRun}
          disabled={isEngineLoading || isEngineRunning}
          className={`group relative flex items-center gap-2 px-4 py-1.5 rounded-sm text-xs font-mono font-semibold tracking-wider bg-[#060807] border transition-all duration-150 overflow-hidden shadow-[0_0_8px_rgba(0,255,102,0.15)] ${
            isEngineLoading || isEngineRunning
              ? 'border-zinc-700 text-zinc-400 opacity-70 cursor-not-allowed'
              : engineStatus === 'error'
              ? 'border-rose-500/80 text-rose-300 hover:border-rose-400 hover:shadow-[0_0_14px_rgba(244,63,94,0.4)] cursor-pointer'
              : 'border-[#00ff66]/80 text-[#00ff66] hover:border-[#00ff66] hover:shadow-[0_0_14px_rgba(0,255,102,0.4)] cursor-pointer active:scale-[0.98]'
          }`}
        >
          {/* Subtle neon yellow sweep indicator on hover */}
          <div className="absolute top-0 left-0 w-[2px] h-full bg-[#facc15] opacity-0 group-hover:opacity-100 transition-opacity" />
          <div className="absolute bottom-0 right-0 w-1 h-1 bg-[#facc15] opacity-0 group-hover:opacity-100 transition-opacity" />

          {isEngineLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#facc15]" />
          ) : isEngineRunning ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00ff66]" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current text-[#00ff66] group-hover:scale-110 transition-transform" />
          )}

          <span>{getRunButtonText()}</span>

          <span className="text-[10px] text-[#facc15] opacity-75 group-hover:opacity-100 transition-opacity font-mono">
            ▶
          </span>
        </button>
      </div>
    </header>
  );
};
