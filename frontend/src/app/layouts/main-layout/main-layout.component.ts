import { Component, OnInit, OnDestroy, signal, computed, ChangeDetectionStrategy } from '@angular/core';
import { RouterOutlet, RouterLink, RouterLinkActive, Router, NavigationEnd } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { AuthService } from '../../features/auth/services/auth.service';
import { ProjectService } from '../../features/projects/services/project.service';
import { ThemeService } from '../../core/services/theme.service';
import { InitialsPipe } from '../../shared/pipes/initials.pipe';
import { ToastComponent } from '../../shared/components/toast/toast.component';
import { NotificationBellComponent } from '../../shared/components/notification-bell/notification-bell.component';
import { IconComponent } from '../../shared/components/icon/icon.component';

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, InitialsPipe, ToastComponent, NotificationBellComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './main-layout.component.html',
})
export class MainLayoutComponent implements OnInit, OnDestroy {
  private readonly currentUrl = signal('');
  private sub = new Subscription();

  readonly sidebarOpen = signal(false);

  toggleSidebar(): void { this.sidebarOpen.update((v) => !v); }
  closeSidebar():  void { this.sidebarOpen.set(false); }

  readonly pageTitle = computed(() => {
    const url = this.currentUrl();
    if (url === '/dashboard')     return 'Dashboard';
    if (url === '/projects')      return 'Proyectos';
    if (url === '/projects/join') return 'Unirse al proyecto';
    if (url === '/profile')       return 'Mi perfil';
    if (url.startsWith('/projects/')) return this.projectService.selected()?.name ?? 'Proyecto';
    return '';
  });

  constructor(
    public  auth:           AuthService,
    public  theme:          ThemeService,
    private projectService: ProjectService,
    private router:         Router,
  ) {}

  ngOnInit(): void {
    this.currentUrl.set(this.router.url.split('?')[0]);
    this.sub.add(
      this.router.events
        .pipe(filter((e) => e instanceof NavigationEnd))
        .subscribe((e) => {
          this.currentUrl.set((e as NavigationEnd).urlAfterRedirects.split('?')[0]);
          this.closeSidebar();
        })
    );
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }
}
