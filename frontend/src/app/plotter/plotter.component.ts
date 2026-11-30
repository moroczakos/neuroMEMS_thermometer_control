import { Component, ViewEncapsulation } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppApiService } from '../app-api.service';
import { AnalysisResult, PlotResult } from '../models';

@Component({
  selector: 'app-plotter',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './plotter.component.html',
  styleUrls: ['../app.component.css', './plotter.component.css'],
  encapsulation: ViewEncapsulation.None,
})
export class PlotterComponent {
  plotFile: File | null = null;
  analysisFiles: File[] = [];
  plotResult: PlotResult | null = null;
  analysisResults: AnalysisResult[] = [];
  showTemperature = true;
  showCompensated = true;
  showDrift = false;
  showSmoothed = true;
  showTransitions = true;
  showRiseFallTimes = true;
  hoverPlotIndex: number | null = null;
  plotOptions = { degree: 1, smoothing_window: 10, transition_min_distance: 10 };
  message = '';
  messageIsError = false;

  constructor(private readonly api: AppApiService) {}

  onPlotFile(event: Event): void {
    this.plotFile = (event.target as HTMLInputElement).files?.item(0) ?? null;
    this.plotResult = null;
  }

  onAnalysisFiles(event: Event): void {
    this.analysisFiles = Array.from((event.target as HTMLInputElement).files ?? []);
  }

  plotCsv(): void {
    if (!this.plotFile) {
      this.showFailure('Choose a temperature CSV file first.');
      return;
    }
    const form = new FormData();
    form.append('file', this.plotFile);
    form.append('degree', String(this.plotOptions.degree));
    form.append('smoothing_window', String(this.plotOptions.smoothing_window));
    form.append('transition_min_distance', String(this.plotOptions.transition_min_distance));
    this.api.plot(form).subscribe({
      next: (result) => {
        this.plotResult = result;
        this.showSuccess('CSV plotted.');
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  analyzeFiles(): void {
    if (!this.analysisFiles.length) {
      this.showFailure('Choose one or more temperature CSV files to analyze.');
      return;
    }
    const form = new FormData();
    for (const file of this.analysisFiles) form.append('files', file);
    this.api.analyze(form).subscribe({
      next: (result) => {
        this.analysisResults = result.results;
        this.showSuccess(`${result.results.length} file(s) analyzed.`);
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  downloadAnalysisCsv(): void {
    const rows = [
      ['File name', 'Avg amplitude [°C]', 'Avg rise time [s]', 'Avg fall time [s]'],
      ...this.analysisResults.map((row) => [
        row.filename, row.average_amplitude ?? '', row.average_rise_time ?? '', row.average_fall_time ?? '',
      ]),
    ];
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\n');
    this.downloadBlob(csv, 'result.csv', 'text/csv;charset=utf-8');
  }

  plotLine(series: string): string {
    const values = this.plotResult?.series[series] ?? [];
    if (!this.plotResult?.time.length || !values.length) return '';
    const [low, high] = this.plotTemperatureRange();
    const span = high - low || 1;
    return values.map((value, index) => {
      if (value === null || !Number.isFinite(value)) return null;
      const x = this.plotIndexX(index);
      const y = 270 - ((value - low) / span) * 240;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).filter((point): point is string => point !== null).join(' ');
  }

  plotTemperatureRange(): [number, number] {
    if (!this.plotResult) return [0, 1];
    const values = Object.values(this.plotResult.series).flat()
      .filter((value): value is number => value !== null && Number.isFinite(value));
    if (!values.length) return [0, 1];
    let low = Math.min(...values);
    let high = Math.max(...values);
    if (low === high) { low -= 1; high += 1; }
    const margin = (high - low) * 0.08;
    return [low - margin, high + margin];
  }

  plotTemperatureTicks(): number[] {
    const [low, high] = this.plotTemperatureRange();
    return this.fiveTicks(low, high);
  }

  plotTimeTicks(): number[] {
    const times = this.plotResult?.time;
    return times?.length ? this.fiveTicks(times[0], times[times.length - 1]) : [];
  }

  plotTemperatureTickY(value: number): number {
    const [low, high] = this.plotTemperatureRange();
    return 270 - ((value - low) / ((high - low) || 1)) * 240;
  }

  plotTemperatureValueY(value: number | null): number {
    return value === null ? -100 : this.plotTemperatureTickY(value);
  }

  plotTimeTickX(value: number): number {
    const times = this.plotResult?.time;
    if (!times?.length) return 14;
    const start = times[0];
    const end = times[times.length - 1];
    return end === start ? 14 : 14 + ((value - start) / (end - start)) * 760;
  }

  plotIndexX(index: number): number {
    const times = this.plotResult?.time;
    if (!times?.length) return 14;
    const start = times[0];
    const end = times[times.length - 1];
    if (end === start) return 14;
    const value = times[Math.max(0, Math.min(index, times.length - 1))];
    return 14 + ((value - start) / (end - start)) * 760;
  }

  plotTimeX(value: number): number {
    const times = this.plotResult?.time ?? [];
    let closest = 0;
    for (let index = 1; index < times.length; index += 1) {
      if (Math.abs(times[index] - value) < Math.abs(times[closest] - value)) closest = index;
    }
    return this.plotIndexX(closest);
  }

  onPlotMouseMove(event: MouseEvent): void {
    if (!this.plotResult?.time.length) { this.hoverPlotIndex = null; return; }
    const svg = event.currentTarget as SVGSVGElement;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const matrix = svg.getScreenCTM();
    if (!matrix) { this.hoverPlotIndex = null; return; }
    const position = point.matrixTransform(matrix.inverse());
    const svgX = Math.max(14, Math.min(774, position.x));
    const times = this.plotResult.time;
    const start = times[0];
    const end = times[times.length - 1];
    const requested = end === start ? start : start + ((svgX - 14) / 760) * (end - start);
    let closest = 0;
    for (let index = 1; index < times.length; index += 1) {
      if (Math.abs(times[index] - requested) < Math.abs(times[closest] - requested)) closest = index;
    }
    this.hoverPlotIndex = closest;
  }

  clearPlotHover(): void { this.hoverPlotIndex = null; }
  hoverPlotX(): number { return this.hoverPlotIndex === null ? -100 : this.plotIndexX(this.hoverPlotIndex); }
  hoverPlotTime(): number | null { return this.hoverPlotIndex === null ? null : this.plotResult?.time[this.hoverPlotIndex] ?? null; }
  hoverPlotTemperature(): number | null { return this.hoverPlotIndex === null ? null : this.plotResult?.series['temperature'][this.hoverPlotIndex] ?? null; }
  plotFilename(): string { return this.plotFile?.name ?? 'No file selected'; }
  plotTemperatureTickLabel(value: number): string { return this.formatTickValue(value); }
  plotTimeTickLabel(value: number): string { return this.formatTickValue(value); }
  formatValue(value: number | null | undefined, digits = 2): string {
    return value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);
  }

  private fiveTicks(start: number, end: number): number[] {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end === start) return [start];
    return Array.from({ length: 5 }, (_, index) => start + ((end - start) * index) / 4);
  }

  private formatTickValue(value: number): string {
    const absolute = Math.abs(value);
    if (absolute >= 1000) return value.toExponential(2);
    if (absolute >= 100) return value.toFixed(1);
    if (absolute >= 10) return value.toFixed(2);
    return value.toFixed(3);
  }

  private downloadBlob(content: string, filename: string, type: string): void {
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([content], { type }));
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  private showSuccess(message: string): void { this.message = message; this.messageIsError = false; }
  private showFailure(message: string): void { this.message = message; this.messageIsError = true; }
  private showError(error: unknown): void {
    this.message = this.api.errorMessage(error);
    this.messageIsError = true;
  }
}
