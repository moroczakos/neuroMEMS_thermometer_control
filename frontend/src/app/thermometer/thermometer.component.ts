import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppStatus, Probe, Settings, Tooltips } from '../models';

@Component({
  selector: 'app-thermometer',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './thermometer.component.html',
  styleUrl: './thermometer.component.css',
})
export class ThermometerComponent {
  @Input() status!: AppStatus;
  @Input() settings!: Settings;
  @Input() tooltips: Tooltips = {};
  @Input() showTooltips = true;
  @Input() dmmResources: string[] = [];
  @Input() sourceResources: string[] = [];
  @Input() probeNames: string[] = [];
  @Input() probeCalibration: Probe | undefined;
  @Input() thermometerResource = '';
  @Input() sourceResource = '';
  @Input() wireMode = '2-wire';

  @Output() thermometerResourceChange = new EventEmitter<string>();
  @Output() sourceResourceChange = new EventEmitter<string>();
  @Output() wireModeChange = new EventEmitter<string>();
  @Output() startMeasurement = new EventEmitter<boolean>();
  @Output() stopMeasurement = new EventEmitter<void>();

  formatValue(value: number | null | undefined, digits = 2): string {
    return value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);
  }
}
