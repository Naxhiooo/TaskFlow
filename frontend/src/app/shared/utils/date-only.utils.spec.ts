import { formatDateOnly, isPastDue, toDateOnly } from './date-only.utils';

describe('due dates', () => {
  afterEach(() => vi.useRealTimers());

  it('read the calendar day of a due date, in any of its shapes', () => {
    expect(toDateOnly('2026-12-22')).toBe('2026-12-22');
    expect(toDateOnly('2026-12-22T00:00:00.000Z')).toBe('2026-12-22');
    expect(toDateOnly(new Date('2026-12-22T00:00:00Z'))).toBe('2026-12-22');
    expect(toDateOnly(null)).toBeNull();
    expect(toDateOnly('no es una fecha')).toBeNull();
  });

  it('make a task overdue only from the day after its due day, in the user\'s own calendar', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 23, 30));

    expect(isPastDue('2026-12-22')).toBe(false);
    expect(isPastDue('2026-12-21')).toBe(true);
    expect(isPastDue(null)).toBe(false);
  });

  it('show the day that was chosen', () => {
    expect(formatDateOnly('2026-12-22')).toMatch(/^22 dic\.? 2026$/);
    expect(formatDateOnly(null)).toBe('—');
  });
});
