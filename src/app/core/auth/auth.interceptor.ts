import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthService } from '../services/auth.service';

/** Endpointy anonimowe – bez nagłówka (stary token nie może zepsuć logowania). */
const ANONYMOUS_PATHS = ['/accounts/sign-in', '/accounts/register'];

/**
 * Dokleja `Authorization: Bearer <token>` do żądań pod `environment.apiUrl` (i tylko tam – token
 * nie wycieka do obcych adresów). `401` dla bieżącego tokena kończy sesję i prowadzi na
 * `/sign-in?returnUrl=…`. W `app.config.ts` stoi przed mockiem, który udaje backend.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const path = apiPath(req.url);
  if (path === null || req.headers.has('Authorization')) {
    return next(req);
  }

  const auth = inject(AuthService);
  const token = ANONYMOUS_PATHS.includes(path) ? null : auth.token();
  const request = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

  return next(request).pipe(
    catchError((err: unknown) => {
      // Tylko 401 (JwtBearer, bez body) dla tokena, który wciąż jest bieżący: spóźniona odpowiedź
      // na żądanie sprzed wylogowania nie zamknie nowej sesji. Złe hasło przy logowaniu to
      // `400 invalid_credentials` i żądanie bez tokena – nie jest traktowane jak wygaśnięcie.
      if (
        token &&
        err instanceof HttpErrorResponse &&
        err.status === 401 &&
        auth.token() === token
      ) {
        auth.expireSession();
      }
      return throwError(() => err);
    }),
  );
};

/**
 * Ścieżka po `environment.apiUrl` (bez query) albo `null` dla obcych adresów. Granica musi być
 * na `/` lub `?` – `http://localhost:5555/v1evil` nie jest adresem API.
 */
function apiPath(url: string): string | null {
  const base = environment.apiUrl.replace(/\/+$/, '');
  if (!url.startsWith(base)) {
    return null;
  }
  const rest = url.slice(base.length);
  if (rest !== '' && !rest.startsWith('/') && !rest.startsWith('?')) {
    return null;
  }
  return rest.split(/[?#]/)[0].replace(/\/+$/, '');
}
