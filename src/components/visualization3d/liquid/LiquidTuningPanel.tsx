import React, { useState } from 'react';
import { Sliders, RotateCcw, ChevronDown, ChevronUp, Eye, EyeOff } from 'lucide-react';
import { LiquidTuningConfig, DEFAULT_LIQUID_TUNING } from '../motion/types';

export interface LiquidTuningPanelProps {
  tuning: LiquidTuningConfig;
  onChange: (tuning: LiquidTuningConfig) => void;
  onReset: () => void;
}

interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
}

const SliderControl: React.FC<SliderControlProps> = ({
  label,
  value,
  min,
  max,
  step,
  onChange,
}) => (
  <div className="flex flex-col gap-1 text-xs">
    <div className="flex justify-between items-center text-zinc-400 font-mono">
      <span>{label}</span>
      <span className="text-emerald-400 font-medium">{value.toFixed(step < 0.01 ? 3 : 2)}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="w-full h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500 focus:outline-none"
    />
  </div>
);

export const LiquidTuningPanel: React.FC<LiquidTuningPanelProps> = ({
  tuning,
  onChange,
  onReset,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  // In production builds, hide by default or keep minimal
  const updateField = (key: keyof LiquidTuningConfig, val: number) => {
    onChange({
      ...tuning,
      [key]: val,
    });
  };

  return (
    <div className="absolute top-14 right-3 z-30 flex flex-col items-end">
      {/* Discreet Toggle Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded bg-zinc-900/90 hover:bg-zinc-800 text-zinc-400 hover:text-emerald-400 border border-zinc-800/80 shadow-md backdrop-blur transition-colors"
        title="Toggle Liquid Physics Tuning Panel"
      >
        <Sliders className="w-3.5 h-3.5 text-emerald-400" />
        <span>Tuning</span>
        {isOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
      </button>

      {/* Expanded Control Drawer */}
      {isOpen && (
        <div className="mt-2 w-72 max-h-[75vh] overflow-y-auto p-3.5 rounded-lg bg-zinc-950/95 border border-zinc-800/90 shadow-2xl backdrop-blur text-zinc-300 font-mono text-xs flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2">
            <span className="font-semibold text-emerald-400 text-[11px] tracking-wider uppercase">
              Liquid Physics & Optics
            </span>
            <button
              onClick={onReset}
              className="flex items-center gap-1 text-[10px] text-zinc-400 hover:text-zinc-200 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 transition-colors"
              title="Reset to physical defaults"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              Reset
            </button>
          </div>

          {/* Section: Fluid Mechanics */}
          <div className="space-y-2.5">
            <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold">
              Fluid Mechanics
            </span>
            <SliderControl
              label="Surface Tension"
              value={tuning.surfaceTension}
              min={0.1}
              max={2.0}
              step={0.05}
              onChange={(v) => updateField('surfaceTension', v)}
            />
            <SliderControl
              label="Viscosity"
              value={tuning.viscosity}
              min={0.1}
              max={2.0}
              step={0.05}
              onChange={(v) => updateField('viscosity', v)}
            />
            <SliderControl
              label="Merge Smoothness (k)"
              value={tuning.mergeSmoothness}
              min={0.2}
              max={2.0}
              step={0.05}
              onChange={(v) => updateField('mergeSmoothness', v)}
            />
            <SliderControl
              label="Neck Radius"
              value={tuning.neckRadius}
              min={0.2}
              max={1.5}
              step={0.05}
              onChange={(v) => updateField('neckRadius', v)}
            />
            <SliderControl
              label="Attraction Strength"
              value={tuning.attractionStrength}
              min={0.2}
              max={2.0}
              step={0.05}
              onChange={(v) => updateField('attractionStrength', v)}
            />
          </div>

          {/* Section: Post-Merge Harmonic Dynamics */}
          <div className="space-y-2.5 pt-1 border-t border-zinc-800/60">
            <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold">
              Post-Merge Oscillation
            </span>
            <SliderControl
              label="Osc. Amplitude"
              value={tuning.oscillationAmplitude}
              min={0.0}
              max={0.35}
              step={0.01}
              onChange={(v) => updateField('oscillationAmplitude', v)}
            />
            <SliderControl
              label="Osc. Frequency"
              value={tuning.oscillationFrequency}
              min={1.0}
              max={8.0}
              step={0.1}
              onChange={(v) => updateField('oscillationFrequency', v)}
            />
            <SliderControl
              label="Damping Rate"
              value={tuning.damping}
              min={1.0}
              max={10.0}
              step={0.2}
              onChange={(v) => updateField('damping', v)}
            />
          </div>

          {/* Section: Shading & Optics */}
          <div className="space-y-2.5 pt-1 border-t border-zinc-800/60">
            <span className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold">
              Material Optics
            </span>
            <SliderControl
              label="Fresnel Strength"
              value={tuning.fresnelStrength}
              min={0.2}
              max={2.5}
              step={0.05}
              onChange={(v) => updateField('fresnelStrength', v)}
            />
            <SliderControl
              label="Transmission"
              value={tuning.transmission}
              min={0.2}
              max={1.0}
              step={0.02}
              onChange={(v) => updateField('transmission', v)}
            />
            <SliderControl
              label="IOR (Refraction Index)"
              value={tuning.ior}
              min={1.0}
              max={1.8}
              step={0.01}
              onChange={(v) => updateField('ior', v)}
            />
            <SliderControl
              label="Emissive Core Strength"
              value={tuning.emissiveStrength}
              min={0.2}
              max={2.0}
              step={0.05}
              onChange={(v) => updateField('emissiveStrength', v)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
