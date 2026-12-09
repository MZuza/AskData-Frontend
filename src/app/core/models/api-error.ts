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

function apiErrors(err: HttpErrorResponse): ApiErrorItem[] {
  const errors = (err.error as Partial<ApiError> | null)?.errors;
  return Array.isArray(errors) ? errors : [];
}

/** Wyciąga czytelny komunikat z błędu HTTP (z body `ApiError`, jeśli jest). */
export function errorMessage(err: unknown): string {
  if (!(err instanceof HttpErrorResponse)) {
    return 'Wystąpił nieoczekiwany błąd.';
  }
  const messages = apiErrors(err)
    .map((e) => e.message)
    .filter((m) => typeof m === 'string' && m.length > 0);
  if (messages.length) {
    return messages.join(' ');
  }
  switch (err.status) {
    case 0:
      return 'Brak połączenia z serwerem.';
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
