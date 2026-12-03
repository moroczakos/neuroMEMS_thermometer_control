import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MeasurementPoint } from 'src/app/models';
import { AxisLimits, parseAxisLimit, validateAxisLimits } from '../axis-limits';

type TelemetryValueKey = 'temperature' | 'resistance' | 'current' | 'voltage';
type TelemetrySample = { time: number; value: number };
type AxisLimitName = 'leftMinimum' | 'leftMaximum' | 'rightMinimum' | 'rightMaximum';

export interface TelemetryChartSeries {
  key: TelemetryValueKey;
  label: string;
  axisTitle: string;
  unit: string;
  strokeClass: string;
  legendClass: string;
  digits: number;
  points: MeasurementPoint[];
}

@Component({
  selector: 'app-live-telemetry-chart',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './live-telemetry-chart.component.html',
  styleUrl: './live-telemetry-chart.component.css',
})
export class LiveTelemetryChartComponent implements OnChanges {
  @Input() title = '';
  @Input() panelClass = '';
  @Input() chartClass = '';
  @Input() ariaLabel = '';
  @Input() leftSeries!: TelemetryChartSeries;
  @Input() rightSeries!: TelemetryChartSeries;
  @Input() emptyText = '';
  @Input() maxPoints = 500;
  @Input() active = false;
  @Input() showLimitControls = false;
  @Input() showRightAxisWhenEmpty = false;
  @Input() showTooltips = true;
  @Input() axisTooltips: Partial<Record<AxisLimitName, string>> = {};

  leftMinimumInput = '';
  leftMaximumInput = '';
  rightMinimumInput = '';
  rightMaximumInput = '';
  limitsEnabled = false;
  limitsError = '';
  viewOffset = 0;
  private leftLimits: AxisLimits = { minimum: null, maximum: null };
  private rightLimits: AxisLimits = { minimum: null, maximum: null };

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['active']?.currentValue && !changes['active']?.previousValue) {
      this.viewOffset = 0;
    }
    this.viewOffset = Math.min(this.viewOffset, this.timelineMaxOffset());
  }

  formatValue(value: number | null | undefined, digits = 2): string {
    return value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);
  }

  leftTicks(): number[] {
    return this.valueTicks(this.leftSeries, this.leftLimits);
  }

  rightTicks(): number[] {
    return this.valueTicks(this.rightSeries, this.rightLimits);
  }

  timeTicks(): number[] {
    const [low, high] = this.timeRange();
    return Array.from({ length: 5 }, (_, index) => low + ((high - low) * index) / 4);
  }

  tickY(index: number): number {
    return 30 + index * 75;
  }

  x(time: number): number {
    const [low, high] = this.timeRange();
    return 60 + ((time - low) / (high - low)) * 660;
  }

  leftY(value: number): number {
    const [low, high] = this.valueRange(this.leftSeries, this.leftLimits);
    return 30 + ((high - value) / (high - low)) * 300;
  }

  rightY(value: number): number {
    const [low, high] = this.valueRange(this.rightSeries, this.rightLimits);
    return 30 + ((high - value) / (high - low)) * 300;
  }

  leftLine(): string {
    return this.line(this.leftSeries, (value) => this.leftY(value));
  }

  rightLine(): string {
    return this.line(this.rightSeries, (value) => this.rightY(value));
  }

  leftMarkerX(): number {
    const samples = this.samples(this.leftSeries);
    return samples.length ? this.x(samples[samples.length - 1].time) : -100;
  }

  leftMarkerY(): number {
    const samples = this.samples(this.leftSeries);
    return samples.length ? this.leftY(samples[samples.length - 1].value) : -100;
  }

  rightMarkerX(): number {
    const samples = this.samples(this.rightSeries);
    return samples.length ? this.x(samples[samples.length - 1].time) : -100;
  }

  rightMarkerY(): number {
    const samples = this.samples(this.rightSeries);
    return samples.length ? this.rightY(samples[samples.length - 1].value) : -100;
  }

  hasRightSamples(): boolean {
    return this.samples(this.rightSeries).length > 0;
  }

  hasSamples(): boolean {
    return this.samples(this.leftSeries).length > 0 || this.hasRightSamples();
  }

  timelineMaxOffset(): number {
    return Math.max(
      Math.max(this.leftSeries?.points.length ?? 0, this.rightSeries?.points.length ?? 0)
        - this.plotWindowSize(),
      0,
    );
  }

  timelinePosition(): number {
    return this.timelineMaxOffset() - this.viewOffset;
  }

  onTimelineScroll(event: Event): void {
    const position = Number((event.currentTarget as HTMLInputElement).value);
    const maximum = this.timelineMaxOffset();
    this.viewOffset = Math.max(0, Math.min(maximum, maximum - position));
  }

  showLatest(): void {
    this.viewOffset = 0;
  }

  onLimitsEnabledChange(enabled: boolean): void {
    this.limitsEnabled = enabled;
    if (enabled) {
      this.applyLimits();
      return;
    }
    this.leftLimits = { minimum: null, maximum: null };
    this.rightLimits = { minimum: null, maximum: null };
    this.limitsError = '';
  }

  applyLimits(): void {
    if (!this.limitsEnabled) return;
    const leftMinimum = parseAxisLimit(this.leftMinimumInput);
    const leftMaximum = parseAxisLimit(this.leftMaximumInput);
    const rightMinimum = parseAxisLimit(this.rightMinimumInput);
    const rightMaximum = parseAxisLimit(this.rightMaximumInput);
    if (leftMinimum === undefined || leftMaximum === undefined
      || rightMinimum === undefined || rightMaximum === undefined) {
      this.limitsError = 'Limits must be numbers, or empty for automatic.';
      return;
    }

    const leftLimits = { minimum: leftMinimum, maximum: leftMaximum };
    const rightLimits = { minimum: rightMinimum, maximum: rightMaximum };
    if (!validateAxisLimits(leftLimits) || !validateAxisLimits(rightLimits)) {
      this.limitsError = 'Each minimum must be smaller than its maximum.';
      return;
    }

    this.leftLimits = leftLimits;
    this.rightLimits = rightLimits;
    this.limitsError = '';
  }

  private line(series: TelemetryChartSeries, y: (value: number) => number): string {
    return this.samples(series)
      .map((sample) => `${this.x(sample.time)},${y(sample.value)}`)
      .join(' ');
  }

  private samples(series: TelemetryChartSeries): TelemetrySample[] {
    if (!series) return [];
    const points = series.points ?? [];
    const end = points.length - Math.min(this.viewOffset, Math.max(points.length - this.plotWindowSize(), 0));
    const start = Math.max(0, end - this.plotWindowSize());
    return points.slice(start, end).flatMap((point) => {
      const value = point[series.key];
      return typeof point.time === 'number' && Number.isFinite(point.time)
        && typeof value === 'number' && Number.isFinite(value)
        ? [{ time: point.time, value }]
        : [];
    });
  }

  private timeRange(): [number, number] {
    const times = [...this.samples(this.leftSeries), ...this.samples(this.rightSeries)]
      .map((sample) => sample.time);
    if (!times.length) return [0, 1];
    const low = Math.min(...times);
    const high = Math.max(...times);
    return low === high ? [low - 0.5, high + 0.5] : [low, high];
  }

  private valueTicks(series: TelemetryChartSeries, limits: AxisLimits): number[] {
    const [low, high] = this.valueRange(series, limits);
    return Array.from({ length: 5 }, (_, index) => high - ((high - low) * index) / 4);
  }

  private valueRange(series: TelemetryChartSeries, limits: AxisLimits): [number, number] {
    const values = this.samples(series).map((sample) => sample.value);
    const low = values.length ? Math.min(...values) : 0;
    const high = values.length ? Math.max(...values) : 1;
    const padding = !values.length
      ? 0
      : high === low
        ? Math.max(Math.abs(high) * 0.05, 0.001)
        : (high - low) * 0.1;
    const automaticLow = low - padding;
    const automaticHigh = high + padding;
    if (!this.limitsEnabled) return [automaticLow, automaticHigh];

    const minimum = limits.minimum ?? automaticLow;
    const maximum = limits.maximum ?? automaticHigh;
    if (minimum < maximum) return [minimum, maximum];
    const adjustedPadding = Math.max(Math.abs(minimum) * 0.05, 0.001);
    return limits.minimum !== null
      ? [minimum, minimum + adjustedPadding]
      : [maximum - adjustedPadding, maximum];
  }

  private plotWindowSize(): number {
    const configuredSize = Math.floor(Number(this.maxPoints));
    return Number.isFinite(configuredSize) && configuredSize > 0 ? configuredSize : 500;
  }
}
