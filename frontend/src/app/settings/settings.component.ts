import { Component, DestroyRef, ViewEncapsulation, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { AppApiService } from '../app-api.service';
import { AppStateService } from '../app-state.service';
import { Settings } from '../models';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './settings.component.html',
  styleUrls: ['../app.component.css', './settings.component.css'],
  encapsulation: ViewEncapsulation.None,
})
export class SettingsComponent {
  settings: Settings = {};
  message = '';
  messageIsError = false;
  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private readonly api: AppApiService,
    private readonly state: AppStateService,
  ) {
    this.state.settings$.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((settings) => (this.settings = settings));
  }

  saveSettings(): void {
    const editable: Settings = {};
    for (const key of [
      'selected_output_folder', 'show_tooltip', 'enable_digital_io',
      'max_points_to_plot', 'max_queue_size', 'interval', 'avg_count',
      'wire_mode', 'probe', 'cycles', 'cycle_sequence',
      'input_folder', 'output_folder', 'log_folder',
    ]) {
      const value = this.settings[key];
      if (value !== undefined) editable[key] = value;
    }
    this.api.saveSettings(editable).subscribe({
      next: (settings) => {
        this.settings = settings;
        this.showSuccess('Settings saved.');
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  chooseFolder(key: 'input_folder' | 'output_folder' | 'log_folder'): void {
    this.api.chooseFolder(key).subscribe({
      next: (result) => {
        if (!result.cancelled) {
          this.settings[key] = result.folder;
          this.showSuccess('Folder selected. Save settings to apply it.');
        }
      },
      error: (error: unknown) => this.showError(error),
    });
  }

  private showSuccess(message: string): void { this.message = message; this.messageIsError = false; }
  private showError(error: unknown): void {
    this.message = this.api.errorMessage(error);
    this.messageIsError = true;
  }
}
