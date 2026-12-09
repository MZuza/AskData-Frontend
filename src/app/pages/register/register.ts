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
import {
  emailValidator,
  passwordRulesValidator,
  passwordsMatchValidator,
} from '../../core/auth/validators';
import {
  PASSWORD_RULE_MESSAGES,
  PasswordRule,
  errorMessage,
  passwordMinLengthText,
} from '../../core/models';
import { AuthService, SignInAfterRegisterError } from '../../core/services/auth.service';
import { focusAfterRender } from '../../core/utils/focus';
import { ErrorMessage } from '../../shared/error-message/error-message';

/**
 * Publiczna rejestracja (D3): e-mail, hasło (reguły backendu sprawdzane przed wysłaniem),
 * powtórzenie hasła. Po sukcesie automatyczne logowanie i przejście do aplikacji.
 */
@Component({
  selector: 'app-register',
  imports: [ErrorMessage, ReactiveFormsModule, RouterLink],
  templateUrl: './register.html',
  styleUrl: './register.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Register {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Query param `?returnUrl=` – przekazany ze strony logowania. */
  readonly returnUrl = input<string>();

  protected readonly form = inject(NonNullableFormBuilder).group(
    {
      email: ['', [Validators.required, emailValidator]],
      password: ['', [Validators.required, passwordRulesValidator]],
      confirm: ['', Validators.required],
    },
    { validators: passwordsMatchValidator },
  );

  protected readonly submitted = signal(false);
  protected readonly pending = signal(false);
  protected readonly serverError = signal<string | null>(null);
  /** Konto powstało, ale logowanie po rejestracji się nie udało – link do logowania. */
  protected readonly accountCreated = signal(false);
  protected readonly showPassword = signal(false);
  /** Podpowiedź pod hasłem – długość z `PASSWORD_MIN_LENGTH`, odmieniona przez `plural()`. */
  protected readonly passwordHint = `Co najmniej ${passwordMinLengthText()}, w tym cyfra i mała litera (a–z).`;

  protected emailError(): string | null {
    const control = this.form.controls.email;
    if (!this.submitted() || control.valid) return null;
    return control.hasError('required') ? 'Podaj adres e-mail.' : 'Podaj poprawny adres e-mail.';
  }

  protected passwordError(): string | null {
    const control = this.form.controls.password;
    if (!this.submitted() || control.valid) return null;
    if (control.hasError('required')) return 'Podaj hasło.';
    const rules = control.getError('passwordRules') as PasswordRule[];
    return rules.map((rule) => PASSWORD_RULE_MESSAGES[rule]).join(' ');
  }

  protected confirmError(): string | null {
    if (!this.submitted()) return null;
    if (this.form.controls.confirm.hasError('required')) return 'Powtórz hasło.';
    return this.form.hasError('passwordMismatch') ? 'Hasła nie są takie same.' : null;
  }

  protected submit(): void {
    if (this.pending()) {
      return;
    }
    this.submitted.set(true);
    this.serverError.set(null);
    this.accountCreated.set(false);
    if (this.form.invalid) {
      focusAfterRender(this.host.nativeElement, '[aria-invalid="true"]', this.injector);
      return;
    }

    const { email, password } = this.form.getRawValue();
    // Widoczne hasło nie zostaje na ekranie po wysłaniu (i menedżer haseł widzi pole `password`).
    this.showPassword.set(false);
    this.pending.set(true);
    this.auth
      .register({ email: email.trim(), password })
      .pipe(
        finalize(() => this.pending.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => void this.router.navigateByUrl(safeReturnUrl(this.returnUrl()) ?? HOME_PATH),
        error: (err: unknown) => {
          const created = err instanceof SignInAfterRegisterError;
          this.accountCreated.set(created);
          this.serverError.set(
            created
              ? `Konto zostało utworzone, ale nie udało się zalogować. ${errorMessage(err.error)}`
              : errorMessage(err),
          );
          focusAfterRender(this.host.nativeElement, '.server-error', this.injector);
        },
      });
  }
}
