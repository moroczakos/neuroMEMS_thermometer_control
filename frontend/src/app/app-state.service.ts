import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { AppStatus, MeasurementPoint, Probe, Settings } from './models';

@Injectable({ providedIn: 'root' })
export class AppStateService {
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

  updateStatus(status: AppStatus): void {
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
}
