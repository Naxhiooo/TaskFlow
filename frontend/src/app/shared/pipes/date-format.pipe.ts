import { Pipe, PipeTransform } from '@angular/core';
import { formatDateOnly } from '../utils/date-only.utils';

@Pipe({ name: 'dateFormat', standalone: true })
export class DateFormatPipe implements PipeTransform {
  transform(value: string | Date | null, format: 'short' | 'long' | 'relative' | 'dateOnly' | 'dateTime' = 'short'): string {
    // Due dates are calendar days, not instants: see date-only.utils.
    if (format === 'dateOnly') return formatDateOnly(value);
    if (!value) return '—';

    const date = new Date(value);
    if (isNaN(date.getTime())) return '—';

    if (format === 'relative') return this.toRelative(date);
    if (format === 'long')     return date.toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' });
    if (format === 'dateTime') return date.toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });

    return date.toLocaleDateString('es-ES', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  private toRelative(date: Date): string {
    const diff = Date.now() - date.getTime();
    const minutes = Math.floor(diff / 60_000);
    const hours   = Math.floor(diff / 3_600_000);
    const days    = Math.floor(diff / 86_400_000);

    if (minutes < 1)   return 'hace un momento';
    if (minutes < 60)  return `hace ${minutes} min`;
    if (hours < 24)    return `hace ${hours}h`;
    if (days < 7)      return `hace ${days}d`;
    return date.toLocaleDateString('es-ES', { month: 'short', day: 'numeric' });
  }
}
