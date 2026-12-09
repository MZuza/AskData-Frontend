import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router } from '@angular/router';
import {
  EMPTY,
  Subject,
  catchError,
  concat,
  debounceTime,
  exhaustMap,
  filter,
  finalize,
  interval,
  map,
  merge,
  skip,
  switchMap,
  tap,
} from 'rxjs';

import { ReportFilters, ReportStatus, errorMessage } from '../../core/models';
import { REPORT_POLL_INTERVAL_MS, ReportsService } from '../../core/services/reports.service';
import { plural } from '../../core/utils/plural';
import { EmptyState } from '../../shared/empty-state/empty-state';
import { ErrorMessage } from '../../shared/error-message/error-message';
import { FileDropzone } from '../../shared/file-dropzone/file-dropzone';
import { Spinner } from '../../shared/spinner/spinner';
import { ReportsTable } from './reports-table/reports-table';

export const PAGE_SIZE = 20;

const STATUSES: { value: ReportStatus; label: string }[] = [
  { value: 'ready', label: 'Gotowe' },
  // Te same nazwy co w StatusBadge.
  { value: 'processing', label: 'Przetwarzanie' },
  { value: 'error', label: 'Błąd' },
];

type QueryKey = 'q' | 'group' | 'status' | 'page';

/** Wgrywanie i lista sprawozdań. Filtry i strona są w adresie (`?q=&group=&status=&page=`). */
@Component({
  selector: 'app-reports',
  imports: [EmptyState, ErrorMessage, FileDropzone, ReportsTable, Spinner],
  templateUrl: './reports.html',
  styleUrl: './reports.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Reports {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  protected readonly service = inject(ReportsService);

  // Query params (withComponentInputBinding).
  readonly q = input<string>();
  readonly group = input<string>();
  readonly status = input<string>();
  readonly page = input<string>();

  protected readonly statuses = STATUSES;
  protected readonly plural = plural;

  protected readonly currentPage = computed(() =>
    Math.max(1, Math.floor(Number(this.page())) || 1),
  );
  protected readonly filters = computed<ReportFilters>(() => ({
    q: this.q() || undefined,
    group: this.group() || undefined,
    status: STATUSES.find((s) => s.value === this.status())?.value,
    page: this.currentPage(),
    pageSize: PAGE_SIZE,
  }));
  protected readonly hasFilters = computed(() => !!(this.q() || this.group() || this.status()));
  protected readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.service.totalCount() / PAGE_SIZE)),
  );
  protected readonly summary = computed(() => {
    const n = this.service.totalCount();
    return `${n} ${plural(n, 'sprawozdanie', 'sprawozdania', 'sprawozdań')}`;
  });

  /** Tekst dla czytników ekranu po wczytaniu listy (zmiana filtrów, strony). */
  protected readonly resultsStatus = computed(() => {
    if (this.service.loading() || this.service.error()) {
      return '';
    }
    if (this.service.reports().length) {
      const pages = this.totalPages();
      const page = pages > 1 ? `, strona ${this.currentPage()} z ${pages}` : '';
      return `Znaleziono ${this.summary()}${page}.`;
    }
    if (this.service.totalCount() > 0) {
      return 'Na tej stronie nic nie ma.';
    }
    return this.hasFilters() ? 'Brak wyników.' : '';
  });

  /** Komunikat po udanym wgraniu (widoczny i ogłaszany); znika przy kolejnym wgrywaniu. */
  protected readonly uploadMessage = computed(() => {
    const n = this.service.uploadedCount();
    return n ? `Wgrano ${n} ${plural(n, 'plik', 'pliki', 'plików')} – trwa odczytywanie.` : '';
  });

  protected readonly actionError = signal<string | null>(null);
  protected readonly deletingId = signal<string | null>(null);
  /** Ogłoszenie akcji (np. „Usunięto plik X.”) – ma pierwszeństwo przed `resultsStatus`. */
  protected readonly announcement = signal('');

  private readonly reload$ = new Subject<void>();
  private readonly search$ = new Subject<string>();
  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  /** `q` wysłane z pola, na które adres jeszcze nie „dogonił” (nawigacja w toku). */
  private sentQuery: string | null = null;

  constructor() {
    const processing$ = toObservable(this.service.hasProcessing);
    const reload$ = merge(
      this.reload$,
      // Po zakończonym wgrywaniu – przeładuj z aktualnymi filtrami (pomijamy wartość początkową).
      toObservable(this.service.completedUploads).pipe(skip(1)),
    );

    // Jeden strumień na zestaw filtrów: załaduj listę, potem – dopóki coś się przetwarza –
    // odświeżaj ją w tle z TYMI SAMYMI filtrami. Zmiana filtrów anuluje wszystko (switchMap),
    // więc spóźniona odpowiedź pollingu nie nadpisze nowej listy.
    // Błąd pierwszego ładowania kończy strumień dla tych filtrów (bez pollingu starej listy),
    // a błędy odświeżania w tle są pomijane – polling trwa dalej.
    merge(
      toObservable(this.filters).pipe(tap(() => this.announcement.set(''))),
      reload$.pipe(map(() => this.filters())),
    )
      .pipe(
        switchMap((filters) =>
          concat(
            this.service.load(filters),
            processing$.pipe(
              switchMap((processing) =>
                processing
                  ? interval(REPORT_POLL_INTERVAL_MS).pipe(
                      exhaustMap(() =>
                        this.service
                          .load(filters, { background: true })
                          .pipe(catchError(() => EMPTY)),
                      ),
                    )
                  : EMPTY,
              ),
            ),
          ).pipe(catchError(() => EMPTY)),
        ),
        takeUntilDestroyed(),
      )
      .subscribe();

    // Grupy do filtra: na starcie i za każdym razem, gdy skończy się przetwarzanie.
    processing$
      .pipe(
        filter((processing) => !processing),
        switchMap(() => this.service.loadGroups().pipe(catchError(() => EMPTY))),
        takeUntilDestroyed(),
      )
      .subscribe();

    // Porównujemy z aktualnym `q` z adresu (a nie z poprzednio wpisaną wartością),
    // więc wyszukiwanie działa też po „Wyczyść filtry” i nawigacji wstecz.
    this.search$
      .pipe(
        debounceTime(300),
        map((value) => value.trim()),
        filter((q) => q !== (this.q() ?? '')),
        takeUntilDestroyed(),
      )
      .subscribe((q) => {
        this.sentQuery = q;
        this.setQuery({ q });
      });

    // Pole nadpisujemy tylko przy zmianie `q` z zewnątrz („Wyczyść filtry”, nawigacja). Bez tego
    // adres `q=jan` (po trim) zjadałby spację w trakcie pisania „jan kowalski”.
    effect(() => {
      const q = this.q() ?? '';
      const field = this.searchInput()?.nativeElement;
      if (!field) {
        return;
      }
      if (q === this.sentQuery) {
        this.sentQuery = null;
      } else if (field.value.trim() !== q) {
        field.value = q;
      }
    });
  }

  protected onSearch(event: Event): void {
    this.search$.next((event.target as HTMLInputElement).value);
  }

  protected onSelect(key: 'group' | 'status', event: Event): void {
    this.setQuery({ [key]: (event.target as HTMLSelectElement).value });
  }

  protected goToPage(page: number): void {
    this.setQuery({ page });
  }

  protected clearFilters(): void {
    this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  protected reload(): void {
    this.reload$.next();
  }

  protected onFiles(files: File[]): void {
    this.actionError.set(null);
    this.service.startUpload(files);
  }

  protected onRemove(id: string): void {
    const list = this.service.reports();
    const index = list.findIndex((r) => r.id === id);
    const filename = list[index]?.filename ?? '';
    // Po usunięciu wiersz znika – fokus na „Usuń” następnego, poprzedniego albo na nagłówek.
    const neighbour = list[index + 1] ?? list[index - 1];
    const nextFocus = neighbour ? [`[data-delete="${neighbour.id}"]`, 'h1'] : ['h1'];

    this.actionError.set(null);
    this.announcement.set('');
    this.deletingId.set(id);

    this.service
      .remove(id)
      .pipe(
        finalize(() => this.deletingId.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        // Dociągnij stronę (uzupełni się kolejnym sprawozdaniem) i odśwież grupy.
        next: () => {
          this.announcement.set(`Usunięto plik ${filename}.`);
          this.focusAfterRender(nextFocus);
          this.reload();
          this.service.loadGroups().subscribe({ error: () => undefined });
        },
        error: (err: unknown) => {
          this.actionError.set(`Nie udało się usunąć sprawozdania. ${errorMessage(err)}`);
          this.focusAfterRender([`[data-delete="${id}"]`]);
        },
      });
  }

  /** Po renderze ustawia fokus na pierwszym istniejącym elemencie z listy selektorów. */
  private focusAfterRender(selectors: string[]): void {
    afterNextRender(
      () => {
        const root = this.host.nativeElement;
        for (const selector of selectors) {
          const target = root.querySelector<HTMLElement>(selector);
          if (target) {
            target.focus();
            return;
          }
        }
      },
      { injector: this.injector },
    );
  }

  /** Zmienia parametry w adresie; każda zmiana filtra wraca na 1. stronę. */
  private setQuery(changes: Partial<Record<QueryKey, string | number>>): void {
    const queryParams: Params = { page: null };
    for (const [key, value] of Object.entries(changes)) {
      queryParams[key] = value === '' || value === 1 ? null : value;
    }
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
