import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';
import { jwt, storeSession } from '../../core/testing/fixtures';
import { Register } from '../register/register';
import { SignIn } from './sign-in';

describe('SignIn', () => {
  const signInUrl = `${environment.apiUrl}/accounts/sign-in`;
  let fixture: ComponentFixture<SignIn>;
  let el: HTMLElement;
  let http: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  async function setup(returnUrl?: string): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [SignIn],
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(SignIn);
    if (returnUrl !== undefined) {
      fixture.componentRef.setInput('returnUrl', returnUrl);
    }
    el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    await fixture.whenStable();
  }

  beforeEach(() => sessionStorage.clear());

  afterEach(() => {
    http.match(`${environment.apiUrl}/accounts/me`);
    http.verify();
    el.remove();
    sessionStorage.clear();
  });

  const email = () => el.querySelector<HTMLInputElement>('#sign-in-email')!;
  const password = () => el.querySelector<HTMLInputElement>('#sign-in-password')!;
  const submitButton = () => el.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  function type(input: HTMLInputElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  async function submit(): Promise<void> {
    submitButton().click();
    await fixture.whenStable();
  }

  async function fillAndSubmit(e = ' jan@uczelnia.pl ', p = 'tajne1'): Promise<void> {
    type(email(), e);
    type(password(), p);
    await submit();
  }

  it('ma pola z etykietami i autocomplete', async () => {
    await setup();
    expect(el.querySelector('label[for="sign-in-email"]')?.textContent).toContain('E-mail');
    expect(el.querySelector('label[for="sign-in-password"]')?.textContent).toContain('Hasło');
    expect(email().getAttribute('autocomplete')).toBe('email');
    expect(email().type).toBe('email');
    expect(password().getAttribute('autocomplete')).toBe('current-password');
    expect(password().type).toBe('password');
    expect(el.querySelector('h1')?.textContent).toContain('Zaloguj się');
  });

  it('puste pola: błędy przy polach, aria-invalid i fokus na pierwszym błędnym; bez żądania', async () => {
    await setup();
    expect(el.querySelector('.field-error')).toBeNull();

    await submit();

    expect(email().getAttribute('aria-invalid')).toBe('true');
    expect(email().getAttribute('aria-describedby')).toBe('sign-in-email-error');
    expect(el.querySelector('#sign-in-email-error')?.textContent).toContain('Podaj adres e-mail.');
    expect(password().getAttribute('aria-invalid')).toBe('true');
    expect(el.querySelector('#sign-in-password-error')?.textContent).toContain('Podaj hasło.');
    expect(document.activeElement).toBe(email());
    http.expectNone(signInUrl);
  });

  it('niepoprawny e-mail – komunikat i fokus na polu e-mail, poprawione pole traci błąd', async () => {
    await setup();
    type(password(), 'tajne1');
    type(email(), 'jan');
    await submit();
    expect(el.querySelector('#sign-in-email-error')?.textContent).toContain(
      'Podaj poprawny adres e-mail.',
    );
    expect(password().hasAttribute('aria-invalid')).toBe(false);
    expect(document.activeElement).toBe(email());

    type(email(), 'jan@uczelnia.pl');
    await fixture.whenStable();
    expect(email().hasAttribute('aria-invalid')).toBe(false);
    expect(el.querySelector('#sign-in-email-error')).toBeNull();
    http.expectNone(signInUrl);
  });

  it('wysyła dane (e-mail bez spacji), blokuje przycisk w trakcie i wraca pod returnUrl', async () => {
    await setup('/reports/r_01?page=2');
    await fillAndSubmit();

    const req = http.expectOne(signInUrl);
    expect(req.request.body).toEqual({ email: 'jan@uczelnia.pl', password: 'tajne1' });
    expect(submitButton().getAttribute('aria-disabled')).toBe('true');
    expect(submitButton().textContent).toContain('Logowanie…');

    await submit(); // drugie kliknięcie w trakcie – ignorowane
    http.expectNone(signInUrl);

    req.flush(jwt());
    await fixture.whenStable();
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/reports/r_01?page=2');
    expect(submitButton().hasAttribute('aria-disabled')).toBe(false);
  });

  it.each(['//evil.com', 'https://evil.com', '/sign-in'])(
    'returnUrl %s jest ignorowany – przejście na listę',
    async (returnUrl) => {
      await setup(returnUrl);
      await fillAndSubmit();
      http.expectOne(signInUrl).flush(jwt());
      expect(navigate).toHaveBeenCalledWith('/reports');
    },
  );

  it('złe dane → polski komunikat w role="alert" z fokusem; formularz zostaje', async () => {
    await setup();
    await fillAndSubmit();
    http
      .expectOne(signInUrl)
      .flush(
        { errors: [{ code: 'invalid_credentials', message: 'Invalid email or password.' }] },
        { status: 400, statusText: 'Bad Request' },
      );
    await fixture.whenStable();

    const alert = el.querySelector<HTMLElement>('.server-error')!;
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toContain('Nieprawidłowy e-mail lub hasło.');
    expect(document.activeElement).toBe(alert);
    expect(navigate).not.toHaveBeenCalled();
    expect(email().value).toBe('jan@uczelnia.pl');
  });

  it('„Pokaż hasło” przełącza typ pola i aria-pressed', async () => {
    await setup();
    const toggle = el.querySelector<HTMLButtonElement>('button[aria-controls="sign-in-password"]')!;
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    toggle.click();
    await fixture.whenStable();
    expect(password().type).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    http.expectNone(signInUrl);
  });

  it('po wygaśnięciu sesji wyjaśnia, czemu trzeba się zalogować', async () => {
    storeSession(jwt({ expiresAt: Math.floor(Date.now() / 1000) - 5 }));
    await setup();
    const notice = el.querySelector<HTMLElement>('[role="status"]')!;
    expect(notice.textContent).toContain('Sesja wygasła');
    // Poprzednia strona zniknęła – fokus na komunikacie, a nie na <body>.
    expect(document.activeElement).toBe(notice);
  });

  it('zwykłe wejście: bez komunikatu o sesji i bez przenoszenia fokusu', async () => {
    await setup();
    expect(el.querySelector('.notice')).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('nagłówek strony może przyjąć fokus (cel po „Wyloguj”)', async () => {
    await setup();
    expect(el.querySelector('h1')?.getAttribute('tabindex')).toBe('-1');
  });

  it('hasło z samych spacji → „Podaj hasło.”, bez żądania', async () => {
    await setup();
    await fillAndSubmit('jan@uczelnia.pl', '      ');
    expect(el.querySelector('#sign-in-password-error')?.textContent).toContain('Podaj hasło.');
    expect(password().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(password());
    http.expectNone(signInUrl);
  });

  it('hasło ze spacjami w środku i na brzegach jest wysyłane bez zmian', async () => {
    await setup();
    await fillAndSubmit('jan@uczelnia.pl', ' taj ne1 ');
    expect(http.expectOne(signInUrl).request.body.password).toBe(' taj ne1 ');
  });

  it('wysłanie formularza ukrywa pokazane hasło', async () => {
    await setup();
    el.querySelector<HTMLButtonElement>('button[aria-controls="sign-in-password"]')!.click();
    await fillAndSubmit();
    expect(password().type).toBe('password');
    http.expectOne(signInUrl);
  });

  it('komunikat „Sesja wygasła” pokazuje się tylko raz (np. po powrocie z rejestracji)', async () => {
    storeSession(jwt({ expiresAt: Math.floor(Date.now() / 1000) - 5 }));
    await setup();
    expect(el.querySelector('.notice')).not.toBeNull();

    fixture.destroy();
    el.remove();
    fixture = TestBed.createComponent(SignIn);
    el = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();

    expect(el.querySelector('.notice')).toBeNull();
    expect(TestBed.inject(AuthService).sessionExpired()).toBe(false);
  });
});

describe('SignIn – linki (RouterTestingHarness)', () => {
  afterEach(() => sessionStorage.clear());

  it('link do rejestracji przenosi returnUrl', async () => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'sign-in', component: SignIn },
            { path: 'register', component: Register },
          ],
          withComponentInputBinding(),
        ),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    const harness = await RouterTestingHarness.create('/sign-in?returnUrl=%2Fchat');
    const link = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('.alt a')!;

    expect(link.textContent).toContain('Załóż konto');
    expect(link.getAttribute('href')).toBe('/register?returnUrl=%2Fchat');
  });
});
