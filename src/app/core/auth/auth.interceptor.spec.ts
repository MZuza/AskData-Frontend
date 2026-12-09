import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { environment } from '../../../environments/environment';
import { AuthService } from '../services/auth.service';
import { jwt, storeSession } from '../testing/fixtures';
import { authInterceptor } from './auth.interceptor';

describe('authInterceptor', () => {
  const api = environment.apiUrl;
  let http: HttpClient;
  let backend: HttpTestingController;
  let auth: AuthService;
  let router: Router;

  function setup(): void {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
  }

  function authorization(url: string): string | null {
    http.get(url).subscribe({ error: () => undefined });
    const req = backend.expectOne(url);
    req.flush({});
    return req.request.headers.get('Authorization');
  }

  beforeEach(() => sessionStorage.clear());

  afterEach(() => {
    backend.match(`${api}/accounts/me`);
    backend.verify();
    sessionStorage.clear();
  });

  describe('zalogowany', () => {
    beforeEach(() => {
      storeSession(jwt({ accessToken: 'abc' }));
      setup();
    });

    it('dokleja Bearer do adresów API', () => {
      expect(authorization(`${api}/reports`)).toBe('Bearer abc');
      expect(authorization(`${api}/reports/r_01/file?x=1`)).toBe('Bearer abc');
      expect(authorization(`${api}/accounts/me`)).toBe('Bearer abc');
    });

    it('nie wysyła tokena do obcych adresów', () => {
      expect(authorization('https://example.com/v1/reports')).toBeNull();
      expect(authorization(`${api}evil/reports`)).toBeNull();
      expect(authorization('/assets/x.json')).toBeNull();
    });

    it('nie dokleja tokena do sign-in i register', () => {
      for (const path of ['sign-in', 'register']) {
        http.post(`${api}/accounts/${path}`, {}).subscribe();
        const req = backend.expectOne(`${api}/accounts/${path}`);
        expect(req.request.headers.has('Authorization')).toBe(false);
        req.flush({});
      }
    });

    it('nie nadpisuje nagłówka ustawionego ręcznie', () => {
      http.get(`${api}/reports`, { headers: { Authorization: 'Bearer inny' } }).subscribe();
      const req = backend.expectOne(`${api}/reports`);
      expect(req.request.headers.get('Authorization')).toBe('Bearer inny');
      req.flush({});
    });

    it('401 → wylogowanie i logowanie z returnUrl; błąd idzie dalej', async () => {
      await router.navigateByUrl('/reports/r_01?page=2');
      const navigate = vi.spyOn(router, 'navigateByUrl');

      let error: HttpErrorResponse | undefined;
      http.get(`${api}/reports/r_01`).subscribe({ error: (e: HttpErrorResponse) => (error = e) });
      backend.expectOne(`${api}/reports/r_01`).flush(null, { status: 401, statusText: '' });

      expect(error?.status).toBe(401);
      expect(auth.isAuthenticated()).toBe(false);
      expect(auth.sessionExpired()).toBe(true);
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(router.serializeUrl(navigate.mock.calls[0][0] as never)).toBe(
        '/sign-in?returnUrl=%2Freports%2Fr_01%3Fpage%3D2',
      );
    });

    it('kilka równoczesnych 401 → jedno przekierowanie', () => {
      const navigate = vi.spyOn(router, 'navigateByUrl');
      for (const path of ['reports', 'reports/groups']) {
        http.get(`${api}/${path}`).subscribe({ error: () => undefined });
      }
      for (const path of ['reports', 'reports/groups']) {
        backend.expectOne(`${api}/${path}`).flush(null, { status: 401, statusText: '' });
      }
      expect(navigate).toHaveBeenCalledTimes(1);
    });

    it('spóźnione 401 dla starego tokena nie wylogowuje nowej sesji', () => {
      http.get(`${api}/reports`).subscribe({ error: () => undefined });
      const stale = backend.expectOne(`${api}/reports`);

      auth.signIn({ email: 'a@b.pl', password: 'x' }).subscribe();
      backend.expectOne(`${api}/accounts/sign-in`).flush(jwt({ accessToken: 'nowy' }));
      stale.flush(null, { status: 401, statusText: '' });

      expect(auth.token()).toBe('nowy');
    });

    it('inne błędy (403, 400, 500) nie kończą sesji', () => {
      for (const status of [400, 403, 500]) {
        http.get(`${api}/reports`).subscribe({ error: () => undefined });
        backend.expectOne(`${api}/reports`).flush(null, { status, statusText: '' });
      }
      expect(auth.isAuthenticated()).toBe(true);
    });
  });

  describe('niezalogowany', () => {
    beforeEach(() => setup());

    it('wysyła żądania bez nagłówka', () => {
      expect(authorization(`${api}/reports`)).toBeNull();
    });

    it('400 invalid_credentials z sign-in to nie wygaśnięcie sesji', () => {
      const navigate = vi.spyOn(router, 'navigateByUrl');
      auth.signIn({ email: 'a@b.pl', password: 'zle' }).subscribe({ error: () => undefined });
      backend
        .expectOne(`${api}/accounts/sign-in`)
        .flush(
          { errors: [{ code: 'invalid_credentials', message: 'Invalid email or password.' }] },
          { status: 400, statusText: 'Bad Request' },
        );

      expect(auth.sessionExpired()).toBe(false);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('401 bez tokena nie przekierowuje (nie ma czego kończyć)', () => {
      const navigate = vi.spyOn(router, 'navigateByUrl');
      http.get(`${api}/reports`).subscribe({ error: () => undefined });
      backend.expectOne(`${api}/reports`).flush(null, { status: 401, statusText: '' });
      expect(navigate).not.toHaveBeenCalled();
    });
  });
});
