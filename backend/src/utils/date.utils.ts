// Due dates are calendar days. They are stored as 00:00 UTC of the day, so the day is always the UTC date
// of the stored value, whatever the time zone of the server or of the person reading it.
export const dueDateFromDay = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

export const dayOf = (date: Date): string => date.toISOString().slice(0, 10);
