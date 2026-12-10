import React from 'react';
import { ChamberLighting } from './environment/ChamberLighting';
import { ChamberBackdrop } from './environment/ChamberBackdrop';
import { HolographicChamberFrame } from './environment/HolographicChamberFrame';
import { ComputationalDatumPedestal } from './environment/ComputationalDatumPedestal';
import { AmbientEnergyMotes } from './environment/AmbientEnergyMotes';
import { DataFlowTraceLines } from './environment/DataFlowTraceLines';

/**
 * Environment
 * 
 * Futuristic Computation Chamber:
 * Replaces the awkward, generic floor grid with an atmospheric, immersive,
 * high-end digital execution space:
 * - Deep black/emerald void (#020403) with tuned spatial fog
 * - Holographic backdrop with subtle computational raster scanlines
 * - Architectural boundary framing & lateral specular light conduits
 * - Concentric holographic datum pedestal under the computation zone
 * - Atmospheric data-flow streaks & floating quantum energy motes
 * - Cinematic lighting that reinforces liquid orb reflections
 */
export interface EnvironmentProps {
  isPaused?: boolean;
  nestedDepth?: number;
}

export const Environment: React.FC<EnvironmentProps> = ({
  isPaused = false,
  nestedDepth = 0,
}) => {
  return (
    <>
      {/* 1. Deepest hacker-void background color */}
      <color attach="background" args={['#020403']} />

      {/* 2. Atmospheric spatial depth fog */}
      <fog attach="fog" args={['#020403', 5.5, 20]} />

      {/* 3. Cinematic multi-point lighting setup */}
      <ChamberLighting isPaused={isPaused} />

      {/* 4. Deep holographic chamber backdrop */}
      <ChamberBackdrop isPaused={isPaused} nestedDepth={nestedDepth} />

      {/* 5. Architectural holographic frame & specular side conduits */}
      <HolographicChamberFrame isPaused={isPaused} />

      {/* 6. Subtle computational data-flow trace lines */}
      <DataFlowTraceLines isPaused={isPaused} />

      {/* 7. Suspended ambient energy motes (parallax depth) */}
      <AmbientEnergyMotes isPaused={isPaused} />

      {/* 8. Sleek holographic computation datum pedestal (replaces heavy grid) */}
      <ComputationalDatumPedestal isPaused={isPaused} />
    </>
  );
};
