import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { tap } from 'rxjs';
import { AuthService } from '../../auth/services/auth.service';
import { IUser } from '../../../shared/interfaces/user.interface';
import { IApiResponse } from '../../../shared/interfaces/api-response.interface';
import { environment } from '../../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly url = `${environment.apiUrl}/users/me`;

  constructor(private http: HttpClient, private auth: AuthService) {}

  updateProfile(name: string, avatarFile?: File | null) {
    const form = new FormData();
    form.append('name', name);
    if (avatarFile) form.append('avatar', avatarFile);

    return this.http.patch<IApiResponse<IUser>>(this.url, form).pipe(
      tap((res) => { if (res.data) this.auth.currentUser.set(res.data); })
    );
  }

  changePassword(currentPassword: string, newPassword: string) {
    return this.http.patch<IApiResponse<null>>(`${this.url}/password`, { currentPassword, newPassword });
  }
}
