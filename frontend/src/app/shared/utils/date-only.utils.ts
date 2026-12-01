// Due dates are calendar days, not instants. The API stores one as 00:00 UTC of that day, so the day is the
// value's UTC date: read in local time it would be the previous day anywhere west of Greenwich.

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, '0');

/** The calendar day of a due date, as YYYY-MM-DD. */
export const toDateOnly = (value: string | Date | null | undefined): string | null => {
  if (!value) return null;
  if (typeof value === 'string' && DATE_ONLY.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  return isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
};

/** Today in the user's own calendar, as YYYY-MM-DD. */
export const localToday = (now = new Date()): string =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

/** The calendar day `days` after (before, if negative) another one, as YYYY-MM-DD. */
export const addDays = (day: string, days: number): string => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/** A task is overdue once the user's today is after its due day; the due day itself is not overdue. */
export const isPastDue = (value: string | Date | null | undefined): boolean => {
  const day = toDateOnly(value);
  return !!day && localToday() > day;
};

/** "22 dic 2026": the due day as the user picked it. */
export const formatDateOnly = (value: string | Date | null | undefined): string => {
  const day = toDateOnly(value);
  if (!day) return '—';
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('es-ES', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
};
