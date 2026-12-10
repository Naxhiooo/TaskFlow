import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ProjectService } from '../../../projects/services/project.service';
import { AuthService } from '../../../auth/services/auth.service';
import { DateFormatPipe } from '../../../../shared/pipes/date-format.pipe';
import { LoadErrorComponent } from '../../../../shared/components/load-error/load-error.component';
import { MyTasksComponent } from '../../components/my-tasks/my-tasks.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, DateFormatPipe, LoadErrorComponent, MyTasksComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent implements OnInit {
  constructor(
    public projectService: ProjectService,
    public auth: AuthService,
  ) {}

  ngOnInit(): void {
    this.reload();
  }

  reload(): void {
    this.projectService.loadAll().subscribe();
  }
}
