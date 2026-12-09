import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';
import { passwordMinLengthText } from '../../core/models';
import { jwt } from '../../core/testing/fixtures';
import { SignIn } from '../sign-in/sign-in';
import { Register } from './register';

describe('Register', () => {
  const accounts = `${environment.apiUrl}/accounts`;
  let fixture: ComponentFixture<Register>;
  let el: HTMLElement;
  let http: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    sessionStorage.clear();
    await TestBed.configureTestingModule({
      imports: [Register],
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(Register);
    el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    await fixture.whenStable();
  });

  afterEach(() => {
    http.match(`${accounts}/me`);
    http.verify();
    el.remove();
    sessionStorage.clear();
  });

  const input = (id: string) => el.querySelector<HTMLInputElement>(`#register-${id}`)!;
  const error = (id: string) => el.querySelector(`#register-${id}-error`)?.textContent?.trim();

  function type(id: string, value: string): void {
    input(id).value = value;
    input(id).dispatchEvent(new Event('input'));
  }

  async function submit(): Promise<void> {
    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await fixture.whenStable();
  }

  async function fill(email: string, password: string, confirm = password): Promise<void> {
    type('email', email);
    type('password', password);
    type('confirm', confirm);
    await submit();
  }

  it('ma pola z etykietami, autocomplete new-password i podpowiedź reguł hasła', () => {
    expect(input('email').getAttribute('autocomplete')).toBe('email');
    expect(input('password').getAttribute('autocomplete')).toBe('new-password');
    expect(input('confirm').getAttribute('autocomplete')).toBe('new-password');
    expect(el.querySelector('label[for="register-confirm"]')?.textContent).toContain(
      'Powtórz hasło',
    );
    expect(input('password').getAttribute('aria-describedby')).toBe('register-password-hint');
    expect(el.querySelector('#register-password-hint')?.textContent?.trim()).toBe(
      `Co najmniej ${passwordMinLengthText()}, w tym cyfra i mała litera (a–z).`,
    );
  });

  it('wysłanie formularza ukrywa pokazane hasło (oba pola)', async () => {
    el.querySelector<HTMLButtonElement>(
      'button[aria-controls="register-password register-confirm"]',
    )!.click();
    await fill('jan@uczelnia.pl', 'tajne1');
    expect(input('password').type).toBe('password');
    expect(input('confirm').type).toBe('password');
    http.expectOne(`${accounts}/register`);
  });

  it('niepoprawny formularz nie chowa pokazanego hasła (łatwiej poprawić)', async () => {
    el.querySelector<HTMLButtonElement>(
      'button[aria-controls="register-password register-confirm"]',
    )!.click();
    await fill('jan@uczelnia.pl', 'tajne1', 'tajne2');
    expect(input('password').type).toBe('text');
  });

  it('puste pola: błędy przy wszystkich polach, fokus na e-mailu', async () => {
    await submit();
    expect(error('email')).toBe('Podaj adres e-mail.');
    expect(error('password')).toBe('Podaj hasło.');
    expect(error('confirm')).toBe('Powtórz hasło.');
    expect(document.activeElement).toBe(input('email'));
    http.expectNone(`${accounts}/register`);
  });

  it('sprawdza reguły hasła backendu przed wysłaniem', async () => {
    await fill('jan@uczelnia.pl', 'ABCDE');
    expect(error('password')).toBe(
      'Hasło musi mieć co najmniej 6 znaków. Hasło musi zawierać cyfrę (0–9). Hasło musi zawierać małą literę (a–z).',
    );
    expect(input('password').getAttribute('aria-invalid')).toBe('true');
    expect(input('password').getAttribute('aria-describedby')).toBe(
      'register-password-hint register-password-error',
    );
    expect(document.activeElement).toBe(input('password'));
    http.expectNone(`${accounts}/register`);
  });

  it('różne hasła → błąd przy powtórzeniu', async () => {
    await fill('jan@uczelnia.pl', 'tajne1', 'tajne2');
    expect(error('password')).toBeUndefined();
    expect(error('confirm')).toBe('Hasła nie są takie same.');
    expect(input('confirm').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input('confirm'));
    http.expectNone(`${accounts}/register`);
  });

  it('rejestruje, loguje automatycznie i przechodzi do listy', async () => {
    await fill(' jan@uczelnia.pl', 'tajne1');

    const register = http.expectOne(`${accounts}/register`);
    expect(register.request.body).toEqual({ email: 'jan@uczelnia.pl', password: 'tajne1' });
    expect(el.querySelector('button[type="submit"]')?.getAttribute('aria-disabled')).toBe('true');
    register.flush({ userId: 'u1' });
    http.expectOne(`${accounts}/sign-in`).flush(jwt());
    await fixture.whenStable();

    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/reports');
  });

  it('zajęty e-mail → polski komunikat z fokusem', async () => {
    await fill('admin@admin.com', 'tajne1');
    http
      .expectOne(`${accounts}/register`)
      .flush(
        { errors: [{ code: 'email_already_in_use', message: "Email 'x' is already in use." }] },
        { status: 400, statusText: 'Bad Request' },
      );
    await fixture.whenStable();

    const alert = el.querySelector<HTMLElement>('.server-error')!;
    expect(alert.textContent).toContain('Konto z tym adresem e-mail już istnieje.');
    expect(document.activeElement).toBe(alert);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('konto założone, ale logowanie nieudane → komunikat i link do logowania', async () => {
    await fill('jan@uczelnia.pl', 'tajne1');
    http.expectOne(`${accounts}/register`).flush({ userId: 'u1' });
    http.expectOne(`${accounts}/sign-in`).flush(null, { status: 0, statusText: '' });
    await fixture.whenStable();

    expect(el.querySelector('.server-error')?.textContent).toContain(
      'Konto zostało utworzone, ale nie udało się zalogować. Brak połączenia z serwerem.',
    );
    expect(el.querySelector('a[href^="/sign-in"]')?.textContent).toContain('Przejdź do logowania');
  });
});

describe('Register – linki (RouterTestingHarness)', () => {
  afterEach(() => sessionStorage.clear());

  async function setup(url: string): Promise<RouterTestingHarness> {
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
    return RouterTestingHarness.create(url);
  }

  it('link do logowania przenosi returnUrl', async () => {
    const page = (await setup('/register?returnUrl=%2Fchat')).routeNativeElement!;
    const link = page.querySelector<HTMLAnchorElement>('.alt a')!;
    expect(link.textContent).toContain('Zaloguj się');
    expect(link.getAttribute('href')).toBe('/sign-in?returnUrl=%2Fchat');
  });

  it('link „Przejdź do logowania” (konto założone) przenosi returnUrl', async () => {
    const harness = await setup('/register?returnUrl=%2Fchat');
    const page = harness.routeNativeElement!;
    const http = TestBed.inject(HttpTestingController);
    const type = (id: string, value: string) => {
      const field = page.querySelector<HTMLInputElement>(`#register-${id}`)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
    };
    type('email', 'jan@uczelnia.pl');
    type('password', 'tajne1');
    type('confirm', 'tajne1');
    page.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    http.expectOne(`${environment.apiUrl}/accounts/register`).flush({ userId: 'u1' });
    http
      .expectOne(`${environment.apiUrl}/accounts/sign-in`)
      .flush(null, { status: 0, statusText: '' });
    await harness.fixture.whenStable();

    const link = page.querySelector<HTMLAnchorElement>('.notice a')!;
    expect(link.getAttribute('href')).toBe('/sign-in?returnUrl=%2Fchat');
    http.verify();
  });
});
