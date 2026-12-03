import { Component, DestroyRef, ViewEncapsulation, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { AppApiService } from '../app-api.service';
import { AppStateService } from '../app-state.service';
import { Probe, Settings } from '../models';

@Component({
  selector: 'app-recalibration',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './recalibration.component.html',
  styleUrls: ['../app.component.css', './recalibration.component.css'],
  encapsulation: ViewEncapsulation.None,
})
export class RecalibrationComponent {
  probes: Record<string, Probe> = {};
  probeNames: string[] = [];
  settings: Settings = {};
  recalibrationFile: File | null = null;
  message = '';
  messageIsError = false;
  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private readonly api: AppApiService,
    private readonly state: AppStateService,
  ) {
    this.state.probes$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((probes) => {
      this.probes = probes;
      this.probeNames = Object.keys(probes);
    });
    this.state.settings$.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((settings) => (this.settings = settings));
  }

  onFile(event: Event): void {
    this.recalibrationFile = (event.target as HTMLInputElement).files?.item(0) ?? null;
  }

  probeCalibration(): Probe | undefined {
    return this.probes[String(this.settings['probe'] ?? '')];
  }

  recalibrate(): void {
    if (!this.recalibrationFile) {
      this.showFailure('Choose a resistance CSV file first.');
      return;
    }
    const form = new FormData();
    form.append('file', this.recalibrationFile);
    form.append('probe', String(this.settings['probe'] ?? ''));
    this.api.recalibrate(form).subscribe({
      next: (blob) => {
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        link.href = url;
        link.download = this.recalibratedFilename();
        link.click();
        URL.revokeObjectURL(url);
        this.showSuccess('Calibrated CSV downloaded.');
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  recalibratedFilename(): string {
    const filename = this.recalibrationFile?.name ?? 'calibrated.csv';
    const dot = filename.lastIndexOf('.');
    const base = dot > 0 ? filename.slice(0, dot) : filename;
    const extension = dot > 0 ? filename.slice(dot) : '.csv';
    const probe = String(this.settings['probe'] ?? 'probe');
    const parts = base.split('_');
    if (parts.length >= 4 && parts[0] === 'log') {
      parts.splice(1, 0, probe);
      parts.splice(-2, 0, 'Temperature');
      return `${parts.join('_')}${extension}`;
    }
    return `${probe}_${base}${extension}`;
  }

  private showSuccess(message: string): void { this.message = message; this.messageIsError = false; }
  private showFailure(message: string): void { this.message = message; this.messageIsError = true; }
  private showError(error: unknown): void {
    this.message = this.api.errorMessage(error);
    this.messageIsError = true;
  }
}
