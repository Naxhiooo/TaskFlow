import { Component, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

@Component({
  selector: 'app-check-email',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './check-email.component.html',
})
export class CheckEmailComponent implements OnInit {
  readonly email = signal('');

  constructor(private route: ActivatedRoute) {}

  ngOnInit(): void {
    this.email.set(this.route.snapshot.queryParams['email'] ?? '');
  }
}
