import { PASSWORD_RULE_MESSAGES, passwordRuleViolations } from './auth';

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
    expect(PASSWORD_RULE_MESSAGES.minLength).toContain('6');
    expect(Object.keys(PASSWORD_RULE_MESSAGES)).toEqual(['minLength', 'digit', 'lowercase']);
  });
});
