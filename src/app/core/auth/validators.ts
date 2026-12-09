import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

import { isEmailAddress, passwordRuleViolations } from '../models';

/** Format e-maila jak w backendzie (`isEmailAddress`). Puste pole zostawia `Validators.required`. */
export const emailValidator: ValidatorFn = (control) => {
  const value = String(control.value ?? '').trim();
  return !value || isEmailAddress(value) ? null : { email: true };
};

/** Reguły hasła backendu (`passwordRuleViolations`) – błąd `passwordRules` z listą naruszeń. */
export const passwordRulesValidator: ValidatorFn = (control) => {
  const value = String(control.value ?? '');
  if (!value) {
    return null;
  }
  const violations = passwordRuleViolations(value);
  return violations.length ? { passwordRules: violations } : null;
};

/** Walidator grupy: pole `confirm` różne od `password` → `passwordMismatch`. */
export function passwordsMatchValidator(group: AbstractControl): ValidationErrors | null {
  const password = group.get('password')?.value as string | undefined;
  const confirm = group.get('confirm')?.value as string | undefined;
  return confirm && password !== confirm ? { passwordMismatch: true } : null;
}
