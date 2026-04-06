import { Component, Input, Output, EventEmitter } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, FormGroup } from '@angular/forms';
import { ITaskFilters, TaskPriority } from '../../../../shared/interfaces/task.interface';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';

@Component({
  selector: 'app-kanban-filters',
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: './kanban-filters.component.html',
})
export class KanbanFiltersComponent {
  @Input() members: IProjectMember[] = [];
  @Output() filtersChange = new EventEmitter<ITaskFilters>();

  readonly priorities: { value: TaskPriority; label: string }[] = [
    { value: 'LOW',      label: 'Baja' },
    { value: 'MEDIUM',   label: 'Media' },
    { value: 'HIGH',     label: 'Alta' },
    { value: 'CRITICAL', label: 'Crítica' },
  ];

  form: FormGroup;

  constructor(private fb: FormBuilder) {
    this.form = this.fb.group({
      search:     [''],
      priority:   [''],
      assigneeId: [''],
    });

    this.form.valueChanges.subscribe((value) => {
      this.filtersChange.emit({
        search:     value.search     || undefined,
        priority:   value.priority   || undefined,
        assigneeId: value.assigneeId || undefined,
      });
    });
  }

  clear(): void {
    this.form.reset({ search: '', priority: '', assigneeId: '' });
  }

  get hasActiveFilters(): boolean {
    const v = this.form.value;
    return !!(v.search || v.priority || v.assigneeId);
  }
}
