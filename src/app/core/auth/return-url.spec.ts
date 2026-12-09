import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { safeReturnUrl, signInUrlTree } from './return-url';

describe('safeReturnUrl', () => {
  it.each(['/reports', '/reports/r_01?page=4', '/chat?reports=a,b#x', '/'])(
    'przepuszcza ścieżkę wewnętrzną %s',
    (url) => {
      expect(safeReturnUrl(url)).toBe(url);
    },
  );

  it.each([
    ['//evil.com', 'adres bez protokołu'],
    ['/\\evil.com', 'odwrotny ukośnik'],
    ['https://evil.com', 'pełny adres'],
    ['javascript:alert(1)', 'schemat javascript:'],
    ['reports', 'ścieżka względna'],
    ['/reports\n', 'znak sterujący'],
    ['/sign-in?returnUrl=%2Fchat', 'strona logowania (pętla)'],
    ['/register', 'strona rejestracji'],
    ['', 'pusty'],
  ])('odrzuca %j (%s)', (url) => {
    expect(safeReturnUrl(url)).toBeNull();
  });

  it('odrzuca brak wartości i nie-string', () => {
    expect(safeReturnUrl(undefined)).toBeNull();
    expect(safeReturnUrl(null)).toBeNull();
    expect(safeReturnUrl(['/reports'])).toBeNull();
  });
});

describe('signInUrlTree', () => {
  it('dodaje returnUrl tylko dla bezpiecznego adresu', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const router = TestBed.inject(Router);

    expect(router.serializeUrl(signInUrlTree(router, '/reports?q=a b'))).toBe(
      '/sign-in?returnUrl=%2Freports%3Fq%3Da%20b',
    );
    expect(router.serializeUrl(signInUrlTree(router, '//evil.com'))).toBe('/sign-in');
    expect(router.serializeUrl(signInUrlTree(router))).toBe('/sign-in');
  });
});
