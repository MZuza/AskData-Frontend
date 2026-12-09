import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { EMPTY, Observable, catchError, switchMap, tap, throwError } from 'rxjs';

import { environment } from '../../../environments/environment';
import { signInUrlTree } from '../auth/return-url';
import { Account, JsonWebToken, RegisterRequest, RegisterResponse, SignInRequest } from '../models';
import { ChatService } from './chat.service';
import { ReportsService } from './reports.service';

export const AUTH_STORAGE_KEY = 'askdata.auth';

/**
 * Gdzie trzymać token (D4). `sessionStorage` = do zamknięcia karty; przejście na `localStorage`
 * (sesja wspólna dla kart, przetrwa zamknięcie przeglądarki) to zmiana jednej linii w fabryce.
 * Funkcja, a nie obiekt – sam dostęp do `sessionStorage` potrafi rzucić (np. zablokowane cookies).
 */
export const AUTH_STORAGE = new InjectionToken<() => Storage>('AUTH_STORAGE', {
  providedIn: 'root',
  factory: () => () => sessionStorage,
});

/** Zalogowany użytkownik: od razu z `JsonWebToken`, `userName` dociągany z `GET /accounts/me`. */
export interface CurrentUser {
  id: string;
  email: string;
  /** `null`, dopóki nie przyjdzie odpowiedź `me`. */
  userName: string | null;
  roles: string[];
}

/**
 * Konto założone, ale automatyczne logowanie po rejestracji się nie udało.
 * `error` to oryginalny błąd `sign-in` (do `errorMessage()`).
 */
export class SignInAfterRegisterError extends Error {
  constructor(readonly error: unknown) {
    super('Konto utworzone, logowanie nie powiodło się.');
    this.name = 'SignInAfterRegisterError';
  }
}

/** Najdłuższe opóźnienie `setTimeout` (ok. 24,8 dnia) – dłuższe przepełnia się do 0. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/**
 * Logowanie (moduł Accounts): token w storage (D4), stan w signals, automatyczne wylogowanie
 * o `expiresAt` (D5, brak refresh tokena). Nagłówek `Authorization` dokleja `authInterceptor`.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly storage = inject(AUTH_STORAGE);
  private readonly chat = inject(ChatService);
  private readonly reports = inject(ReportsService);
  private readonly url = `${environment.apiUrl}/accounts`;

  private readonly _session = signal<JsonWebToken | null>(null);
  private readonly _account = signal<Account | null>(null);
  private readonly _sessionExpired = signal(false);
  private expiryTimer: ReturnType<typeof setTimeout> | undefined;

  /** Token do nagłówka `Authorization: Bearer …` albo `null`. */
  readonly token = computed(() => this._session()?.accessToken ?? null);
  readonly isAuthenticated = computed(() => this._session() !== null);
  readonly currentUser = computed<CurrentUser | null>(() => {
    const session = this._session();
    if (!session) {
      return null;
    }
    const account = this._account();
    return {
      id: session.userId,
      email: session.email,
      userName: account?.id === session.userId ? account.userName : null,
      roles: session.roles,
    };
  });
  /** Czy ostatnia sesja skończyła się sama (czas albo `401`) – komunikat na stronie logowania. */
  readonly sessionExpired = this._sessionExpired.asReadonly();

  constructor() {
    this.restore();

    // `userName` z `me` po każdym nowym tokenie (logowanie, odtworzenie sesji). Przez
    // `toObservable` żądanie idzie dopiero po utworzeniu serwisu – interceptor wstrzykuje
    // `AuthService`, więc żądanie z konstruktora skończyłoby się cykliczną zależnością.
    // Błąd `me` nie przeszkadza (zostaje e-mail z tokena); `401` obsłuży interceptor.
    toObservable(this.token)
      .pipe(
        switchMap((token) => (token ? this.loadMe().pipe(catchError(() => EMPTY)) : EMPTY)),
        takeUntilDestroyed(),
      )
      .subscribe();

    inject(DestroyRef).onDestroy(() => clearTimeout(this.expiryTimer));
  }

  /** `POST /accounts/sign-in` – po sukcesie zapisuje token i planuje wylogowanie. */
  signIn(credentials: SignInRequest): Observable<JsonWebToken> {
    return this.http
      .post<JsonWebToken>(`${this.url}/sign-in`, credentials)
      .pipe(tap((token) => this.startSession(token)));
  }

  /**
   * `POST /accounts/register`, a po sukcesie `sign-in` tymi samymi danymi (backend nie zwraca
   * tokena przy rejestracji). Błąd logowania po udanej rejestracji → `SignInAfterRegisterError`.
   */
  register(credentials: RegisterRequest): Observable<JsonWebToken> {
    return this.http
      .post<RegisterResponse>(`${this.url}/register`, credentials)
      .pipe(
        switchMap(() =>
          this.signIn(credentials).pipe(
            catchError((err: unknown) => throwError(() => new SignInAfterRegisterError(err))),
          ),
        ),
      );
  }

  /** `GET /accounts/me` – uzupełnia `currentUser.userName`. */
  loadMe(): Observable<Account> {
    return this.http.get<Account>(`${this.url}/me`).pipe(
      tap((account) => {
        if (account.id === this._session()?.userId) {
          this._account.set(account);
        }
      }),
    );
  }

  /**
   * Wylogowanie: token, dane użytkownika, historia czatu i stan list (D9). Trwające wgrywanie
   * pliku nie jest przerywane. Przejście na stronę logowania należy do wywołującego.
   */
  signOut(): void {
    clearTimeout(this.expiryTimer);
    this._session.set(null);
    this._account.set(null);
    this.removeStored();
    this.chat.reset();
    this.reports.clear();
  }

  /**
   * Koniec sesji bez udziału użytkownika (minął `expiresAt` albo backend odpowiedział `401`):
   * wylogowanie i przejście na `/sign-in?returnUrl=<bieżący adres>`. Bez sesji nic nie robi –
   * kilka równoczesnych `401` nie wywoła kilku przekierowań.
   */
  expireSession(): void {
    if (!this._session()) {
      return;
    }
    const returnUrl = this.router.url;
    this.signOut();
    this._sessionExpired.set(true);
    void this.router.navigateByUrl(signInUrlTree(this.router, returnUrl));
  }

  private startSession(token: JsonWebToken): void {
    this._account.set(null);
    this._session.set(token);
    this._sessionExpired.set(false);
    this.store(token);
    this.scheduleExpiry(token.expiresAt);
  }

  /** Token z poprzedniego wejścia na stronę – tylko poprawny i jeszcze ważny. */
  private restore(): void {
    const stored = this.readStored();
    if (!stored) {
      return;
    }
    if (isExpired(stored.expiresAt)) {
      this.removeStored();
      this._sessionExpired.set(true);
      return;
    }
    this._session.set(stored);
    this.scheduleExpiry(stored.expiresAt);
  }

  private scheduleExpiry(expiresAt: number): void {
    clearTimeout(this.expiryTimer);
    const delay = Math.max(0, expiresAt * 1000 - Date.now());
    this.expiryTimer = setTimeout(
      () => {
        if (isExpired(expiresAt)) {
          this.expireSession();
        } else {
          this.scheduleExpiry(expiresAt);
        }
      },
      Math.min(delay, MAX_TIMEOUT_MS),
    );
  }

  private readStored(): JsonWebToken | null {
    let value: unknown;
    try {
      const raw = this.storage().getItem(AUTH_STORAGE_KEY);
      if (raw === null) {
        return null;
      }
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
    if (isJsonWebToken(value)) {
      return value;
    }
    this.removeStored();
    return null;
  }

  private store(token: JsonWebToken): void {
    try {
      this.storage().setItem(AUTH_STORAGE_KEY, JSON.stringify(token));
    } catch {
      // Brak dostępu do storage – sesja działa do odświeżenia strony.
    }
  }

  private removeStored(): void {
    try {
      this.storage().removeItem(AUTH_STORAGE_KEY);
    } catch {
      // Brak dostępu do storage – nie ma czego usuwać.
    }
  }
}

/** `expiresAt` w sekundach Unix (backend: `ToUnixTimeSeconds()`). */
function isExpired(expiresAt: number): boolean {
  return expiresAt * 1000 <= Date.now();
}

function isJsonWebToken(value: unknown): value is JsonWebToken {
  const v = value as Partial<JsonWebToken> | null;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v.accessToken === 'string' &&
    v.accessToken.length > 0 &&
    typeof v.expiresAt === 'number' &&
    Number.isFinite(v.expiresAt) &&
    typeof v.userId === 'string' &&
    typeof v.email === 'string' &&
    Array.isArray(v.roles) &&
    v.roles.every((role) => typeof role === 'string')
  );
}
