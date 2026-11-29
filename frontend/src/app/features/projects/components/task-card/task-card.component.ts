import { Component, Input } from '@angular/core';
import { ITask } from '../../../../shared/interfaces/task.interface';
import { PriorityLabelPipe } from '../../../../shared/pipes/priority-label.pipe';
import { DateFormatPipe } from '../../../../shared/pipes/date-format.pipe';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import { TruncatePipe } from '../../../../shared/pipes/truncate.pipe';
import { isPastDue } from '../../../../shared/utils/date-only.utils';

@Component({
  selector: 'app-task-card',
  standalone: true,
  imports: [PriorityLabelPipe, DateFormatPipe, InitialsPipe, TruncatePipe],
  templateUrl: './task-card.component.html',
})
export class TaskCardComponent {
  @Input() task!: ITask;
  @Input() projectId!: string;

  get isOverdue(): boolean {
    return this.task.status !== 'DONE' && isPastDue(this.task.dueDate);
  }
}
