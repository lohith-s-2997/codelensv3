import { TimelinePhase, PhaseTiming } from './types';

export const DEFAULT_PHASE_TIMINGS: Record<TimelinePhase, PhaseTiming> = {
  materialize: { start: 0.00, end: 0.14 },
  rest: { start: 0.14, end: 0.26 },
  attraction: { start: 0.26, end: 0.44 },
  magneticPull: { start: 0.44, end: 0.52 },
  firstContact: { start: 0.52, end: 0.60 },
  merging: { start: 0.60, end: 0.78 },
  postMergeSettle: { start: 0.78, end: 0.92 },
  resultReveal: { start: 0.92, end: 1.00 },
  complete: { start: 1.00, end: 1.00 },
};

/**
 * Deterministic Motion Timeline Controller.
 * Manages normalized animation progression [0, 1] across discrete semantic phases,
 * enabling synchronized 60 FPS GPU-driven visual transitions.
 */
export class MotionTimeline {
  public totalDuration: number; // Duration in seconds
  public currentTime: number = 0;
  public isPlaying: boolean = true;
  private timings: Record<TimelinePhase, PhaseTiming>;

  constructor(
    duration: number = 5.2,
    timings: Record<TimelinePhase, PhaseTiming> = DEFAULT_PHASE_TIMINGS
  ) {
    this.totalDuration = duration;
    this.timings = timings;
  }

  public update(delta: number): void {
    if (!this.isPlaying) return;
    this.currentTime = Math.min(this.totalDuration, this.currentTime + delta);
  }

  public get progress(): number {
    return Math.min(1.0, this.currentTime / this.totalDuration);
  }

  public setProgress(p: number): void {
    this.currentTime = Math.max(0, Math.min(1.0, p)) * this.totalDuration;
  }

  public reset(): void {
    this.currentTime = 0;
    this.isPlaying = true;
  }

  public play(): void {
    this.isPlaying = true;
  }

  public pause(): void {
    this.isPlaying = false;
  }

  public isComplete(): boolean {
    return this.currentTime >= this.totalDuration;
  }

  public getCurrentPhase(): TimelinePhase {
    const p = this.progress;
    const phaseOrder: TimelinePhase[] = [
      'materialize',
      'rest',
      'attraction',
      'magneticPull',
      'firstContact',
      'merging',
      'postMergeSettle',
      'resultReveal',
    ];

    for (const phase of phaseOrder) {
      const timing = this.timings[phase];
      if (p >= timing.start && p < timing.end) {
        return phase;
      }
    }
    return 'complete';
  }

  /**
   * Returns normalized progress [0, 1] within a specific phase.
   */
  public getPhaseProgress(phase: TimelinePhase): number {
    const timing = this.timings[phase];
    const p = this.progress;
    if (p <= timing.start) return 0.0;
    if (p >= timing.end) return 1.0;
    return (p - timing.start) / (timing.end - timing.start);
  }

  /**
   * Helper to check if a specific phase has started.
   */
  public hasPhaseStarted(phase: TimelinePhase): boolean {
    return this.progress >= this.timings[phase].start;
  }

  /**
   * Helper to check if a specific phase is completed.
   */
  public isPhaseFinished(phase: TimelinePhase): boolean {
    return this.progress >= this.timings[phase].end;
  }
}
