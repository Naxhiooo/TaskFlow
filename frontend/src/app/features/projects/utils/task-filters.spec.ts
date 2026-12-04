import { matchesFilters } from './task-filters';
import { ITask } from '../../../shared/interfaces/task.interface';

const TODAY = '2026-12-01';
const task = (fields: Partial<ITask> = {}) => ({ id: 't', title: 'Diseño del login', status: 'TODO', priority: 'MEDIUM', dueDate: null, assignees: [], ...fields }) as ITask;
const due = (day: string, fields: Partial<ITask> = {}) => task({ dueDate: `${day}T00:00:00.000Z`, ...fields });

describe('matchesFilters', () => {
  it('lets everything through without filters', () => {
    expect(matchesFilters(task(), {}, TODAY)).toBe(true);
  });

  it('filters by priority, assignee and words of the title', () => {
    const t = task({ priority: 'HIGH', assignees: [{ userId: 'u1', user: { id: 'u1', name: 'Ana', avatarUrl: null } }] });

    expect(matchesFilters(t, { priority: 'HIGH', assigneeId: 'u1', search: 'LOGIN' }, TODAY)).toBe(true);
    expect(matchesFilters(t, { priority: 'LOW' }, TODAY)).toBe(false);
    expect(matchesFilters(t, { assigneeId: 'u2' }, TODAY)).toBe(false);
    expect(matchesFilters(t, { search: 'pagos' }, TODAY)).toBe(false);
  });

  it('searches the title and the description, whatever the case or the accents', () => {
    const t = task({ title: 'Diseño del login', description: 'Revisar el FORMULARIO de pagos' });

    expect(matchesFilters(t, { search: 'diseno' }, TODAY)).toBe(true);
    expect(matchesFilters(t, { search: 'DISEÑO' }, TODAY)).toBe(true);
    expect(matchesFilters(t, { search: 'formulario' }, TODAY)).toBe(true);
    expect(matchesFilters(t, { search: 'pagos   diseno' }, TODAY)).toBe(true);
    expect(matchesFilters(t, { search: 'diseno tarjeta' }, TODAY)).toBe(false);
  });

  it('counts as overdue only open tasks whose day has passed', () => {
    expect(matchesFilters(due('2026-11-30'), { due: 'overdue' }, TODAY)).toBe(true);
    expect(matchesFilters(due(TODAY), { due: 'overdue' }, TODAY)).toBe(false);
    expect(matchesFilters(due('2026-11-30', { status: 'DONE' }), { due: 'overdue' }, TODAY)).toBe(false);
    expect(matchesFilters(task(), { due: 'overdue' }, TODAY)).toBe(false);
  });

  it('counts as due soon the open tasks due from today through 7 days', () => {
    expect(matchesFilters(due(TODAY), { due: 'soon' }, TODAY)).toBe(true);
    expect(matchesFilters(due('2026-12-08'), { due: 'soon' }, TODAY)).toBe(true);
    expect(matchesFilters(due('2026-12-09'), { due: 'soon' }, TODAY)).toBe(false);
    expect(matchesFilters(due('2026-11-30'), { due: 'soon' }, TODAY)).toBe(false);
    expect(matchesFilters(due('2026-12-02', { status: 'DONE' }), { due: 'soon' }, TODAY)).toBe(false);
  });

  it('finds the tasks without a due date', () => {
    expect(matchesFilters(task(), { due: 'none' }, TODAY)).toBe(true);
    expect(matchesFilters(due(TODAY), { due: 'none' }, TODAY)).toBe(false);
  });
});
