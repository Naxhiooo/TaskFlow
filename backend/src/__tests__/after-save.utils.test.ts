import { afterSave, AFTER_SAVE_PATIENCE_MS } from '../utils/after-save.utils';
import { logger } from '../utils/logger.utils';

jest.mock('../utils/logger.utils', () => ({ logger: { error: jest.fn(), warn: jest.fn() } }));

describe('afterSave', () => {
  afterEach(() => jest.useRealTimers());

  it('waits for what follows the change when it goes well', async () => {
    const order: string[] = [];

    await afterSave('Entry', async () => { await Promise.resolve(); order.push('entry'); });
    order.push('answer');

    expect(order).toEqual(['entry', 'answer']);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs a failure, also one thrown at once, and never passes it on', async () => {
    await expect(afterSave('Entry', async () => { throw new Error('Mongo down'); })).resolves.toBeUndefined();
    await expect(afterSave('Notice', () => { throw new Error('bad data'); })).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledWith('Entry failed after the change was saved', { error: 'Mongo down' });
    expect(logger.error).toHaveBeenCalledWith('Notice failed after the change was saved', { error: 'bad data' });
  });

  it('stops holding the answer after a while, and still logs a failure that comes later', async () => {
    jest.useFakeTimers();
    let fail!: (err: Error) => void;
    let answered = false;

    const pending = afterSave('Entry', () => new Promise((_resolve, reject) => { fail = reject; }))
      .then(() => { answered = true; });
    await jest.advanceTimersByTimeAsync(AFTER_SAVE_PATIENCE_MS - 1);
    expect(answered).toBe(false);

    await jest.advanceTimersByTimeAsync(1);
    await pending;
    expect(answered).toBe(true);
    expect(logger.warn).toHaveBeenCalledWith('Entry is taking long: the answer goes without waiting for it');

    fail(new Error('buffering timed out'));
    await Promise.resolve();
    await Promise.resolve();
    expect(logger.error).toHaveBeenCalledWith('Entry failed after the change was saved', { error: 'buffering timed out' });
  });
});
