import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import {
  ActivatedRoute,
  ActivatedRouteSnapshot,
  Params,
  Route,
  RouterStateSnapshot,
  TitleStrategy,
} from '@angular/router';

interface CustomTitle {
  route: Route | null;
  params: Params;
  title: string;
}

/**
 * Tytuł karty: z `title` trasy, chyba że strona ustawiła własny (np. temat sprawozdania).
 * Własny tytuł zostaje, dopóki zmieniają się tylko query params (`?page=N`), i znika po przejściu
 * na inną trasę albo inne parametry ścieżki. Podpięty w `app.config.ts` jako `TitleStrategy`.
 */
@Injectable({ providedIn: 'root' })
export class PageTitleService extends TitleStrategy {
  private readonly title = inject(Title);
  private custom: CustomTitle | null = null;

  override updateTitle(state: RouterStateSnapshot): void {
    if (this.custom && !matches(this.custom, leaf(state.root))) {
      this.custom = null;
    }
    const title = this.custom?.title ?? this.buildTitle(state);
    if (title !== undefined) {
      this.title.setTitle(title);
    }
  }

  /** Ustawia tytuł karty dla trasy, na której jest strona (`ActivatedRoute` komponentu). */
  setForRoute(route: ActivatedRoute, title: string): void {
    const { routeConfig, params } = route.snapshot;
    this.custom = { route: routeConfig, params, title };
    this.title.setTitle(title);
  }
}

function leaf(snapshot: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
  let current = snapshot;
  while (current.firstChild) {
    current = current.firstChild;
  }
  return current;
}

function matches(custom: CustomTitle, snapshot: ActivatedRouteSnapshot): boolean {
  const keys = Object.keys(snapshot.params);
  return (
    custom.route === snapshot.routeConfig &&
    keys.length === Object.keys(custom.params).length &&
    keys.every((key) => snapshot.params[key] === custom.params[key])
  );
}
