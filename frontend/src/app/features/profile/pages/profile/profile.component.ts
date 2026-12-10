import { Component, signal, computed, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../auth/services/auth.service';
import { ProfileService } from '../../services/profile.service';
import { ConfirmDialogService } from '../../../../shared/services/confirm-dialog.service';
import { SessionService } from '../../../../core/services/session.service';
import { InitialsPipe } from '../../../../shared/pipes/initials.pipe';
import { NotificationSettingsComponent } from '../../components/notification-settings/notification-settings.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [FormsModule, InitialsPipe, NotificationSettingsComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './profile.component.html',
})
export class ProfileComponent {
  // ── Profile ──────────────────────────────────────────
  name           = signal('');
  preview        = signal<string | null>(null);
  avatarFile     = signal<File | null>(null);
  savingProfile  = signal(false);
  profileMsg     = signal<{ text: string; ok: boolean } | null>(null);

  // ── Password ─────────────────────────────────────────
  currentPassword = signal('');
  newPassword     = signal('');
  confirmPassword = signal('');
  savingPassword  = signal(false);
  passwordMsg     = signal<{ text: string; ok: boolean } | null>(null);

  // ── Delete account ───────────────────────────────────
  /** The password or, for an account without one (Google, GitHub), the address: what the API asks to confirm. */
  deleteConfirmation = signal('');
  deleting           = signal(false);
  deleteError        = signal('');

  readonly user    = computed(() => this.auth.currentUser());
  // Not the provider: a local account linked to Google or GitHub keeps its password and can change it.
  readonly hasPassword = computed(() => !!this.user()?.hasPassword);
  readonly passError = computed(() => {
    const np = this.newPassword();
    const cp = this.confirmPassword();
    if (np && np.length < 8)   return 'Mínimo 8 caracteres.';
    if (np && cp && np !== cp) return 'Las contraseñas no coinciden.';
    return null;
  });

  constructor(
    public  auth:    AuthService,
    private profile: ProfileService,
    private confirm: ConfirmDialogService,
    private session: SessionService,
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
        this.profileMsg.set({ text: 'Cambios guardados correctamente.', ok: true });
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
        this.passwordMsg.set({ text: 'Contraseña actualizada correctamente.', ok: true });
        setTimeout(() => this.passwordMsg.set(null), 4000);
      },
      error: (err) => {
        this.savingPassword.set(false);
        this.passwordMsg.set({ text: err?.error?.message ?? 'Error al cambiar contraseña.', ok: false });
      },
    });
  }

  /**
   * Deletes the account after a last yes, and leaves the app: the session ends and the login page says the account
   * is gone. Refused while the user owns a project (the API names them), shown here.
   */
  async deleteAccount(): Promise<void> {
    const typed = this.deleteConfirmation();
    if (!typed.trim() || this.deleting()) return;
    this.deleteError.set('');

    const confirmed = await this.confirm.confirm({
      title:        'Eliminar tu cuenta',
      message:      'Tu cuenta se borrará para siempre y no podrás recuperarla. Tus tareas y comentarios quedarán en sus proyectos como «Usuario eliminado».',
      confirmLabel: 'Eliminar mi cuenta',
    });
    if (!confirmed) return;

    this.deleting.set(true);
    // A password is sent as typed; an address without the spaces around it.
    const confirmation = this.hasPassword() ? { password: typed } : { email: typed.trim() };
    this.profile.deleteAccount(confirmation).subscribe({
      next: () => this.session.end('deleted'),
      error: (err) => {
        this.deleting.set(false);
        this.deleteError.set(err?.error?.message ?? 'No se pudo eliminar la cuenta.');
      },
    });
  }
}
