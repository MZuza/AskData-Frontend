import { plural } from '../utils/plural';

/**
 * Moduł Accounts backendu (`v1/accounts`). Identyfikatory to `Guid` (string w JSON),
 * daty w ISO 8601 (UTC, z `Z`).
 */

/** Role z backendu (`AskData.Shared.Abstractions.Auth.UserRoles`). */
export const USER_ROLES = { admin: 'Admin', user: 'User' } as const;

/** `POST /accounts/sign-in` (body). */
export interface SignInRequest {
  email: string;
  password: string;
}

/** `POST /accounts/register` (body). */
export interface RegisterRequest {
  email: string;
  password: string;
}

/** `POST /accounts/register` – `200`. Rejestracja nie loguje: token trzeba pobrać przez `sign-in`. */
export interface RegisterResponse {
  userId: string;
}

/** `POST /accounts/sign-in` – `200` (`AskData.Shared.Abstractions.Auth.JsonWebToken`). */
export interface JsonWebToken {
  accessToken: string;
  /** Koniec ważności tokena – **sekundy** Unix (`ToUnixTimeSeconds()`), nie milisekundy. */
  expiresAt: number;
  userId: string;
  /** E-mail w pisowni z rejestracji (logowanie nie rozróżnia wielkości liter). */
  email: string;
  roles: string[];
}

/** `GET /accounts/me` – `200` (`AccountDto`). */
export interface Account {
  id: string;
  email: string;
  /** Po rejestracji równy e-mailowi; zmieniany przez `PUT /accounts/change-user-name`. */
  userName: string;
  roles: string[];
  createdAt: string;
}

/**
 * Reguły hasła w backendzie: FluentValidation (min. 6 znaków) + ASP.NET Identity
 * (cyfra 0–9 i mała litera a–z; wielka litera i znak specjalny niewymagane).
 * Polskie litery (np. „ą”) nie liczą się jako mała litera.
 */
export const PASSWORD_MIN_LENGTH = 6;

/** Minimalna długość hasła słownie: „6 znaków” (odmiana przez `plural()`: 2 → „2 znaki”). */
export function passwordMinLengthText(min = PASSWORD_MIN_LENGTH): string {
  return `${min} ${plural(min, 'znak', 'znaki', 'znaków')}`;
}

export type PasswordRule = 'minLength' | 'digit' | 'lowercase';

export const PASSWORD_RULE_MESSAGES: Record<PasswordRule, string> = {
  minLength: `Hasło musi mieć co najmniej ${passwordMinLengthText()}.`,
  digit: 'Hasło musi zawierać cyfrę (0–9).',
  lowercase: 'Hasło musi zawierać małą literę (a–z).',
};

/** Reguły, których hasło nie spełnia (pusta tablica = hasło przejdzie walidację backendu). */
export function passwordRuleViolations(password: string): PasswordRule[] {
  const violations: PasswordRule[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) violations.push('minLength');
  if (!/[0-9]/.test(password)) violations.push('digit');
  if (!/[a-z]/.test(password)) violations.push('lowercase');
  return violations;
}

/**
 * Format e-maila jak `EmailAddress()` z FluentValidation w backendzie: dokładnie jedna `@`,
 * nie na początku i nie na końcu. Celowo luźny – resztę sprawdza backend.
 */
export function isEmailAddress(value: string): boolean {
  const at = value.indexOf('@');
  return at > 0 && at !== value.length - 1 && at === value.lastIndexOf('@');
}
