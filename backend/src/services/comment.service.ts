import { commentRepository } from '../repositories/comment.repository';
import { taskRepository } from '../repositories/task.repository';
import { projectRepository } from '../repositories/project.repository';
import { notificationService } from './notification.service';
import { realtime } from './realtime.service';
import { userRepository } from '../repositories/user.repository';
import { AppError } from '../middlewares/error.middleware';
import { isUuid } from '../utils/id.utils';
import { can } from '../config/permissions';

/** The comment must be on the task in the URL, and that task must be part of the project in the URL. */
const findCommentInTask = async (id: string, taskId: string, projectId: string) => {
  const comment = isUuid(id) ? await commentRepository.findById(id, taskId, projectId) : null;
  if (!comment) throw new AppError('Comment not found', 404);
  return comment;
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
    const author  = await userRepository.findById(authorId);

    if (author) {
      // Only current members of the project are notified: not people who have left it (they can still
      // be the creator of the task), nor IDs the client sent that are not members.
      const mentioned  = [...new Set(mentionIds.filter(isUuid))];
      const candidates = [task.creatorId, ...(task.assignees ?? []).map((a) => a.userId), ...mentioned];
      const members    = new Set(await projectRepository.filterMemberIds(projectId, [...new Set(candidates)]));
      mentionIds = mentioned.filter((uid) => members.has(uid));

      const recipients = new Set<string>();
      if (task.creatorId !== authorId && members.has(task.creatorId)) recipients.add(task.creatorId);
      task.assignees?.forEach((a) => { if (a.userId !== authorId && members.has(a.userId)) recipients.add(a.userId); });

      for (const userId of recipients) {
        await notificationService.send({
          userId, type: 'comment.created',
          title: `Nuevo comentario en "${task.title}"`,
          body:  `${author.name}: ${content.slice(0, 80)}${content.length > 80 ? '…' : ''}`,
          projectId, taskId,
        });
      }

      // Notify mentioned users (not already notified as recipients)
      for (const uid of mentionIds) {
        if (!recipients.has(uid) && uid !== authorId) {
          await notificationService.send({
            userId: uid, type: 'comment.mention',
            title: `Te mencionaron en "${task.title}"`,
            body:  `${author.name}: ${content.slice(0, 80)}${content.length > 80 ? '…' : ''}`,
            projectId, taskId,
          });
        }
      }
    }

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
