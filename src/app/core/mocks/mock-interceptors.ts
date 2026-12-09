import { HttpInterceptorFn } from '@angular/common/http';

/**
 * Build produkcyjny: bez mocków (i bez ich kodu w paczce).
 * W konfiguracji `development` (angular.json → fileReplacements) ten plik jest podmieniany
 * na `mock-interceptors.development.ts`.
 */
export const mockInterceptors: HttpInterceptorFn[] = [];
