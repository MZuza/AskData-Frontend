import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { environment } from '../../../environments/environment';
import { AUTH_STORAGE_KEY } from '../../core/services/auth.service';
import { ChatService } from '../../core/services/chat.service';
import { account, storeSession } from '../../core/testing/fixtures';
import { Header } from './header';

describe('Header', () => {
  const me = `${environment.apiUrl}/accounts/me`;
  let fixture: ComponentFixture<Header>;
  let el: HTMLElement;
  let http: HttpTestingController;

  async function setup(signedIn: boolean): Promise<void> {
    sessionStorage.clear();
    if (signedIn) {
      storeSession();
    }
    await TestBed.configureTestingModule({
      imports: [Header],
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Header);
    el = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  }

  afterEach(() => {
    http.match(me);
    http.verify();
    sessionStorage.clear();
  });

  it('pokazuje nazwę aplikacji', async () => {
    await setup(false);
    expect(el.querySelector('.logo')?.textContent).toContain('AskData');
  });

  it('niezalogowany (logowanie / rejestracja) nie widzi nawigacji ani „Wyloguj”', async () => {
    await setup(false);
    expect(el.querySelector('nav')).toBeNull();
    expect(el.querySelector('.logout')).toBeNull();
  });

  describe('zalogowany', () => {
    beforeEach(() => setup(true));

    it('ma linki do głównych widoków', () => {
      const links = [...el.querySelectorAll<HTMLAnchorElement>('.nav a')];
      expect(links.map((a) => a.getAttribute('href'))).toEqual(['/reports', '/chat', '/similar']);
    });

    it('oznacza aktywny link', async () => {
      await TestBed.inject(Router).navigateByUrl('/chat');
      await fixture.whenStable();

      const active = el.querySelector('.nav a.active');
      expect(active?.textContent?.trim()).toBe('Czat');
      expect(active?.getAttribute('aria-current')).toBe('page');
    });

    it('pokazuje e-mail z tokena, a po odpowiedzi me – nazwę użytkownika', async () => {
      const user = () => el.querySelector('.user')?.textContent?.replace(/\s+/g, ' ').trim();
      expect(user()).toBe('Zalogowano jako jan@uczelnia.pl');

      http.expectOne(me).flush(account({ userName: 'JanK' }));
      await fixture.whenStable();
      expect(user()).toBe('Zalogowano jako JanK');
      expect(el.querySelector('.user')?.getAttribute('title')).toBe('jan@uczelnia.pl');
    });

    it('„Wyloguj” czyści sesję i czat, prowadzi na logowanie i chowa nawigację', async () => {
      const router = TestBed.inject(Router);
      const reset = vi.spyOn(TestBed.inject(ChatService), 'reset');
      const button = el.querySelector<HTMLButtonElement>('button.logout')!;
      expect(button.textContent?.trim()).toBe('Wyloguj');
      expect(button.type).toBe('button');

      button.click();
      await fixture.whenStable();

      expect(sessionStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
      expect(reset).toHaveBeenCalled();
      expect(router.url).toBe('/sign-in');
      expect(el.querySelector('nav')).toBeNull();
      expect(el.querySelector('.logout')).toBeNull();
    });

    describe('fokus po „Wyloguj”', () => {
      let main: HTMLElement;

      beforeEach(() => {
        main = document.createElement('main');
        main.id = 'main';
        main.tabIndex = -1;
        document.body.append(el, main);
      });

      afterEach(() => {
        main.remove();
        el.remove();
      });

      async function signOutWithKeyboard(): Promise<void> {
        const button = el.querySelector<HTMLButtonElement>('button.logout')!;
        button.focus();
        button.click();
        await fixture.whenStable();
        await fixture.whenStable();
      }

      it('trafia na nagłówek strony logowania, nie na <body>', async () => {
        main.innerHTML = '<h1 tabindex="-1">Zaloguj się</h1>';
        await signOutWithKeyboard();
        expect(document.activeElement).toBe(main.querySelector('h1'));
      });

      it('bez nagłówka z tabindex – na <main>', async () => {
        await signOutWithKeyboard();
        expect(document.activeElement).toBe(main);
      });
    });
  });
});
