import { Router, UrlTree } from '@angular/router';

export const SIGN_IN_PATH = '/sign-in';
export const REGISTER_PATH = '/register';
/** Dokąd trafia zalogowany użytkownik bez `returnUrl`. */
export const HOME_PATH = '/reports';

/** Strony dla niezalogowanych – powrót na nie po zalogowaniu nie ma sensu (pętla). */
const GUEST_PATHS = [SIGN_IN_PATH, REGISTER_PATH];

/**
 * `returnUrl` z adresu, jeśli to ścieżka wewnątrz aplikacji, inaczej `null` (bez open redirect).
 * Dozwolone tylko adresy zaczynające się od jednego `/`; odrzucane: `//host`, `/\host`
 * (przeglądarki traktują `\` jak `/`), adresy z protokołem, znaki sterujące oraz strony
 * logowania / rejestracji.
 */
export function safeReturnUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) {
    return null;
  }
  if (/[\\\u0000-\u001f\u007f]/.test(url)) {
    return null;
  }
  const path = url.split(/[?#]/)[0];
  if (GUEST_PATHS.some((p) => path === p || path.startsWith(`${p}/`))) {
    return null;
  }
  return url;
}

/** `/sign-in?returnUrl=…` (bez `returnUrl`, gdy adres nie jest bezpieczny). */
export function signInUrlTree(router: Router, returnUrl?: string | null): UrlTree {
  const target = safeReturnUrl(returnUrl);
  return router.createUrlTree([SIGN_IN_PATH], target ? { queryParams: { returnUrl: target } } : {});
}
