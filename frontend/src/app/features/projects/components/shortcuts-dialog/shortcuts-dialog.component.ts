import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { KeyboardShortcutsService } from '../../services/keyboard-shortcuts.service';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

/** The list of the project page's keyboard shortcuts, with the switch that turns the single-key ones off. */
@Component({
  selector: 'app-shortcuts-dialog',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './shortcuts-dialog.component.html',
})
export class ShortcutsDialogComponent {
  readonly shortcuts = inject(KeyboardShortcutsService);
  readonly ref = inject(DialogRef);
}
