import { HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { UploadProgress, isNotFound } from '../models';
import { paged, report } from '../testing/fixtures';
import { ReportsService } from './reports.service';

describe('ReportsService', () => {
  const base = `${environment.apiUrl}/reports`;
  let service: ReportsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ReportsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function loadList(...ids: string[]): void {
    service.load().subscribe();
    http.expectOne(base).flush(paged(ids.map((id) => report(id))));
  }

  it('load wysyła niepuste filtry i zapisuje stronę wyników', () => {
    service.load({ group: 'L3', q: '', page: 2 }).subscribe();
    expect(service.loading()).toBe(true);

    const req = http.expectOne((r) => r.url === base);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('group')).toBe('L3');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.has('q')).toBe(false);

    req.flush(paged([report('r1', 'ready', 'L3'), report('r2', 'processing')]));

    expect(service.reports().map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(service.totalCount()).toBe(2);
    expect(service.hasProcessing()).toBe(true);
    expect(service.loading()).toBe(false);
  });

  it('load ustawia komunikat błędu z odpowiedzi backendu', () => {
    service.load().subscribe({ error: () => undefined });
    http
      .expectOne(base)
      .flush(
        { errors: [{ code: 'boom', message: 'Coś poszło nie tak.' }] },
        { status: 500, statusText: 'Server Error' },
      );

    expect(service.error()).toBe('Coś poszło nie tak.');
    expect(service.loading()).toBe(false);
  });

  it('load w tle nie zmienia stanu ładowania ani błędu', () => {
    service.load({}, { background: true }).subscribe({ error: () => undefined });
    expect(service.loading()).toBe(false);
    http.expectOne(base).flush(null, { status: 500, statusText: 'Server Error' });
    expect(service.error()).toBeNull();
  });

  it('loadGroups pobiera grupy do filtra', () => {
    service.loadGroups().subscribe();
    http.expectOne(`${base}/groups`).flush(['L3', 'L4']);
    expect(service.groups()).toEqual(['L3', 'L4']);
  });

  it('get pobiera szczegóły sprawozdania', () => {
    let topic: string | null = null;
    service.get('r1').subscribe((d) => (topic = d.topic));
    http.expectOne(`${base}/r1`).flush({ ...report('r1'), topic: 'Lepkość' });
    expect(topic).toBe('Lepkość');
  });

  it('upload wysyła pliki jako multipart i raportuje postęp', () => {
    loadList('old');
    const events: UploadProgress[] = [];
    const file = new File(['%PDF-1.4'], 'nowe.pdf', { type: 'application/pdf' });

    service.upload([file]).subscribe((e) => events.push(e));

    const req = http.expectOne(base);
    expect(req.request.method).toBe('POST');
    expect((req.request.body as FormData).getAll('files')).toHaveLength(1);

    req.event({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    req.flush([report('new', 'processing')]);

    expect(events).toEqual([
      { state: 'progress', percent: 50 },
      { state: 'done', reports: [report('new', 'processing')] },
    ]);
    // Lista nie jest doklejana „na ślepo” – strona przeładuje ją z aktualnymi filtrami.
    expect(service.reports().map((r) => r.id)).toEqual(['old']);
    expect(service.completedUploads()).toBe(1);
  });

  it('startUpload trzyma stan wgrywania w serwisie i blokuje równoległe wgrywanie', () => {
    const file = new File(['%PDF-1.4'], 'a.pdf', { type: 'application/pdf' });

    service.startUpload([file, file]);
    service.startUpload([file]); // ignorowane – trwa poprzednie

    const req = http.expectOne(base);
    expect(service.uploadState()).toEqual({ count: 2, percent: 0 });
    req.event({ type: HttpEventType.UploadProgress, loaded: 30, total: 100 });
    expect(service.uploadState()).toEqual({ count: 2, percent: 30 });

    req.flush([report('a', 'processing')]);
    expect(service.uploadState()).toBeNull();
    expect(service.uploadError()).toBeNull();
    expect(service.uploadedCount()).toBe(2);

    // Kolejne wgrywanie czyści komunikat o poprzednim.
    service.startUpload([file]);
    expect(service.uploadedCount()).toBeNull();
    http.expectOne(base).flush([]);
    expect(service.uploadedCount()).toBe(1);
  });

  it('startUpload zapisuje błąd wgrywania', () => {
    service.startUpload([new File(['x'], 'a.pdf')]);
    http
      .expectOne(base)
      .flush(
        { errors: [{ code: 'invalid_pdf', message: 'To nie jest PDF.' }] },
        { status: 400, statusText: 'Bad Request' },
      );

    expect(service.uploadError()).toBe('To nie jest PDF.');
    expect(service.uploadedCount()).toBeNull();
    expect(service.uploadState()).toBeNull();
    expect(service.completedUploads()).toBe(0);
  });

  it('clear czyści listę i grupy, ale nie przerywa trwającego wgrywania (D9)', () => {
    loadList('r1', 'r2');
    service.loadGroups().subscribe();
    http.expectOne(`${base}/groups`).flush(['L1']);
    service.startUpload([new File(['%PDF-1.4'], 'a.pdf')]);
    const upload = http.expectOne(base);

    service.clear();

    expect(service.reports()).toEqual([]);
    expect(service.totalCount()).toBe(0);
    expect(service.groups()).toEqual([]);
    expect(service.error()).toBeNull();
    expect(upload.cancelled).toBe(false);
    // Postęp cudzego wgrywania nie jest widoczny i nie blokuje następnego użytkownika.
    expect(service.uploadState()).toBeNull();
    upload.flush([report('a', 'processing')]);
    expect(service.uploadState()).toBeNull();
  });

  describe('spóźnione odpowiedzi po clear (wylogowanie)', () => {
    it('load w toku jest przerywany – lista poprzedniego użytkownika nie wraca', () => {
      let completed = false;
      service.load().subscribe({ complete: () => (completed = true) });
      const req = http.expectOne(base);

      service.clear();

      expect(req.cancelled).toBe(true);
      expect(completed).toBe(true);
      expect(service.reports()).toEqual([]);
      expect(service.totalCount()).toBe(0);
      expect(service.loading()).toBe(false);
    });

    it('błąd load po clear nie ustawia komunikatu', () => {
      service.load().subscribe({ error: () => undefined });
      const req = http.expectOne(base);
      service.clear();
      expect(req.cancelled).toBe(true);
      expect(service.error()).toBeNull();
    });

    it('loadGroups w toku jest przerywany', () => {
      service.loadGroups().subscribe();
      const req = http.expectOne(`${base}/groups`);

      service.clear();

      expect(req.cancelled).toBe(true);
      expect(service.groups()).toEqual([]);
    });

    it('load po clear działa normalnie', () => {
      service.clear();
      loadList('r9');
      expect(service.reports().map((r) => r.id)).toEqual(['r9']);
    });

    it('wynik wgrywania sprzed clear nie trafia do następnego użytkownika', () => {
      const file = new File(['%PDF-1.4'], 'a.pdf');
      service.startUpload([file]);
      const old = http.expectOne(base);
      service.clear();

      // Następny użytkownik może od razu wgrywać – jego wynik jest liczony normalnie.
      service.startUpload([file, file]);
      const next = http.expectOne(base);
      expect(service.uploadState()).toEqual({ count: 2, percent: 0 });

      old.event({ type: HttpEventType.UploadProgress, loaded: 90, total: 100 });
      old.flush([report('a', 'processing')]);
      expect(service.uploadedCount()).toBeNull();
      expect(service.completedUploads()).toBe(0);
      expect(service.uploadState()).toEqual({ count: 2, percent: 0 });

      next.flush([report('b', 'processing')]);
      expect(service.uploadedCount()).toBe(2);
      expect(service.completedUploads()).toBe(1);
      expect(service.uploadState()).toBeNull();
    });

    it('błąd wgrywania sprzed clear nie trafia do następnego użytkownika', () => {
      service.startUpload([new File(['x'], 'a.pdf')]);
      const req = http.expectOne(base);
      service.clear();

      req.flush(
        { errors: [{ code: 'invalid_pdf', message: 'To nie jest PDF.' }] },
        { status: 400, statusText: 'Bad Request' },
      );

      expect(service.uploadError()).toBeNull();
      expect(service.uploadState()).toBeNull();
    });
  });

  it('remove usuwa sprawozdanie z listy', () => {
    loadList('r1', 'r2');

    service.remove('r1').subscribe();
    const req = http.expectOne(`${base}/r1`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(service.reports().map((r) => r.id)).toEqual(['r2']);
    expect(service.totalCount()).toBe(1);
  });

  it('getFile pobiera PDF jako blob typu application/pdf', async () => {
    let file: Blob | undefined;
    service.getFile('r1').subscribe((blob) => (file = blob));
    const req = http.expectOne(`${base}/r1/file`);
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['%PDF-1.4'], { type: 'application/octet-stream' }));

    expect(file?.type).toBe('application/pdf');
  });

  it('getFile odczytuje body błędu (Blob) jako ApiError', async () => {
    let error: unknown;
    service.getFile('r1').subscribe({ error: (e: unknown) => (error = e) });
    http
      .expectOne(`${base}/r1/file`)
      .flush(new Blob([JSON.stringify({ errors: [{ code: 'report_not_found', message: 'x' }] })]), {
        status: 400,
        statusText: 'Bad Request',
      });
    await vi.waitFor(() => expect(error).toBeDefined());

    expect(isNotFound(error)).toBe(true);
  });

  it('fileUrl koduje identyfikator', () => {
    expect(service.fileUrl('a/b')).toBe(`${base}/a%2Fb/file`);
  });
});
