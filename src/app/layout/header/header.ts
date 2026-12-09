import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';

import { environment } from '../../../environments/environment';
import { SIGN_IN_PATH } from '../../core/auth/return-url';
import { AuthService } from '../../core/services/auth.service';

interface NavLink {
  path: string;
  label: string;
}

@Component({
  selector: 'app-header',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './header.html',
  styleUrl: './header.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Header {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly links: NavLink[] = [
    { path: '/reports', label: 'Sprawozdania' },
    { path: '/chat', label: 'Czat' },
    { path: '/similar', label: 'Podobieństwo' },
  ];

  /** Pokazuje znacznik, że aplikacja działa na danych testowych. */
  protected readonly useMocks = environment.useMocks;

  /** Niezalogowany (logowanie / rejestracja) widzi tylko logo – bez nawigacji aplikacji. */
  protected readonly user = this.auth.currentUser;
  /** `userName` z `GET /accounts/me`, do tego czasu e-mail z tokena. */
  protected readonly displayName = computed(() => {
    const user = this.user();
    return user?.userName ?? user?.email ?? '';
  });

  protected signOut(): void {
    this.auth.signOut();
    void this.router.navigateByUrl(SIGN_IN_PATH);
  }
}
