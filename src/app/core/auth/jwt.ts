import { JsonWebToken } from '../models';

/**
 * Lokalny termin końca sesji (ms, zegar przeglądarki). Liczony z **długości** ważności tokena,
 * a nie z bezwzględnego `expiresAt` – zegar komputera może się różnić od zegara serwera
 * (spieszy się o godzinę = sesja wygasa od razu po zalogowaniu).
 *
 * - JWT z `exp` i `nbf` (backend ustawia `nbf` = chwila wydania): `now + (exp − nbf)`,
 * - JWT z `iat` (bez `nbf`): `now + (expiresAt − iat)`,
 * - token, którego nie da się odczytać (np. mock `mock.<userId>.<expiresAt>.<n>`): `expiresAt`.
 */
export function localExpiresAt(token: JsonWebToken, now = Date.now()): number {
  const claims = decodeJwtPayload(token.accessToken);
  const exp = numberClaim(claims, 'exp') ?? token.expiresAt;
  const issued = numberClaim(claims, 'nbf') ?? numberClaim(claims, 'iat');
  if (issued !== null && exp > issued) {
    return now + (exp - issued) * 1000;
  }
  return token.expiresAt * 1000;
}

/** Payload JWT (`header.payload.signature`, base64url) albo `null`, gdy to nie JWT. */
export function decodeJwtPayload(accessToken: string): Record<string, unknown> | null {
  const parts = accessToken.split('.');
  if (parts.length !== 3 || !parts[1]) {
    return null;
  }
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const payload: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof payload === 'object' && payload !== null && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function numberClaim(claims: Record<string, unknown> | null, name: string): number | null {
  const value = claims?.[name];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
