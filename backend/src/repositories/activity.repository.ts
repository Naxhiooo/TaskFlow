import { ActivityModel } from '../models/activity.model';
import { ICreateActivityDto } from '../interfaces/activity.interface';

/** The project's entries, or with `entityId` only those about one thing in it: a task's history. */
const ofProject = (projectId: string, entityId?: string) => (entityId ? { projectId, entityId } : { projectId });

export const activityRepository = {
  create: (data: ICreateActivityDto) =>
    ActivityModel.create(data),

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
