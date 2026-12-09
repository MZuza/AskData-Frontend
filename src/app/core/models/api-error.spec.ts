import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, throwError } from 'rxjs';

import { errorMessage, isNotFound, parseBlobError } from './api-error';

function httpError(status: number, error: unknown = null): HttpErrorResponse {
  return new HttpErrorResponse({ status, error });
}

describe('errorMessage', () => {
  it('łączy komunikaty z ApiError', () => {
    const err = httpError(400, {
      errors: [
        { code: 'email', message: 'Niepoprawny e-mail.' },
        { code: 'password', message: 'Hasło jest za krótkie.' },
      ],
    });
    expect(errorMessage(err)).toBe('Niepoprawny e-mail. Hasło jest za krótkie.');
  });

  it.each([
    [0, 'Brak połączenia z serwerem.'],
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
