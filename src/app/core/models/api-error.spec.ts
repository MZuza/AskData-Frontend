import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, throwError } from 'rxjs';

import { ERROR_MESSAGES, errorMessage, isNotFound, parseBlobError } from './api-error';

function httpError(status: number, error: unknown = null): HttpErrorResponse {
  return new HttpErrorResponse({ status, error });
}

describe('errorMessage', () => {
  it('dla nieznanych kodów łączy komunikaty z ApiError', () => {
    const err = httpError(400, {
      errors: [
        { code: 'no_files', message: 'Nie wybrano plików.' },
        { code: 'invalid_pdf', message: 'To nie jest PDF.' },
      ],
    });
    expect(errorMessage(err)).toBe('Nie wybrano plików. To nie jest PDF.');
  });

  it.each([
    ['invalid_credentials', 'Invalid email or password.', 'Nieprawidłowy e-mail lub hasło.'],
    [
      'email_already_in_use',
      "Email 'a@b.pl' is already in use.",
      'Konto z tym adresem e-mail już istnieje.',
    ],
    ['user_not_found', "User 'x' was not found.", 'Nie znaleziono użytkownika.'],
    [
      'error',
      'There was an error processing your request.',
      'Wystąpił błąd serwera. Spróbuj ponownie później.',
    ],
  ])('tłumaczy znany kod %s na polski (zamiast angielskiego message)', (code, message, pl) => {
    expect(errorMessage(httpError(400, { errors: [{ code, message }] }))).toBe(pl);
  });

  it('user_creation_failed – polski komunikat z regułami hasła i e-maila', () => {
    const err = httpError(400, {
      errors: [
        {
          code: 'user_creation_failed',
          message:
            "Could not create the account: Passwords must have at least one digit ('0'-'9').",
        },
      ],
    });
    expect(errorMessage(err)).toBe(ERROR_MESSAGES['user_creation_failed']);
    expect(errorMessage(err)).toContain('cyfrę');
  });

  it('tłumaczy błędy walidacji pól i nie powtarza tego samego komunikatu', () => {
    const err = httpError(400, {
      errors: [
        { code: 'email', message: "'Email' must not be empty." },
        { code: 'email', message: "'Email' is not a valid email address." },
        { code: 'password', message: "The length of 'Password' must be at least 6 characters." },
      ],
    });
    expect(errorMessage(err)).toBe(
      'Podaj poprawny adres e-mail. Hasło musi mieć co najmniej 6 znaków.',
    );
  });

  it('obsługuje ValidationProblemDetails z ASP.NET (errors jako obiekt pól)', () => {
    const err = httpError(400, {
      title: 'One or more validation errors occurred.',
      status: 400,
      errors: { Email: ['The Email field is required.'], UserName: ['x'], $: ['Bad JSON.'] },
    });
    expect(errorMessage(err)).toBe(
      'Podaj poprawny adres e-mail. Nazwa użytkownika musi mieć 3–25 liter (a–z, bez polskich znaków). Bad JSON.',
    );
  });

  it('pomija puste komunikaty nieznanych kodów i wraca do komunikatu dla statusu', () => {
    expect(errorMessage(httpError(400, { errors: [{ code: 'x', message: '' }] }))).toBe(
      'Niepoprawne dane w żądaniu.',
    );
  });

  it.each([
    [0, 'Brak połączenia z serwerem.'],
    [400, 'Niepoprawne dane w żądaniu.'],
    [401, 'Sesja wygasła albo nie jesteś zalogowany. Zaloguj się ponownie.'],
    [403, 'Nie masz uprawnień do tej operacji.'],
    [502, 'Błąd serwera (502).'],
  ])('status %i bez body → „%s”', (status, message) => {
    expect(errorMessage(httpError(status))).toBe(message);
  });

  it('dla błędów spoza HTTP zwraca ogólny komunikat', () => {
    expect(errorMessage(new Error('x'))).toBe('Wystąpił nieoczekiwany błąd.');
  });
});

describe('isNotFound', () => {
  it('rozpoznaje 404 oraz 400 z kodem *_not_found', () => {
    expect(isNotFound(httpError(404))).toBe(true);
    expect(
      isNotFound(httpError(400, { errors: [{ code: 'report_not_found', message: 'x' }] })),
    ).toBe(true);
    expect(isNotFound(httpError(400, { errors: [{ code: 'email', message: 'x' }] }))).toBe(false);
    expect(isNotFound(new Error('x'))).toBe(false);
  });
});

describe('parseBlobError', () => {
  function rethrown(error: unknown): Promise<unknown> {
    return firstValueFrom(throwError(() => error).pipe(parseBlobError())).catch((e: unknown) => e);
  }

  it('zamienia body-Blob z ApiError na obiekt (kod widoczny dla isNotFound)', async () => {
    const body = new Blob([
      JSON.stringify({ errors: [{ code: 'report_not_found', message: 'Brak.' }] }),
    ]);
    const err = (await rethrown(httpError(400, body))) as HttpErrorResponse;

    expect(err).toBeInstanceOf(HttpErrorResponse);
    expect(err.status).toBe(400);
    expect(isNotFound(err)).toBe(true);
    expect(errorMessage(err)).toBe('Brak.');
  });

  it('body, które nie jest JSON-em, zamienia na null', async () => {
    const err = (await rethrown(httpError(500, new Blob(['<html>'])))) as HttpErrorResponse;
    expect(err.error).toBeNull();
    expect(errorMessage(err)).toBe('Błąd serwera (500).');
  });

  it('inne błędy przepuszcza bez zmian', async () => {
    const plain = httpError(400, { errors: [] });
    expect(await rethrown(plain)).toBe(plain);
  });
});
