import { trendScale } from './project-stats.component';
import { IWeeklyFlow } from '../../services/stats.service';

const weeks = (...values: number[]): IWeeklyFlow[] =>
  values.map((created, i) => ({ start: `2026-10-0${i + 1}`, end: `2026-10-0${i + 1}`, created, completed: 0 }));

describe('trendScale', () => {
  it('rounds the top up to steps of 1, 2 or 5 (also 2.5 from the tens on), with a line halfway', () => {
    expect(trendScale(weeks(0, 3))).toEqual({ max: 4, ticks: [0, 2, 4] });
    expect(trendScale(weeks(7))).toEqual({ max: 10, ticks: [0, 5, 10] });
    expect(trendScale(weeks(12, 4))).toEqual({ max: 20, ticks: [0, 10, 20] });
    expect(trendScale(weeks(41))).toEqual({ max: 50, ticks: [0, 25, 50] });
  });

  it('gives an empty trend a scale', () => {
    expect(trendScale([])).toEqual({ max: 2, ticks: [0, 1, 2] });
    expect(trendScale(weeks(0, 0))).toEqual({ max: 2, ticks: [0, 1, 2] });
  });
});
