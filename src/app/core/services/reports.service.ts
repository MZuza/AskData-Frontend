import { HttpClient, HttpEventType } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, Subject, defer, filter, finalize, map, takeUntil, tap } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  PagedResult,
  Report,
  ReportDetails,
  ReportFilters,
  UploadProgress,
  errorMessage,
  parseBlobError,
} from '../models';
import { toHttpParams } from './http-params';

/** Co ile odświeżać sprawozdania, które są jeszcze przetwarzane. */
export const REPORT_POLL_INTERVAL_MS = 3000;

export interface UploadState {
  count: number;
  percent: number;
}

/** Sprawozdania: lista (stan w signals), szczegóły, upload, usuwanie. */
@Injectable({ providedIn: 'root' })
export class ReportsService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/reports`;

  private readonly _reports = signal<Report[]>([]);
  private readonly _loading = signal(false);
  private readonly _error = signal<string | null>(null);
  private readonly _totalCount = signal(0);

  readonly reports = this._reports.asReadonly();
  /** Liczba wszystkich sprawozdań spełniających filtry (na wszystkich stronach). */
  readonly totalCount = this._totalCount.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();

  /** Czy któreś sprawozdanie jest jeszcze przetwarzane (do pollingu statusu). */
  readonly hasProcessing = computed(() => this._reports().some((r) => r.status === 'processing'));

  private readonly _uploadState = signal<UploadState | null>(null);
  private readonly _uploadError = signal<string | null>(null);
  private readonly _completedUploads = signal(0);
  private readonly _uploadedCount = signal<number | null>(null);
  /** Trwające wgrywanie (liczba plików, procent) albo `null`. */
  readonly uploadState = this._uploadState.asReadonly();
  readonly uploadError = this._uploadError.asReadonly();
  /** Liczba plików z ostatniego udanego wgrywania (do komunikatu) – czyszczona przy kolejnym. */
  readonly uploadedCount = this._uploadedCount.asReadonly();
  /** Licznik zakończonych wgrywań – sygnał do przeładowania listy. */
  readonly completedUploads = this._completedUploads.asReadonly();

  private readonly _groups = signal<string[]>([]);
  /** Wszystkie grupy laboratoryjne (do filtra) – ładowane przez `loadGroups`. */
  readonly groups = this._groups.asReadonly();

  /** Emituje przy `clear()` – przerywa żądania list w toku (spóźniona odpowiedź nie wróci). */
  private readonly clear$ = new Subject<void>();
  /**
   * Numer „sesji” stanu, zwiększany przy `clear()`. Wgrywanie trwa dalej po wylogowaniu (D9),
   * ale jego wynik zapisujemy tylko, gdy numer się nie zmienił – nie trafi do kolejnego konta.
   */
  private generation = 0;

  /**
   * Pobiera stronę sprawozdań i zapisuje ją w `reports` / `totalCount`.
   * `background: true` (np. polling statusu) nie rusza `loading` ani `error`.
   */
  load(
    filters: ReportFilters = {},
    options: { background?: boolean } = {},
  ): Observable<PagedResult<Report>> {
    const foreground = !options.background;
    return defer(() => {
      if (foreground) {
        this._loading.set(true);
        this._error.set(null);
      }
      return this.http
        .get<PagedResult<Report>>(this.baseUrl, { params: toHttpParams(filters) })
        .pipe(
          takeUntil(this.clear$),
          tap({
            next: (page) => {
              this._reports.set(page.items);
              this._totalCount.set(page.totalCount);
            },
            error: (err: unknown) => foreground && this._error.set(errorMessage(err)),
          }),
          finalize(() => foreground && this._loading.set(false)),
        );
    });
  }

  /** Pobiera listę grup laboratoryjnych do filtra. */
  loadGroups(): Observable<string[]> {
    return this.http.get<string[]>(`${this.baseUrl}/groups`).pipe(
      takeUntil(this.clear$),
      tap((groups) => this._groups.set(groups)),
    );
  }

  /**
   * Czyści stan listy po wylogowaniu (D9), żeby następny użytkownik nie zobaczył cudzych danych:
   * przerywa `load` / `loadGroups` w toku. Trwającego wgrywania nie przerywa, ale chowa jego
   * postęp i ignoruje wynik (`generation`) – następny użytkownik może od razu wgrywać swoje pliki.
   */
  clear(): void {
    this.clear$.next();
    this.generation++;
    this._reports.set([]);
    this._totalCount.set(0);
    this._loading.set(false);
    this._error.set(null);
    this._groups.set([]);
    this._uploadState.set(null);
    this._uploadError.set(null);
    this._uploadedCount.set(null);
  }

  /** Szczegóły odczytanej treści jednego sprawozdania. */
  get(id: string): Observable<ReportDetails> {
    return this.http.get<ReportDetails>(this.reportUrl(id));
  }

  /**
   * Wgrywa pliki „w tle” serwisu: trwa dalej po wyjściu ze strony, a postęp i błąd są
   * w `uploadState` / `uploadError`. Na raz tylko jedno wgrywanie (po `clear()` blokada znika).
   */
  startUpload(files: File[]): void {
    if (this._uploadState() || !files.length) {
      return;
    }
    const count = files.length;
    const generation = this.generation;
    const current = () => generation === this.generation;
    this._uploadError.set(null);
    this._uploadedCount.set(null);
    this._uploadState.set({ count, percent: 0 });

    this.upload(files)
      .pipe(finalize(() => current() && this._uploadState.set(null)))
      .subscribe({
        next: (progress) => {
          if (!current()) {
            return;
          }
          if (progress.state === 'progress') {
            this._uploadState.set({ count, percent: progress.percent });
          } else {
            this._uploadedCount.set(count);
          }
        },
        error: (err: unknown) => current() && this._uploadError.set(errorMessage(err)),
      });
  }

  /**
   * Wgrywa pliki PDF. Emituje postęp, a na końcu `done` z utworzonymi sprawozdaniami.
   * Po sukcesie zwiększa `completedUploads` – lista przeładowuje się z aktualnymi filtrami
   * (o ile w międzyczasie nie było `clear()`, czyli wylogowania).
   */
  upload(files: File[]): Observable<UploadProgress> {
    const body = new FormData();
    for (const file of files) {
      body.append('files', file, file.name);
    }
    return defer(() => {
      const generation = this.generation;
      return this.http
        .post<Report[]>(this.baseUrl, body, { observe: 'events', reportProgress: true })
        .pipe(
          map((event): UploadProgress | null => {
            if (event.type === HttpEventType.UploadProgress) {
              const percent = event.total ? Math.round((100 * event.loaded) / event.total) : 0;
              return { state: 'progress', percent };
            }
            if (event.type === HttpEventType.Response) {
              return { state: 'done', reports: event.body ?? [] };
            }
            return null;
          }),
          filter((progress): progress is UploadProgress => progress !== null),
          tap((progress) => {
            if (progress.state === 'done' && generation === this.generation) {
              this._completedUploads.update((n) => n + 1);
            }
          }),
        );
    });
  }

  /** Usuwa sprawozdanie i zdejmuje je z listy. */
  remove(id: string): Observable<void> {
    return this.http.delete<void>(this.reportUrl(id)).pipe(
      tap(() => {
        this._reports.update((list) => list.filter((r) => r.id !== id));
        this._totalCount.update((n) => Math.max(0, n - 1));
      }),
    );
  }

  /** Adres oryginalnego pliku PDF. */
  fileUrl(id: string): string {
    return `${this.reportUrl(id)}/file`;
  }

  /**
   * Pobiera oryginalny PDF jako blob – przez HttpClient, więc z nagłówkiem autoryzacji
   * (sam `<iframe src>` by go nie wysłał). Typ wymuszony na PDF, żeby przeglądarka go wyświetliła.
   * Body błędu (też Blob) jest parsowane do `ApiError` – `isNotFound()` rozpozna `report_not_found`.
   */
  getFile(id: string): Observable<Blob> {
    return this.http.get(this.fileUrl(id), { responseType: 'blob' }).pipe(
      parseBlobError(),
      map((blob) => new Blob([blob], { type: 'application/pdf' })),
    );
  }

  private reportUrl(id: string): string {
    return `${this.baseUrl}/${encodeURIComponent(id)}`;
  }
}
