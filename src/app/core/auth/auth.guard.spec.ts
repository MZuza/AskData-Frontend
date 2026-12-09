import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  UrlTree,
  convertToParamMap,
  provideRouter,
} from '@angular/router';

import { AuthService } from '../services/auth.service';
import { jwt, storeSession } from '../testing/fixtures';
import { authGuard, guestGuard } from './auth.guard';

describe('auth guards', () => {
  function setup(signedIn: boolean): void {
    sessionStorage.clear();
    if (signedIn) {
      storeSession();
    }
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
  }

  afterEach(() => {
    vi.useRealTimers();
    sessionStorage.clear();
  });

  /** Zalogowany, ale lokalny termin sesji minął, a timer jeszcze nie odpalił (uśpiony laptop). */
  function setupSleptSession(): AuthService {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    setup(false);
    storeSession(jwt({ expiresAt: Math.floor(Date.now() / 1000) + 60 }));
    const auth = TestBed.inject(AuthService);
    expect(auth.isAuthenticated()).toBe(true);
    vi.setSystemTime(Date.now() + 61_000);
    return auth;
  }

  function runAuthGuard(url: string): unknown {
    return TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    );
  }

  function runGuestGuard(returnUrl?: string): unknown {
    const route = {
      queryParamMap: convertToParamMap(returnUrl ? { returnUrl } : {}),
    } as ActivatedRouteSnapshot;
    return TestBed.runInInjectionContext(() => guestGuard(route, {} as RouterStateSnapshot));
  }

  function serialized(result: unknown): string {
    expect(result).toBeInstanceOf(UrlTree);
    return TestBed.inject(Router).serializeUrl(result as UrlTree);
  }

  describe('authGuard', () => {
    it('przepuszcza zalogowanego', () => {
      setup(true);
      expect(runAuthGuard('/reports')).toBe(true);
    });

    it('odrzuca sesję po lokalnym terminie, zanim odpali timer wylogowania', () => {
      const auth = setupSleptSession();
      expect(serialized(runAuthGuard('/chat'))).toBe('/sign-in?returnUrl=%2Fchat');
      expect(auth.isAuthenticated()).toBe(false);
      expect(auth.sessionExpired()).toBe(true);
    });

    it('niezalogowanego kieruje na logowanie z returnUrl', () => {
      setup(false);
      expect(serialized(runAuthGuard('/reports/r_01?page=3'))).toBe(
        '/sign-in?returnUrl=%2Freports%2Fr_01%3Fpage%3D3',
      );
    });
  });

  describe('guestGuard', () => {
    it('przepuszcza niezalogowanego', () => {
      setup(false);
      expect(runGuestGuard('/chat')).toBe(true);
    });

    it('sesja po lokalnym terminie = niezalogowany (formularz z komunikatem o wygaśnięciu)', () => {
      const auth = setupSleptSession();
      expect(runGuestGuard()).toBe(true);
      expect(auth.sessionExpired()).toBe(true);
    });

    it('zalogowanego kieruje na listę sprawozdań', () => {
      setup(true);
      expect(serialized(runGuestGuard())).toBe('/reports');
    });

    it('zalogowanego kieruje pod bezpieczny returnUrl', () => {
      setup(true);
      expect(serialized(runGuestGuard('/chat?group=L3'))).toBe('/chat?group=L3');
    });

    it('ignoruje niebezpieczny returnUrl', () => {
      setup(true);
      expect(serialized(runGuestGuard('//evil.com'))).toBe('/reports');
    });
  });
});
