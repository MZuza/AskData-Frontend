import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { environment } from '../../../environments/environment';
import { JsonWebToken } from '../models';
import { account, encodeJwt, jwt, storeSession } from '../testing/fixtures';
import {
  AUTH_STORAGE,
  AUTH_STORAGE_KEY,
  AuthService,
  SignInAfterRegisterError,
} from './auth.service';
import { ChatService } from './chat.service';
import { ReportsService } from './reports.service';
import { SimilarityService } from './similarity.service';

describe('AuthService', () => {
  const accounts = `${environment.apiUrl}/accounts`;
  const credentials = { email: 'jan@uczelnia.pl', password: 'tajne1' };
  let http: HttpTestingController;

  function setup(providers: unknown[] = []): AuthService {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        ...(providers as never[]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(AuthService);
  }

  function stored(): unknown {
    const raw = sessionStorage.getItem(AUTH_STORAGE_KEY);
    return raw === null ? null : JSON.parse(raw);
  }

  function signIn(service: AuthService, token: JsonWebToken = jwt()): void {
    service.signIn(credentials).subscribe();
    http.expectOne(`${accounts}/sign-in`).flush(token);
  }

  beforeEach(() => sessionStorage.clear());

  afterEach(() => {
    // `me` po zalogowaniu idzie z efektu – testy, które go nie sprawdzają, nie muszą go obsługiwać.
    http.match(`${accounts}/me`);
    http.verify();
    vi.useRealTimers();
    sessionStorage.clear();
  });

  it('bez zapisanej sesji startuje niezalogowany', () => {
    const service = setup();
    expect(service.isAuthenticated()).toBe(false);
    expect(service.token()).toBeNull();
    expect(service.currentUser()).toBeNull();
    expect(service.sessionExpired()).toBe(false);
  });

  it('signIn zapisuje token, użytkownika z tokena i dociąga userName z me', () => {
    const service = setup();
    const token = jwt();

    let result: JsonWebToken | undefined;
    service.signIn(credentials).subscribe((t) => (result = t));
    const req = http.expectOne(`${accounts}/sign-in`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(credentials);
    req.flush(token);

    expect(result).toEqual(token);
    expect(service.isAuthenticated()).toBe(true);
    expect(service.token()).toBe('token-1');
    expect(service.currentUser()).toEqual({
      id: 'u1',
      email: 'jan@uczelnia.pl',
      userName: null,
      roles: ['User'],
    });
    // Token mocka / testowy nie jest JWT – lokalny termin = expiresAt.
    expect(stored()).toEqual({ token, localExpiresAt: token.expiresAt * 1000 });

    TestBed.tick();
    http.expectOne(`${accounts}/me`).flush(account());
    expect(service.currentUser()?.userName).toBe('JanK');
  });

  it('błąd me nie wylogowuje – zostaje e-mail z tokena', () => {
    const service = setup();
    signIn(service);
    TestBed.tick();
    http
      .expectOne(`${accounts}/me`)
      .flush(
        { errors: [{ code: 'user_not_found', message: '' }] },
        { status: 400, statusText: '' },
      );
    expect(service.isAuthenticated()).toBe(true);
    expect(service.currentUser()?.userName).toBeNull();
  });

  it('nieudane signIn nie zmienia stanu', () => {
    const service = setup();
    let error: unknown;
    service.signIn(credentials).subscribe({ error: (e: unknown) => (error = e) });
    http
      .expectOne(`${accounts}/sign-in`)
      .flush(
        { errors: [{ code: 'invalid_credentials', message: 'Invalid email or password.' }] },
        { status: 400, statusText: 'Bad Request' },
      );
    expect((error as HttpErrorResponse).status).toBe(400);
    expect(service.isAuthenticated()).toBe(false);
    expect(stored()).toBeNull();
  });

  describe('odtwarzanie sesji', () => {
    it('przywraca ważny token ze storage i pobiera me', () => {
      storeSession(jwt({ accessToken: 'zapisany' }));
      const service = setup();
      expect(service.token()).toBe('zapisany');
      expect(service.currentUser()?.email).toBe('jan@uczelnia.pl');

      TestBed.tick();
      const me = http.expectOne(`${accounts}/me`);
      me.flush(account());
      expect(service.currentUser()?.userName).toBe('JanK');
    });

    it('odrzuca sesję po lokalnym terminie i oznacza ją jako wygasłą', () => {
      storeSession(jwt({ expiresAt: Math.floor(Date.now() / 1000) - 1 }));
      const service = setup();
      expect(service.isAuthenticated()).toBe(false);
      expect(service.sessionExpired()).toBe(true);
      expect(stored()).toBeNull();
    });

    it('o ważności decyduje zapisany lokalny termin, nie expiresAt (zegar serwera)', () => {
      const expiresAt = Math.floor(Date.now() / 1000) - 600;
      storeSession(jwt({ expiresAt }), Date.now() + 60_000);
      const service = setup();
      expect(service.isAuthenticated()).toBe(true);
      expect(service.hasValidSession()).toBe(true);
    });

    it.each([
      ['uszkodzony JSON', '{nie-json'],
      ['zły kształt', JSON.stringify({ accessToken: 'x' })],
      ['stary format (sam JsonWebToken)', JSON.stringify(jwt())],
      ['bez lokalnego terminu', JSON.stringify({ token: jwt() })],
      [
        'expiresAt jako tekst',
        JSON.stringify({ token: { ...jwt(), expiresAt: 'jutro' }, localExpiresAt: Date.now() }),
      ],
    ])('ignoruje i usuwa %s', (_, raw) => {
      sessionStorage.setItem(AUTH_STORAGE_KEY, raw);
      const service = setup();
      expect(service.isAuthenticated()).toBe(false);
      expect(service.sessionExpired()).toBe(false);
      expect(stored()).toBeNull();
    });

    it('działa bez dostępu do storage (wyjątek przy odczycie / zapisie)', () => {
      const service = setup([
        {
          provide: AUTH_STORAGE,
          useValue: () => {
            throw new DOMException('Brak dostępu', 'SecurityError');
          },
        },
      ]);
      expect(service.isAuthenticated()).toBe(false);
      signIn(service);
      expect(service.isAuthenticated()).toBe(true);
      expect(() => service.signOut()).not.toThrow();
      expect(service.isAuthenticated()).toBe(false);
    });
  });

  describe('register', () => {
    it('rejestruje, a potem loguje tymi samymi danymi', () => {
      const service = setup();
      let result: JsonWebToken | undefined;
      service.register(credentials).subscribe((t) => (result = t));

      const register = http.expectOne(`${accounts}/register`);
      expect(register.request.method).toBe('POST');
      expect(register.request.body).toEqual(credentials);
      register.flush({ userId: 'u1' });

      const signInReq = http.expectOne(`${accounts}/sign-in`);
      expect(signInReq.request.body).toEqual(credentials);
      signInReq.flush(jwt());

      expect(result?.accessToken).toBe('token-1');
      expect(service.isAuthenticated()).toBe(true);
    });

    it('błąd rejestracji przekazuje dalej bez logowania', () => {
      const service = setup();
      let error: unknown;
      service.register(credentials).subscribe({ error: (e: unknown) => (error = e) });
      http
        .expectOne(`${accounts}/register`)
        .flush(
          { errors: [{ code: 'email_already_in_use', message: '' }] },
          { status: 400, statusText: 'Bad Request' },
        );
      expect(error).toBeInstanceOf(HttpErrorResponse);
      http.expectNone(`${accounts}/sign-in`);
    });

    it('nieudane logowanie po rejestracji → SignInAfterRegisterError z oryginalnym błędem', () => {
      const service = setup();
      let error: unknown;
      service.register(credentials).subscribe({ error: (e: unknown) => (error = e) });
      http.expectOne(`${accounts}/register`).flush({ userId: 'u1' });
      http.expectOne(`${accounts}/sign-in`).flush(null, { status: 0, statusText: '' });

      expect(error).toBeInstanceOf(SignInAfterRegisterError);
      expect((error as SignInAfterRegisterError).error).toBeInstanceOf(HttpErrorResponse);
      expect(service.isAuthenticated()).toBe(false);
    });
  });

  it('signOut czyści sesję, storage, czat, stan list i podobieństwa (D9)', () => {
    const service = setup();
    const chatReset = vi.spyOn(TestBed.inject(ChatService), 'reset');
    const reportsClear = vi.spyOn(TestBed.inject(ReportsService), 'clear');
    const similarityClear = vi.spyOn(TestBed.inject(SimilarityService), 'clear');
    signIn(service);

    service.signOut();

    expect(service.isAuthenticated()).toBe(false);
    expect(service.currentUser()).toBeNull();
    expect(service.sessionExpired()).toBe(false);
    expect(stored()).toBeNull();
    expect(chatReset).toHaveBeenCalled();
    expect(reportsClear).toHaveBeenCalled();
    expect(similarityClear).toHaveBeenCalled();
  });

  describe('lokalny termin sesji (zegar komputera ≠ zegar serwera)', () => {
    const clientNow = Date.UTC(2026, 11, 9, 12, 0, 0);

    it('zegar spieszy się o ponad godzinę – sesja trwa pełne 60 min (exp − nbf z JWT)', () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(clientNow);
      const serverNow = clientNow / 1000 - 3700; // zegar klienta +61 min 40 s
      const token = jwt({
        accessToken: encodeJwt({ sub: 'u1', nbf: serverNow, exp: serverNow + 3600 }),
        expiresAt: serverNow + 3600, // według zegara klienta już minął
      });
      const service = setup();
      signIn(service, token);

      expect(service.isAuthenticated()).toBe(true);
      expect(stored()).toEqual({ token, localExpiresAt: clientNow + 3600_000 });
      vi.advanceTimersByTime(3599_000);
      expect(service.isAuthenticated()).toBe(true);
      vi.advanceTimersByTime(1_000);
      expect(service.isAuthenticated()).toBe(false);
      expect(service.sessionExpired()).toBe(true);
    });

    it('zegar spóźnia się – sesja nie trwa dłużej niż ważność tokena', () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(clientNow);
      const serverNow = clientNow / 1000 + 7200;
      const service = setup();
      signIn(
        service,
        jwt({
          accessToken: encodeJwt({ nbf: serverNow, exp: serverNow + 3600 }),
          expiresAt: serverNow + 3600,
        }),
      );
      vi.advanceTimersByTime(3600_000);
      expect(service.isAuthenticated()).toBe(false);
    });

    it('hasValidSession kończy sesję po terminie, zanim odpali timer (uśpiony laptop)', () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      const service = setup();
      const reportsClear = vi.spyOn(TestBed.inject(ReportsService), 'clear');
      signIn(service, jwt({ expiresAt: Math.floor(Date.now() / 1000) + 60 }));
      expect(service.hasValidSession()).toBe(true);

      // Zegar przeskakuje (wybudzenie), timery jeszcze nie ruszyły.
      vi.setSystemTime(Date.now() + 61_000);
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');

      expect(service.hasValidSession()).toBe(false);
      expect(service.isAuthenticated()).toBe(false);
      expect(service.sessionExpired()).toBe(true);
      expect(stored()).toBeNull();
      expect(reportsClear).toHaveBeenCalled();
      // Przekierowanie zwraca guard – serwis nie nawiguje sam.
      expect(navigate).not.toHaveBeenCalled();
    });

    it('hasValidSession bez sesji → false, bez flagi wygaśnięcia', () => {
      const service = setup();
      expect(service.hasValidSession()).toBe(false);
      expect(service.sessionExpired()).toBe(false);
    });
  });

  it('acknowledgeSessionExpired zdejmuje flagę wygaśnięcia', () => {
    storeSession(jwt({ expiresAt: Math.floor(Date.now() / 1000) - 1 }));
    const service = setup();
    expect(service.sessionExpired()).toBe(true);
    service.acknowledgeSessionExpired();
    expect(service.sessionExpired()).toBe(false);
  });

  describe('wygaśnięcie sesji (D5)', () => {
    it('wylogowuje o expiresAt i prowadzi na logowanie z returnUrl', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      const service = setup();
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/reports?q=kowalski');
      signIn(service, jwt({ expiresAt: Math.floor(Date.now() / 1000) + 60 }));

      vi.advanceTimersByTime(59_000);
      expect(service.isAuthenticated()).toBe(true);

      const navigate = vi.spyOn(router, 'navigateByUrl');
      vi.advanceTimersByTime(1_000);
      expect(service.isAuthenticated()).toBe(false);
      expect(service.sessionExpired()).toBe(true);
      expect(stored()).toBeNull();
      expect(router.serializeUrl(navigate.mock.calls[0][0] as never)).toBe(
        '/sign-in?returnUrl=%2Freports%3Fq%3Dkowalski',
      );
    });

    it('odtworzona sesja też wygasa o czasie', () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      storeSession(jwt({ expiresAt: Math.floor(Date.now() / 1000) + 10 }));
      const service = setup();
      vi.advanceTimersByTime(10_000);
      expect(service.isAuthenticated()).toBe(false);
    });

    it('ponowne logowanie kasuje timer poprzedniej sesji', () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      const service = setup();
      signIn(service, jwt({ expiresAt: Math.floor(Date.now() / 1000) + 10 }));
      vi.advanceTimersByTime(5_000);

      // Drugie logowanie przed upływem 10 s – timer pierwszej sesji nie może jej zakończyć.
      signIn(
        service,
        jwt({ accessToken: 'token-2', expiresAt: Math.floor(Date.now() / 1000) + 3600 }),
      );
      vi.advanceTimersByTime(20_000);
      expect(service.isAuthenticated()).toBe(true);
      expect(service.token()).toBe('token-2');
      expect(service.sessionExpired()).toBe(false);
    });

    it('logowanie po wygaśnięciu zdejmuje flagę wygaśnięcia', () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      const service = setup();
      signIn(service, jwt({ expiresAt: Math.floor(Date.now() / 1000) + 10 }));
      vi.advanceTimersByTime(10_000);
      expect(service.sessionExpired()).toBe(true);

      signIn(service, jwt({ accessToken: 'token-2' }));
      expect(service.sessionExpired()).toBe(false);
    });

    it('expireSession bez sesji nic nie robi (kilka 401 = jedno przekierowanie)', () => {
      const service = setup();
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
      service.expireSession();
      expect(navigate).not.toHaveBeenCalled();
      expect(service.sessionExpired()).toBe(false);
    });
  });
});
