import { HttpErrorResponse } from '@angular/common/http';
import { MonoTypeOperatorFunction, catchError, from, of, switchMap, throwError } from 'rxjs';

/** Pojedynczy błąd z backendu (`AskData.Shared.Abstractions.Exceptions.Error`). */
export interface ApiErrorItem {
  code: string;
  message: string;
}

/** Treść odpowiedzi błędu z backendu (`4xx/5xx`), zgodna z `ErrorResponse`. */
export interface ApiError {
  errors: ApiErrorItem[];
}

/**
 * Odpowiedź `400` z walidacji modelu ASP.NET (`[ApiController]`), zanim żądanie dotrze do
 * FluentValidation – np. puste / brakujące pole albo niepoprawny JSON. **Inny kształt niż
 * `ApiError`**: `errors` to obiekt `{ NazwaPola: ["komunikat"] }`.
 */
export interface ValidationProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  errors: Record<string, string[]>;
}

/**
 * Polskie komunikaty dla znanych kodów (decyzja D7: backend zwraca angielski `message`,
 * frontend tłumaczy po `code`, a `message` z backendu jest zapasem dla nieznanych kodów).
 * Kody walidacji (`email`, `password`, `user_name`) to nazwy pól w `snake_case`.
 */
export const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  // Accounts
  invalid_credentials: 'Nieprawidłowy e-mail lub hasło.',
  email_already_in_use: 'Konto z tym adresem e-mail już istnieje.',
  user_creation_failed:
    'Nie udało się utworzyć konta. Hasło musi zawierać cyfrę i małą literę (a–z), a e-mail może zawierać tylko litery a–z, cyfry i znaki - . _ @ +.',
  user_not_found: 'Nie znaleziono użytkownika.',
  password_reset_failed:
    'Nie udało się ustawić hasła. Hasło musi zawierać cyfrę i małą literę (a–z).',
  // Walidacja pól (FluentValidation / ASP.NET)
  email: 'Podaj poprawny adres e-mail.',
  password: 'Hasło musi mieć co najmniej 6 znaków.',
  user_name: 'Nazwa użytkownika musi mieć 3–25 liter (a–z, bez polskich znaków).',
  // Nieobsłużony wyjątek w backendzie (500)
  error: 'Wystąpił błąd serwera. Spróbuj ponownie później.',
};

/** Błędy z body – `ApiError` albo `ValidationProblemDetails` sprowadzone do `{ code, message }`. */
function apiErrors(err: HttpErrorResponse): ApiErrorItem[] {
  const errors: unknown = (err.error as { errors?: unknown } | null)?.errors;
  if (Array.isArray(errors)) {
    return errors as ApiErrorItem[];
  }
  if (errors && typeof errors === 'object') {
    return Object.entries(errors as Record<string, unknown>).map(([field, messages]) => ({
      code: snakeCase(field),
      message: Array.isArray(messages) ? messages.join(' ') : '',
    }));
  }
  return [];
}

/** Jak `ToCode()` w backendzie: `UserName` → `user_name`. */
function snakeCase(field: string): string {
  return field.replace(/(?!^)([A-Z])/g, '_$1').toLowerCase();
}

function translate(e: ApiErrorItem): string {
  const known = typeof e.code === 'string' ? ERROR_MESSAGES[e.code] : undefined;
  return known ?? (typeof e.message === 'string' ? e.message : '');
}

/**
 * Czytelny komunikat z błędu HTTP: polski tekst dla znanych `code`, w przeciwnym razie `message`
 * z backendu, a bez body – komunikat zależny od statusu.
 */
export function errorMessage(err: unknown): string {
  if (!(err instanceof HttpErrorResponse)) {
    return 'Wystąpił nieoczekiwany błąd.';
  }
  const messages = [...new Set(apiErrors(err).map(translate))].filter((m) => m.length > 0);
  if (messages.length) {
    return messages.join(' ');
  }
  switch (err.status) {
    case 0:
      return 'Brak połączenia z serwerem.';
    case 400:
      return 'Niepoprawne dane w żądaniu.';
    // Backend (JwtBearer) zwraca 401 bez body.
    case 401:
      return 'Sesja wygasła albo nie jesteś zalogowany. Zaloguj się ponownie.';
    case 403:
      return 'Nie masz uprawnień do tej operacji.';
    default:
      return `Błąd serwera (${err.status}).`;
  }
}

/**
 * Czy błąd oznacza „nie znaleziono”. Backend zwraca na razie 400 z kodem `<encja>_not_found`
 * (np. `report_not_found`), docelowo może zwracać 404 – obsługujemy oba warianty.
 */
export function isNotFound(err: unknown): boolean {
  return (
    err instanceof HttpErrorResponse &&
    (err.status === 404 ||
      apiErrors(err).some((e) => e.code === 'not_found' || e.code?.endsWith('_not_found')))
  );
}

/**
 * Dla `responseType: 'blob'` Angular nie parsuje body błędu – `err.error` to `Blob`, więc
 * `errorMessage()` / `isNotFound()` nie widzą kodów z backendu. Operator odczytuje taki Blob jako
 * JSON (`ApiError`) i rzuca nowy `HttpErrorResponse` z obiektem w `error` (albo `null`).
 */
export function parseBlobError<T>(): MonoTypeOperatorFunction<T> {
  return catchError((err: unknown) => {
    if (!(err instanceof HttpErrorResponse) || !(err.error instanceof Blob)) {
      return throwError(() => err);
    }
    return from(err.error.text()).pipe(
      catchError(() => of('')),
      switchMap((text) =>
        throwError(
          () =>
            new HttpErrorResponse({
              error: parseJson(text),
              headers: err.headers,
              status: err.status,
              statusText: err.statusText,
              url: err.url ?? undefined,
            }),
        ),
      ),
    );
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
