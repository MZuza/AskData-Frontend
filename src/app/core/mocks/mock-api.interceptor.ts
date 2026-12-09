import {
  HttpErrorResponse,
  HttpEvent,
  HttpEventType,
  HttpInterceptorFn,
  HttpParams,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { inject } from '@angular/core';
import {
  EMPTY,
  Observable,
  concat,
  concatMap,
  defer,
  from,
  map,
  mergeMap,
  of,
  throwError,
  timer,
} from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  ApiError,
  ChatRequest,
  ReportFilters,
  ReportStatus,
  SimilarityQuery,
  ValidationProblemDetails,
} from '../models';
import { MOCK_API_CONFIG, MockApiConfig } from './mock-api.config';
import { MockDb } from './mock-db';

interface MockResult {
  status: number;
  body: unknown;
}

/**
 * Udaje backend dla wszystkich żądań pod `environment.apiUrl` (kontrakt z `docs/API.md`).
 * Pozostałe żądania przepuszcza dalej. Włączany flagą `environment.useMocks`.
 */
export const mockApiInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(environment.apiUrl)) {
    return next(req);
  }

  const db = inject(MockDb);
  const config = inject(MOCK_API_CONFIG);
  const { latencyMs } = config;

  const response$ = defer(() => {
    const result = handle(req, db, config);
    return timer(latencyMs).pipe(
      mergeMap((): Observable<HttpEvent<unknown>> =>
        result.status >= 400
          ? throwError(
              () =>
                new HttpErrorResponse({
                  status: result.status,
                  statusText: 'Mock API error',
                  error: result.body,
                  url: req.url,
                }),
            )
          : of(new HttpResponse({ status: result.status, body: result.body, url: req.url })),
      ),
    );
  });

  return concat(uploadProgress(req, latencyMs), response$);
};

/** Endpointy z `[AllowAnonymous]` w backendzie (reszta wymaga tokena, gdy `requireAuth`). */
const ANONYMOUS_ACCOUNTS = ['sign-in', 'register'];

function handle(req: HttpRequest<unknown>, db: MockDb, config: MockApiConfig): MockResult {
  const path = req.url.slice(environment.apiUrl.length).split('?')[0];
  const [resource, id, sub, ...rest] = path.split('/').filter(Boolean).map(decodeURIComponent);

  const anonymous = resource === 'accounts' && ANONYMOUS_ACCOUNTS.includes(id) && !sub;
  const user = anonymous ? null : db.authenticate(req.headers.get('Authorization'));
  if (config.requireAuth && !anonymous && !user) {
    return UNAUTHORIZED;
  }

  if (resource === 'accounts' && sub === undefined) {
    if (id === 'sign-in' && req.method === 'POST') return signIn(req.body, db);
    if (id === 'register' && req.method === 'POST') return register(req.body, db);
    if (id === 'me' && req.method === 'GET') {
      if (!user) return UNAUTHORIZED;
      return ok(db.account(user.id));
    }
  }

  if (resource === 'reports' && !rest.length) {
    if (id === undefined) {
      if (req.method === 'GET') return ok(db.list(reportFilters(req.params)));
      if (req.method === 'POST') return upload(req, db);
    } else if (id === 'groups' && sub === undefined) {
      if (req.method === 'GET') return ok(db.groups());
    } else if (id === 'similar' && sub === undefined) {
      if (req.method === 'GET') return ok(db.similar(similarityQuery(req.params)));
    } else if (sub === undefined) {
      if (req.method === 'GET') {
        const details = db.get(id);
        return details ? ok(details) : reportNotFound('Nie znaleziono sprawozdania.');
      }
      if (req.method === 'DELETE') {
        return db.remove(id)
          ? { status: 204, body: null }
          : reportNotFound('Nie znaleziono sprawozdania.');
      }
    } else if (sub === 'file' && req.method === 'GET') {
      const file = db.file(id);
      return file ? ok(file) : reportNotFound('Brak pliku PDF dla tego sprawozdania.');
    }
  }

  if (resource === 'chat' && id === undefined && req.method === 'POST') {
    return ok(db.chat(req.body as ChatRequest));
  }

  return error(404, 'not_found', `Mock API nie obsługuje ${req.method} ${path}.`);
}

/** Jak `SignInEndpoint`: walidacja modelu → FluentValidation → `invalid_credentials` (400). */
function signIn(body: unknown, db: MockDb): MockResult {
  const fields = credentials(body);
  if ('status' in fields) return fields;
  const invalid = validateEmail(fields.email);
  if (invalid) return invalid;
  const token = db.signIn(fields.email, fields.password);
  return token ? ok(token) : error(400, 'invalid_credentials', 'Invalid email or password.');
}

/**
 * Jak `RegisterUserEndpoint`: walidacja modelu → FluentValidation (e-mail, hasło min. 6 znaków)
 * → zajęty e-mail / reguły Identity w `MockDb.register()`. Sukces: `200 { userId }`, bez tokena.
 */
function register(body: unknown, db: MockDb): MockResult {
  const fields = credentials(body);
  if ('status' in fields) return fields;
  const errors: ApiError['errors'] = [];
  if (!isEmailAddress(fields.email)) {
    errors.push({ code: 'email', message: "'Email' is not a valid email address." });
  }
  if (fields.password.length < 6) {
    errors.push({
      code: 'password',
      message: `The length of 'Password' must be at least 6 characters. You entered ${fields.password.length} characters.`,
    });
  }
  if (errors.length) return { status: 400, body: { errors } satisfies ApiError };
  const result = db.register(fields.email, fields.password);
  return 'userId' in result ? ok(result) : error(400, result.code, result.message);
}

/**
 * Pola `email` i `password` z body. Puste / brakujące (niepuste `string` z `Nullable` w C#)
 * odrzuca już ASP.NET (`[ApiController]`) – `400` jako `ValidationProblemDetails`, nie `ApiError`.
 */
function credentials(body: unknown): { email: string; password: string } | MockResult {
  const value = (name: string): string | null => {
    const v = (body as Record<string, unknown> | null)?.[name];
    return typeof v === 'string' && v.trim().length > 0 ? v : null;
  };
  const email = value('email');
  const password = value('password');
  if (email !== null && password !== null) {
    return { email, password };
  }
  const errors: Record<string, string[]> = {};
  if (email === null) errors['Email'] = ['The Email field is required.'];
  if (password === null) errors['Password'] = ['The Password field is required.'];
  const problem: ValidationProblemDetails = {
    type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
    title: 'One or more validation errors occurred.',
    status: 400,
    errors,
  };
  return { status: 400, body: problem };
}

function validateEmail(email: string): MockResult | null {
  return isEmailAddress(email)
    ? null
    : error(400, 'email', "'Email' is not a valid email address.");
}

/** Jak `EmailAddress()` z FluentValidation: jedna `@`, nie na początku i nie na końcu. */
function isEmailAddress(value: string): boolean {
  const at = value.indexOf('@');
  return at > 0 && at !== value.length - 1 && at === value.lastIndexOf('@');
}

function upload(req: HttpRequest<unknown>, db: MockDb): MockResult {
  const files =
    req.body instanceof FormData
      ? req.body.getAll('files').filter((f): f is File => f instanceof File)
      : [];
  if (!files.length) {
    return error(400, 'no_files', 'Nie wybrano żadnych plików.');
  }
  const invalid = files.find((f) => !f.name.toLowerCase().endsWith('.pdf'));
  if (invalid) {
    return error(400, 'invalid_pdf', `Plik „${invalid.name}” nie jest plikiem PDF.`);
  }
  return { status: 201, body: db.add(files) };
}

/** Sztuczny postęp wgrywania (25/50/75/100%) dla `POST /reports` z `reportProgress`. */
function uploadProgress(
  req: HttpRequest<unknown>,
  latencyMs: number,
): Observable<HttpEvent<unknown>> {
  if (!req.reportProgress || req.method !== 'POST' || !/\/reports\/?$/.test(req.url)) {
    return EMPTY;
  }
  return from([25, 50, 75, 100]).pipe(
    concatMap((loaded) =>
      timer(latencyMs / 4).pipe(
        map((): HttpEvent<unknown> => ({ type: HttpEventType.UploadProgress, loaded, total: 100 })),
      ),
    ),
  );
}

function reportFilters(params: HttpParams): ReportFilters {
  return {
    group: params.get('group') ?? undefined,
    status: (params.get('status') as ReportStatus | null) ?? undefined,
    q: params.get('q') ?? undefined,
    page: num(params.get('page')),
    pageSize: num(params.get('pageSize')),
  };
}

function similarityQuery(params: HttpParams): SimilarityQuery {
  return { minScore: num(params.get('minScore')), group: params.get('group') ?? undefined };
}

function num(value: string | null): number | undefined {
  const n = value === null ? NaN : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** Jak JwtBearer: brak / nieważny token → `401` bez body. */
const UNAUTHORIZED: MockResult = { status: 401, body: null };

function ok(body: unknown): MockResult {
  return { status: 200, body };
}

/** Jak backend: „nie znaleziono” to `BusinessException` → `400` z kodem `report_not_found`. */
function reportNotFound(message: string): MockResult {
  return error(400, 'report_not_found', message);
}

function error(status: number, code: string, message: string): MockResult {
  const body: ApiError = { errors: [{ code, message }] };
  return { status, body };
}
