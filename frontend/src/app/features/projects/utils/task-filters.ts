import { ITask, ITaskFilters } from '../../../shared/interfaces/task.interface';
import { addDays, localToday, toDateOnly } from '../../../shared/utils/date-only.utils';

/** "Due soon": from today through the next 7 days, the same window as the stats and "Mis tareas". */
export const SOON_DAYS = 7;

/** Lowercase and without accents, as the API compares (unaccent): "Diseño" → "diseno". */
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Every word of the search, anywhere in the title or the description, whatever the case or the accents. */
const matchesSearch = (task: ITask, search: string): boolean => {
  const text = fold(`${task.title}\n${task.description ?? ''}`);
  return fold(search).split(/\s+/).filter(Boolean).every((word) => text.includes(word));
};

/** Whether a task passes the filters of the board and the list. `today` is the user's own day, YYYY-MM-DD. */
export const matchesFilters = (task: ITask, filters: ITaskFilters, today = localToday()): boolean => {
  if (filters.priority   && task.priority !== filters.priority) return false;
  if (filters.assigneeId && !task.assignees?.some((a) => a.userId === filters.assigneeId)) return false;
  if (filters.search     && !matchesSearch(task, filters.search)) return false;
  if (!filters.due) return true;

  const due = toDateOnly(task.dueDate);
  if (filters.due === 'none') return !due;
  // A finished task is neither overdue nor due soon.
  if (!due || task.status === 'DONE') return false;
  return filters.due === 'overdue' ? due < today : due >= today && due <= addDays(today, SOON_DAYS);
};
