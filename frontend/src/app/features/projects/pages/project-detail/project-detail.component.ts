import { Component, OnInit, OnChanges, OnDestroy, Input, SimpleChanges, TemplateRef, ViewChild, HostListener, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, skip } from 'rxjs';
import { ProjectService } from '../../services/project.service';
import { TaskService } from '../../services/task.service';
import { SocketService } from '../../../../core/services/socket.service';
import { ToastService } from '../../../../core/services/toast.service';
import { AuthService } from '../../../auth/services/auth.service';
import { KanbanBoardComponent } from '../../components/kanban-board/kanban-board.component';
import { TaskListComponent } from '../../components/task-list/task-list.component';
import { TaskModalComponent } from '../../components/task-modal/task-modal.component';
import { MemberListComponent } from '../../components/member-list/member-list.component';
import { ActivityFeedComponent } from '../../components/activity-feed/activity-feed.component';
import { ProjectStatsComponent } from '../../components/project-stats/project-stats.component';
import { ShortcutsDialogComponent } from '../../components/shortcuts-dialog/shortcuts-dialog.component';
import { KeyboardShortcutsService } from '../../services/keyboard-shortcuts.service';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';
import { ITask, ITaskFilters, TaskStatus } from '../../../../shared/interfaces/task.interface';
import { IProjectMember } from '../../../../shared/interfaces/project.interface';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

type ProjectRole = 'OWNER' | 'ADMIN' | 'MEMBER';

/** The backdrop of the page's dialogs (styles.scss); their panels are bottom sheets on phones. */
const DIALOG_LOOK = { backdropClass: 'tf-dialog-backdrop' };

/** Whether a key goes to a field (or to a menu or dialog), where it types or acts rather than being a shortcut. */
const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement
  && (target.isContentEditable || !!target.closest('input, textarea, select, [contenteditable], .cdk-overlay-container'));

@Component({
  selector: 'app-project-detail',
  standalone: true,
  imports: [RouterLink, KanbanBoardComponent, TaskListComponent, TaskModalComponent, MemberListComponent, ActivityFeedComponent, ProjectStatsComponent, LoadErrorComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './project-detail.component.html',
})
export class ProjectDetailComponent implements OnInit, OnChanges, OnDestroy {
  @Input() id!: string;
  /** ?task=<id> in the address: the task to open, from a notification or a shared link. */
  @Input() task?: string;

  activeTab: 'board' | 'list' | 'members' | 'activity' | 'stats' = 'board';

  /** The filters of the board and the list, which share them; the stats can set them too. */
  readonly filters = signal<ITaskFilters>({});

  // The task modal belongs to the page, for every view of the project: a CDK dialog (role, focus trap and
  // return, Escape) with the page's template, whose bindings stay live. Each task opened gets a new one, since the
  // modal reads its task once.
  readonly modalOpen          = signal(false);
  readonly modalTask          = signal<ITask | null>(null);
  readonly modalDefaultStatus = signal<TaskStatus>('TODO');

  @ViewChild('taskModal', { static: true }) private taskModal!: TemplateRef<unknown>;
  private taskDialog: DialogRef<unknown> | null = null;

  private readonly dialog    = inject(Dialog);
  readonly shortcuts         = inject(KeyboardShortcutsService);

  private subs = new Subscription();
  /** The project whose tasks are on the board, once they have loaded. */
  private tasksLoadedFor: string | null = null;

  constructor(
    public  projectService: ProjectService,
    public  taskService:    TaskService,
    private socket:         SocketService,
    private auth:           AuthService,
    private toast:          ToastService,
    private router:         Router,
    private route:          ActivatedRoute,
  ) {}

  get members(): IProjectMember[] {
    return this.projectService.selected()?.members ?? [];
  }

  get currentUserRole(): ProjectRole {
    const uid = this.auth.currentUser()?.id;
    return (this.members.find((m) => m.userId === uid)?.role as ProjectRole | undefined) ?? 'MEMBER';
  }

  ngOnInit(): void {
    const connectedAlready = this.socket.connected;
    this.load();

    // The session owns the connection; the board only joins the project's room.
    this.socket.joinProject(this.id);

    // What the project's other open boards change. A new task of another project (whose room this page has
    // just left) is not this board's.
    this.subs.add(this.socket.onTaskCreated().subscribe((t) => { if (t.projectId === this.id) this.taskService.addFromSocket(t); }));
    this.subs.add(this.socket.onTaskUpdated().subscribe((t)  => this.taskService.updateFromSocket(t)));
    this.subs.add(this.socket.onTaskDeleted().subscribe((id) => this.taskService.removeFromSocket(id)));
    this.subs.add(this.socket.onTaskPositions().subscribe((places) => this.taskService.applyPlaces(places)));
    // What changed while the connection was down never arrives: read the board again once it is back.
    this.subs.add(this.socket.onConnect().pipe(skip(connectedAlready ? 0 : 1))
      .subscribe(() => this.taskService.refresh(this.id).subscribe()));
  }

  // Going from one project to another (from a notification, for example) reuses this component and only
  // changes `id`. Without a reload the board would keep the previous project's tasks under the new URL,
  // and every action on them would fail.
  ngOnChanges(changes: SimpleChanges): void {
    const idChange = changes['id'];
    if (idChange && !idChange.firstChange) {
      this.socket.leaveProject(idChange.previousValue);
      this.socket.joinProject(this.id);
      this.hideModal();
      this.load();
    }
    const taskChange = changes['task'];
    if (taskChange && !taskChange.firstChange) this.openLinkedTask();
  }

  // Clearing first keeps the previous project's data off screen while the new one loads; the template
  // also rebuilds the tabs, so the board, stats and activity load for the new project.
  load(): void {
    const projectId = this.id;
    this.tasksLoadedFor = null;
    this.filters.set({});
    this.projectService.selected.set(null);
    this.taskService.tasks.set([]);
    this.projectService.loadById(projectId).subscribe();
    this.taskService.loadByProject(projectId).subscribe({
      complete: () => {
        if (projectId !== this.id || this.taskService.loadError()) return;
        this.tasksLoadedFor = projectId;
        this.openLinkedTask();
      },
    });
  }

  /** A task chosen on a view: it opens, and the address names it so it can be shared or reloaded. */
  openTask(task: ITask): void {
    this.showModal(task);
    this.setTaskParam(task.id);
  }

  newTask(status: TaskStatus): void {
    this.modalDefaultStatus.set(status);
    this.showModal(null);
  }

  /** The modal's own way out (Cancelar, ✕, saving): the same as Escape or a click outside it. */
  closeModal(): void {
    this.taskDialog?.close();
  }

  openShortcuts(): void {
    this.dialog.open(ShortcutsDialogComponent, {
      ...DIALOG_LOOK, ariaLabelledBy: 'shortcuts-dialog-title', panelClass: ['tf-dialog-panel', 'tf-dialog-panel--small'],
    });
  }

  /**
   * N opens a new task and / goes to the search, on the board and the list; ? lists the shortcuts. None of them
   * while typing in a field, with a dialog or menu open, with a modifier held, or once turned off.
   */
  @HostListener('document:keydown', ['$event'])
  onShortcut(event: KeyboardEvent): void {
    if (!this.shortcuts.enabled() || event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.isComposing) return;
    if (this.dialog.openDialogs.length || isTyping(event.target) || !this.projectService.selected()) return;

    const onTasks = this.activeTab === 'board' || this.activeTab === 'list';
    if (event.key === '?') {
      this.openShortcuts();
    } else if ((event.key === 'n' || event.key === 'N') && onTasks) {
      this.newTask('TODO');
    } else if (event.key === '/' && onTasks) {
      document.getElementById('task-search')?.focus();
    } else {
      return;
    }
    event.preventDefault();   // the / would be typed in the search box it goes to
  }

  /** From the stats: the list of the tasks behind a figure (the overdue ones, for example). */
  showTasks(filters: ITaskFilters): void {
    this.filters.set(filters);
    this.activeTab = 'list';
  }

  ngOnDestroy(): void {
    this.hideModal();
    this.socket.leaveProject(this.id);
    this.subs.unsubscribe();
  }

  /** Opens the task of ?task= once the board has loaded. One that is not on it is reported and dropped. */
  private openLinkedTask(): void {
    const taskId = this.task;
    if (!taskId || this.tasksLoadedFor !== this.id || this.modalTask()?.id === taskId) return;

    const task = this.taskService.tasks().find((t) => t.id === taskId);
    if (task) {
      this.showModal(task);
      return;
    }
    this.toast.error('Esa tarea ya no existe o no es de este proyecto.');
    this.setTaskParam(null);
  }

  private showModal(task: ITask | null): void {
    this.hideModal();
    this.modalTask.set(task);
    this.modalOpen.set(true);

    // An open task starts on the dialog itself, which a screen reader announces by its title; a new one in its
    // title field. Closing gives the focus back to what opened it (the card, the + button).
    const ref = this.dialog.open(this.taskModal, {
      ...DIALOG_LOOK,
      ariaLabelledBy: 'task-modal-title',
      autoFocus:      task ? 'dialog' : '#task-title',
      panelClass:     ['tf-dialog-panel', 'tf-dialog-panel--large'],
    });
    this.taskDialog = ref;
    ref.closed.subscribe(() => {
      if (this.taskDialog !== ref) return;   // replaced by another task, or the page closed it
      this.taskDialog = null;
      this.modalOpen.set(false);
      this.modalTask.set(null);
      this.setTaskParam(null);
    });
  }

  /** Closes the modal without touching the address: another task or project takes its place. */
  private hideModal(): void {
    const ref = this.taskDialog;
    this.taskDialog = null;
    ref?.close();
    this.modalOpen.set(false);
    this.modalTask.set(null);
  }

  // Replaces the address rather than adding to the history: Back still leaves the project.
  private setTaskParam(taskId: string | null): void {
    void this.router.navigate([], {
      relativeTo: this.route, queryParams: { task: taskId }, queryParamsHandling: 'merge', replaceUrl: true,
    });
  }
}
