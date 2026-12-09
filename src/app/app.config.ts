import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';

import { mockInterceptors } from './core/mocks/mock-interceptors';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    // Bez withFetch(): tylko backend XHR raportuje postęp wysyłania plików.
    // Mocki tylko w dev (fileReplacements w angular.json), w produkcji lista jest pusta.
    provideHttpClient(withInterceptors(mockInterceptors)),
  ],
};
