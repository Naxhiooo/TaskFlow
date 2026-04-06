import { Component, OnInit, OnDestroy, Input } from '@angular/core';
import { Subscription } from 'rxjs';
import { ProjectService } from '../../services/project.service';
import { TaskService } from '../../services/task.service';
import { SocketService } from '../../../../core/services/socket.service';
import { KanbanBoardComponent } from '../../components/kanban-board/kanban-board.component';
import { MemberListComponent } from '../../components/member-list/member-list.component';
import { ActivityFeedComponent } from '../../components/activity-feed/activity-feed.component';
import { ProjectStatsComponent } from '../../components/project-stats/project-stats.component';

@Component({
  selector: 'app-project-detail',
  standalone: true,
  imports: [KanbanBoardComponent, MemberListComponent, ActivityFeedComponent, ProjectStatsComponent],
  templateUrl: './project-detail.component.html',
})
export class ProjectDetailComponent implements OnInit, OnDestroy {
  @Input() id!: string;

  activeTab: 'board' | 'members' | 'activity' | 'stats' = 'board';
  private subs = new Subscription();

  constructor(
    public projectService: ProjectService,
    public taskService:    TaskService,
    private socket:        SocketService,
  ) {}

  ngOnInit(): void {
    this.projectService.loadById(this.id).subscribe();
    this.taskService.loadByProject(this.id).subscribe();

    this.socket.connect();
    this.socket.joinProject(this.id);

    this.subs.add(this.socket.onTaskCreated().subscribe((t)  => this.taskService.addFromSocket(t)));
    this.subs.add(this.socket.onTaskUpdated().subscribe((t)  => this.taskService.updateFromSocket(t)));
    this.subs.add(this.socket.onTaskDeleted().subscribe((id) => this.taskService.removeFromSocket(id)));
  }

  ngOnDestroy(): void {
    this.socket.leaveProject(this.id);
    this.socket.disconnect();
    this.subs.unsubscribe();
  }
}
