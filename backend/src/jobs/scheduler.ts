import { prisma } from '../config/database.config';
import { env } from '../config/env.config';
import { logger } from '../utils/logger.utils';
import { dayIn } from '../utils/date.utils';

/** A job the API runs once a day, from env.jobs.hour on, in env.jobs.timeZone. */
export interface DailyJob {
  /** Names its PostgreSQL lock and its lines in the log. */
  name: string;
  run: (now: Date) => Promise<void>;
}

/** How often the API looks whether a job is due. */
const CHECK_EVERY_MS = 10 * 60 * 1000;
/** The longest a job holds its lock, and the connection that holds it. */
const MAX_RUN_MS = 15 * 60 * 1000;

const hourIn = (date: Date, timeZone: string): number =>
  Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(date));

/**
 * Runs the job unless another API instance is running it at this moment: a PostgreSQL advisory lock named after
 * the job, held by a transaction while it runs. Answers whether it ran. Every job must also be safe to run twice,
 * since another instance may run it again once this one finishes.
 */
export const runExclusive = (job: DailyJob, now = new Date()): Promise<boolean> =>
  prisma.$transaction(async (tx) => {
    const [{ locked }] = await tx.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_try_advisory_xact_lock(hashtext(${`taskflow:${job.name}`})) AS locked`;
    if (!locked) return false;
    await job.run(now);
    return true;
  }, { maxWait: 10_000, timeout: MAX_RUN_MS });

/**
 * From start-up on, checks every few minutes whether each job is due: once a day, from env.jobs.hour on. A job
 * that fails is tried again at the next check. Answers a function that stops the checks.
 */
export const startScheduler = (jobs: DailyJob[]): (() => void) => {
  const doneOn = new Map<string, string>();
  let checking = false;

  const check = async (): Promise<void> => {
    if (checking) return;
    checking = true;
    try {
      const now = new Date();
      if (hourIn(now, env.jobs.timeZone) < env.jobs.hour) return;
      const today = dayIn(now, env.jobs.timeZone);
      for (const job of jobs) {
        if (doneOn.get(job.name) === today) continue;
        try {
          const ran = await runExclusive(job, now);
          doneOn.set(job.name, today);
          logger.info(ran ? `Daily job ${job.name} done` : `Daily job ${job.name} skipped: another instance is running it`);
        } catch (err) {
          logger.error(`Daily job ${job.name} failed`, { error: err instanceof Error ? err.message : String(err) });
        }
      }
    } finally {
      checking = false;
    }
  };

  const timer = setInterval(() => void check(), CHECK_EVERY_MS);
  timer.unref();
  void check();
  return () => clearInterval(timer);
};
