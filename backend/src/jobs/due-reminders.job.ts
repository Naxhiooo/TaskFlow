import { env } from '../config/env.config';
import { taskRepository } from '../repositories/task.repository';
import { ReminderKind, reminderRepository } from '../repositories/reminder.repository';
import { notificationService } from '../services/notification.service';
import { IPreferences, allows, notificationPreferenceService } from '../services/notification-preference.service';
import { IDueDigestItem, emailService } from '../services/email.service';
import { emailQueue } from '../services/email-queue.service';
import { addDays, dayIn, dayOf, dueDateFromDay } from '../utils/date.utils';
import { logger } from '../utils/logger.utils';
import { DailyJob } from './scheduler';

/**
 * An overdue task is reminded once, if it fell due within this many days: neither a task forgotten long ago, nor
 * all of them at once the first day the reminders run.
 */
export const OVERDUE_WINDOW_DAYS = 7;

/** "3 dic": a due day, read as the calendar day it is. */
const shortDay = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * Each morning, for every open task assigned to someone that is due today, or fell due in the last
 * OVERDUE_WINDOW_DAYS days: a notification in each assignee's bell, and one email per person listing their tasks.
 * Both follow the person's settings. Each reminder is claimed first in task_reminders, whose unique key keeps a
 * second run (or a second API instance) from repeating it. Today is the day in JOBS_TIME_ZONE. The emails go through
 * the email queue, after the account emails, and are tried again if they fail; `emails` counts those queued.
 */
export const sendDueReminders = async (now: Date): Promise<{ reminders: number; emails: number }> => {
  const today = dayIn(now, env.jobs.timeZone);
  const tasks = await taskRepository.findDueForReminders(dueDateFromDay(addDays(today, -OVERDUE_WINDOW_DAYS)), dueDateFromDay(today));

  const settings = new Map<string, IPreferences>();
  const digests = new Map<string, { name: string; email: string; items: IDueDigestItem[] }>();
  let reminders = 0;

  for (const task of tasks) {
    const due = dayOf(task.dueDate!);
    const kind: ReminderKind = due === today ? 'due_today' : 'overdue';

    for (const { user } of task.assignees) {
      if (!settings.has(user.id)) settings.set(user.id, await notificationPreferenceService.load(user.id));
      const prefs = settings.get(user.id)!;
      const inApp = allows(prefs, 'task.due', task.projectId, 'inApp');
      const email = allows(prefs, 'task.due', task.projectId, 'email');
      if (!inApp && !email) continue;
      if (!(await reminderRepository.claim(task.id, user.id, kind, task.dueDate!))) continue;
      reminders++;

      if (inApp) {
        await notificationService.deliver({
          userId: user.id, type: 'task.due',
          title: kind === 'due_today' ? `Vence hoy: "${task.title}"` : `Se venció: "${task.title}"`,
          body:  kind === 'due_today' ? `En ${task.project.name}` : `Vencía el ${shortDay(due)}, en ${task.project.name}`,
          projectId: task.projectId, taskId: task.id,
          metadata: { kind, dueDate: due },
        });
      }
      if (email) {
        const digest = digests.get(user.id) ?? { name: user.name, email: user.email, items: [] };
        digest.items.push({ taskId: task.id, title: task.title, projectId: task.projectId, projectName: task.project.name, dueDate: due, kind });
        digests.set(user.id, digest);
      }
    }
  }

  for (const digest of digests.values()) {
    emailQueue.add('Due-date digest', () => emailService.sendDueDigest(digest.email, digest.name, digest.items), { bulk: true });
  }
  const emails = digests.size;

  if (reminders) logger.info(`Due-date reminders: ${reminders} sent, ${emails} emails queued`);
  return { reminders, emails };
};

export const dueRemindersJob: DailyJob = { name: 'due-reminders', run: async (now) => { await sendDueReminders(now); } };
