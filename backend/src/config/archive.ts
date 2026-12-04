/** Days a deleted (archived) project or task can be restored before the daily purge removes it for good. */
export const ARCHIVE_RETENTION_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** When the purge removes something archived at `archivedAt`. */
export const purgeDate = (archivedAt: Date): Date => new Date(archivedAt.getTime() + ARCHIVE_RETENTION_DAYS * DAY_MS);

/** What was archived before this moment is due for the purge. */
export const purgeCutoff = (now: Date): Date => new Date(now.getTime() - ARCHIVE_RETENTION_DAYS * DAY_MS);
