import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';

import { HOME_PATH, safeReturnUrl } from '../../core/auth/return-url';
import { emailValidator, notBlankValidator } from '../../core/auth/validators';
import { errorMessage } from '../../core/models';
import { AuthService } from '../../core/services/auth.service';
import { focusAfterRender } from '../../core/utils/focus';
import { ErrorMessage } from '../../shared/error-message/error-message';

/** Logowanie e-mailem i hasłem; po sukcesie powrót pod `?returnUrl=` (tylko ścieżki wewnętrzne). */
@Component({
  selector: 'app-sign-in',
  imports: [ErrorMessage, ReactiveFormsModule, RouterLink],
  templateUrl: './sign-in.html',
  styleUrl: './sign-in.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignIn {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Query param `?returnUrl=` (withComponentInputBinding). */
  readonly returnUrl = input<string>();

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, emailValidator]],
    password: ['', [Validators.required, notBlankValidator]],
  });

  /** Błędy pól pokazujemy dopiero po pierwszej próbie wysłania (potem na bieżąco). */
  protected readonly submitted = signal(false);
  protected readonly pending = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly showPassword = signal(false);
  /** Sesja skończyła się sama (czas / 401) – wyjaśnienie, czemu użytkownik tu trafił. */
  protected readonly sessionExpired = this.auth.sessionExpired;

  constructor() {
    // Po wylogowaniu przez czas / 401 fokus zostałby na `<body>` (strona, na której był,
    // zniknęła) – przenosimy go na komunikat, żeby czytnik ekranu go odczytał.
    if (this.sessionExpired()) {
      focusAfterRender(this.host.nativeElement, '.notice', this.injector);
    }
    // Komunikat dotyczy tego jednego wejścia – po przejściu np. na rejestrację i z powrotem
    // już go nie pokazujemy.
    this.destroyRef.onDestroy(() => this.auth.acknowledgeSessionExpired());
  }

  protected emailError(): string | null {
    const control = this.form.controls.email;
    if (!this.submitted() || control.valid) return null;
    return control.hasError('required') ? 'Podaj adres e-mail.' : 'Podaj poprawny adres e-mail.';
  }

  /** Puste pole i same spacje → „Podaj hasło.” (długość i reguły sprawdza backend). */
  protected passwordError(): string | null {
    return this.submitted() && this.form.controls.password.invalid ? 'Podaj hasło.' : null;
  }

  protected submit(): void {
    if (this.pending()) {
      return;
    }
    this.submitted.set(true);
    this.serverError.set(null);
    if (this.form.invalid) {
      focusAfterRender(this.host.nativeElement, '[aria-invalid="true"]', this.injector);
      return;
    }

    const { email, password } = this.form.getRawValue();
    // Widoczne hasło nie zostaje na ekranie po wysłaniu (i menedżer haseł widzi pole `password`).
    this.showPassword.set(false);
    this.pending.set(true);
    this.auth
      .signIn({ email: email.trim(), password })
      .pipe(
        finalize(() => this.pending.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => void this.router.navigateByUrl(safeReturnUrl(this.returnUrl()) ?? HOME_PATH),
        error: (err: unknown) => {
          this.serverError.set(errorMessage(err));
          focusAfterRender(this.host.nativeElement, '.server-error', this.injector);
        },
      });
  }
}
