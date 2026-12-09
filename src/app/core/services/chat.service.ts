import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { EMPTY, Observable, Subject, defer, finalize, takeUntil, tap } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  ChatContext,
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ChatRole,
  Source,
  errorMessage,
} from '../models';

/** Rozmowa ze sprawozdaniami: historia wiadomości w signals + wysyłanie pytań. */
@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/chat`;

  private readonly _messages = signal<ChatMessage[]>([]);
  private readonly _pending = signal(false);
  private readonly _error = signal<string | null>(null);
  private conversationId: string | null = null;
  private readonly reset$ = new Subject<void>();
  private nextId = 0;

  readonly messages = this._messages.asReadonly();
  /** Czy czekamy na odpowiedź modelu. */
  readonly pending = this._pending.asReadonly();
  readonly error = this._error.asReadonly();

  /**
   * Dodaje pytanie do historii od razu, a odpowiedź – gdy przyjdzie.
   * Puste pytanie i pytanie zadane, gdy poprzednie wciąż czeka na odpowiedź, są ignorowane
   * (inaczej dwa szybkie pytania utworzyłyby dwie rozmowy po stronie backendu).
   */
  send(question: string, context: ChatContext = {}): Observable<ChatResponse> {
    return defer(() => {
      const text = question.trim();
      if (!text || this._pending()) {
        return EMPTY;
      }

      this.append('user', text, []);
      this._pending.set(true);
      this._error.set(null);

      // Pusta lista / brak grupy = „wszystkie sprawozdania” – wtedy nie wysyłamy pola wcale.
      const body: ChatRequest = {
        question: text,
        conversationId: this.conversationId,
        ...(context.reportIds?.length ? { reportIds: context.reportIds } : {}),
        ...(context.group ? { group: context.group } : {}),
      };

      return this.http.post<ChatResponse>(this.url, body).pipe(
        // reset() przerywa żądanie – spóźniona odpowiedź nie trafi do nowej rozmowy.
        takeUntil(this.reset$),
        tap({
          next: (res) => {
            this.conversationId = res.conversationId;
            this.append('assistant', res.answer, res.sources);
          },
          error: (err: unknown) => this._error.set(errorMessage(err)),
        }),
        finalize(() => this._pending.set(false)),
      );
    });
  }

  /** Zaczyna nową rozmowę i anuluje trwające pytanie. */
  reset(): void {
    this.reset$.next();
    this._messages.set([]);
    this._error.set(null);
    this._pending.set(false);
    this.conversationId = null;
  }

  private append(role: ChatRole, content: string, sources: Source[]): void {
    const message: ChatMessage = {
      // Unikalne także po odtworzeniu historii z sessionStorage (etap 5).
      id: `m-${Date.now().toString(36)}-${++this.nextId}`,
      role,
      content,
      sources,
      createdAt: new Date().toISOString(),
    };
    this._messages.update((list) => [...list, message]);
  }
}
