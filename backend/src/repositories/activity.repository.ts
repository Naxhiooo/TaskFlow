import { ActivityModel } from '../models/activity.model';
import { ICreateActivityDto } from '../interfaces/activity.interface';

/** The project's entries, or with `entityId` only those about one thing in it: a task's history. */
const ofProject = (projectId: string, entityId?: string) => (entityId ? { projectId, entityId } : { projectId });

export const activityRepository = {
  create: (data: ICreateActivityDto) =>
    ActivityModel.create(data),

  /** Several entries in one write (a change to several tasks at once). */
  createMany: (entries: ICreateActivityDto[]) =>
    ActivityModel.insertMany(entries),

  findByProject: (projectId: string, limit = 50, skip = 0, entityId?: string) =>
    ActivityModel.find(ofProject(projectId, entityId))
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),

  countByProject: (projectId: string, entityId?: string) =>
    ActivityModel.countDocuments(ofProject(projectId, entityId)),

  /** The log of a purged project. */
  deleteForProject: (projectId: string) =>
    ActivityModel.deleteMany({ projectId }),

  /** The projects whose log has a user in it: where they did something, or joined, left or were removed. */
  projectsOf: async (userId: string): Promise<string[]> =>
    (await ActivityModel.distinct('projectId', { $or: [{ userId }, { entityType: 'member', entityId: userId }] })).map(String),

  /**
   * Takes a deleted account's name and address out of the log: the entries about it as a member, the address it
   * joined with, and its name in the assignment entries of `projectIds` (recorded by name only: the caller leaves out
   * the projects where someone else has that name).
   */
  forgetUser: async (user: { id: string; name: string; email: string }, projectIds: string[], replacement: string): Promise<void> => {
    await ActivityModel.updateMany(
      { entityType: 'member', entityId: user.id, 'metadata.name': { $exists: true } },
      { $set: { 'metadata.name': replacement } },
    );
    await ActivityModel.updateMany({ 'metadata.email': user.email }, { $unset: { 'metadata.email': '' } });
    if (!projectIds.length) return;
    await ActivityModel.updateMany(
      {
        projectId: { $in: projectIds },
        action:    'task.assigned',
        'metadata.added':   { $type: 'array' },
        'metadata.removed': { $type: 'array' },
        $or: [{ 'metadata.added': user.name }, { 'metadata.removed': user.name }],
      },
      { $set: { 'metadata.added.$[added]': replacement, 'metadata.removed.$[removed]': replacement } },
      { arrayFilters: [{ added: user.name }, { removed: user.name }] },
    );
  },

  /**
   * The project's tasks created, and completed (moved to DONE, or created there), since `since`: only what
   * the weekly trend needs from each entry.
   */
  taskFlowSince: (projectId: string, since: Date) =>
    ActivityModel.find(
      {
        projectId,
        createdAt: { $gte: since },
        $or: [
          { action: 'task.created' },
          { action: 'task.status_changed', 'metadata.changes.status.to': 'DONE' },
          // Status changes in the older format ({ previousStatus, status }).
          { action: 'task.status_changed', 'metadata.status': 'DONE' },
        ],
      },
      { action: 1, entityId: 1, createdAt: 1, 'metadata.status': 1, 'metadata.changes.status.to': 1 },
    ).lean(),

  /** Which of `taskIds` were moved to DONE, or created there, since `since`. */
  completedTaskIdsSince: async (projectId: string, taskIds: string[], since: Date): Promise<string[]> => {
    if (taskIds.length === 0) return [];
    const ids = await ActivityModel.distinct('entityId', {
      projectId,
      entityId:  { $in: taskIds },
      createdAt: { $gte: since },
      $or: [
        { action: 'task.status_changed', 'metadata.changes.status.to': 'DONE' },
        // A task created in DONE, and status changes in the older format ({ previousStatus, status }).
        { action: { $in: ['task.created', 'task.status_changed'] }, 'metadata.status': 'DONE' },
      ],
    });
    return ids.map(String);
  },
};
