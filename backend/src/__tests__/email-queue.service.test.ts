import { createEmailQueue } from '../services/email-queue.service';
import { logger } from '../utils/logger.utils';

jest.mock('../utils/logger.utils', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

/** An email that goes out when the test says so. */
const later = () => {
  let done!: () => void;
  const promise = new Promise<void>((resolve) => { done = resolve; });
  return { promise, done };
};

describe('emailQueue', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('sends one email at a time, in order, without the one who adds it waiting', async () => {
    const queue = createEmailQueue([1000]);
    const first = later();
    const sent: string[] = [];

    queue.add('First', () => { sent.push('first'); return first.promise; });
    queue.add('Second', async () => { sent.push('second'); });
    // The first one starts at once; the second waits for it.
    expect(sent).toEqual(['first']);

    first.done();
    await jest.advanceTimersByTimeAsync(0);
    expect(sent).toEqual(['first', 'second']);
  });

  it('sends the emails someone is waiting for before the bulk ones already queued', async () => {
    const queue = createEmailQueue([1000]);
    const first = later();
    const sent: string[] = [];

    queue.add('Due-date digest', () => { sent.push('digest 1'); return first.promise; }, { bulk: true });
    queue.add('Due-date digest', async () => { sent.push('digest 2'); }, { bulk: true });
    queue.add('Verification', async () => { sent.push('verification'); });

    first.done();
    await jest.advanceTimersByTimeAsync(0);
    expect(sent).toEqual(['digest 1', 'verification', 'digest 2']);
  });

  it('tries an email that failed again after each delay, and logs when it goes out', async () => {
    const queue = createEmailQueue([30_000, 120_000]);
    const send = jest.fn()
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValueOnce(undefined);

    queue.add('Verification', send);
    await jest.advanceTimersByTimeAsync(0);
    expect(logger.warn).toHaveBeenCalledWith('Verification email failed: trying again in 30 s', { error: 'ECONNREFUSED' });

    await jest.advanceTimersByTimeAsync(29_999);
    expect(send).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledWith('Verification email failed: trying again in 2 min', { error: 'ECONNREFUSED' });

    await jest.advanceTimersByTimeAsync(120_000);
    expect(send).toHaveBeenCalledTimes(3);
    expect(logger.info).toHaveBeenCalledWith('Verification email sent at attempt 3');
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('gives an email up after the last attempt, in the error log, and goes on with the others meanwhile', async () => {
    const queue = createEmailQueue([1000]);
    const failing = jest.fn().mockRejectedValue(new Error('550 mailbox unavailable'));
    const other = jest.fn().mockResolvedValue(undefined);

    queue.add('Password reset', failing);
    queue.add('Due-date digest', other);
    await jest.advanceTimersByTimeAsync(0);
    expect(other).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1000);
    expect(failing).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledWith('Password reset email failed at attempt 2: given up', { error: '550 mailbox unavailable' });

    await jest.advanceTimersByTimeAsync(60 * 60_000);
    expect(failing).toHaveBeenCalledTimes(2);
  });

  it('counts an email that throws before it starts as a failure', async () => {
    const queue = createEmailQueue([]);

    queue.add('Verification', () => { throw new Error('bad template'); });
    await jest.advanceTimersByTimeAsync(0);

    expect(logger.error).toHaveBeenCalledWith('Verification email failed at attempt 1: given up', { error: 'bad template' });
  });

  it('on shutdown waits for the emails ready to go out, not for those waiting to be tried again, and gives what is left', async () => {
    const queue = createEmailQueue([1000]);
    expect(await queue.settle(2000)).toEqual([]);

    const slow = later();
    queue.add('Verification', () => slow.promise);
    queue.add('Password reset', async () => undefined);
    queue.add('Account exists notice', async () => { throw new Error('SMTP down'); });
    const settled = queue.settle(2000);

    slow.done();
    await jest.advanceTimersByTimeAsync(0);
    expect(await settled).toEqual(['Account exists notice']);
  });

  it('on shutdown stops waiting at the limit', async () => {
    const queue = createEmailQueue([1000]);
    queue.add('Verification', () => new Promise(() => undefined));
    queue.add('Password reset', async () => undefined);

    const settled = queue.settle(2000);
    await jest.advanceTimersByTimeAsync(2000);

    expect(await settled).toEqual(['Verification', 'Password reset']);
  });
});
