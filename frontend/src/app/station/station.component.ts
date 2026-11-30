import { Component, ViewEncapsulation } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppApiService } from '../app-api.service';
import { AppStatus, CycleStep, MeasurementPoint, Probe, Settings, Tooltips } from '../models';
import { CurrentCycleComponent } from '../current-cycle/current-cycle.component';
import { ThermometerComponent } from '../thermometer/thermometer.component';

type TelemetrySeries = 'temperature' | 'resistance' | 'current' | 'voltage';
type TelemetrySample = { time: number; value: number };
type AxisLimits = { minimum: number | null; maximum: number | null };

@Component({
  selector: 'app-station',
  standalone: true,
  imports: [CurrentCycleComponent, FormsModule, ThermometerComponent],
  templateUrl: './station.component.html',
  styleUrls: ['../app.component.css', './station.component.css'],
  encapsulation: ViewEncapsulation.None,
})
export class StationComponent {
  resources: string[] = [];
  dmmResources: string[] = [];
  sourceResources: string[] = [];
  status: AppStatus = {
    thermometer: { running: false, time: null, points: [] },
    current: { running: false, time: null, points: [] },
    combined: false,
    logs: [],
  };
  settings: Settings = {};
  tooltips: Tooltips = {};
  probes: Record<string, Probe> = {};
  probeNames: string[] = [];
  cycleSequence: CycleStep[] = [];
  cycleSequenceDraft: CycleStep[] = [];
  thermometerResource = '';
  sourceResource = '';
  currentResource = '';
  wireMode = '2-wire';
  message = '';
  messageIsError = false;
  combinedBusy = false;
  temperatureViewOffset = 0;
  currentViewOffset = 0;
  telemetryLimitsEnabled = false;
  temperatureMinimumInput = '';
  temperatureMaximumInput = '';
  resistanceMinimumInput = '';
  resistanceMaximumInput = '';
  telemetryLimitsError = '';
  private temperatureLimits: AxisLimits = { minimum: null, maximum: null };
  private resistanceLimits: AxisLimits = { minimum: null, maximum: null };
  private thermometerHistory: MeasurementPoint[] = [];
  private currentHistory: MeasurementPoint[] = [];

  constructor(private readonly api: AppApiService) {
    this.api.loadTooltips().subscribe({
      next: (tooltips) => (this.tooltips = tooltips),
      error: (error: unknown) => this.showError(error),
    });
    this.api.status$.subscribe((status) => {
      const previousThermometerActive = this.status.thermometer.running || this.status.thermometer.preview;
      const thermometerActive = status.thermometer.running || status.thermometer.preview;
      if (!previousThermometerActive && thermometerActive) this.temperatureViewOffset = 0;
      if (!this.status.current.running && status.current.running) this.currentViewOffset = 0;
      this.status = status;
    });
    this.api.telemetryHistory$.subscribe((history) => {
      this.thermometerHistory = history.thermometer;
      this.currentHistory = history.current;
      this.temperatureViewOffset = Math.min(this.temperatureViewOffset, this.temperatureTimelineMaxOffset());
      this.currentViewOffset = Math.min(this.currentViewOffset, this.currentTimelineMaxOffset());
    });
    this.api.settings$.subscribe((settings) => {
      this.settings = settings;
      this.wireMode = String(settings['wire_mode'] ?? '2-wire');
      this.cycleSequence = this.validCycleSequence(settings['cycle_sequence']) ?? [];
      this.temperatureViewOffset = Math.min(this.temperatureViewOffset, this.temperatureTimelineMaxOffset());
      this.currentViewOffset = Math.min(this.currentViewOffset, this.currentTimelineMaxOffset());
    });
    this.api.probes$.subscribe((probes) => {
      this.probes = probes;
      this.probeNames = Object.keys(probes);
    });
    this.api.resources$.subscribe((resources) => this.setResources(resources));
    this.api.loadResources().subscribe();
  }

  private setResources(resources: string[]): void {
    this.resources = resources;
    this.dmmResources = resources.filter((resource) => !resource.includes('2611') && !resource.includes('6221'));
    this.sourceResources = resources.filter((resource) => !resource.includes('2100'));
    this.thermometerResource ||= this.dmmResources[0] ?? '';
    this.sourceResource ||= this.sourceResources.find((resource) => resource.includes('2611'))
      ?? this.sourceResources[0]
      ?? '';
    this.currentResource ||= this.sourceResource;
  }

  startThermometer(preview = false): void {
    this.api.startThermometer(this.thermometerOptions(), preview).subscribe({
      next: () => this.showSuccess(preview ? 'Preview started.' : 'Temperature measurement started.'),
      error: (error: unknown) => this.showError(error),
    });
  }

  startCombined(): void {
    this.combinedBusy = true;
    this.api.startCombined(this.currentResource, this.thermometerOptions()).subscribe({
      next: () => {
        this.combinedBusy = false;
        this.showSuccess('Current cycle and resistance measurement started.');
      },
      error: (error: unknown) => {
        this.combinedBusy = false;
        this.showError(error);
      },
    });
  }

  stopCombined(): void {
    this.combinedBusy = true;
    this.api.stopCombined().subscribe({
      next: () => {
        this.combinedBusy = false;
        this.showSuccess('Combined measurement stopped.');
      },
      error: (error: unknown) => {
        this.combinedBusy = false;
        this.showError(error);
      },
    });
  }

  stopThermometer(): void {
    this.api.stopThermometer().subscribe({
      next: () => this.showSuccess('Thermometer stopped.'),
      error: (error: unknown) => this.showError(error),
    });
  }

  startCurrent(): void {
    this.api.startCurrent(this.currentResource).subscribe({
      next: () => this.showSuccess('Current cycle started.'),
      error: (error: unknown) => this.showError(error),
    });
  }

  stopCurrent(): void {
    this.api.stopCurrent().subscribe({
      next: () => this.showSuccess('Current cycle stopped.'),
      error: (error: unknown) => this.showError(error),
    });
  }

  probeCalibration(): Probe | undefined {
    return this.probes[String(this.settings['probe'] ?? '')];
  }

  addCycleStep(): void {
    this.cycleSequenceDraft = [...this.cycleSequenceDraft, { current: 0.001, duration: 1, digital_io: 'low' }];
  }

  removeCycleStep(index: number): void {
    if (index > 0 && this.cycleSequenceDraft.length > 2) {
      this.cycleSequenceDraft = this.cycleSequenceDraft.filter((_, stepIndex) => stepIndex !== index);
    }
  }

  moveCycleStep(index: number, offset: -1 | 1): void {
    const targetIndex = index + offset;
    if (index <= 0 || targetIndex <= 0 || targetIndex >= this.cycleSequenceDraft.length) return;
    const reordered = [...this.cycleSequenceDraft];
    [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];
    this.cycleSequenceDraft = reordered;
  }

  openCycleSequenceDialog(dialog: HTMLDialogElement): void {
    this.cycleSequenceDraft = this.cycleSequence.map((step) => ({ ...step }));
    dialog.showModal();
  }

  async onCycleSequenceFile(event: Event): Promise<void> {
    const file = (event.target as HTMLInputElement).files?.item(0);
    if (!file) return;
    try {
      const sequence = this.validCycleSequence(JSON.parse(await file.text()));
      if (!sequence) throw new Error('JSON must contain an offset followed by one or more valid steps.');
      this.cycleSequenceDraft = sequence;
      this.showSuccess('Cycle sequence loaded.');
    } catch (error) {
      this.showError(error);
    }
  }

  exportCycleSequence(): void {
    const blob = new Blob([JSON.stringify(this.cycleSequenceDraft, null, 2)], { type: 'application/json' });
    this.downloadBlob(blob, 'cycle_sequence.json');
  }

  saveCycleSequence(dialog?: HTMLDialogElement): void {
    const editable: Settings = {};
    for (const key of ['selected_output_folder', 'show_tooltip', 'enable_digital_io', 'max_points_to_plot',
      'max_queue_size', 'interval', 'avg_count', 'wire_mode', 'probe', 'cycles']) {
      const value = this.settings[key];
      if (value !== undefined) editable[key] = value;
    }
    editable['cycle_sequence'] = this.cycleSequenceDraft;
    this.api.saveSettings(editable).subscribe({
      next: () => {
        this.cycleSequence = this.cycleSequenceDraft.map((step) => ({ ...step }));
        dialog?.close();
        this.showSuccess('Cycle sequence saved.');
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  formatValue(value: number | null | undefined, digits = 2): string {
    return value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);
  }

  private thermometerOptions(): Record<string, unknown> {
    return {
      visa_resource: this.thermometerResource,
      source_resource: this.sourceResource,
      wire_mode: this.wireMode,
      probe: String(this.settings['probe'] ?? ''),
      interval: Number(this.settings['interval'] ?? 0.1),
      average_count: Number(this.settings['avg_count'] ?? 1),
    };
  }

  thermometerLine(): string {
    return this.telemetryLine('temperature');
  }

  hasTemperatureTelemetry(): boolean {
    return this.telemetrySamples('temperature').length > 0;
  }

  temperatureTelemetryTicks(): number[] {
    const [low, high] = this.telemetryValueRange('temperature');
    return Array.from({ length: 5 }, (_, index) => high - ((high - low) * index) / 4);
  }

  temperatureTelemetryTimeTicks(): number[] {
    const [low, high] = this.temperatureTelemetryTimeRange();
    return Array.from({ length: 5 }, (_, index) => low + ((high - low) * index) / 4);
  }

  resistanceLine(): string {
    return this.telemetryLine('resistance');
  }

  hasThermometerTelemetry(): boolean {
    return this.telemetrySamples('temperature').length > 0 || this.telemetrySamples('resistance').length > 0;
  }

  resistanceTelemetryTicks(): number[] {
    const [low, high] = this.telemetryValueRange('resistance');
    return Array.from({ length: 5 }, (_, index) => high - ((high - low) * index) / 4);
  }

  resistanceTelemetryMarkerX(): number {
    const samples = this.telemetrySamples('resistance');
    return samples.length ? this.temperatureTelemetryX(samples[samples.length - 1].time) : -100;
  }

  resistanceTelemetryMarkerY(): number {
    const samples = this.telemetrySamples('resistance');
    if (!samples.length) return -100;
    const [low, high] = this.telemetryValueRange('resistance');
    return 30 + ((high - samples[samples.length - 1].value) / (high - low)) * 300;
  }

  temperatureTimelineMaxOffset(): number {
    return Math.max(this.thermometerHistory.length - this.plotWindowSize(), 0);
  }

  currentTimelineMaxOffset(): number {
    return Math.max(this.currentHistory.length - this.plotWindowSize(), 0);
  }

  temperatureTimelinePosition(): number {
    return this.temperatureTimelineMaxOffset() - this.temperatureViewOffset;
  }

  currentTimelinePosition(): number {
    return this.currentTimelineMaxOffset() - this.currentViewOffset;
  }

  onTemperatureTimelineScroll(event: Event): void {
    this.temperatureViewOffset = this.selectedViewOffset(event, this.temperatureTimelineMaxOffset());
  }

  onCurrentTimelineScroll(event: Event): void {
    this.currentViewOffset = this.selectedViewOffset(event, this.currentTimelineMaxOffset());
  }

  showLatestTemperature(): void {
    this.temperatureViewOffset = 0;
  }

  showLatestCurrent(): void {
    this.currentViewOffset = 0;
  }

  temperatureTelemetryX(time: number): number {
    const [low, high] = this.temperatureTelemetryTimeRange();
    return 60 + ((time - low) / (high - low)) * 660;
  }

  resistanceTelemetryY(value: number): number {
    const [low, high] = this.telemetryValueRange('resistance');
    return 30 + ((high - value) / (high - low)) * 300;
  }

  onTelemetryLimitsEnabledChange(enabled: boolean): void {
    this.telemetryLimitsEnabled = enabled;
    if (enabled) {
      this.applyTelemetryLimits();
      return;
    }
    this.temperatureLimits = { minimum: null, maximum: null };
    this.resistanceLimits = { minimum: null, maximum: null };
    this.telemetryLimitsError = '';
  }

  applyTelemetryLimits(): void {
    if (!this.telemetryLimitsEnabled) return;

    const temperatureMinimum = this.parseAxisLimit(this.temperatureMinimumInput);
    const temperatureMaximum = this.parseAxisLimit(this.temperatureMaximumInput);
    const resistanceMinimum = this.parseAxisLimit(this.resistanceMinimumInput);
    const resistanceMaximum = this.parseAxisLimit(this.resistanceMaximumInput);
    if (temperatureMinimum === undefined || temperatureMaximum === undefined
      || resistanceMinimum === undefined || resistanceMaximum === undefined) {
      this.telemetryLimitsError = 'Limits must be numbers, or empty for automatic.';
      return;
    }
    if ((temperatureMinimum !== null && temperatureMaximum !== null && temperatureMinimum >= temperatureMaximum)
      || (resistanceMinimum !== null && resistanceMaximum !== null && resistanceMinimum >= resistanceMaximum)) {
      this.telemetryLimitsError = 'Each minimum must be smaller than its maximum.';
      return;
    }

    this.temperatureLimits = { minimum: temperatureMinimum, maximum: temperatureMaximum };
    this.resistanceLimits = { minimum: resistanceMinimum, maximum: resistanceMaximum };
    this.telemetryLimitsError = '';
  }

  temperatureTelemetryY(value: number): number {
    const [low, high] = this.telemetryValueRange('temperature');
    return 30 + ((high - value) / (high - low)) * 300;
  }

  temperatureTelemetryMarkerX(): number {
    const samples = this.telemetrySamples('temperature');
    return samples.length ? this.temperatureTelemetryX(samples[samples.length - 1].time) : -100;
  }

  temperatureTelemetryMarkerY(): number {
    const samples = this.telemetrySamples('temperature');
    return samples.length
      ? this.temperatureTelemetryY(samples[samples.length - 1].value)
      : -100;
  }

  currentLine(): string {
    return this.telemetryLine('current');
  }

  voltageLine(): string {
    return this.telemetryLine('voltage');
  }

  hasCurrentTelemetry(): boolean {
    return this.telemetrySamples('current').length > 0 || this.telemetrySamples('voltage').length > 0;
  }

  hasTelemetrySeries(series: 'current' | 'voltage'): boolean {
    return this.telemetrySamples(series).length > 0;
  }

  currentTelemetryTicks(series: 'current' | 'voltage'): number[] {
    const [low, high] = this.telemetryValueRange(series);
    return Array.from({ length: 5 }, (_, index) => high - ((high - low) * index) / 4);
  }

  currentTelemetryTimeTicks(): number[] {
    const [low, high] = this.telemetryTimeRange();
    return Array.from({ length: 5 }, (_, index) => low + ((high - low) * index) / 4);
  }

  telemetryTickY(index: number): number {
    return 30 + index * 75;
  }

  currentTelemetryX(time: number): number {
    const [low, high] = this.telemetryTimeRange();
    return 60 + ((time - low) / (high - low)) * 660;
  }

  currentTelemetryY(value: number, series: 'current' | 'voltage'): number {
    const [low, high] = this.telemetryValueRange(series);
    return 30 + ((high - value) / (high - low)) * 300;
  }

  currentTelemetryMarkerX(series: 'current' | 'voltage'): number {
    const samples = this.telemetrySamples(series);
    return samples.length ? this.currentTelemetryX(samples[samples.length - 1].time) : -100;
  }

  currentTelemetryMarkerY(series: 'current' | 'voltage'): number {
    const samples = this.telemetrySamples(series);
    return samples.length
      ? this.currentTelemetryY(samples[samples.length - 1].value, series)
      : -100;
  }

  private telemetryLine(series: TelemetrySeries): string {
    return this.telemetrySamples(series)
      .map((sample) => {
        const x = series === 'temperature' || series === 'resistance'
          ? this.temperatureTelemetryX(sample.time)
          : this.currentTelemetryX(sample.time);
        const y = series === 'temperature'
          ? this.temperatureTelemetryY(sample.value)
          : series === 'resistance'
            ? this.resistanceTelemetryY(sample.value)
            : this.currentTelemetryY(sample.value, series);
        return `${x},${y}`;
      })
      .join(' ');
  }

  private telemetrySamples(series: TelemetrySeries): TelemetrySample[] {
    const thermometerSeries = series === 'temperature' || series === 'resistance';
    const history = thermometerSeries ? this.thermometerHistory : this.currentHistory;
    const viewOffset = thermometerSeries ? this.temperatureViewOffset : this.currentViewOffset;
    const end = history.length - Math.min(viewOffset, Math.max(history.length - this.plotWindowSize(), 0));
    const start = Math.max(0, end - this.plotWindowSize());
    const samples = history.slice(start, end).flatMap((point) => {
      const value = point[series];
      return typeof point.time === 'number' && Number.isFinite(point.time)
        && typeof value === 'number' && Number.isFinite(value)
        ? [{ time: point.time, value }]
        : [];
    });
    if (samples.length || thermometerSeries || this.status.current.running) return samples;

    const value = this.status.current[series];
    if (typeof value !== 'number' || !Number.isFinite(value)) return [];
    const time = this.status.current.time;
    return [{ time: typeof time === 'number' && Number.isFinite(time) ? time : 0, value }];
  }

  private plotWindowSize(): number {
    const configuredSize = Math.floor(Number(this.settings['max_points_to_plot'] ?? 500));
    return Number.isFinite(configuredSize) && configuredSize > 0 ? configuredSize : 500;
  }

  private selectedViewOffset(event: Event, maxOffset: number): number {
    const position = Number((event.currentTarget as HTMLInputElement).value);
    return Math.max(0, Math.min(maxOffset, maxOffset - position));
  }

  private telemetryTimeRange(): [number, number] {
    const times = [...this.telemetrySamples('current'), ...this.telemetrySamples('voltage')]
      .map((sample) => sample.time);
    if (!times.length) return [0, 1];
    const low = Math.min(...times);
    const high = Math.max(...times);
    return low === high ? [low - 0.5, high + 0.5] : [low, high];
  }

  private temperatureTelemetryTimeRange(): [number, number] {
    return this.sampleTimeRange([
      ...this.telemetrySamples('temperature'),
      ...this.telemetrySamples('resistance'),
    ]);
  }

  private sampleTimeRange(samples: TelemetrySample[]): [number, number] {
    if (!samples.length) return [0, 1];
    const times = samples.map((sample) => sample.time);
    const low = Math.min(...times);
    const high = Math.max(...times);
    return low === high ? [low - 0.5, high + 0.5] : [low, high];
  }

  private telemetryValueRange(series: TelemetrySeries): [number, number] {
    const values = this.telemetrySamples(series).map((sample) => sample.value);
    const low = values.length ? Math.min(...values) : 0;
    const high = values.length ? Math.max(...values) : 1;
    const padding = !values.length
      ? 0
      : high === low
        ? Math.max(Math.abs(high) * 0.05, 0.001)
        : (high - low) * 0.1;
    const automaticLow = low - padding;
    const automaticHigh = high + padding;
    const limits = series === 'temperature'
      ? this.temperatureLimits
      : series === 'resistance'
        ? this.resistanceLimits
        : undefined;
    if (!limits) return [automaticLow, automaticHigh];

    const minimum = limits.minimum ?? automaticLow;
    const maximum = limits.maximum ?? automaticHigh;
    if (minimum < maximum) return [minimum, maximum];
    const adjustedPadding = Math.max(Math.abs(minimum) * 0.05, 0.001);
    return limits.minimum !== null
      ? [minimum, minimum + adjustedPadding]
      : [maximum - adjustedPadding, maximum];
  }

  private parseAxisLimit(value: string): number | null | undefined {
    const normalized = value.trim().replace(',', '.');
    if (!normalized) return null;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  private validCycleSequence(value: unknown): CycleStep[] | undefined {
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

  private downloadBlob(blob: Blob, filename: string): void {
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  private showSuccess(message: string): void {
    this.message = message;
    this.messageIsError = false;
  }

  private showError(error: unknown): void {
    this.message = this.api.errorMessage(error);
    this.messageIsError = true;
  }
}
