import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'tf_shortcuts';

const stored = (): string | null => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;   // storage blocked: the default
  }
};

/**
 * The project page's single-key shortcuts (N, / and ?). They are on unless the user turns them off, which this
 * browser remembers: WCAG 2.1.4 asks for a way to, since a key pressed by mistake, or by speech input, would fire one.
 */
@Injectable({ providedIn: 'root' })
export class KeyboardShortcutsService {
  readonly enabled = signal(stored() !== 'off');

  setEnabled(on: boolean): void {
    this.enabled.set(on);
    try {
      localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
    } catch {
      // Storage blocked: the choice lasts until the page is reloaded.
    }
  }
}
