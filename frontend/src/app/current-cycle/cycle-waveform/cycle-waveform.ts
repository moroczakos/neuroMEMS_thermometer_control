import { CycleStep } from '../../models';

export interface CycleWaveform {
  points: { time: number; current: number }[];
  digitalIoIntervals: { start: number; end: number }[];
  duration: number;
}

export function buildCycleWaveform(
  sequence: CycleStep[],
  cycles: number,
  digitalIoEnabled: boolean,
): CycleWaveform | undefined {
  if (sequence.length < 2) return undefined;
  if (!sequence.every((step) =>
    Number.isFinite(step.current) && Number.isFinite(step.duration) && step.duration > 0)) return undefined;
  if (!Number.isInteger(cycles) || cycles < 1) return undefined;

  const points: CycleWaveform['points'] = [];
  const digitalIoIntervals: CycleWaveform['digitalIoIntervals'] = [];
  let time = 0;
  const appendStep = (step: CycleStep): void => {
    const start = time;
    points.push({ time, current: step.current });
    time += step.duration;
    points.push({ time, current: step.current });
    if (digitalIoEnabled && step.digital_io === 'high') {
      digitalIoIntervals.push({ start, end: time });
    }
  };

  appendStep(sequence[0]);
  for (let cycle = 0; cycle < cycles; cycle += 1) {
    for (const step of sequence.slice(1)) appendStep(step);
  }
  return { points, digitalIoIntervals, duration: time };
}
