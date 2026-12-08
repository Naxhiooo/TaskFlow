import { Component, EventEmitter, Input, Output, ChangeDetectionStrategy } from '@angular/core';

/** What a view shows instead of its content when loading it failed: the problem, and a way to retry. */
@Component({
  selector: 'app-load-error',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="load-error" role="alert">
      <p class="load-error-text">{{ message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" (click)="retry.emit()">Reintentar</button>
    </div>
  `,
})
export class LoadErrorComponent {
  @Input() message = 'No se pudo cargar esta sección.';
  @Output() readonly retry = new EventEmitter<void>();
}
