import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../environments/environment';
import { IApiResponse } from '../../interfaces/api-response.interface';
import { inlineErrors } from '../../../core/interceptors/error.interceptor';

interface IOAuthProviders {
  google: boolean;
  github: boolean;
}

const NONE: IOAuthProviders = { google: false, github: false };

@Component({
  selector: 'app-oauth-buttons',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './oauth-buttons.component.html',
})
export class OAuthButtonsComponent {
  readonly googleUrl = `${environment.apiUrl}/auth/google`;
  readonly githubUrl = `${environment.apiUrl}/auth/github`;

  /** The providers the API has credentials for: none until it answers, or if it cannot. */
  readonly providers = signal<IOAuthProviders>(NONE);

  constructor() {
    // A failure here only hides the buttons: the form itself reports a connection problem.
    inject(HttpClient)
      .get<IApiResponse<IOAuthProviders>>(`${environment.apiUrl}/auth/providers`, { context: inlineErrors() })
      .subscribe({ next: (res) => this.providers.set(res.data ?? NONE), error: () => undefined });
  }
}
