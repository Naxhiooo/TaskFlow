import { prisma } from '../config/database.config';

/** The project of a user's general setting for a type. */
export const ALL_PROJECTS = '';
/** The type of the row that mutes a project. */
export const ALL_TYPES = '*';

export const notificationPreferenceRepository = {
  findForUser: (userId: string) =>
    prisma.notificationPreference.findMany({
      where:  { userId },
      select: { projectId: true, type: true, inApp: true, email: true },
    }),

  set: (userId: string, projectId: string, type: string, inApp: boolean, email: boolean) =>
    prisma.notificationPreference.upsert({
      where:  { userId_projectId_type: { userId, projectId, type } },
      create: { userId, projectId, type, inApp, email },
      update: { inApp, email },
    }),

  /** Unmutes every project of the user but these. */
  unmuteAllBut: (userId: string, projectIds: string[]) =>
    prisma.notificationPreference.deleteMany({
      where: { userId, type: ALL_TYPES, projectId: { notIn: [ALL_PROJECTS, ...projectIds] } },
    }),

  /** The settings that named a purged project. */
  deleteForProject: (projectId: string) =>
    prisma.notificationPreference.deleteMany({ where: { projectId } }),
};
