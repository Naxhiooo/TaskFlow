import { Component, OnInit, OnChanges, OnDestroy, Input, SimpleChanges } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ProjectService } from '../../services/project.service';
import { TaskService } from '../../services/task.service';
import { SocketService } from '../../../../core/services/socket.service';
import { KanbanBoardComponent } from '../../components/kanban-board/kanban-board.component';
import { MemberListComponent } from '../../components/member-list/member-list.component';
import { ActivityFeedComponent } from '../../components/activity-feed/activity-feed.component';
import { ProjectStatsComponent } from '../../components/project-stats/project-stats.component';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';

@Component({
  selector: 'app-project-detail',
  standalone: true,
  imports: [RouterLink, KanbanBoardComponent, MemberListComponent, ActivityFeedComponent, ProjectStatsComponent, LoadErrorComponent],
  templateUrl: './project-detail.component.html',
})
export class ProjectDetailComponent implements OnInit, OnChanges, OnDestroy {
  @Input() id!: string;

  activeTab: 'board' | 'members' | 'activity' | 'stats' = 'board';
  private subs = new Subscription();

  constructor(
    public projectService: ProjectService,
    public taskService:    TaskService,
    private socket:        SocketService,
  ) {}

  ngOnInit(): void {
    this.load();

    // The session owns the connection; the board only joins the project's room.
    this.socket.joinProject(this.id);

    this.subs.add(this.socket.onTaskCreated().subscribe((t)  => this.taskService.addFromSocket(t)));
    this.subs.add(this.socket.onTaskUpdated().subscribe((t)  => this.taskService.updateFromSocket(t)));
    this.subs.add(this.socket.onTaskDeleted().subscribe((id) => this.taskService.removeFromSocket(id)));
  }

  // Going from one project to another (from a notification, for example) reuses this component and only
  // changes `id`. Without a reload the board would keep the previous project's tasks under the new URL,
  // and every action on them would fail.
  ngOnChanges(changes: SimpleChanges): void {
    const change = changes['id'];
    if (!change || change.firstChange) return;

    this.socket.leaveProject(change.previousValue);
    this.socket.joinProject(this.id);
    this.load();
  }

  // Clearing first keeps the previous project's data off screen while the new one loads; the template
  // also rebuilds the tabs, so the board, stats and activity load for the new project.
  load(): void {
    this.projectService.selected.set(null);
    this.taskService.tasks.set([]);
    this.projectService.loadById(this.id).subscribe();
    this.taskService.loadByProject(this.id).subscribe();
  }

  ngOnDestroy(): void {
    this.socket.leaveProject(this.id);
    this.subs.unsubscribe();
  }
}
