import { prisma } from '../config/database.config';

export type ReminderKind = 'due_today' | 'overdue';

export const reminderRepository = {
  /**
   * Records that the user is reminded of the task, for this kind and due day. False when that reminder already
   * went out (an earlier run, or another API instance at this moment): the insert skips a row whose unique key
   * exists (ON CONFLICT DO NOTHING), so only one caller ever gets true.
   */
  claim: async (taskId: string, userId: string, kind: ReminderKind, dueDate: Date): Promise<boolean> =>
    (await prisma.taskReminder.createMany({ data: [{ taskId, userId, kind, dueDate }], skipDuplicates: true })).count === 1,
};
