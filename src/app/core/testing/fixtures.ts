import { Account, JsonWebToken, PagedResult, Report, ReportDetails, ReportStatus } from '../models';
import { AUTH_STORAGE_KEY, StoredSession } from '../services/auth.service';

/** Minimalne sprawozdanie do testów. */
export function report(id: string, status: ReportStatus = 'ready', group = 'L1'): Report {
  return {
    id,
    filename: `${id}.pdf`,
    status,
    uploadedAt: '2026-11-25T10:00:00Z',
    author: status === 'ready' ? `Autor ${id}` : null,
    topic: status === 'ready' ? `Temat ${id}` : null,
    group: status === 'ready' ? group : null,
    pageCount: status === 'ready' ? 5 : null,
    error: null,
  };
}

export function paged<T>(items: T[], page = 1, pageSize = 20): PagedResult<T> {
  return {
    items,
    page,
    pageSize,
    totalCount: items.length,
    totalPages: Math.ceil(items.length / pageSize),
  };
}

/** Szczegóły gotowego sprawozdania do testów. */
export function details(id: string, overrides: Partial<ReportDetails> = {}): ReportDetails {
  return {
    ...report(id),
    topic: 'Wahadło matematyczne',
    pageCount: 6,
    authors: [{ name: 'Jan Kowalski', studentId: '100001' }],
    date: '2026-11-10',
    sections: [
      { title: 'Wstęp', pageStart: 1, pageEnd: 1, content: 'Cel ćwiczenia.' },
      { title: 'Wnioski', pageStart: 5, pageEnd: 6, content: 'Wynik zgodny z teorią.' },
    ],
    tables: [
      { caption: 'Tabela 1', page: 3, headers: ['l [m]', 'T [s]'], rows: [['0,4', '1,27']] },
    ],
    conclusions: 'Wynik zgodny z teorią.',
    flags: { hasResultsAnalysis: true, hasConclusions: true },
    ...overrides,
  };
}

/** Token z `POST /accounts/sign-in`, domyślnie ważny jeszcze godzinę. */
export function jwt(overrides: Partial<JsonWebToken> = {}): JsonWebToken {
  return {
    accessToken: 'token-1',
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    userId: 'u1',
    email: 'jan@uczelnia.pl',
    roles: ['User'],
    ...overrides,
  };
}

/** Odpowiedź `GET /accounts/me` dla tokena z `jwt()`. */
export function account(overrides: Partial<Account> = {}): Account {
  return {
    id: 'u1',
    email: 'jan@uczelnia.pl',
    userName: 'JanK',
    roles: ['User'],
    createdAt: '2026-11-25T10:00:00Z',
    ...overrides,
  };
}

/**
 * Zapisuje sesję w `sessionStorage` tak jak `AuthService` – serwis utworzony później startuje
 * jako zalogowany. Wywołać przed pierwszym `TestBed.inject(AuthService)`.
 * `localExpiresAt` (ms) domyślnie równy `expiresAt`.
 */
export function storeSession(
  token: JsonWebToken = jwt(),
  localExpiresAt = token.expiresAt * 1000,
): JsonWebToken {
  const session: StoredSession = { token, localExpiresAt };
  sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  return token;
}

/** Niepodpisany JWT (`header.payload.sig`, base64url) z podanym payloadem – do testów dekodowania. */
export function encodeJwt(payload: Record<string, unknown>): string {
  const base64url = (value: unknown) => {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    return btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  };
  return `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url(payload)}.sig`;
}
