import { TestBed } from '@angular/core/testing';
import { KanbanFiltersComponent } from './kanban-filters.component';
import { ITaskFilters } from '../../../../shared/interfaces/task.interface';

describe('KanbanFiltersComponent', () => {
  let bar: KanbanFiltersComponent;
  let emitted: ITaskFilters[];

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [KanbanFiltersComponent] });
    TestBed.overrideComponent(KanbanFiltersComponent, { set: { template: '' } });
    bar = TestBed.createComponent(KanbanFiltersComponent).componentInstance;
    emitted = [];
    bar.filtersChange.subscribe((filters) => emitted.push(filters));
  });

  it('shows filters set from outside without announcing them as a change', () => {
    bar.value = { due: 'overdue', assigneeId: 'u1' };

    expect(bar.form.getRawValue()).toEqual({ search: '', priority: '', assigneeId: 'u1', due: 'overdue' });
    expect(bar.hasActiveFilters).toBe(true);
    expect(emitted).toEqual([]);
  });

  it('announces what the user picks, leaving out the empty fields', () => {
    bar.form.controls.due.setValue('soon');
    bar.form.controls.search.setValue('login');

    expect(emitted.at(-1)).toEqual({ search: 'login', priority: undefined, assigneeId: undefined, due: 'soon' });
  });

  it('clears every filter', () => {
    bar.value = { due: 'none', priority: 'HIGH' };

    bar.clear();

    expect(emitted.at(-1)).toEqual({ search: undefined, priority: undefined, assigneeId: undefined, due: undefined });
  });
});
