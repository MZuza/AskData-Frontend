import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, TitleStrategy, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { environment } from '../../../environments/environment';
import { PageTitleService } from '../../core/services/page-title.service';
import { REPORT_POLL_INTERVAL_MS } from '../../core/services/reports.service';
import { details } from '../../core/testing/fixtures';
import { ReportDetail } from './report-detail';

describe('ReportDetail', () => {
  const base = `${environment.apiUrl}/reports`;
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: 'reports', children: [] },
            { path: 'reports/:id', component: ReportDetail, title: 'Sprawozdanie · AskData' },
          ],
          withComponentInputBinding(),
        ),
        { provide: TitleStrategy, useExisting: PageTitleService },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    // jsdom nie implementuje URL.createObjectURL.
    URL.createObjectURL = vi.fn(() => 'blob:mock-pdf');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  async function open(url: string): Promise<void> {
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
  }

  async function stable(): Promise<void> {
    await harness.fixture.whenStable();
  }

  function el(): HTMLElement {
    return harness.routeNativeElement!;
  }

  function flushFile(id: string): void {
    http.expectOne(`${base}/${id}/file`).flush(new Blob(['%PDF-1.4']));
  }

  function iframeSrc(): string | undefined {
    return el().querySelector('iframe')?.getAttribute('src') ?? undefined;
  }

  it('pokazuje odczytane dane i PDF na pierwszej stronie', async () => {
    await open('/reports/r1');
    http.expectOne(`${base}/r1`).flush(details('r1'));
    await stable();
    flushFile('r1');
    await stable();

    const text = el().textContent!;
    expect(el().querySelector('h1')?.textContent).toBe('Wahadło matematyczne');
    expect(text).toContain('Jan Kowalski');
    expect(text).toContain('(100001)');
    expect(text).toContain('Tabela 1');
    expect(text).toContain('Wynik zgodny z teorią.');
    expect(el().querySelectorAll('.section')).toHaveLength(2);
    expect(el().querySelector('.warnings')).toBeNull();
    expect(iframeSrc()).toBe('blob:mock-pdf#page=1');
  });

  it('link „s. N” przy sekcji otwiera PDF na tej stronie bez ponownego pobierania pliku', async () => {
    await open('/reports/r1');
    http.expectOne(`${base}/r1`).flush(details('r1'));
    await stable();
    flushFile('r1');
    await stable();

    const link = [...el().querySelectorAll<HTMLAnchorElement>('.page-link')].find(
      (a) => a.textContent?.trim() === 's. 5–6',
    )!;
    link.click();
    await stable();

    expect(TestBed.inject(Router).url).toBe('/reports/r1?page=5');
    expect(iframeSrc()).toBe('blob:mock-pdf#page=5');
    expect(link.classList).toContain('active');
    expect(link.getAttribute('aria-current')).toBe('true');
    expect(el().querySelectorAll('.page-link[aria-current]')).toHaveLength(1);
  });

  it('sekcje są nagłówkami h3, a tabela wyników da się przewinąć z klawiatury', async () => {
    await open('/reports/r1');
    http.expectOne(`${base}/r1`).flush(details('r1'));
    await stable();
    flushFile('r1');
    await stable();

    const headings = [...el().querySelectorAll('h3 > .section-toggle')];
    expect(headings.map((b) => b.textContent?.trim())).toEqual(['Wstęp', 'Wnioski']);

    const scroll = el().querySelector<HTMLElement>('.table-scroll')!;
    expect(scroll.tabIndex).toBe(0);
    expect(scroll.getAttribute('role')).toBe('region');
    expect(scroll.getAttribute('aria-label')).toBe('Tabela 1');
    expect(el().querySelector('figcaption .page-link')?.getAttribute('aria-label')).toBe(
      'Pokaż w PDF: Tabela 1, s. 3',
    );
  });

  it('sekcje rozwijają się przyciskiem z aria-expanded (pierwsza domyślnie otwarta)', async () => {
    await open('/reports/r1');
    http.expectOne(`${base}/r1`).flush(details('r1'));
    await stable();
    flushFile('r1');
    await stable();

    const toggles = [...el().querySelectorAll<HTMLButtonElement>('.section-toggle')];
    const bodies = [...el().querySelectorAll<HTMLElement>('.section-body')];
    expect(toggles.map((t) => t.getAttribute('aria-expanded'))).toEqual(['true', 'false']);
    expect(bodies.map((b) => b.hidden)).toEqual([false, true]);
    expect(toggles[1].getAttribute('aria-controls')).toBe(bodies[1].id);

    toggles[1].click();
    await stable();
    expect(toggles[1].getAttribute('aria-expanded')).toBe('true');
    expect(bodies[1].hidden).toBe(false);
  });

  it('ogranicza ?page do liczby stron', async () => {
    await open('/reports/r1?page=99');
    http.expectOne(`${base}/r1`).flush(details('r1'));
    await stable();
    flushFile('r1');
    await stable();

    expect(iframeSrc()).toBe('blob:mock-pdf#page=6');
  });

  it('pokazuje braki w sprawozdaniu', async () => {
    await open('/reports/r1');
    http.expectOne(`${base}/r1`).flush(
      details('r1', {
        conclusions: null,
        flags: { hasResultsAnalysis: false, hasConclusions: false },
      }),
    );
    await stable();
    flushFile('r1');
    await stable();

    const warnings = el().querySelector('.warnings')?.textContent;
    expect(warnings).toContain('Brak sekcji z analizą wyników');
    expect(warnings).toContain('Brak wniosków');
  });

  it('odpytuje ponownie, dopóki sprawozdanie jest przetwarzane', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await open('/reports/r1');
    http.expectOne(`${base}/r1`).flush(details('r1', { status: 'processing', sections: [] }));
    await stable();
    flushFile('r1');
    expect(el().textContent).toContain('jeszcze przetwarzane');

    vi.advanceTimersByTime(REPORT_POLL_INTERVAL_MS);
    http.expectOne(`${base}/r1`).flush(details('r1'));
    await stable();

    expect(el().textContent).toContain('Wynik zgodny z teorią.');
    vi.advanceTimersByTime(REPORT_POLL_INTERVAL_MS * 2);
    http.expectNone(`${base}/r1`);
  });

  it('nieistniejące sprawozdanie (400 + report_not_found) → „Nie ma takiego sprawozdania”', async () => {
    await open('/reports/brak');
    http
      .expectOne(`${base}/brak`)
      .flush(
        { errors: [{ code: 'report_not_found', message: 'Report not found.' }] },
        { status: 400, statusText: 'Bad Request' },
      );
    await stable();

    const heading = el().querySelector('app-empty-state [role="heading"]');
    expect(heading?.textContent?.trim()).toBe('Nie ma takiego sprawozdania');
    expect(heading?.getAttribute('aria-level')).toBe('1');
    expect(el().querySelector('app-error-message')).toBeNull();
    expect(el().querySelector('app-empty-state a[href="/reports"]')?.textContent?.trim()).toBe(
      'Przejdź do listy sprawozdań',
    );
    expect(TestBed.inject(Title).getTitle()).toBe('Nie ma takiego sprawozdania · AskData');
  });

  it('inny błąd pokazuje komunikat z możliwością ponowienia', async () => {
    await open('/reports/r1');
    http
      .expectOne(`${base}/r1`)
      .flush(
        { errors: [{ code: 'boom', message: 'Serwer nie odpowiada.' }] },
        { status: 500, statusText: 'Server Error' },
      );
    await stable();
    expect(el().textContent).toContain('Serwer nie odpowiada.');
    expect(el().textContent).not.toContain('Nie ma takiego sprawozdania');

    el().querySelector<HTMLButtonElement>('app-error-message button')!.click();
    http.expectOne(`${base}/r1`).flush(details('r1'));
    await stable();
    flushFile('r1');
    expect(el().querySelector('h1')?.textContent).toBe('Wahadło matematyczne');
  });

  it('tytuł karty to temat sprawozdania i zostaje po kliknięciu „s. N”', async () => {
    const title = TestBed.inject(Title);
    await open('/reports/r1');
    expect(title.getTitle()).toBe('Sprawozdanie · AskData');
    http.expectOne(`${base}/r1`).flush(details('r1'));
    await stable();
    flushFile('r1');
    await stable();
    expect(title.getTitle()).toBe('Wahadło matematyczne · AskData');

    [...el().querySelectorAll<HTMLAnchorElement>('.page-link')]
      .find((a) => a.textContent?.trim() === 's. 5–6')!
      .click();
    await stable();
    expect(TestBed.inject(Router).url).toBe('/reports/r1?page=5');
    expect(title.getTitle()).toBe('Wahadło matematyczne · AskData');

    // Inne sprawozdanie: ogólny tytuł do czasu wczytania, potem nazwa pliku (brak tematu).
    await harness.navigateByUrl('/reports/r2');
    expect(title.getTitle()).toBe('Sprawozdanie · AskData');
    http.expectOne(`${base}/r2`).flush(details('r2', { topic: null }));
    await stable();
    flushFile('r2');
    expect(title.getTitle()).toBe('r2.pdf · AskData');
  });

  it('pokazuje stan „Brak pliku PDF”, gdy pliku nie ma', async () => {
    await open('/reports/r1');
    http.expectOne(`${base}/r1`).flush(details('r1'));
    await stable();
    http.expectOne(`${base}/r1/file`).flush(new Blob([]), { status: 404, statusText: 'Not Found' });
    // Body błędu (Blob) jest odczytywane asynchronicznie.
    await vi.waitFor(async () => {
      await stable();
      expect(el().textContent).toContain('Brak pliku PDF');
    });
    expect(el().querySelector('iframe')).toBeNull();
  });

  it('rozpoznaje „brak pliku” z prawdziwego backendu (400 + report_not_found w body-Blobie)', async () => {
    await open('/reports/r1');
    http.expectOne(`${base}/r1`).flush(details('r1'));
    await stable();
    http
      .expectOne(`${base}/r1/file`)
      .flush(new Blob([JSON.stringify({ errors: [{ code: 'report_not_found', message: 'x' }] })]), {
        status: 400,
        statusText: 'Bad Request',
      });
    await vi.waitFor(async () => {
      await stable();
      expect(el().textContent).toContain('Brak pliku PDF');
    });
    expect(el().querySelector('app-error-message')).toBeNull();
  });
});
