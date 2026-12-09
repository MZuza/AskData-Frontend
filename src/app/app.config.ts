import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TitleStrategy, provideRouter, withComponentInputBinding } from '@angular/router';

import { authInterceptor } from './core/auth/auth.interceptor';
import { mockInterceptors } from './core/mocks/mock-interceptors';
import { PageTitleService } from './core/services/page-title.service';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    // Tytuł karty z trasy albo ustawiony przez stronę (np. temat sprawozdania w szczegółach).
    { provide: TitleStrategy, useExisting: PageTitleService },
    // Bez withFetch(): tylko backend XHR raportuje postęp wysyłania plików.
    // Mocki tylko w dev (fileReplacements w angular.json), w produkcji lista jest pusta.
    // Mock udaje backend, więc stoi na końcu – dostaje żądanie już z nagłówkiem Authorization.
    provideHttpClient(withInterceptors([authInterceptor, ...mockInterceptors])),
  ],
};
