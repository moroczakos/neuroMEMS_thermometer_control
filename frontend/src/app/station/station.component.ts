import { Component, ViewEncapsulation } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppApiService } from '../app-api.service';
import { AppStatus, CycleStep, MeasurementPoint, Probe, Settings } from '../models';

type TelemetrySeries = 'temperature' | 'current' | 'voltage';
type TelemetrySample = { time: number; value: number };

@Component({
  selector: 'app-station',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './station.component.html',
  styleUrl: '../app.component.css',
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
  probes: Record<string, Probe> = {};
  probeNames: string[] = [];
  cycleSequence: CycleStep[] = [];
  thermometerResource = '';
  sourceResource = '';
  currentResource = '';
  wireMode = '2-wire';
  message = '';
  messageIsError = false;
  combinedBusy = false;
  temperatureViewOffset = 0;
  currentViewOffset = 0;
  private thermometerHistory: MeasurementPoint[] = [];
  private currentHistory: MeasurementPoint[] = [];

  constructor(private readonly api: AppApiService) {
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
    this.cycleSequence = [...this.cycleSequence, { current: 0.001, duration: 1, digital_io: 'low' }];
  }

  removeCycleStep(index: number): void {
    if (index > 0 && this.cycleSequence.length > 2) {
      this.cycleSequence = this.cycleSequence.filter((_, stepIndex) => stepIndex !== index);
    }
  }

  async onCycleSequenceFile(event: Event): Promise<void> {
    const file = (event.target as HTMLInputElement).files?.item(0);
    if (!file) return;
    try {
      const sequence = this.validCycleSequence(JSON.parse(await file.text()));
      if (!sequence) throw new Error('JSON must contain an offset followed by one or more valid steps.');
      this.cycleSequence = sequence;
      this.showSuccess('Cycle sequence loaded.');
    } catch (error) {
      this.showError(error);
    }
  }

  exportCycleSequence(): void {
    const blob = new Blob([JSON.stringify(this.cycleSequence, null, 2)], { type: 'application/json' });
    this.downloadBlob(blob, 'cycle_sequence.json');
  }

  saveCycleSequence(): void {
    const editable: Settings = {};
    for (const key of ['selected_output_folder', 'show_tooltip', 'enable_digital_io', 'max_points_to_plot',
      'max_queue_size', 'interval', 'avg_count', 'wire_mode', 'probe', 'cycles']) {
      const value = this.settings[key];
      if (value !== undefined) editable[key] = value;
    }
    editable['cycle_sequence'] = this.cycleSequence;
    this.api.saveSettings(editable).subscribe({
      next: () => this.showSuccess('Cycle sequence saved.'),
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
        const x = series === 'temperature' ? this.temperatureTelemetryX(sample.time) : this.currentTelemetryX(sample.time);
        const y = series === 'temperature' ? this.temperatureTelemetryY(sample.value) : this.currentTelemetryY(sample.value, series);
        return `${x},${y}`;
      })
      .join(' ');
  }

  private telemetrySamples(series: TelemetrySeries): TelemetrySample[] {
    const history = series === 'temperature' ? this.thermometerHistory : this.currentHistory;
    const viewOffset = series === 'temperature' ? this.temperatureViewOffset : this.currentViewOffset;
    const end = history.length - Math.min(viewOffset, Math.max(history.length - this.plotWindowSize(), 0));
    const start = Math.max(0, end - this.plotWindowSize());
    const samples = history.slice(start, end).flatMap((point) => {
      const value = point[series];
      return typeof point.time === 'number' && Number.isFinite(point.time)
        && typeof value === 'number' && Number.isFinite(value)
        ? [{ time: point.time, value }]
        : [];
    });
    if (samples.length || series === 'temperature' || this.status.current.running) return samples;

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
    return this.sampleTimeRange(this.telemetrySamples('temperature'));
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
    if (!values.length) return [0, 1];
    const low = Math.min(...values);
    const high = Math.max(...values);
    const padding = high === low ? Math.max(Math.abs(high) * 0.05, 0.001) : (high - low) * 0.1;
    return [low - padding, high + padding];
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

  cycleWaveformDuration(): number {
    return this.programmedCurrentWaveform()?.duration ?? 0;
  }

  cycleWaveformTimeTicks(): number[] {
    const duration = this.cycleWaveformDuration();
    return duration > 0 ? [0, duration / 2, duration] : [];
  }

  cycleWaveformX(time: number): number {
    const duration = this.cycleWaveformDuration();
    return duration > 0 ? 30 + (time / duration) * 750 : 30;
  }

  private programmedCurrentWaveform(): { points: { time: number; current: number }[]; duration: number } | undefined {
    if (this.cycleSequence.length < 2) return undefined;
    if (!this.cycleSequence.every((step) =>
      Number.isFinite(step.current) && Number.isFinite(step.duration) && step.duration > 0)) return undefined;
    const cycles = Number(this.settings['cycles'] ?? 1);
    if (!Number.isInteger(cycles) || cycles < 1) return undefined;

    const points: { time: number; current: number }[] = [];
    let time = 0;
    const appendStep = (step: CycleStep): void => {
      points.push({ time, current: step.current });
      time += step.duration;
      points.push({ time, current: step.current });
    };

    appendStep(this.cycleSequence[0]);
    for (let cycle = 0; cycle < cycles; cycle += 1) {
      for (const step of this.cycleSequence.slice(1)) appendStep(step);
    }
    return { points, duration: time };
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
