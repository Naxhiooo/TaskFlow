import { notificationPreferenceRepository, ALL_PROJECTS, ALL_TYPES } from '../repositories/notification-preference.repository';
import { projectRepository } from '../repositories/project.repository';

/** What a user can turn off, in the order the profile shows it. */
export const CONFIGURABLE_TYPES = ['task.assigned', 'comment.created', 'comment.mention', 'member.joined', 'task.due'] as const;
export type ConfigurableType = (typeof CONFIGURABLE_TYPES)[number];

/** Only the due-date reminders go by email (the daily digest); the rest only reach the bell. */
export const EMAIL_TYPES: readonly string[] = ['task.due'];

/** Always delivered: they wait for an answer (an invitation) or change what the user can do in a project. */
const ALWAYS_ON: readonly string[] = ['project.invited', 'member.role_changed', 'project.transferred'];

export type Channel = 'inApp' | 'email';

/** A user's settings, read once. Everything is on unless a row turns it off. */
export interface IPreferences {
  general: Map<string, { inApp: boolean; email: boolean }>;
  muted:   Set<string>;
}

/** Whether the user wants a notification of this type, from this project, through this channel. */
export const allows = (prefs: IPreferences, type: string, projectId: string | null | undefined, channel: Channel): boolean => {
  if (ALWAYS_ON.includes(type)) return channel === 'inApp';
  if (channel === 'email' && !EMAIL_TYPES.includes(type)) return false;
  if (projectId && prefs.muted.has(projectId)) return false;
  return prefs.general.get(type)?.[channel] ?? true;
};

export interface IPreferencesView {
  /** `email` is null for the types that only reach the bell. */
  types: Array<{ type: ConfigurableType; inApp: boolean; email: boolean | null }>;
  mutedProjectIds: string[];
}

export interface IUpdatePreferencesDto {
  types?: Array<{ type: ConfigurableType; inApp: boolean; email?: boolean | null }>;
  /** The projects muted from now on: the others are unmuted. */
  mutedProjectIds?: string[];
}

export const notificationPreferenceService = {
  load: async (userId: string): Promise<IPreferences> => {
    const rows = (await notificationPreferenceRepository.findForUser(userId)) ?? [];
    const general = new Map<string, { inApp: boolean; email: boolean }>();
    const muted = new Set<string>();
    for (const row of rows) {
      if (row.projectId === ALL_PROJECTS) general.set(row.type, { inApp: row.inApp, email: row.email });
      else if (row.type === ALL_TYPES && !row.inApp && !row.email) muted.add(row.projectId);
    }
    return { general, muted };
  },

  /** Whether one notification should go out (for a single send; the reminders job reads the settings once). */
  wants: async (userId: string, type: string, projectId: string | null | undefined, channel: Channel): Promise<boolean> =>
    ALWAYS_ON.includes(type) ? channel === 'inApp' : allows(await notificationPreferenceService.load(userId), type, projectId, channel),

  /** The settings as the profile shows them. */
  get: async (userId: string): Promise<IPreferencesView> => {
    const prefs = await notificationPreferenceService.load(userId);
    return {
      types: CONFIGURABLE_TYPES.map((type) => ({
        type,
        inApp: allows(prefs, type, null, 'inApp'),
        email: EMAIL_TYPES.includes(type) ? allows(prefs, type, null, 'email') : null,
      })),
      mutedProjectIds: [...prefs.muted],
    };
  },

  update: async (userId: string, dto: IUpdatePreferencesDto): Promise<IPreferencesView> => {
    for (const { type, inApp, email } of dto.types ?? []) {
      await notificationPreferenceRepository.set(userId, ALL_PROJECTS, type, inApp, EMAIL_TYPES.includes(type) ? email ?? true : true);
    }
    if (dto.mutedProjectIds) {
      // Only the user's own projects.
      const projectIds = await projectRepository.projectIdsOfMember(userId, [...new Set(dto.mutedProjectIds)]);
      await notificationPreferenceRepository.unmuteAllBut(userId, projectIds);
      for (const projectId of projectIds) await notificationPreferenceRepository.set(userId, projectId, ALL_TYPES, false, false);
    }
    return notificationPreferenceService.get(userId);
  },
};
