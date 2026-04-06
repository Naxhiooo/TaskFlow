import { Pipe, PipeTransform } from '@angular/core';
import { TaskPriority } from '../interfaces/task.interface';

const PRIORITY_MAP: Record<TaskPriority, { label: string; color: string }> = {
  LOW:      { label: 'Baja',     color: '#6b7280' },
  MEDIUM:   { label: 'Media',    color: '#f59e0b' },
  HIGH:     { label: 'Alta',     color: '#ef4444' },
  CRITICAL: { label: 'Crítica',  color: '#7c3aed' },
};

@Pipe({ name: 'priorityLabel', standalone: true })
export class PriorityLabelPipe implements PipeTransform {
  transform(value: TaskPriority, field: 'label' | 'color' = 'label'): string {
    return PRIORITY_MAP[value]?.[field] ?? value;
  }
}
