import { passwordSchema } from '@cpm/shared';
import { translate } from './i18n';

/**
 * Checks a password against the shared policy (D-09) and returns the first broken rule in the
 * active language, or null when the password is valid.
 */
export function passwordIssue(password: string): string | null {
  if (passwordSchema.safeParse(password).success) return null;
  if (password.length < 8) return translate('staff.pwdMin');
  if (password.length > 72) return translate('staff.pwdMax');
  if (!/[A-Za-z]/.test(password)) return translate('staff.pwdLetter');
  return translate('staff.pwdDigit');
}
