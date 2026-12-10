import { Component, EventEmitter, Input, Output, ChangeDetectionStrategy } from '@angular/core';
import { CdkMenu, CdkMenuItem, CdkMenuTrigger } from '@angular/cdk/menu';
import { ITask, TaskStatus } from '../../../../shared/interfaces/task.interface';
import { PriorityLabelPipe } from '../../../../shared/pipes/priority-label.pipe';
import { StatusLabelPipe } from '../../../../shared/pipes/status-label.pipe';
import { DateFormatPipe } from '../../../../shared/pipes/date-format.pipe';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import { TruncatePipe } from '../../../../shared/pipes/truncate.pipe';
import { TextOnPipe } from '../../../../shared/pipes/text-on.pipe';
import { isPastDue } from '../../../../shared/utils/date-only.utils';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

/** A move asked for from a card's menu: to another column, or one place up or down in its own. */
export type TaskMove = { status: TaskStatus } | { offset: -1 | 1 };

@Component({
  selector: 'app-task-card',
  standalone: true,
  imports: [PriorityLabelPipe, StatusLabelPipe, DateFormatPipe, InitialsPipe, TruncatePipe, TextOnPipe, CdkMenuTrigger, CdkMenu, CdkMenuItem, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './task-card.component.html',
})
export class TaskCardComponent {
  @Input() task!: ITask;
  @Input() projectId!: string;
  /** Whether the user may move the card, the rule of dragging it: only then does it have the «Mover a…» menu. */
  @Input() movable = false;
  /** The columns the menu offers. */
  @Input() moveTargets: TaskStatus[] = [];
  @Input() canMoveUp   = false;
  @Input() canMoveDown = false;
  @Output() move = new EventEmitter<TaskMove>();

  get isOverdue(): boolean {
    return this.task.status !== 'DONE' && isPastDue(this.task.dueDate);
  }
}
