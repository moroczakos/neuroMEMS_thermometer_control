import { DestroyRef, Component, ViewEncapsulation, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppApiService } from '../app-api.service';
import { AppStateService } from '../app-state.service';
import { AppStatus, CycleStep, MeasurementPoint, Probe, Settings, Tooltips } from '../models';
import { CurrentCycleComponent } from '../current-cycle/current-cycle.component';
import { ThermometerComponent } from '../thermometer/thermometer.component';
import { validCycleSequence } from '../current-cycle/cycle-sequence';
import { LiveTelemetryChartComponent, TelemetryChartSeries } from './live-telemetry-chart/live-telemetry-chart.component';
import { RecentPanelComponent } from './recent-panel/recent-panel.component';

@Component({
  selector: 'app-station',
  standalone: true,
  imports: [CurrentCycleComponent, LiveTelemetryChartComponent, RecentPanelComponent, ThermometerComponent],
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
  thermometerResource = '';
  sourceResource = '';
  currentResource = '';
  wireMode = '2-wire';
  message = '';
  messageIsError = false;
  combinedBusy = false;

  temperatureSeries: TelemetryChartSeries = {
    key: 'temperature',
    label: 'Temperature (°C)',
    axisTitle: 'Temperature (°C)',
    unit: '°C',
    strokeClass: 'orange-stroke',
    legendClass: 'orange-line',
    digits: 2,
    points: [],
  };
  resistanceSeries: TelemetryChartSeries = {
    key: 'resistance',
    label: 'Resistance (Ω)',
    axisTitle: 'Resistance (Ω)',
    unit: 'Ω',
    strokeClass: 'blue-stroke',
    legendClass: 'blue-line',
    digits: 2,
    points: [],
  };
  currentSeries: TelemetryChartSeries = {
    key: 'current',
    label: 'Current (A)',
    axisTitle: 'Current (A)',
    unit: 'A',
    strokeClass: 'orange-stroke',
    legendClass: 'orange-line',
    digits: 4,
    points: [],
  };
  voltageSeries: TelemetryChartSeries = {
    key: 'voltage',
    label: 'Voltage (V)',
    axisTitle: 'Voltage (V)',
    unit: 'V',
    strokeClass: 'blue-stroke',
    legendClass: 'blue-line',
    digits: 4,
    points: [],
  };
  temperatureAxisTooltips: Partial<Record<'leftMinimum' | 'leftMaximum' | 'rightMinimum' | 'rightMaximum', string>> = {};

  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private readonly api: AppApiService,
    private readonly state: AppStateService,
  ) {
    this.api.loadTooltips().subscribe({
      next: (tooltips) => {
        this.tooltips = tooltips;
        this.temperatureAxisTooltips = {
          leftMinimum: tooltips['temperature_axis_min'],
          leftMaximum: tooltips['temperature_axis_max'],
          rightMinimum: tooltips['resistance_axis_min'],
          rightMaximum: tooltips['resistance_axis_max'],
        };
      },
      error: (error: unknown) => this.showError(error),
    });
    this.state.status$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((status) => {
      this.status = status;
      this.updateTelemetrySeries();
    });
    this.state.telemetryHistory$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((history) => {
      this.temperatureSeries = { ...this.temperatureSeries, points: history.thermometer };
      this.resistanceSeries = { ...this.resistanceSeries, points: history.thermometer };
      this.currentSeries = { ...this.currentSeries, points: history.current };
      this.voltageSeries = { ...this.voltageSeries, points: history.current };
      this.updateTelemetrySeries();
    });
    this.state.settings$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((settings) => {
      this.settings = settings;
      this.wireMode = String(settings['wire_mode'] ?? '2-wire');
      this.cycleSequence = validCycleSequence(settings['cycle_sequence']) ?? [];
    });
    this.state.probes$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((probes) => {
      this.probes = probes;
      this.probeNames = Object.keys(probes);
    });
    this.state.resources$.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((resources) => this.setResources(resources));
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

  private updateTelemetrySeries(): void {
    const history = this.state.telemetryHistory$.value;
    this.temperatureSeries = { ...this.temperatureSeries, points: history.thermometer };
    this.resistanceSeries = { ...this.resistanceSeries, points: history.thermometer };
    this.currentSeries = { ...this.currentSeries, points: history.current };
    this.voltageSeries = { ...this.voltageSeries, points: history.current };
    const currentPoints = history.current;
    if (!currentPoints.length && !this.status.current.running) {
      const { time, current, voltage } = this.status.current;
      const fallback: MeasurementPoint = {
        time: typeof time === 'number' && Number.isFinite(time) ? time : 0,
        current,
        voltage,
      };
      this.currentSeries = { ...this.currentSeries, points: [fallback] };
      this.voltageSeries = { ...this.voltageSeries, points: [fallback] };
    }
  }

  maxPointsToPlot(): number {
    const configuredSize = Math.floor(Number(this.settings['max_points_to_plot'] ?? 500));
    return Number.isFinite(configuredSize) && configuredSize > 0 ? configuredSize : 500;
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

  saveCycleSequence(sequence: CycleStep[]): void {
    const editable: Settings = {};
    for (const key of ['selected_output_folder', 'show_tooltip', 'enable_digital_io', 'max_points_to_plot',
      'max_queue_size', 'interval', 'avg_count', 'wire_mode', 'probe', 'cycles']) {
      const value = this.settings[key];
      if (value !== undefined) editable[key] = value;
    }
    editable['cycle_sequence'] = sequence;
    this.api.saveSettings(editable).subscribe({
      next: () => {
        this.cycleSequence = sequence.map((step) => ({ ...step }));
        this.showSuccess('Cycle sequence saved.');
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  formatValue(value: number | null | undefined, digits = 2): string {
    return value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);
  }

  showSuccess(message: string): void {
    this.message = message;
    this.messageIsError = false;
  }

  showError(error: unknown): void {
    this.message = this.api.errorMessage(error);
    this.messageIsError = true;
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
}
