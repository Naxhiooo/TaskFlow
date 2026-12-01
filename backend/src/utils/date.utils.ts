// Due dates are calendar days. They are stored as 00:00 UTC of the day, so the day is always the UTC date
// of the stored value, whatever the time zone of the server or of the person reading it.
export const dueDateFromDay = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

export const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

/** A time zone the runtime knows (an IANA name such as America/Santiago), or UTC for anything else. */
export const timeZoneOrUtc = (value: unknown): string => {
  if (typeof value !== 'string' || !value || value.length > 64) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    return 'UTC';
  }
};

/** The calendar day of an instant in a time zone, as YYYY-MM-DD. */
export const dayIn = (date: Date, timeZone: string): string => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(date).map((part) => [part.type, part.value]),
  );
  return `${parts['year']}-${parts['month']}-${parts['day']}`;
};

/** The calendar day `days` after (before, if negative) another one. */
export const addDays = (day: string, days: number): string => {
  const date = dueDateFromDay(day);
  date.setUTCDate(date.getUTCDate() + days);
  return dayOf(date);
};

/** Whole days from one calendar day to another (negative if `to` comes first). */
export const daysBetween = (from: string, to: string): number =>
  Math.round((dueDateFromDay(to).getTime() - dueDateFromDay(from).getTime()) / 86_400_000);
