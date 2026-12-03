import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, tap } from 'rxjs';
import {
  AppStatus,
  PlotResult,
  Probe,
  Settings,
  AnalysisResult,
  Tooltips,
} from './models';
import { AppStateService } from './app-state.service';

@Injectable({ providedIn: 'root' })
export class AppApiService {
  constructor(
    private readonly http: HttpClient,
    private readonly state: AppStateService,
  ) {}

  loadResources(): Observable<{ resources: string[] }> {
    return this.http.get<{ resources: string[] }>('/api/resources').pipe(
      tap((result) => this.state.resources$.next(result.resources)),
    );
  }

  loadTooltips(): Observable<Tooltips> {
    return this.http.get<Tooltips>('/api/tooltips');
  }

  loadProbes(): Observable<{ probes: Record<string, Probe> }> {
    return this.http.get<{ probes: Record<string, Probe> }>('/api/probes').pipe(
      tap((result) => this.state.probes$.next(result.probes)),
    );
  }

  loadSettings(): Observable<Settings> {
    return this.http.get<Settings>('/api/settings').pipe(
      tap((settings) => this.state.settings$.next(settings)),
    );
  }

  refreshStatus(): Observable<AppStatus> {
    return this.http.get<AppStatus>('/api/status').pipe(
      tap((status) => this.state.updateStatus(status)),
    );
  }

  startThermometer(options: Record<string, unknown>, preview: boolean): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean; status: AppStatus }>(
      preview ? '/api/thermometer/preview' : '/api/thermometer/start',
      options,
    ).pipe(tap((result) => this.state.updateStatus(result.status)));
  }

  stopThermometer(): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>('/api/thermometer/stop', {});
  }

  startCurrent(resource: string): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean; status: AppStatus }>('/api/current/start', { visa_resource: resource })
      .pipe(tap((result) => this.state.updateStatus(result.status)));
  }

  stopCurrent(): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>('/api/current/stop', {});
  }

  startCombined(currentResource: string, thermometer: Record<string, unknown>): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean; status: AppStatus }>('/api/combined/start', {
      current_resource: currentResource,
      thermometer,
    }).pipe(tap((result) => this.state.updateStatus(result.status)));
  }

  stopCombined(): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>('/api/combined/stop', {});
  }

  saveSettings(settings: Settings): Observable<Settings> {
    return this.http.put<Settings>('/api/settings', settings).pipe(
      tap((saved) => this.state.settings$.next(saved)),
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

  errorMessage(error: unknown): string {
    return error instanceof HttpErrorResponse
      ? String(error.error?.error ?? error.message)
      : 'Unexpected application error.';
  }
}
