import { Component, ElementRef, EventEmitter, Input, OnChanges, Output, SimpleChanges, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppStatus, CycleStep, Tooltips } from '../../models';
import { validCycleSequence } from '../cycle-sequence';

@Component({
  selector: 'app-cycle-sequence-editor',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './cycle-sequence-editor.component.html',
  styleUrl: './cycle-sequence-editor.component.css',
})
export class CycleSequenceEditorComponent implements OnChanges {
  @Input() status!: AppStatus;
  @Input() tooltips: Tooltips = {};
  @Input() showTooltips = true;
  @Input() cycleSequence: CycleStep[] = [];

  @Output() saveCycleSequence = new EventEmitter<CycleStep[]>();
  @Output() importSuccess = new EventEmitter<string>();
  @Output() error = new EventEmitter<unknown>();

  @ViewChild('cycleSequenceDialog') private dialog!: ElementRef<HTMLDialogElement>;

  cycleSequenceDraft: CycleStep[] = [];
  private isOpen = false;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['cycleSequence'] && !changes['cycleSequence'].firstChange && this.isOpen) {
      this.dialog.nativeElement.close();
      this.isOpen = false;
    }
  }

  open(): void {
    this.cycleSequenceDraft = this.cycleSequence.map((step) => ({ ...step }));
    this.dialog.nativeElement.showModal();
    this.isOpen = true;
  }

  onDialogClose(): void {
    this.isOpen = false;
  }

  addStep(): void {
    this.cycleSequenceDraft = [...this.cycleSequenceDraft, { current: 0.001, duration: 1, digital_io: 'low' }];
  }

  removeStep(index: number): void {
    if (index > 0 && this.cycleSequenceDraft.length > 2) {
      this.cycleSequenceDraft = this.cycleSequenceDraft.filter((_, stepIndex) => stepIndex !== index);
    }
  }

  moveStep(index: number, offset: -1 | 1): void {
    const targetIndex = index + offset;
    if (index <= 0 || targetIndex <= 0 || targetIndex >= this.cycleSequenceDraft.length) return;
    const reordered = [...this.cycleSequenceDraft];
    [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];
    this.cycleSequenceDraft = reordered;
  }

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.item(0);
    input.value = '';
    if (!file) return;
    try {
      const sequence = validCycleSequence(JSON.parse(await file.text()));
      if (!sequence) throw new Error('JSON must contain an offset followed by one or more valid steps.');
      this.cycleSequenceDraft = sequence;
      this.importSuccess.emit('Cycle sequence loaded.');
    } catch (error) {
      this.error.emit(error);
    }
  }

  export(): void {
    const blob = new Blob([JSON.stringify(this.cycleSequenceDraft, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = 'cycle_sequence.json';
    link.click();
    URL.revokeObjectURL(url);
  }

  save(): void {
    this.saveCycleSequence.emit(this.cycleSequenceDraft.map((step) => ({ ...step })));
  }
}
