import { CycleStep } from '../models';

export function validCycleSequence(value: unknown): CycleStep[] | undefined {
  if (!Array.isArray(value) || value.length < 2) return undefined;
  const steps: CycleStep[] = [];
  for (const step of value) {
    if (!step || typeof step !== 'object') return undefined;
    const candidate = step as Record<string, unknown>;
    const current = candidate['current'];
    const duration = candidate['duration'];
    const digitalIo = candidate['digital_io'] ?? 'low';
    if (typeof current !== 'number' || !Number.isFinite(current)
      || typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0
      || (digitalIo !== 'low' && digitalIo !== 'high')) return undefined;
    steps.push({ current, duration, digital_io: digitalIo });
  }
  return steps;
}
