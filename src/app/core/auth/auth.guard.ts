import { inject } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, Router } from '@angular/router';

import { AuthService } from '../services/auth.service';
import { HOME_PATH, safeReturnUrl, signInUrlTree } from './return-url';

/**
 * Trasy aplikacji (D2): zalogowany przechodzi, niezalogowany trafia na
 * `/sign-in?returnUrl=<docelowy adres>`. Używany jako `canActivateChild` rodzica tras.
 */
export const authGuard: CanActivateFn & CanActivateChildFn = (_route, state) => {
  const router = inject(Router);
  return inject(AuthService).isAuthenticated() || signInUrlTree(router, state.url);
};

/**
 * Logowanie i rejestracja: zalogowany nie ogląda formularza, tylko wraca pod bezpieczny
 * `returnUrl` albo na listę sprawozdań.
 */
export const guestGuard: CanActivateFn = (route) => {
  const router = inject(Router);
  if (!inject(AuthService).isAuthenticated()) {
    return true;
  }
  return router.parseUrl(safeReturnUrl(route.queryParamMap.get('returnUrl')) ?? HOME_PATH);
};
