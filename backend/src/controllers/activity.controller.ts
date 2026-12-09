import { Request, Response, NextFunction } from 'express';
import { activityRepository } from '../repositories/activity.repository';
import { userRepository } from '../repositories/user.repository';
import { sendSuccess } from '../utils/response.utils';

const ACTION_LABELS: Record<string, string> = {
  'task.created':        'Tarea creada',
  'task.updated':        'Tarea actualizada',
  'task.deleted':        'Tarea eliminada',
  'task.status_changed': 'Estado cambiado',
  'task.assigned':       'Tarea asignada',
  'comment.created':     'Comentario',
  'member.invited':      'Miembro invitado',
  'member.joined':       'Miembro unido',
  'member.removed':      'Miembro eliminado',
  'project.created':     'Proyecto creado',
  'project.updated':     'Proyecto actualizado',
};

const withoutEmail = (metadata: unknown): Record<string, unknown> => {
  if (!metadata || typeof metadata !== 'object') return {};
  const { email: _email, ...rest } = metadata as Record<string, unknown>;
  return rest;
};

export const activityController = {
  getByProject: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { projectId } = req.params;
      const page  = Math.max(1, Number(req.query['page'])  || 1);
      const limit = Math.min(50, Number(req.query['limit']) || 20);
      const skip  = (page - 1) * limit;
      // A task's history (the route checks it is an ID).
      const entityId = typeof req.query['entityId'] === 'string' ? req.query['entityId'] : undefined;

      const [items, total] = await Promise.all([
        activityRepository.findByProject(projectId, limit, skip, entityId),
        activityRepository.countByProject(projectId, entityId),
      ]);

      // Enrich with user info from PostgreSQL
      const userIds = [...new Set(items.map((a) => a.userId))];
      const users   = await Promise.all(userIds.map((id) => userRepository.findById(id)));
      const userMap = Object.fromEntries(
        users.filter(Boolean).map((u) => [u!.id, { name: u!.name, avatarUrl: u!.avatarUrl }])
      );

      // Every member can read the feed: invitees' addresses (stored by older 'member.invited' entries) are
      // left out, like the pending invitations themselves.
      const enriched = items.map((a) => ({ ...a, metadata: withoutEmail(a.metadata), user: userMap[a.userId] ?? null }));

      sendSuccess(res, { items: enriched, total, page, limit, pages: Math.ceil(total / limit) });
    } catch (err) { next(err); }
  },

  exportCsv: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { projectId } = req.params;
      const items = await activityRepository.findByProject(projectId, 2000, 0);

      const userIds = [...new Set(items.map((a) => a.userId))];
      const users   = await Promise.all(userIds.map((id) => userRepository.findById(id)));
      const userMap = Object.fromEntries(users.filter(Boolean).map((u) => [u!.id, u!.name]));

      const escape = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;

      const header = ['Fecha', 'Usuario', 'Acción', 'Entidad', 'Título'].map(escape).join(',');
      const rows   = items.map((a) => [
        new Date(a.createdAt).toLocaleString('es-ES'),
        userMap[a.userId] ?? a.userId,
        ACTION_LABELS[a.action] ?? a.action,
        a.entityType,
        String((a.metadata as Record<string, unknown>)?.['title'] ?? ''),
      ].map((v) => escape(String(v ?? ''))).join(','));

      const csv = [header, ...rows].join('\n');

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="actividad.csv"`);
      res.send('\uFEFF' + csv); // BOM for Excel UTF-8 compatibility
    } catch (err) { next(err); }
  },
};
