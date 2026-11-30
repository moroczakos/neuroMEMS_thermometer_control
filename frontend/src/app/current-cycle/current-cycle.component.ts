import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppStatus, CycleStep, Settings, Tooltips } from '../models';

@Component({
  selector: 'app-current-cycle',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './current-cycle.component.html',
  styleUrl: './current-cycle.component.css',
})
export class CurrentCycleComponent {
  @Input() status!: AppStatus;
  @Input() settings!: Settings;
  @Input() tooltips: Tooltips = {};
  @Input() showTooltips = true;
  @Input() sourceResources: string[] = [];
  @Input() currentResource = '';
  @Input() wireMode = '2-wire';
  @Input() cycleSequence: CycleStep[] = [];
  @Input() cycleSequenceDraft: CycleStep[] = [];

  @Output() currentResourceChange = new EventEmitter<string>();
  @Output() startCycle = new EventEmitter<void>();
  @Output() stopCycle = new EventEmitter<void>();
  @Output() openCycleSequence = new EventEmitter<HTMLDialogElement>();
  @Output() importCycleSequence = new EventEmitter<Event>();
  @Output() exportCycleSequence = new EventEmitter<void>();
  @Output() addStep = new EventEmitter<void>();
  @Output() removeStep = new EventEmitter<number>();
  @Output() moveStep = new EventEmitter<{ index: number; offset: -1 | 1 }>();
  @Output() saveCycleSequence = new EventEmitter<HTMLDialogElement>();

  formatValue(value: number | null | undefined, digits = 2): string {
    return value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);
  }

  cycleWaveformLine(): string {
    const waveform = this.programmedCurrentWaveform();
    if (!waveform || waveform.points.length < 2) return '';
    const currents = waveform.points.map((point) => point.current);
    const low = Math.min(...currents);
    const high = Math.max(...currents);
    const span = high - low;
    return waveform.points.map((point) => {
      const x = 30 + (point.time / waveform.duration) * 750;
      const y = span === 0 ? 150 : 266 - ((point.current - low) / span) * 240;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
  }

  cycleDigitalIoIntervals(): { start: number; end: number }[] {
    return this.programmedCurrentWaveform()?.digitalIoIntervals ?? [];
  }

  cycleWaveformCurrentTicks(): number[] {
    if (!this.cycleSequence.every((step) =>
      Number.isFinite(step.current) && Number.isFinite(step.duration) && step.duration > 0)) return [];
    const currents = this.cycleSequence.map((step) => step.current);
    if (!currents.length) return [];
    const low = Math.min(...currents);
    const high = Math.max(...currents);
    return low === high ? [high] : [high, (low + high) / 2, low];
  }

  cycleWaveformTickY(current: number): number {
    const ticks = this.cycleWaveformCurrentTicks();
    if (ticks.length < 2) return 150;
    const high = ticks[0];
    const low = ticks[ticks.length - 1];
    return 266 - ((current - low) / (high - low)) * 240;
  }

  cycleWaveformTimeTicks(): number[] {
    const duration = this.programmedCurrentWaveform()?.duration ?? 0;
    return duration > 0 ? [0, duration / 2, duration] : [];
  }

  cycleWaveformX(time: number): number {
    const duration = this.programmedCurrentWaveform()?.duration ?? 0;
    return duration > 0 ? 30 + (time / duration) * 750 : 30;
  }

  private programmedCurrentWaveform(): {
    points: { time: number; current: number }[];
    digitalIoIntervals: { start: number; end: number }[];
    duration: number;
  } | undefined {
    if (this.cycleSequence.length < 2) return undefined;
    if (!this.cycleSequence.every((step) =>
      Number.isFinite(step.current) && Number.isFinite(step.duration) && step.duration > 0)) return undefined;
    const cycles = Number(this.settings['cycles'] ?? 1);
    if (!Number.isInteger(cycles) || cycles < 1) return undefined;

    const points: { time: number; current: number }[] = [];
    const digitalIoIntervals: { start: number; end: number }[] = [];
    let time = 0;
    const appendStep = (step: CycleStep): void => {
      const start = time;
      points.push({ time, current: step.current });
      time += step.duration;
      points.push({ time, current: step.current });
      if (this.settings['enable_digital_io'] === true && step.digital_io === 'high') {
        digitalIoIntervals.push({ start, end: time });
      }
    };

    appendStep(this.cycleSequence[0]);
    for (let cycle = 0; cycle < cycles; cycle += 1) {
      for (const step of this.cycleSequence.slice(1)) appendStep(step);
    }
    return { points, digitalIoIntervals, duration: time };
  }
}
