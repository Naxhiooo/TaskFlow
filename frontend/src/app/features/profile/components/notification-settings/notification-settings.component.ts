import { Component, OnInit, computed, signal, ChangeDetectionStrategy } from '@angular/core';
import { ProfileService } from '../../services/profile.service';
import { ProjectService } from '../../../projects/services/project.service';
import { ConfigurableNotificationType, INotificationPreferences } from '../../../../shared/interfaces/notification.interface';

const LABELS: Record<ConfigurableNotificationType, { title: string; hint: string }> = {
  'task.assigned':   { title: 'Te asignan una tarea',          hint: 'Cuando alguien te agrega a una tarea.' },
  'comment.created': { title: 'Comentarios en tus tareas',     hint: 'En las tareas que creaste o tienes asignadas.' },
  'comment.mention': { title: 'Te mencionan',                  hint: 'Cuando alguien te menciona con @ en un comentario.' },
  'member.joined':   { title: 'Alguien acepta tu invitación',  hint: 'En los proyectos que administras.' },
  'task.due':        { title: 'Recordatorios de vencimiento',  hint: 'Cada mañana: tus tareas que vencen ese día o se vencieron.' },
};

/**
 * The profile's notification settings: per type, the bell (and the daily email of the due-date reminders), and the
 * projects muted altogether. Invitations and changes of role or owner always arrive.
 */
@Component({
  selector: 'app-notification-settings',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './notification-settings.component.html',
})
export class NotificationSettingsComponent implements OnInit {
  readonly labels = LABELS;
  readonly preferences = signal<INotificationPreferences | null>(null);
  readonly loadFailed  = signal(false);
  readonly saving      = signal(false);
  readonly message     = signal<{ text: string; ok: boolean } | null>(null);

  readonly projects = computed(() => this.projectService.projects());

  constructor(
    private profileService: ProfileService,
    public  projectService: ProjectService,
  ) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loadFailed.set(false);
    this.profileService.getNotificationPreferences().subscribe({
      next:  (res) => this.preferences.set(res.data ?? null),
      error: () => this.loadFailed.set(true),
    });
    if (!this.projectService.projects().length) this.projectService.loadAll().subscribe();
  }

  setChannel(type: ConfigurableNotificationType, channel: 'inApp' | 'email', value: boolean): void {
    this.preferences.update((prefs) => prefs && {
      ...prefs,
      types: prefs.types.map((t) => (t.type === type ? { ...t, [channel]: value } : t)),
    });
    this.message.set(null);
  }

  isMuted(projectId: string): boolean {
    return this.preferences()?.mutedProjectIds.includes(projectId) ?? false;
  }

  setMuted(projectId: string, muted: boolean): void {
    this.preferences.update((prefs) => prefs && {
      ...prefs,
      mutedProjectIds: muted
        ? [...new Set([...prefs.mutedProjectIds, projectId])]
        : prefs.mutedProjectIds.filter((id) => id !== projectId),
    });
    this.message.set(null);
  }

  save(): void {
    const prefs = this.preferences();
    if (!prefs || this.saving()) return;
    this.saving.set(true);
    this.message.set(null);
    this.profileService.saveNotificationPreferences(prefs).subscribe({
      next: (res) => {
        this.saving.set(false);
        if (res.data) this.preferences.set(res.data);
        this.message.set({ text: 'Preferencias guardadas.', ok: true });
      },
      error: () => {
        this.saving.set(false);
        this.message.set({ text: 'No se pudieron guardar las preferencias. Inténtalo de nuevo.', ok: false });
      },
    });
  }
}
