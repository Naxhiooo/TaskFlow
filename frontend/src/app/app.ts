import { Component, OnInit } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AuthService } from './features/auth/services/auth.service';
import { SocketService } from './core/services/socket.service';
import { NotificationService } from './core/services/notification.service';
import { ThemeService } from './core/services/theme.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  template: `<router-outlet />`,
})
export class App implements OnInit {
  constructor(
    private auth:          AuthService,
    private socket:        SocketService,
    private notifications: NotificationService,
    private theme:         ThemeService,
  ) {}

  ngOnInit(): void {
    this.theme.init();
    if (this.auth.isAuthenticated()) {
      this.auth.fetchMe().subscribe();
      this.socket.connect();
      this.notifications.load().subscribe();
      this.socket.onNotification().subscribe((n) => this.notifications.addFromSocket(n));
    }
  }
}
