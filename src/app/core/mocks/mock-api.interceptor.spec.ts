import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, lastValueFrom, toArray } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  Account,
  ChatResponse,
  JsonWebToken,
  PagedResult,
  RegisterResponse,
  Report,
  ReportDetails,
  SimilarPair,
  errorMessage,
} from '../models';
import { ReportsService } from '../services/reports.service';
import { MOCK_API_CONFIG, MockApiConfig } from './mock-api.config';
import { mockApiInterceptor } from './mock-api.interceptor';
import { MockDb } from './mock-db';

describe('mockApiInterceptor', () => {
  const api = environment.apiUrl;
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([mockApiInterceptor])),
        provideHttpClientTesting(),
        {
          provide: MOCK_API_CONFIG,
          useValue: {
            latencyMs: 0,
            processingMs: 0,
            tokenLifetimeMinutes: 60,
            requireAuth: false,
          } satisfies MockApiConfig,
        },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  // Żadne żądanie do API nie powinno dotrzeć do prawdziwego backendu.
  afterEach(() => backend.verify());

  function list(params: Record<string, string | number> = {}): Promise<PagedResult<Report>> {
    return firstValueFrom(http.get<PagedResult<Report>>(`${api}/reports`, { params }));
  }

  function ask(question: string): Promise<ChatResponse> {
    return firstValueFrom(http.post<ChatResponse>(`${api}/chat`, { question }));
  }

  it('zwraca stronę sprawozdań, od najnowszych', async () => {
    const page = await list();
    expect(page.totalCount).toBe(5);
    expect(page.items[0].id).toBe('r_05');
    expect(page.items[0]).not.toHaveProperty('sections');
  });

  it('filtruje po grupie i wyszukiwanym tekście', async () => {
    expect((await list({ group: 'L3' })).totalCount).toBe(2);
    expect((await list({ q: 'nowak' })).items.map((r) => r.id)).toEqual(['r_02']);
  });

  it('zwraca listę grup', async () => {
    expect(await firstValueFrom(http.get<string[]>(`${api}/reports/groups`))).toEqual(['L3', 'L4']);
  });

  it('stronicuje wyniki', async () => {
    const page = await list({ page: 2, pageSize: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.totalPages).toBe(3);
  });

  it('zwraca szczegóły albo – jak backend – 400 z kodem report_not_found', async () => {
    const details = await firstValueFrom(http.get<ReportDetails>(`${api}/reports/r_01`));
    expect(details.sections.length).toBeGreaterThan(0);

    await expect(firstValueFrom(http.get(`${api}/reports/brak`))).rejects.toMatchObject({
      status: 400,
      error: { errors: [{ code: 'report_not_found' }] },
    });
  });

  it('wgrywa PDF (z postępem) i po czasie przetwarzania oznacza go jako gotowy', async () => {
    const reports = TestBed.inject(ReportsService);
    const file = new File(['%PDF-1.4'], 'Lewandowski_lab5.pdf', { type: 'application/pdf' });

    const events = await lastValueFrom(reports.upload([file]).pipe(toArray()));
    const done = events.at(-1);

    expect(events.filter((e) => e.state === 'progress').map((e) => e.percent)).toEqual([
      25, 50, 75, 100,
    ]);
    expect(done?.state === 'done' && done.reports[0].status).toBe('processing');

    const uploaded = (await list({ q: 'lewandowski_lab5' })).items[0];
    expect(uploaded.status).toBe('ready');
    expect(uploaded.author).toBe('Lewandowski');
  });

  it('zwraca PDF sprawozdania z odpowiednią liczbą stron, a dla błędnego report_not_found', async () => {
    const blob = await firstValueFrom(
      http.get(`${api}/reports/r_01/file`, { responseType: 'blob' }),
    );
    const text = await blob.text();
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 8');
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);

    await expect(
      firstValueFrom(http.get(`${api}/reports/r_05/file`, { responseType: 'blob' })),
    ).rejects.toMatchObject({ status: 400, error: { errors: [{ code: 'report_not_found' }] } });
  });

  it('odrzuca pliki, które nie są PDF', async () => {
    const body = new FormData();
    body.append('files', new File(['x'], 'notatki.docx'));

    await expect(firstValueFrom(http.post(`${api}/reports`, body))).rejects.toMatchObject({
      status: 400,
      error: { errors: [{ code: 'invalid_pdf' }] },
    });
  });

  it('usuwa sprawozdanie', async () => {
    await firstValueFrom(http.delete(`${api}/reports/r_01`));
    await expect(firstValueFrom(http.get(`${api}/reports/r_01`))).rejects.toMatchObject({
      status: 400,
      error: { errors: [{ code: 'report_not_found' }] },
    });
  });

  it('odpowiada na pytanie o wnioski studenta ze źródłem i stroną', async () => {
    const res = await ask('Jakie wnioski przedstawił Kowalski?');
    expect(res.conversationId).toBeTruthy();
    expect(res.sources).toEqual([expect.objectContaining({ reportId: 'r_01', page: 7 })]);
  });

  it('wskazuje sprawozdania bez sekcji analizy wyników', async () => {
    const res = await ask('Które sprawozdania nie mają analizy wyników?');
    expect(res.sources.map((s) => s.reportId)).toEqual(['r_03']);
  });

  it('zwraca podobne pary powyżej progu', async () => {
    const pairs = await firstValueFrom(
      http.get<SimilarPair[]>(`${api}/reports/similar`, { params: { minScore: 0.9 } }),
    );
    expect(pairs.map((p) => [p.a.id, p.b.id])).toEqual([['r_01', 'r_02']]);
  });

  it('nieobsługiwany endpoint → 404 not_found', async () => {
    await expect(firstValueFrom(http.get(`${api}/nieznane`))).rejects.toMatchObject({
      status: 404,
      error: { errors: [{ code: 'not_found' }] },
    });
  });

  it('przepuszcza żądania spoza API', () => {
    http.get('/assets/config.json').subscribe();
    backend.expectOne('/assets/config.json').flush({});
  });
});

describe('mockApiInterceptor – Accounts', () => {
  const api = environment.apiUrl;
  let http: HttpClient;
  let backend: HttpTestingController;

  function setup(config: Partial<MockApiConfig> = {}): void {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([mockApiInterceptor])),
        provideHttpClientTesting(),
        {
          provide: MOCK_API_CONFIG,
          useValue: {
            latencyMs: 0,
            processingMs: 0,
            tokenLifetimeMinutes: 60,
            requireAuth: false,
            ...config,
          } satisfies MockApiConfig,
        },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  }

  afterEach(() => {
    backend.verify();
    vi.useRealTimers();
  });

  function signIn(email: string, password: string): Promise<JsonWebToken> {
    return firstValueFrom(http.post<JsonWebToken>(`${api}/accounts/sign-in`, { email, password }));
  }

  function register(email: string, password: string): Promise<RegisterResponse> {
    return firstValueFrom(
      http.post<RegisterResponse>(`${api}/accounts/register`, { email, password }),
    );
  }

  function me(token?: string): Promise<Account> {
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
    return firstValueFrom(http.get<Account>(`${api}/accounts/me`, { headers }));
  }

  function failure(promise: Promise<unknown>): Promise<HttpErrorResponse> {
    return promise.then(
      () => {
        throw new Error('Oczekiwano błędu HTTP');
      },
      (e: unknown) => e as HttpErrorResponse,
    );
  }

  describe('POST /accounts/sign-in', () => {
    it('loguje konta z seedera backendu i zwraca JsonWebToken z expiresAt w sekundach', async () => {
      setup({ tokenLifetimeMinutes: 15 });
      const before = Math.floor(Date.now() / 1000);

      const admin = await signIn('admin@admin.com', 'Admin123!');
      expect(admin).toEqual({
        accessToken: expect.any(String),
        expiresAt: expect.any(Number),
        userId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        email: 'admin@admin.com',
        roles: ['Admin'],
      });
      expect(admin.expiresAt).toBeGreaterThanOrEqual(before + 15 * 60);
      expect(admin.expiresAt).toBeLessThan(before + 15 * 60 + 5);

      const user = await signIn('uzytkownik@TEST1.com', 'Uzytkownik1');
      expect(user.email).toBe('Uzytkownik@test1.com');
      expect(user.roles).toEqual(['User']);
    });

    it('złe hasło lub nieznany e-mail → 400 invalid_credentials (nie 401)', async () => {
      setup();
      for (const [email, password] of [
        ['admin@admin.com', 'admin123!'],
        ['nikt@example.com', 'Admin123!'],
      ]) {
        const err = await failure(signIn(email, password));
        expect(err.status).toBe(400);
        expect(err.error).toEqual({
          errors: [{ code: 'invalid_credentials', message: 'Invalid email or password.' }],
        });
        expect(errorMessage(err)).toBe('Nieprawidłowy e-mail lub hasło.');
      }
    });

    it('niepoprawny e-mail → 400 z kodem pola email (FluentValidation)', async () => {
      setup();
      const err = await failure(signIn('admin', 'Admin123!'));
      expect(err.status).toBe(400);
      expect(err.error).toEqual({
        errors: [{ code: 'email', message: "'Email' is not a valid email address." }],
      });
    });

    it('puste pola → 400 ValidationProblemDetails (walidacja modelu ASP.NET)', async () => {
      setup();
      const err = await failure(signIn('  ', ''));
      expect(err.status).toBe(400);
      expect(err.error).toMatchObject({
        title: 'One or more validation errors occurred.',
        status: 400,
        errors: {
          Email: ['The Email field is required.'],
          Password: ['The Password field is required.'],
        },
      });
      expect(errorMessage(err)).toBe(
        'Podaj poprawny adres e-mail. Hasło musi mieć co najmniej 6 znaków.',
      );
    });
  });

  describe('POST /accounts/register', () => {
    it('zakłada konto (200 { userId }, bez tokena), po czym można się zalogować', async () => {
      setup();
      const res = await register('nowy@uczelnia.pl', 'tajne1');
      expect(res).toEqual({ userId: expect.stringMatching(/^[0-9a-f-]{36}$/) });

      const token = await signIn('nowy@uczelnia.pl', 'tajne1');
      expect(token.userId).toBe(res.userId);
      expect(token.roles).toEqual(['User']);
    });

    it('zajęty e-mail (bez względu na wielkość liter) → 400 email_already_in_use', async () => {
      setup();
      const err = await failure(register('ADMIN@admin.com', 'haslo123'));
      expect(err.status).toBe(400);
      expect(err.error).toEqual({
        errors: [
          { code: 'email_already_in_use', message: "Email 'ADMIN@admin.com' is already in use." },
        ],
      });
    });

    it('niepoprawny e-mail i za krótkie hasło → 400 z dwoma błędami pól', async () => {
      setup();
      const err = await failure(register('a@', 'ab1'));
      expect(err.status).toBe(400);
      expect(err.error).toEqual({
        errors: [
          { code: 'email', message: "'Email' is not a valid email address." },
          {
            code: 'password',
            message:
              "The length of 'Password' must be at least 6 characters. You entered 3 characters.",
          },
        ],
      });
    });

    it.each([
      ['abcdef', "Passwords must have at least one digit ('0'-'9')."],
      ['ABCDEF1', "Passwords must have at least one lowercase ('a'-'z')."],
      [
        'ABCDEF',
        "Passwords must have at least one digit ('0'-'9').; Passwords must have at least one lowercase ('a'-'z').",
      ],
    ])('hasło „%s” bez reguł Identity → 400 user_creation_failed', async (password, reason) => {
      setup();
      const err = await failure(register('ktos@uczelnia.pl', password));
      expect(err.status).toBe(400);
      expect(err.error).toEqual({
        errors: [
          { code: 'user_creation_failed', message: `Could not create the account: ${reason}` },
        ],
      });
    });

    it('e-mail ze znakami spoza nazwy użytkownika Identity → 400 user_creation_failed', async () => {
      setup();
      const err = await failure(register('łucja@uczelnia.pl', 'haslo123'));
      expect(err.error).toMatchObject({ errors: [{ code: 'user_creation_failed' }] });
    });

    it('brak pola → 400 ValidationProblemDetails', async () => {
      setup();
      const err = await failure(
        firstValueFrom(http.post(`${api}/accounts/register`, { email: 'a@b.pl' })),
      );
      expect(err.status).toBe(400);
      expect(err.error).toMatchObject({
        errors: { Password: ['The Password field is required.'] },
      });
    });
  });

  describe('GET /accounts/me', () => {
    it('zwraca konto właściciela tokena (bez hasła)', async () => {
      setup();
      const token = await signIn('Uzytkownik@test1.com', 'Uzytkownik1');
      expect(await me(token.accessToken)).toEqual({
        id: token.userId,
        email: 'Uzytkownik@test1.com',
        userName: 'Uzytkownik@test1.com',
        roles: ['User'],
        createdAt: '2026-11-25T13:17:39Z',
      });
    });

    it('bez tokena lub z nieznanym tokenem → 401 bez body (także przy requireAuth: false)', async () => {
      setup({ requireAuth: false });
      for (const token of [undefined, 'zmyslony']) {
        const err = await failure(me(token));
        expect(err.status).toBe(401);
        expect(err.error).toBeNull();
      }
    });
  });

  it('token działa po odświeżeniu strony (nowa instancja MockDb), jak podpisany JWT', async () => {
    setup({ requireAuth: true });
    const { accessToken } = await signIn('admin@admin.com', 'Admin123!');
    const reloaded = TestBed.runInInjectionContext(() => new MockDb());
    expect(reloaded.authenticate(`Bearer ${accessToken}`)?.email).toBe('admin@admin.com');
  });

  describe('requireAuth', () => {
    it('false (domyślnie) – pozostałe endpointy działają bez tokena', async () => {
      setup({ requireAuth: false });
      expect(await firstValueFrom(http.get<string[]>(`${api}/reports/groups`))).toEqual([
        'L3',
        'L4',
      ]);
    });

    it('true – bez tokena 401 bez body, z ważnym tokenem 200', async () => {
      setup({ requireAuth: true });
      const err = await failure(firstValueFrom(http.get(`${api}/reports`)));
      expect(err.status).toBe(401);
      expect(err.error).toBeNull();
      expect(errorMessage(err)).toContain('Zaloguj się ponownie');

      const { accessToken } = await signIn('admin@admin.com', 'Admin123!');
      const page = await firstValueFrom(
        http.get<PagedResult<Report>>(`${api}/reports`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        }),
      );
      expect(page.totalCount).toBe(5);
    });

    it('true – sign-in i register nie wymagają tokena', async () => {
      setup({ requireAuth: true });
      await expect(register('anonim@uczelnia.pl', 'haslo123')).resolves.toHaveProperty('userId');
      await expect(signIn('anonim@uczelnia.pl', 'haslo123')).resolves.toHaveProperty('accessToken');
    });

    it('true – zły schemat nagłówka → 401', async () => {
      setup({ requireAuth: true });
      const { accessToken } = await signIn('admin@admin.com', 'Admin123!');
      const err = await failure(
        firstValueFrom(http.get(`${api}/reports`, { headers: { Authorization: accessToken } })),
      );
      expect(err.status).toBe(401);
    });

    it('true – token po expiresAt (+30 s tolerancji jak ClockSkew backendu) → 401', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      setup({ requireAuth: true, tokenLifetimeMinutes: 1 });
      const { accessToken, expiresAt } = await signIn('admin@admin.com', 'Admin123!');
      const get = () =>
        firstValueFrom(
          http.get<string[]>(`${api}/reports/groups`, {
            headers: { Authorization: `Bearer ${accessToken}` },
          }),
        );

      vi.setSystemTime(expiresAt * 1000 + 29_000);
      await expect(get()).resolves.toEqual(['L3', 'L4']);

      vi.setSystemTime(expiresAt * 1000 + 30_000);
      expect((await failure(get())).status).toBe(401);
    });
  });
});
