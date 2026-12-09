import { commentRepository } from '../repositories/comment.repository';
import { taskRepository } from '../repositories/task.repository';
import { projectRepository } from '../repositories/project.repository';
import { notificationService } from './notification.service';
import { realtime } from './realtime.service';
import { activityLog } from './activity.service';
import { userRepository } from '../repositories/user.repository';
import { AppError } from '../middlewares/error.middleware';
import { isUuid } from '../utils/id.utils';
import { can } from '../config/permissions';
import { afterSave } from '../utils/after-save.utils';
import { excerpt } from '../utils/text.utils';

/** The comment must be on the task in the URL, and that task must be part of the project in the URL. */
const findCommentInTask = async (id: string, taskId: string, projectId: string) => {
  const comment = isUuid(id) ? await commentRepository.findById(id, taskId, projectId) : null;
  if (!comment) throw new AppError('Comment not found', 404);
  return comment;
};

type CommentedTask = { id: string; title: string; creatorId: string; assignees?: Array<{ userId: string }> };

/**
 * Tells the task's creator and assignees about a new comment, and the people it mentions. Only current members of the
 * project are told: not people who have left it (they can still be the creator of the task), nor IDs the client sent
 * that are not members.
 */
const notifyComment = async (task: CommentedTask, projectId: string, authorId: string, content: string, mentionIds: string[]) => {
  const author = await userRepository.findById(authorId);
  if (!author) return;

  const mentioned  = [...new Set(mentionIds.filter(isUuid))];
  const candidates = [task.creatorId, ...(task.assignees ?? []).map((a) => a.userId), ...mentioned];
  const members    = new Set(await projectRepository.filterMemberIds(projectId, [...new Set(candidates)]));

  const recipients = new Set<string>();
  if (task.creatorId !== authorId && members.has(task.creatorId)) recipients.add(task.creatorId);
  task.assignees?.forEach((a) => { if (a.userId !== authorId && members.has(a.userId)) recipients.add(a.userId); });

  const body = `${author.name}: ${content.slice(0, 80)}${content.length > 80 ? '…' : ''}`;
  for (const userId of recipients) {
    await notificationService.send({
      userId, type: 'comment.created', title: `Nuevo comentario en "${task.title}"`, body, projectId, taskId: task.id,
    });
  }
  // The members mentioned, but those already told and the author.
  for (const uid of mentioned) {
    if (members.has(uid) && !recipients.has(uid) && uid !== authorId) {
      await notificationService.send({
        userId: uid, type: 'comment.mention', title: `Te mencionaron en "${task.title}"`, body, projectId, taskId: task.id,
      });
    }
  }
};

export const commentService = {
  getByTask: (taskId: string, projectId: string) =>
    commentRepository.findByTask(taskId, projectId),

  create: async (taskId: string, authorId: string, content: string, projectId: string, mentionIds: string[] = []) => {
    const task = await taskRepository.findById(taskId, projectId);
    if (!task) throw new AppError('Task not found', 404);
    if (!Array.isArray(mentionIds)) throw new AppError('mentionIds must be a list of user IDs', 400);

    const comment = await commentRepository.create(taskId, authorId, content);
    // The task's card counts its comments.
    await realtime.tasksChanged(projectId, [taskId]);
    await activityLog.record({
      action: 'comment.created', projectId, userId: authorId,
      // About the task, like its other entries, so its history lists the comment.
      entityId: taskId, entityType: 'task',
      metadata: { title: task.title, commentId: comment.id, excerpt: excerpt(content) },
    });
    await afterSave('Comment notifications', () => notifyComment(task, projectId, authorId, content, mentionIds));

    return comment;
  },

  update: async (id: string, userId: string, content: string, taskId: string, projectId: string) => {
    const comment = await findCommentInTask(id, taskId, projectId);
    if (comment.authorId !== userId) throw new AppError('Forbidden', 403);
    return commentRepository.update(id, taskId, content);
  },

  // A comment is its author's: only they edit it. ADMIN and OWNER can also delete it (config/permissions.ts).
  delete: async (id: string, userId: string, taskId: string, projectId: string) => {
    const comment = await findCommentInTask(id, taskId, projectId);
    if (comment.authorId !== userId) {
      const member = await projectRepository.findMember(projectId, userId);
      if (!can(member?.role, 'comment.deleteAny')) throw new AppError('Forbidden', 403);
    }
    const deleted = await commentRepository.delete(id, taskId);
    await realtime.tasksChanged(projectId, [taskId]);
    return deleted;
  },
};
