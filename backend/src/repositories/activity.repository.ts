import { ActivityModel } from '../models/activity.model';
import { ICreateActivityDto } from '../interfaces/activity.interface';

export const activityRepository = {
  create: (data: ICreateActivityDto) =>
    ActivityModel.create(data),

  findByProject: (projectId: string, limit = 50, skip = 0) =>
    ActivityModel.find({ projectId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),

  countByProject: (projectId: string) =>
    ActivityModel.countDocuments({ projectId }),
};
