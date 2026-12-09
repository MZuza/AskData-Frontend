import { encodeJwt, jwt } from '../testing/fixtures';
import { decodeJwtPayload, localExpiresAt } from './jwt';

describe('jwt', () => {
  const now = 1_800_000_000_000;
  const serverNow = now / 1000 - 3600; // zegar klienta spieszy się o godzinę

  it('decodeJwtPayload czyta payload base64url (także znaki spoza ASCII)', () => {
    const token = encodeJwt({ sub: 'u1', email: 'żółw@uczelnia.pl', exp: 10 });
    expect(decodeJwtPayload(token)).toEqual({ sub: 'u1', email: 'żółw@uczelnia.pl', exp: 10 });
  });

  it.each([
    ['token mocka', 'mock.u1.1764072000.1'],
    ['pusty', ''],
    ['payload nie-JSON', 'a.bm9wZQ.c'],
    ['payload nie-obiekt', `a.${btoa('42')}.c`],
  ])('decodeJwtPayload zwraca null dla: %s', (_, token) => {
    expect(decodeJwtPayload(token)).toBeNull();
  });

  it('liczy termin z długości ważności (exp − nbf), nie z zegara serwera', () => {
    const token = jwt({
      accessToken: encodeJwt({ nbf: serverNow, exp: serverNow + 3600 }),
      expiresAt: serverNow + 3600,
    });
    expect(localExpiresAt(token, now)).toBe(now + 3600_000);
  });

  it('bez nbf używa iat i expiresAt', () => {
    const token = jwt({ accessToken: encodeJwt({ iat: serverNow }), expiresAt: serverNow + 600 });
    expect(localExpiresAt(token, now)).toBe(now + 600_000);
  });

  it('token nie do odczytania albo bez czasu wydania → expiresAt', () => {
    expect(localExpiresAt(jwt({ accessToken: 'mock.u1.5.1', expiresAt: 5 }), now)).toBe(5000);
    expect(localExpiresAt(jwt({ accessToken: encodeJwt({ exp: 9 }), expiresAt: 9 }), now)).toBe(
      9000,
    );
  });
});
