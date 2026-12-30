/**
 * Shared contact-field validation for browser + server.
 * Domain / disposable / MX checks stay in anti-troll/server.js (server only).
 */
import { checkCrPhone } from './anti-troll/phone.js';
import { isValidEmailSyntax, suggestEmailFix } from './anti-troll/email.js';

export const CONTACT_MESSAGES = {
  emailSyntax: 'Revisá el correo, parece incompleto o mal escrito.'
};

/**
 * Validates phone (always) and email syntax when present / required.
 * Does not call DNS — use runOrderChecks on the server for domain checks.
 *
 * @returns {{
 *   ok: boolean,
 *   errors: Record<string, string>,
 *   emailSuggestion: string|null,
 *   phoneDigits?: string
 * }}
 */
export function validateOrderContact({ telefono, email, emailRequired = true } = {}) {
  const errors = {};
  const phone = checkCrPhone(telefono);
  if (!phone.ok) errors.telefono = phone.message;

  const emailValue = String(email ?? '').trim();
  if (emailRequired || emailValue) {
    if (!isValidEmailSyntax(emailValue)) {
      errors.email = CONTACT_MESSAGES.emailSyntax;
    }
  }

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    emailSuggestion: suggestEmailFix(emailValue),
    phoneDigits: phone.ok ? phone.digits : undefined
  };
}

export { checkCrPhone, isValidEmailSyntax, suggestEmailFix };
