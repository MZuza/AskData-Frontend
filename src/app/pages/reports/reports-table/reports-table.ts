import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { Report } from '../../../core/models';
import { StatusBadge } from '../../../shared/status-badge/status-badge';

/** Tabela sprawozdań z usuwaniem potwierdzanym w wierszu. */
@Component({
  selector: 'app-reports-table',
  imports: [DatePipe, RouterLink, StatusBadge],
  templateUrl: './reports-table.html',
  styleUrl: './reports-table.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReportsTable {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly reports = input.required<Report[]>();
  /** Id sprawozdania, którego usuwanie jest w toku. */
  readonly deletingId = input<string | null>(null);
  readonly remove = output<string>();

  /** Wiersz, w którym pytamy „Usunąć?”. */
  protected readonly confirmingId = signal<string | null>(null);

  // Przyciski są podmieniane przez @if, więc po każdej zmianie przenosimy fokus ręcznie
  // (inaczej spada na <body> – problem dla klawiatury i czytników ekranu). W trakcie usuwania
  // „Usuń” ma aria-disabled zamiast disabled – wyłączony przycisk też gubi fokus. Fokus po
  // usunięciu (wiersz znika) przenosi strona listy.

  protected askRemove(id: string): void {
    this.confirmingId.set(id);
    this.focusAfterRender(`[data-cancel="${id}"]`);
  }

  protected cancelRemove(id: string): void {
    this.confirmingId.set(null);
    this.focusAfterRender(`[data-delete="${id}"]`);
  }

  protected confirmRemove(id: string): void {
    this.confirmingId.set(null);
    this.focusAfterRender(`[data-delete="${id}"]`);
    this.remove.emit(id);
  }

  private focusAfterRender(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
