import { Component, Output, EventEmitter, signal, computed, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../features/auth/services/auth.service';
import { ProfileService } from '../../../features/profile/services/profile.service';
import { InitialsPipe } from '../../pipes/initials.pipe';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-user-panel',
  standalone: true,
  imports: [FormsModule, InitialsPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './user-panel.component.html',
})
export class UserPanelComponent {
  @Output() closed = new EventEmitter<void>();

  // ── Profile ──────────────────────────────────────────
  name        = signal('');
  preview     = signal<string | null>(null);
  avatarFile  = signal<File | null>(null);
  savingProfile  = signal(false);
  profileMsg     = signal<{ text: string; ok: boolean } | null>(null);

  // ── Password ─────────────────────────────────────────
  currentPassword = signal('');
  newPassword     = signal('');
  confirmPassword = signal('');
  savingPassword  = signal(false);
  passwordMsg     = signal<{ text: string; ok: boolean } | null>(null);
  showPassSection = signal(false);

  readonly user       = computed(() => this.auth.currentUser());
  readonly isLocal    = computed(() => this.user()?.provider === 'LOCAL');
  readonly passError  = computed(() => {
    const np = this.newPassword();
    const cp = this.confirmPassword();
    if (np && np.length < 8)    return 'Mínimo 8 caracteres.';
    if (np && cp && np !== cp)  return 'Las contraseñas no coinciden.';
    return null;
  });

  constructor(
    public  auth:    AuthService,
    private profile: ProfileService,
  ) {
    this.name.set(this.auth.currentUser()?.name ?? '');
  }

  onFileChange(e: Event): void {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.avatarFile.set(file);
    const reader = new FileReader();
    reader.onload = (ev) => this.preview.set(ev.target?.result as string);
    reader.readAsDataURL(file);
  }

  clearAvatar(): void {
    this.avatarFile.set(null);
    this.preview.set(null);
  }

  saveProfile(): void {
    if (!this.name().trim() || this.savingProfile()) return;
    this.savingProfile.set(true);
    this.profileMsg.set(null);

    this.profile.updateProfile(this.name(), this.avatarFile()).subscribe({
      next: () => {
        this.savingProfile.set(false);
        this.avatarFile.set(null);
        this.preview.set(null);
        this.profileMsg.set({ text: 'Cambios guardados.', ok: true });
        setTimeout(() => this.profileMsg.set(null), 3000);
      },
      error: (err) => {
        this.savingProfile.set(false);
        this.profileMsg.set({ text: err?.error?.message ?? 'Error al guardar.', ok: false });
      },
    });
  }

  savePassword(): void {
    if (!this.currentPassword() || !this.newPassword() || this.passError() || this.savingPassword()) return;
    this.savingPassword.set(true);
    this.passwordMsg.set(null);

    this.profile.changePassword(this.currentPassword(), this.newPassword()).subscribe({
      next: () => {
        this.savingPassword.set(false);
        this.currentPassword.set('');
        this.newPassword.set('');
        this.confirmPassword.set('');
        this.showPassSection.set(false);
        this.passwordMsg.set({ text: 'Contraseña actualizada.', ok: true });
        setTimeout(() => this.passwordMsg.set(null), 3000);
      },
      error: (err) => {
        this.savingPassword.set(false);
        this.passwordMsg.set({ text: err?.error?.message ?? 'Error al cambiar contraseña.', ok: false });
      },
    });
  }
}
