import { Pipe, PipeTransform } from '@angular/core';
import { TaskStatus } from '../interfaces/task.interface';

const STATUS_MAP: Record<TaskStatus, { label: string; color: string }> = {
  BACKLOG:     { label: 'Backlog',      color: '#9ca3af' },
  TODO:        { label: 'Por hacer',    color: '#6366f1' },
  IN_PROGRESS: { label: 'En progreso',  color: '#f59e0b' },
  IN_REVIEW:   { label: 'En revisión',  color: '#8b5cf6' },
  DONE:        { label: 'Completado',   color: '#10b981' },
};

@Pipe({ name: 'statusLabel', standalone: true })
export class StatusLabelPipe implements PipeTransform {
  transform(value: TaskStatus, field: 'label' | 'color' = 'label'): string {
    return STATUS_MAP[value]?.[field] ?? value;
  }
}
