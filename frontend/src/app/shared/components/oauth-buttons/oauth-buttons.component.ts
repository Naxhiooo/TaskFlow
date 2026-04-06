import { Component } from '@angular/core';
import { environment } from '../../../../environments/environment';

@Component({
  selector: 'app-oauth-buttons',
  standalone: true,
  templateUrl: './oauth-buttons.component.html',
})
export class OAuthButtonsComponent {
  readonly googleUrl = `${environment.apiUrl}/auth/google`;
  readonly githubUrl = `${environment.apiUrl}/auth/github`;
}
