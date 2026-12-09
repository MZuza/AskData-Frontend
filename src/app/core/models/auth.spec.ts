import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_RULE_MESSAGES,
  isEmailAddress,
  passwordMinLengthText,
  passwordRuleViolations,
} from './auth';

describe('passwordRuleViolations', () => {
  it.each([
    ['Admin123!', []],
    ['Uzytkownik1', []],
    ['abc1', ['minLength']],
    ['abcdef', ['digit']],
    ['ABCDEF1', ['lowercase']],
    ['123456', ['lowercase']],
    ['ąęółść1', ['lowercase']],
    ['', ['minLength', 'digit', 'lowercase']],
  ])('„%s” → %j', (password, violations) => {
    expect(passwordRuleViolations(password)).toEqual(violations);
  });

  it('ma polski komunikat dla każdej reguły', () => {
    expect(PASSWORD_RULE_MESSAGES.minLength).toBe(
      `Hasło musi mieć co najmniej ${passwordMinLengthText(PASSWORD_MIN_LENGTH)}.`,
    );
    expect(Object.keys(PASSWORD_RULE_MESSAGES)).toEqual(['minLength', 'digit', 'lowercase']);
  });
});

describe('isEmailAddress', () => {
  it.each([
    ['admin@admin.com', true],
    ['a@b', true],
    ['admin', false],
    ['@admin.com', false],
    ['admin@', false],
    ['a@b@c.pl', false],
    ['', false],
  ])('„%s” → %s', (email, valid) => {
    expect(isEmailAddress(email)).toBe(valid);
  });
});

describe('passwordMinLengthText', () => {
  it.each([
    [1, '1 znak'],
    [2, '2 znaki'],
    [6, '6 znaków'],
    [12, '12 znaków'],
    [22, '22 znaki'],
  ])('%i → „%s”', (min, text) => {
    expect(passwordMinLengthText(min)).toBe(text);
  });

  it('domyślnie bierze PASSWORD_MIN_LENGTH', () => {
    expect(passwordMinLengthText()).toBe(passwordMinLengthText(PASSWORD_MIN_LENGTH));
  });
});
