import { logger } from '../utils/logger.utils';

/**
 * How long an email that failed waits before each new attempt: 30 s, 2 min and 10 min. After the last one it is
 * given up, and the error log says so.
 */
export const EMAIL_RETRY_DELAYS_MS: readonly number[] = [30_000, 2 * 60_000, 10 * 60_000];

interface IEmailJob {
  /** What the email is, for the log: never who it goes to. */
  what:     string;
  send:     () => Promise<unknown>;
  /** An email that can wait: see add. */
  bulk:     boolean;
  /** Attempts that failed so far. */
  failures: number;
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** "30 s", "2 min": a delay, for the log. */
const delayText = (ms: number): string => (ms >= 60_000 ? `${ms / 60_000} min` : `${ms / 1000} s`);

/**
 * The emails the API sends on its own (the account emails, the daily reminders) go out from a queue, one at a time:
 * the request that adds one does not wait for the SMTP server, nor fails with it. An email that fails is tried again
 * after each of `retryDelays`. The queue lives in memory: what is still in it when the API stops is lost, and the
 * shutdown logs what (settle).
 */
export const createEmailQueue = (retryDelays: readonly number[] = EMAIL_RETRY_DELAYS_MS) => {
  // Ready to go out: those someone is waiting for first, then the bulk ones.
  const ready: IEmailJob[] = [];
  const bulk: IEmailJob[] = [];
  const next = (): IEmailJob | undefined => ready.shift() ?? bulk.shift();
  const retries = new Map<NodeJS.Timeout, IEmailJob>();
  const whenIdle: (() => void)[] = [];
  let sending: IEmailJob | null = null;

  const attempt = async (job: IEmailJob): Promise<void> => {
    try {
      await job.send();
      if (job.failures) logger.info(`${job.what} email sent at attempt ${job.failures + 1}`);
    } catch (err) {
      job.failures++;
      const delay = retryDelays[job.failures - 1];
      if (delay === undefined) {
        logger.error(`${job.what} email failed at attempt ${job.failures}: given up`, { error: errorText(err) });
        return;
      }
      logger.warn(`${job.what} email failed: trying again in ${delayText(delay)}`, { error: errorText(err) });
      // Unref'd: a retry waiting for its turn does not keep the process alive.
      const timer = setTimeout(() => {
        retries.delete(timer);
        enqueue(job);
      }, delay);
      timer.unref();
      retries.set(timer, job);
    }
  };

  // One email at a time, until none is ready. `sending` is set from the first call on, without awaiting anything
  // before it: an email added meanwhile joins this same run instead of starting another.
  const work = async (): Promise<void> => {
    for (let job = next(); job; job = next()) {
      sending = job;
      await attempt(job);
    }
    sending = null;
    whenIdle.splice(0).forEach((resolve) => resolve());
  };

  const enqueue = (job: IEmailJob): void => {
    (job.bulk ? bulk : ready).push(job);
    if (!sending) void work();
  };

  return {
    /**
     * Queues an email. `what` names it in the log (never with the address). A `bulk` one (the daily reminders) goes
     * after those someone is waiting for: a verification email does not wait behind every reminder of the morning.
     */
    add: (what: string, send: () => Promise<unknown>, { bulk = false }: { bulk?: boolean } = {}): void =>
      enqueue({ what, send, bulk, failures: 0 }),

    /**
     * For the shutdown: waits, at most `ms`, for the emails ready to go out (not for those waiting to be tried
     * again), and gives what is left unsent.
     */
    settle: async (ms: number): Promise<string[]> => {
      if (sending) {
        let timer: NodeJS.Timeout | undefined;
        await Promise.race([
          new Promise<void>((resolve) => whenIdle.push(resolve)),
          new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); }),
        ]);
        clearTimeout(timer);
      }
      return [...(sending ? [sending] : []), ...ready, ...bulk, ...retries.values()].map((job) => job.what);
    },
  };
};

export type EmailQueue = ReturnType<typeof createEmailQueue>;

export const emailQueue: EmailQueue = createEmailQueue();
