import { ITask, ITaskFilters } from '../../../shared/interfaces/task.interface';
import { addDays, localToday, toDateOnly } from '../../../shared/utils/date-only.utils';

/** "Due soon": from today through the next 7 days, the same window as the stats and "Mis tareas". */
export const SOON_DAYS = 7;

/** Whether a task passes the filters of the board and the list. `today` is the user's own day, YYYY-MM-DD. */
export const matchesFilters = (task: ITask, filters: ITaskFilters, today = localToday()): boolean => {
  if (filters.priority   && task.priority !== filters.priority) return false;
  if (filters.assigneeId && !task.assignees?.some((a) => a.userId === filters.assigneeId)) return false;
  if (filters.search     && !task.title.toLowerCase().includes(filters.search.toLowerCase())) return false;
  if (!filters.due) return true;

  const due = toDateOnly(task.dueDate);
  if (filters.due === 'none') return !due;
  // A finished task is neither overdue nor due soon.
  if (!due || task.status === 'DONE') return false;
  return filters.due === 'overdue' ? due < today : due >= today && due <= addDays(today, SOON_DAYS);
};
