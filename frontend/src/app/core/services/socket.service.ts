import { Injectable, OnDestroy } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { Observable } from 'rxjs';
import { StorageService } from './storage.service';
import { ITask } from '../../shared/interfaces/task.interface';
import { IComment } from '../../shared/interfaces/comment.interface';
import { INotification } from '../../shared/interfaces/notification.interface';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class SocketService implements OnDestroy {
  private socket!: Socket;

  constructor(private storage: StorageService) {}

  connect(): void {
    this.socket = io(environment.apiUrl.replace('/api/v1', ''), {
      auth: { token: this.storage.getAccessToken() },
    });
  }

  disconnect(): void {
    this.socket?.disconnect();
  }

  joinProject(projectId: string): void {
    this.socket?.emit('project:join', projectId);
  }

  leaveProject(projectId: string): void {
    this.socket?.emit('project:leave', projectId);
  }

  onTaskCreated(): Observable<ITask> {
    return new Observable((obs) => {
      this.socket?.on('task:created', (task) => obs.next(task));
    });
  }

  onTaskUpdated(): Observable<Partial<ITask> & { id: string }> {
    return new Observable((obs) => {
      this.socket?.on('task:updated', (task) => obs.next(task));
    });
  }

  onTaskDeleted(): Observable<string> {
    return new Observable((obs) => {
      this.socket?.on('task:deleted', (id) => obs.next(id));
    });
  }

  onCommentCreated(): Observable<IComment> {
    return new Observable((obs) => {
      this.socket?.on('comment:created', (comment) => obs.next(comment));
    });
  }

  onNotification(): Observable<INotification> {
    return new Observable((obs) => {
      this.socket?.on('notification', (n) => obs.next(n));
    });
  }

  ngOnDestroy(): void {
    this.disconnect();
  }
}
