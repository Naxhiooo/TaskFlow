import { Component, Input, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { ActivityService } from '../../services/activity.service';
import { DateFormatPipe } from '../../../../shared/pipes/date-format.pipe';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import { IActivity } from '../../../../shared/interfaces/activity.interface';
import { formatDateOnly } from '../../../../shared/utils/date-only.utils';
import { ToastService } from '../../../../core/services/toast.service';
import { isReportedGlobally } from '../../../../core/interceptors/error.interceptor';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';
import { IconComponent, IconName } from '../../../../shared/components/icon/icon.component';

type Changes = Record<string, { from: unknown; to: unknown }>;

/** The text items of a list in an entry's metadata (names of people or labels). */
const textList = (value: unknown): string[] =>
  (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v !== '') : []);

@Component({
  selector: 'app-activity-feed',
  standalone: true,
  imports: [DateFormatPipe, InitialsPipe, LoadErrorComponent, IconComponent],
  // Each feed keeps its own list: the project's and a task's history can be open at once.
  providers: [ActivityService],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './activity-feed.component.html',
})
export class ActivityFeedComponent implements OnInit, OnDestroy {
  @Input() projectId!: string;
  /** Only the entries about this task: its history, in its modal. */
  @Input() entityId?: string;

  constructor(public activityService: ActivityService, private toast: ToastService) {}

  ngOnInit(): void {
    this.reload();
  }

  reload(): void {
    this.activityService.reset();
    this.activityService.load(this.projectId, 1, this.entityId).subscribe();
  }

  ngOnDestroy(): void {
    this.activityService.reset();
  }

  loadMore(): void {
    this.activityService.load(this.projectId, this.activityService.page() + 1, this.entityId).subscribe();
  }

  /** Who an entry assigned to the task ('added') or took off it ('removed'). */
  people(item: IActivity, key: 'added' | 'removed'): string[] {
    return textList(item.metadata?.[key]);
  }

  /** The labels a change put on the task and the ones it took off, by name. */
  labelChanges(item: IActivity): { added: string[]; removed: string[] } | null {
    const change = this.getChanges(item)['labels'];
    if (!change) return null;
    const from = textList(change.from);
    const to   = textList(change.to);
    return { added: to.filter((name) => !from.includes(name)), removed: from.filter((name) => !to.includes(name)) };
  }

  /** The start of a text the entry quotes: a comment, or a new description. */
  quote(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value : null;
  }

  exportCsv(): void {
    this.activityService.exportCsv(this.projectId).subscribe({
      error: (err: unknown) => {
        if (!isReportedGlobally(err)) this.toast.error('No se pudo exportar la actividad.');
      },
    });
  }

  /** The task title, or the member's name, the entry is about. */
  entityName(item: IActivity): string | null {
    const name = item.metadata?.['title'] ?? item.metadata?.['name'];
    return typeof name === 'string' && name ? name : null;
  }

  /** Due dates in the change log are calendar days (YYYY-MM-DD). */
  dayLabel(value: unknown): string {
    return typeof value === 'string' ? formatDateOnly(value) : '';
  }

  /** Returns changes object, handling both new format ({changes:{...}}) and legacy ({previousStatus, status}) */
  getChanges(item: IActivity): Changes {
    const metadata = item.metadata ?? {};
    if (metadata['changes']) {
      return metadata['changes'] as Changes;
    }
    // Legacy format from before the refactor
    if (metadata['previousStatus']) {
      return { status: { from: metadata['previousStatus'], to: metadata['status'] } };
    }
    return {};
  }

  /** Context-aware action verb based on what actually changed */
  describe(item: IActivity): string {
    const changes = this.getChanges(item);
    const keys = Object.keys(changes);

    switch (item.action) {
      case 'task.status_changed': return 'cambió el estado de';
      case 'task.deleted':        return 'eliminó la tarea';
      case 'task.created':        return 'creó la tarea';
      case 'task.restored':       return 'restauró la tarea';
      case 'project.archived':    return 'eliminó el proyecto';
      case 'project.restored':    return 'restauró el proyecto';
      case 'task.assigned':       return 'cambió los asignados de';
      case 'task.updated':
        if (keys.length === 1) {
          switch (keys[0]) {
            case 'priority':   return 'cambió la prioridad de';
            case 'title':      return 'renombró la tarea';
            // Older entries listed who was assigned among the changes.
            case 'assigneeIds': return 'cambió los asignados de';
            case 'labels':     return 'cambió las etiquetas de';
            case 'dueDate':    return 'cambió la fecha límite de';
            case 'description': return 'actualizó la descripción de';
          }
        }
        return 'actualizó la tarea';
      case 'comment.created':  return 'comentó en';
      case 'member.invited':   return 'invitó a un miembro al proyecto';
      case 'member.joined':    return 'se unió al proyecto';
      case 'member.removed':   return 'eliminó a un miembro';
      case 'member.left':      return 'salió del proyecto';
      case 'member.role_changed':
        return item.metadata?.['to'] === 'ADMIN' ? 'hizo administrador a' : 'hizo miembro a';
      case 'project.transferred': return 'transfirió la propiedad del proyecto a';
      case 'project.created':  return 'creó el proyecto';
      case 'project.updated':  return 'actualizó el proyecto';
      default:                 return item.action;
    }
  }

  icon(action: IActivity['action']): IconName {
    const map: Record<IActivity['action'], IconName> = {
      'task.created':        'plus',
      'task.updated':        'pencil',
      'task.deleted':        'trash-2',
      'task.status_changed': 'arrow-right-left',
      'task.assigned':       'user-check',
      'comment.created':     'message-square',
      'member.invited':      'mail',
      'member.joined':       'user-plus',
      'member.removed':      'user-minus',
      'member.left':         'log-out',
      'task.restored':       'rotate-ccw',
      'project.archived':    'archive',
      'project.restored':    'archive-restore',
      'member.role_changed': 'user-cog',
      'project.transferred': 'crown',
      'project.created':     'folder-plus',
      'project.updated':     'settings',
    };
    return map[action] ?? 'circle-dot';
  }

  color(action: IActivity['action']): string {
    if (action.startsWith('task'))    return 'indigo';
    if (action.startsWith('comment')) return 'purple';
    if (action.startsWith('member'))  return 'teal';
    return 'amber';
  }

  // ── Status helpers ──────────────────────────────────────
  statusLabel(status: string): string {
    const map: Record<string, string> = {
      BACKLOG: 'Backlog', TODO: 'Por hacer',
      IN_PROGRESS: 'En progreso', IN_REVIEW: 'En revisión', DONE: 'Completado',
    };
    return map[status] ?? status;
  }

  statusColor(status: string): string {
    const map: Record<string, string> = {
      BACKLOG: 'gray', TODO: 'indigo',
      IN_PROGRESS: 'amber', IN_REVIEW: 'purple', DONE: 'green',
    };
    return map[status] ?? 'gray';
  }

  // ── Priority helpers ────────────────────────────────────
  priorityLabel(priority: string): string {
    const map: Record<string, string> = {
      LOW: 'Baja', MEDIUM: 'Media', HIGH: 'Alta', CRITICAL: 'Crítica',
    };
    return map[priority] ?? priority;
  }

  priorityColor(priority: string): string {
    const map: Record<string, string> = {
      LOW: 'gray', MEDIUM: 'indigo', HIGH: 'amber', CRITICAL: 'red',
    };
    return map[priority] ?? 'gray';
  }

  /** Groups items by day label: "Hoy", "Ayer", or formatted date */
  groupedItems(): { label: string; items: IActivity[] }[] {
    const groups = new Map<string, IActivity[]>();
    const now   = new Date();
    const today = this.dayKey(now);
    const yesterday = this.dayKey(new Date(now.getTime() - 86_400_000));

    for (const item of this.activityService.items()) {
      const key = this.dayKey(new Date(item.createdAt));
      const label = key === today ? 'Hoy'
                  : key === yesterday ? 'Ayer'
                  : new Date(item.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label)!.push(item);
    }
    return [...groups.entries()].map(([label, items]) => ({ label, items }));
  }

  private dayKey(d: Date): string {
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  }
}
