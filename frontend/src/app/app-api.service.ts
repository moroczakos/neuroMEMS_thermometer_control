import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, BehaviorSubject, tap } from 'rxjs';
import {
  AppStatus,
  MeasurementPoint,
  PlotResult,
  Probe,
  Settings,
  AnalysisResult,
  Tooltips,
} from './models';

@Injectable({ providedIn: 'root' })
export class AppApiService {
  readonly status$ = new BehaviorSubject<AppStatus>({
    thermometer: { running: false, time: null, points: [] },
    current: { running: false, time: null, points: [] },
    combined: false,
    logs: [],
  });
  readonly telemetryHistory$ = new BehaviorSubject<{
    thermometer: MeasurementPoint[];
    current: MeasurementPoint[];
  }>({ thermometer: [], current: [] });
  readonly settings$ = new BehaviorSubject<Settings>({});
  readonly probes$ = new BehaviorSubject<Record<string, Probe>>({});
  readonly resources$ = new BehaviorSubject<string[]>([]);

  constructor(private readonly http: HttpClient) {}

  loadResources(): Observable<{ resources: string[] }> {
    return this.http.get<{ resources: string[] }>('/api/resources').pipe(
      tap((result) => this.resources$.next(result.resources)),
    );
  }

  loadTooltips(): Observable<Tooltips> {
    return this.http.get<Tooltips>('/api/tooltips');
  }

  loadProbes(): void {
    this.http.get<{ probes: Record<string, Probe> }>('/api/probes').subscribe({
      next: (result) => this.probes$.next(result.probes),
    });
  }

  loadSettings(): void {
    this.http.get<Settings>('/api/settings').subscribe({
      next: (settings) => this.settings$.next(settings),
    });
  }

  refreshStatus(): void {
    this.http.get<AppStatus>('/api/status').subscribe({
      next: (status) => this.updateStatus(status),
    });
  }

  startThermometer(options: Record<string, unknown>, preview: boolean): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean; status: AppStatus }>(
      preview ? '/api/thermometer/preview' : '/api/thermometer/start',
      options,
    ).pipe(tap((result) => this.updateStatus(result.status)));
  }

  stopThermometer(): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>('/api/thermometer/stop', {});
  }

  startCurrent(resource: string): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean; status: AppStatus }>('/api/current/start', { visa_resource: resource })
      .pipe(tap((result) => this.updateStatus(result.status)));
  }

  stopCurrent(): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>('/api/current/stop', {});
  }

  startCombined(currentResource: string, thermometer: Record<string, unknown>): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean; status: AppStatus }>('/api/combined/start', {
      current_resource: currentResource,
      thermometer,
    }).pipe(tap((result) => this.updateStatus(result.status)));
  }

  stopCombined(): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>('/api/combined/stop', {});
  }

  saveSettings(settings: Settings): Observable<Settings> {
    return this.http.put<Settings>('/api/settings', settings).pipe(
      tap((saved) => this.settings$.next(saved)),
    );
  }

  chooseFolder(key: 'input_folder' | 'output_folder' | 'log_folder'): Observable<{ cancelled: boolean; folder: string }> {
    return this.http.post<{ cancelled: boolean; folder: string }>('/api/settings/choose-folder', { key });
  }

  plot(form: FormData): Observable<PlotResult> {
    return this.http.post<PlotResult>('/api/plot', form);
  }

  analyze(form: FormData): Observable<{ results: AnalysisResult[] }> {
    return this.http.post<{ results: AnalysisResult[] }>('/api/analyze', form);
  }

  recalibrate(form: FormData): Observable<Blob> {
    return this.http.post('/api/recalibrate', form, { responseType: 'blob' });
  }

  private updateStatus(status: AppStatus): void {
    const previous = this.status$.value;
    const history = this.telemetryHistory$.value;
    const thermometerStarted = !(previous.thermometer.running || previous.thermometer.preview)
      && (status.thermometer.running || status.thermometer.preview);
    const currentStarted = !previous.current.running && status.current.running;
    const nextHistory = {
      thermometer: this.appendPoints(
        thermometerStarted ? [] : history.thermometer,
        status.thermometer.points,
      ),
      current: this.appendPoints(
        currentStarted ? [] : history.current,
        status.current.points,
      ),
    };

    this.status$.next(status);
    this.telemetryHistory$.next(nextHistory);
  }

  private appendPoints(history: MeasurementPoint[], incoming: MeasurementPoint[]): MeasurementPoint[] {
    const additions: MeasurementPoint[] = [];
    let lastTime = history.at(-1)?.time ?? Number.NEGATIVE_INFINITY;
    for (const point of incoming) {
      if (typeof point.time !== 'number' || !Number.isFinite(point.time) || point.time <= lastTime) continue;
      additions.push(point);
      lastTime = point.time;
    }
    return additions.length ? [...history, ...additions] : history;
  }

  errorMessage(error: unknown): string {
    return error instanceof HttpErrorResponse
      ? String(error.error?.error ?? error.message)
      : 'Unexpected application error.';
  }
}
