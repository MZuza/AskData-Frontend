import { InjectionToken } from '@angular/core';

export interface MockApiConfig {
  /** Sztuczne opóźnienie odpowiedzi (ms). */
  latencyMs: number;
  /** Po ilu ms wgrane sprawozdanie przechodzi z `processing` do `ready`. */
  processingMs: number;
  /** Ważność tokena z `POST /accounts/sign-in` w minutach (backend: `auth:ExpiryMinutes` = 60). */
  tokenLifetimeMinutes: number;
  /**
   * `true` = jak backend: endpointy poza `sign-in` / `register` bez nagłówka
   * `Authorization: Bearer <ważny token>` dostają `401` bez body.
   * Domyślnie `true` (aplikacja ma `AuthService` i `authInterceptor`); testy mocka podają
   * własną konfigurację.
   * `GET /accounts/me` wymaga tokena zawsze (bez niego nie wiadomo, kim jest użytkownik).
   */
  requireAuth: boolean;
}

export const MOCK_API_CONFIG = new InjectionToken<MockApiConfig>('MOCK_API_CONFIG', {
  providedIn: 'root',
  factory: () => ({
    latencyMs: 400,
    processingMs: 5000,
    tokenLifetimeMinutes: 60,
    requireAuth: true,
  }),
});
