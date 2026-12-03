import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { CycleStep, Tooltips } from '../../models';
import { buildCycleWaveform, CycleWaveform } from './cycle-waveform';

@Component({
  selector: 'app-cycle-waveform',
  standalone: true,
  templateUrl: './cycle-waveform.component.html',
  styleUrl: './cycle-waveform.component.css',
})
export class CycleWaveformComponent implements OnChanges {
  @Input() sequence: CycleStep[] = [];
  @Input() cycles = 1;
  @Input() digitalIoEnabled = false;
  @Input() showTooltips = true;
  @Input() tooltips: Tooltips = {};

  waveform: CycleWaveform | undefined;

  ngOnChanges(_changes: SimpleChanges): void {
    this.waveform = buildCycleWaveform(this.sequence, this.cycles, this.digitalIoEnabled);
  }

  formatValue(value: number | null | undefined, digits = 2): string {
    return value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);
  }

  currentTicks(): number[] {
    if (!this.sequence.every((step) =>
      Number.isFinite(step.current) && Number.isFinite(step.duration) && step.duration > 0)) return [];
    const currents = this.sequence.map((step) => step.current);
    if (!currents.length) return [];
    const low = Math.min(...currents);
    const high = Math.max(...currents);
    return low === high ? [high] : [high, (low + high) / 2, low];
  }

  tickY(current: number): number {
    const ticks = this.currentTicks();
    if (ticks.length < 2) return 150;
    const high = ticks[0];
    const low = ticks[ticks.length - 1];
    return 266 - ((current - low) / (high - low)) * 240;
  }

  timeTicks(): number[] {
    const duration = this.waveform?.duration ?? 0;
    return duration > 0 ? [0, duration / 2, duration] : [];
  }

  x(time: number): number {
    const duration = this.waveform?.duration ?? 0;
    return duration > 0 ? 30 + (time / duration) * 750 : 30;
  }

  line(): string {
    const waveform = this.waveform;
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
}
