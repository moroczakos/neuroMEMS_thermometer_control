import { Component, Input } from '@angular/core';
import { AppStatus } from '../../models';

@Component({
  selector: 'app-recent-panel',
  standalone: true,
  templateUrl: './recent-panel.component.html',
  styleUrl: './recent-panel.component.css',
})
export class RecentPanelComponent {
  @Input() logs: AppStatus['logs'] = [];
}
