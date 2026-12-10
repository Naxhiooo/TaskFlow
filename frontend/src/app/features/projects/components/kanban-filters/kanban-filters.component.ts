import { Component, EventEmitter, Input, Output, inject, ChangeDetectionStrategy } from '@angular/core';
import { ReactiveFormsModule, FormBuilder } from '@angular/forms';
import { DueFilter, ITaskFilters, TaskPriority } from '../../../../shared/interfaces/task.interface';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

interface FilterForm { search: string; priority: string; assigneeId: string; due: string }

const toForm = (filters: ITaskFilters): FilterForm => ({
  search: filters.search ?? '', priority: filters.priority ?? '', assigneeId: filters.assigneeId ?? '', due: filters.due ?? '',
});

@Component({
  selector: 'app-kanban-filters',
  standalone: true,
  imports: [ReactiveFormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './kanban-filters.component.html',
})
export class KanbanFiltersComponent {
  @Input() members: IProjectMember[] = [];
  @Output() filtersChange = new EventEmitter<ITaskFilters>();

  private readonly fb = inject(FormBuilder);
  readonly form = this.fb.nonNullable.group<FilterForm>({ search: '', priority: '', assigneeId: '', due: '' });

  /**
   * The filters in force, which the page keeps: the board and the list share them, and the stats can set
   * them. The bar shows them without announcing a change, and leaves alone a form that already shows them,
   * so typing in the search box is never disturbed.
   */
  @Input() set value(filters: ITaskFilters) {
    const next = toForm(filters);
    const current = this.form.getRawValue();
    if ((Object.keys(next) as (keyof FilterForm)[]).some((key) => next[key] !== current[key])) {
      this.form.setValue(next, { emitEvent: false });
    }
  }

  readonly priorities: { value: TaskPriority; label: string }[] = [
    { value: 'LOW',      label: 'Baja' },
    { value: 'MEDIUM',   label: 'Media' },
    { value: 'HIGH',     label: 'Alta' },
    { value: 'CRITICAL', label: 'Crítica' },
  ];

  readonly dueOptions: { value: DueFilter; label: string }[] = [
    { value: 'overdue', label: 'Vencidas' },
    { value: 'soon',    label: 'Vencen en 7 días' },
    { value: 'none',    label: 'Sin fecha' },
  ];

  constructor() {
    this.form.valueChanges.subscribe(() => {
      const value = this.form.getRawValue();
      this.filtersChange.emit({
        search:     value.search     || undefined,
        priority:   (value.priority  || undefined) as TaskPriority | undefined,
        assigneeId: value.assigneeId || undefined,
        due:        (value.due       || undefined) as DueFilter | undefined,
      });
    });
  }

  clear(): void {
    this.form.reset({ search: '', priority: '', assigneeId: '', due: '' });
  }

  get hasActiveFilters(): boolean {
    const v = this.form.getRawValue();
    return !!(v.search || v.priority || v.assigneeId || v.due);
  }
}
