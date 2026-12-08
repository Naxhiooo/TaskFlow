import { sendDueReminders } from '../jobs/due-reminders.job';
import { taskRepository } from '../repositories/task.repository';
import { reminderRepository } from '../repositories/reminder.repository';
import { notificationService } from '../services/notification.service';
import { notificationPreferenceService } from '../services/notification-preference.service';
import { emailService } from '../services/email.service';
import { emailQueue } from '../services/email-queue.service';

jest.mock('../config/env.config', () => ({ env: { jobs: { enabled: true, timeZone: 'America/Santiago', hour: 8 } } }));
jest.mock('../repositories/task.repository');
jest.mock('../repositories/reminder.repository');
jest.mock('../services/notification.service');
jest.mock('../services/notification-preference.service', () => ({
  ...jest.requireActual('../services/notification-preference.service'),
  notificationPreferenceService: { load: jest.fn() },
}));
jest.mock('../services/email.service', () => ({ emailService: { sendDueDigest: jest.fn() } }));
// Starts each email at once and keeps a failure to itself, as the queue does (its own tests cover the retries).
jest.mock('../services/email-queue.service', () => ({
  emailQueue: { add: jest.fn((_what: string, send: () => unknown) => { Promise.resolve(send()).catch(() => undefined); }) },
}));
jest.mock('../utils/logger.utils', () => ({ logger: { info: jest.fn(), error: jest.fn() } }));

// 9 a.m. on December 4 in Santiago (UTC-3).
const NOW = new Date('2026-12-04T12:00:00Z');
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const person = (id: string) => ({ user: { id, name: `Nombre ${id}`, email: `${id}@test.dev` } });
const task = (id: string, due: string, assignees: string[], projectId = 'p1') => ({
  id, title: `Tarea ${id}`, dueDate: day(due), projectId, project: { name: `Proyecto ${projectId}` }, assignees: assignees.map(person),
});
const settings = (general: Record<string, { inApp: boolean; email: boolean }> = {}, muted: string[] = []) =>
  ({ general: new Map(Object.entries(general)), muted: new Set(muted) });

describe('sendDueReminders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (reminderRepository.claim as jest.Mock).mockResolvedValue(true);
    (notificationPreferenceService.load as jest.Mock).mockResolvedValue(settings());
    (emailService.sendDueDigest as jest.Mock).mockResolvedValue(undefined);
  });

  it('reminds each assignee of the tasks due today or in the last 7 days, once each, and emails them one list', async () => {
    (taskRepository.findDueForReminders as jest.Mock).mockResolvedValue([
      task('hoy', '2026-12-04', ['ana', 'beto']),
      task('ayer', '2026-12-03', ['ana']),
    ]);

    expect(await sendDueReminders(NOW)).toEqual({ reminders: 3, emails: 2 });

    expect(taskRepository.findDueForReminders).toHaveBeenCalledWith(day('2026-11-27'), day('2026-12-04'));
    expect((reminderRepository.claim as jest.Mock).mock.calls).toEqual([
      ['hoy', 'ana', 'due_today', day('2026-12-04')],
      ['hoy', 'beto', 'due_today', day('2026-12-04')],
      ['ayer', 'ana', 'overdue', day('2026-12-03')],
    ]);
    expect(notificationService.deliver).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'ana', type: 'task.due', title: 'Vence hoy: "Tarea hoy"', taskId: 'hoy', projectId: 'p1',
    }));
    expect(notificationService.deliver).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'ana', title: 'Se venció: "Tarea ayer"', body: 'Vencía el 3 dic, en Proyecto p1',
    }));
    const [to, name, items] = (emailService.sendDueDigest as jest.Mock).mock.calls[0];
    expect([to, name]).toEqual(['ana@test.dev', 'Nombre ana']);
    expect(items.map((i: { taskId: string; kind: string }) => [i.taskId, i.kind])).toEqual([['hoy', 'due_today'], ['ayer', 'overdue']]);
    expect(notificationPreferenceService.load).toHaveBeenCalledTimes(2);
  });

  it('repeats nothing that was already reminded (an earlier run, or another instance)', async () => {
    (taskRepository.findDueForReminders as jest.Mock).mockResolvedValue([task('hoy', '2026-12-04', ['ana'])]);
    (reminderRepository.claim as jest.Mock).mockResolvedValue(false);

    expect(await sendDueReminders(NOW)).toEqual({ reminders: 0, emails: 0 });
    expect(notificationService.deliver).not.toHaveBeenCalled();
    expect(emailService.sendDueDigest).not.toHaveBeenCalled();
  });

  it('follows each person\'s settings: only the email, only the bell, or nothing from a muted project', async () => {
    (taskRepository.findDueForReminders as jest.Mock).mockResolvedValue([
      task('t1', '2026-12-04', ['solo-correo', 'solo-campana']),
      task('t2', '2026-12-04', ['solo-correo'], 'p-silenciado'),
    ]);
    (notificationPreferenceService.load as jest.Mock).mockImplementation(async (userId: string) => (userId === 'solo-correo'
      ? settings({ 'task.due': { inApp: false, email: true } }, ['p-silenciado'])
      : settings({ 'task.due': { inApp: true, email: false } })));

    await sendDueReminders(NOW);

    expect((notificationService.deliver as jest.Mock).mock.calls.map((c) => c[0].userId)).toEqual(['solo-campana']);
    expect((emailService.sendDueDigest as jest.Mock).mock.calls.map((c) => c[0])).toEqual(['solo-correo@test.dev']);
    // Nothing at all for the muted project: not even a reminder claimed.
    expect((reminderRepository.claim as jest.Mock).mock.calls.map((c) => c[0])).toEqual(['t1', 't1']);
  });

  it('hands each email to the queue, after the account emails, and does not wait for them', async () => {
    (taskRepository.findDueForReminders as jest.Mock).mockResolvedValue([task('t1', '2026-12-04', ['ana', 'beto'])]);
    (emailService.sendDueDigest as jest.Mock)
      .mockRejectedValueOnce(new Error('SMTP down'))
      .mockReturnValueOnce(new Promise(() => undefined));

    expect(await sendDueReminders(NOW)).toEqual({ reminders: 2, emails: 2 });
    expect((emailQueue.add as jest.Mock).mock.calls.map(([what, , options]) => [what, options])).toEqual([
      ['Due-date digest', { bulk: true }],
      ['Due-date digest', { bulk: true }],
    ]);
    expect((emailService.sendDueDigest as jest.Mock).mock.calls.map((c) => c[0])).toEqual(['ana@test.dev', 'beto@test.dev']);
  });
});
