import { prisma } from '../config/database.config';
import { runExclusive, startScheduler } from '../jobs/scheduler';

jest.mock('../config/database.config', () => ({ prisma: { $transaction: jest.fn() } }));
jest.mock('../config/env.config', () => ({ env: { jobs: { enabled: true, timeZone: 'America/Santiago', hour: 8 } } }));
jest.mock('../utils/logger.utils', () => ({ logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() } }));

/** PostgreSQL answers whether the advisory lock was free. */
const lockIs = (free: boolean) => {
  const tx = { $queryRaw: jest.fn().mockResolvedValue([{ locked: free }]) };
  (prisma.$transaction as jest.Mock).mockImplementation(async (fn: (client: typeof tx) => unknown) => fn(tx));
  return tx;
};

const settle = () => new Promise((resolve) => jest.requireActual<typeof import('timers')>('timers').setImmediate(resolve));

describe('runExclusive', () => {
  beforeEach(() => jest.clearAllMocks());

  it('runs the job while holding its lock', async () => {
    const tx = lockIs(true);
    const job = { name: 'purge-archived', run: jest.fn() };

    expect(await runExclusive(job)).toBe(true);

    expect(job.run).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw.mock.calls[0].slice(1)).toEqual(['taskflow:purge-archived']);
  });

  it('skips the job when another instance holds its lock', async () => {
    lockIs(false);
    const job = { name: 'purge-archived', run: jest.fn() };

    expect(await runExclusive(job)).toBe(false);
    expect(job.run).not.toHaveBeenCalled();
  });
});

describe('startScheduler', () => {
  afterEach(() => jest.useRealTimers());

  it('runs each job once a day, from the configured hour on, in the configured time zone', async () => {
    // 7:50 in Santiago (UTC-3): not yet.
    jest.useFakeTimers({ now: new Date('2026-12-04T10:50:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    lockIs(true);
    const job = { name: 'purge-archived', run: jest.fn() };

    const stop = startScheduler([job]);
    await settle();
    expect(job.run).not.toHaveBeenCalled();

    // 8:00 there: due. Ten minutes later it already ran today.
    await jest.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(job.run).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(job.run).toHaveBeenCalledTimes(1);

    // The next day, again.
    await jest.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(job.run).toHaveBeenCalledTimes(2);
    stop();
  });

  it('tries a failed job again at the next check', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-04T12:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    lockIs(true);
    const job = { name: 'purge-archived', run: jest.fn().mockRejectedValueOnce(new Error('database down')) };

    const stop = startScheduler([job]);
    await settle();
    await jest.advanceTimersByTimeAsync(10 * 60 * 1000);

    expect(job.run).toHaveBeenCalledTimes(2);
    stop();
  });
});
