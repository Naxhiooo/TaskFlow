import { Schema, model, Document } from 'mongoose';
import { IActivity, ActivityAction } from '../interfaces/activity.interface';

export interface IActivityDocument extends Omit<IActivity, 'id'>, Document {}

const activitySchema = new Schema<IActivityDocument>(
  {
    action: {
      type: String,
      required: true,
      enum: [
        'task.created', 'task.updated', 'task.deleted',
        'task.status_changed', 'task.assigned',
        'comment.created', 'member.invited', 'member.joined', 'member.removed',
        'member.left', 'member.role_changed', 'project.transferred',
        'task.restored', 'project.archived', 'project.restored',
        'project.created', 'project.updated',
      ] as ActivityAction[],
    },
    projectId: { type: String, required: true, index: true },
    userId:    { type: String, required: true, index: true },
    entityId:  { type: String, required: true },
    entityType: {
      type: String,
      required: true,
      enum: ['task', 'comment', 'member', 'project'],
    },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: false },
    versionKey: false,
    // Mongoose drops empty objects by default, so `metadata: {}` would be stored as no metadata at all.
    minimize: false,
  }
);

activitySchema.index({ projectId: 1, createdAt: -1 });

export const ActivityModel = model<IActivityDocument>('Activity', activitySchema);
