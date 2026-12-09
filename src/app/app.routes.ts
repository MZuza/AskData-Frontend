import { Routes } from '@angular/router';

import { authGuard, guestGuard } from './core/auth/auth.guard';

export const routes: Routes = [
  // Publiczne (D3): tylko dla niezalogowanych – zalogowany wraca pod `returnUrl` / na listę.
  {
    path: 'sign-in',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/sign-in/sign-in').then((m) => m.SignIn),
    title: 'Logowanie · AskData',
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/register/register').then((m) => m.Register),
    title: 'Rejestracja · AskData',
  },
  // Cała reszta aplikacji wymaga logowania (D2), także strona 404.
  {
    path: '',
    canActivateChild: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'reports' },
      {
        path: 'reports',
        loadComponent: () => import('./pages/reports/reports').then((m) => m.Reports),
        title: 'Sprawozdania · AskData',
      },
      {
        path: 'reports/:id',
        loadComponent: () =>
          import('./pages/report-detail/report-detail').then((m) => m.ReportDetail),
        title: 'Sprawozdanie · AskData',
      },
      {
        path: 'chat',
        loadComponent: () => import('./pages/chat/chat').then((m) => m.Chat),
        title: 'Czat · AskData',
      },
      {
        path: 'similar',
        loadComponent: () => import('./pages/similar/similar').then((m) => m.Similar),
        title: 'Podobne sprawozdania · AskData',
      },
      {
        path: '**',
        loadComponent: () => import('./pages/not-found/not-found').then((m) => m.NotFound),
        title: 'Nie znaleziono · AskData',
      },
    ],
  },
];
