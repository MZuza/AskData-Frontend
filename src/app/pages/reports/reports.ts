import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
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

  protected readonly actionError = signal<string | null>(null);
  protected readonly deletingId = signal<string | null>(null);

  private readonly reload$ = new Subject<void>();
  private readonly search$ = new Subject<string>();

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
    merge(toObservable(this.filters), reload$.pipe(map(() => this.filters())))
      .pipe(
        switchMap((filters) =>
          concat(
            this.service.load(filters).pipe(catchError(() => EMPTY)),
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
          ),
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
      .subscribe((q) => this.setQuery({ q }));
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
    this.actionError.set(null);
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
          this.reload();
          this.service.loadGroups().subscribe({ error: () => undefined });
        },
        error: (err: unknown) =>
          this.actionError.set(`Nie udało się usunąć sprawozdania. ${errorMessage(err)}`),
      });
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
