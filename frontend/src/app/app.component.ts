import { Component, OnDestroy, OnInit, ViewEncapsulation } from '@angular/core';
import { AppApiService } from './app-api.service';
import { ViewName } from './models';
import { StationComponent } from './station/station.component';
import { PlotterComponent } from './plotter/plotter.component';
import { RecalibrationComponent } from './recalibration/recalibration.component';
import { SettingsComponent } from './settings/settings.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    StationComponent,
    PlotterComponent,
    RecalibrationComponent,
    SettingsComponent,
  ],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
  encapsulation: ViewEncapsulation.None,
})
export class AppComponent implements OnInit, OnDestroy {
  activeView: ViewName = 'station';
  message = '';
  messageIsError = false;
  private refreshHandle: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly api: AppApiService) {}

  ngOnInit(): void {
    this.api.loadProbes().subscribe({ error: (error: unknown) => this.showError(error) });
    this.api.loadSettings().subscribe({ error: (error: unknown) => this.showError(error) });
    this.api.loadResources().subscribe({ error: (error: unknown) => this.showError(error) });
    this.refreshStatus();
    this.refreshHandle = setInterval(() => this.refreshStatus(), 1000);
  }

  ngOnDestroy(): void {
    if (this.refreshHandle !== undefined) {
      clearInterval(this.refreshHandle);
    }
  }

  setView(view: ViewName): void {
    this.activeView = view;
    this.message = '';
  }

  refreshResources(): void {
    this.api.loadResources().subscribe({
      next: () => this.showSuccess('VISA resource list refreshed.'),
      error: (error: unknown) => this.showError(error),
    });
  }

  private refreshStatus(): void {
    this.api.refreshStatus().subscribe({ error: (error: unknown) => this.showError(error) });
  }

  showSuccess(message: string): void {
    this.message = message;
    this.messageIsError = false;
  }

  showError(error: unknown): void {
    this.message = this.api.errorMessage(error);
    this.messageIsError = true;
  }
}
