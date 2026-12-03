import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppStatus, CycleStep, Settings, Tooltips } from '../models';
import { CycleSequenceEditorComponent } from './cycle-sequence-editor/cycle-sequence-editor.component';
import { CycleWaveformComponent } from './cycle-waveform/cycle-waveform.component';

@Component({
  selector: 'app-current-cycle',
  standalone: true,
  imports: [CycleSequenceEditorComponent, CycleWaveformComponent, FormsModule],
  templateUrl: './current-cycle.component.html',
  styleUrl: './current-cycle.component.css',
})
export class CurrentCycleComponent {
  @Input() status!: AppStatus;
  @Input() settings!: Settings;
  @Input() tooltips: Tooltips = {};
  @Input() showTooltips = true;
  @Input() sourceResources: string[] = [];
  @Input() currentResource = '';
  @Input() wireMode = '2-wire';
  @Input() cycleSequence: CycleStep[] = [];

  @Output() currentResourceChange = new EventEmitter<string>();
  @Output() startCycle = new EventEmitter<void>();
  @Output() stopCycle = new EventEmitter<void>();
  @Output() saveCycleSequence = new EventEmitter<CycleStep[]>();
  @Output() importSuccess = new EventEmitter<string>();
  @Output() sequenceError = new EventEmitter<unknown>();

  formatValue(value: number | null | undefined, digits = 2): string {
    return value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);
  }

  cycleCount(): number {
    return Number(this.settings['cycles'] ?? 1);
  }
}
