import { logger } from './logger.utils';

/** How long an answer waits for what follows its change. */
export const AFTER_SAVE_PATIENCE_MS = 2_000;

/**
 * Runs what follows a change already saved (notifications, the activity log): a failure is logged and goes no
 * further. Answering an error for a change that was saved made the user repeat it: a second task, a second comment.
 * Nor does a database that does not answer hold the answer back: MongoDB, unreachable, keeps each write waiting 10 s.
 * After AFTER_SAVE_PATIENCE_MS the answer goes without it, and the work goes on behind (still logging its failure).
 */
export const afterSave = async (what: string, run: () => Promise<unknown>): Promise<void> => {
  const done = new Promise<unknown>((resolve) => resolve(run())).then(
    () => undefined,
    (err: unknown) => {
      logger.error(`${what} failed after the change was saved`, { error: err instanceof Error ? err.message : String(err) });
    },
  );
  let timer: NodeJS.Timeout | undefined;
  const patience = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      logger.warn(`${what} is taking long: the answer goes without waiting for it`);
      resolve();
    }, AFTER_SAVE_PATIENCE_MS);
    timer.unref();
  });
  await Promise.race([done, patience]);
  clearTimeout(timer);
};
