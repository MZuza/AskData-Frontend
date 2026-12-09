import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { environment } from '../environments/environment';
import { routes } from './app.routes';
import { details, storeSession } from './core/testing/fixtures';

describe('routes', () => {
  let harness: RouterTestingHarness;

  async function setup(signedIn: boolean): Promise<void> {
    sessionStorage.clear();
    if (signedIn) {
      storeSession();
    }
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    harness = await RouterTestingHarness.create();
  }

  afterEach(() => sessionStorage.clear());

  function text(): string {
    return harness.routeNativeElement?.textContent ?? '';
  }

  function url(): string {
    return TestBed.inject(Router).url;
  }

  describe('zalogowany', () => {
    beforeEach(() => setup(true));

    it('przekierowuje stronę główną na listę sprawozdań', async () => {
      await harness.navigateByUrl('/');
      expect(url()).toBe('/reports');
      expect(text()).toContain('Sprawozdania');
    });

    it.each([
      ['/chat', 'Czat · AskData'],
      ['/similar', 'Podobne sprawozdania · AskData'],
    ])('%s ustawia tytuł karty', async (path, title) => {
      await harness.navigateByUrl(path);
      expect(TestBed.inject(Title).getTitle()).toBe(title);
    });

    it('przekazuje id sprawozdania z adresu do komponentu', async () => {
      await harness.navigateByUrl('/reports/r_01');
      TestBed.inject(HttpTestingController)
        .expectOne(`${environment.apiUrl}/reports/r_01`)
        .flush(details('r_01'));
      await harness.fixture.whenStable();
      expect(text()).toContain('Wahadło matematyczne');
    });

    it('pokazuje stronę 404 dla nieznanego adresu', async () => {
      await harness.navigateByUrl('/nie-ma-takiej');
      expect(text()).toContain('Nie ma takiej strony');
    });

    it.each(['/sign-in', '/register'])('%s przekierowuje na listę sprawozdań', async (path) => {
      await harness.navigateByUrl(path);
      expect(url()).toBe('/reports');
    });

    it('/sign-in z returnUrl wraca pod ten adres', async () => {
      await harness.navigateByUrl('/sign-in?returnUrl=%2Fchat');
      expect(url()).toBe('/chat');
    });
  });

  describe('niezalogowany (D2)', () => {
    beforeEach(() => setup(false));

    it.each([
      ['/', '/sign-in?returnUrl=%2Freports'],
      ['/reports?q=nowak', '/sign-in?returnUrl=%2Freports%3Fq%3Dnowak'],
      ['/reports/r_01', '/sign-in?returnUrl=%2Freports%2Fr_01'],
      ['/chat', '/sign-in?returnUrl=%2Fchat'],
      ['/nie-ma-takiej', '/sign-in?returnUrl=%2Fnie-ma-takiej'],
    ])('%s → %s', async (path, target) => {
      await harness.navigateByUrl(path);
      expect(url()).toBe(target);
      expect(text()).toContain('Zaloguj się');
    });

    it('logowanie ma tytuł karty', async () => {
      await harness.navigateByUrl('/sign-in');
      expect(TestBed.inject(Title).getTitle()).toBe('Logowanie · AskData');
    });

    it('rejestracja jest publiczna (D3)', async () => {
      await harness.navigateByUrl('/register');
      expect(url()).toBe('/register');
      expect(TestBed.inject(Title).getTitle()).toBe('Rejestracja · AskData');
      expect(text()).toContain('Załóż konto');
    });
  });
});
