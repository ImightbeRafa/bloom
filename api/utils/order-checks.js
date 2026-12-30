/**
 * Shared server-side anti-troll gate for every order-creation path.
 * Production loads these handlers via scripts/vps-serve.mjs (api/ handlers + dist/).
 * Touching api/ also triggers the VPS service restart on deploy.
 */
import { validateOrderContact } from '../../shared/validate.js';
import { checkEmail, setOrderCheckDeps } from '../../shared/anti-troll/server.js';

export { setOrderCheckDeps };

/**
 * Phone + email syntax, then disposable/MX (fail-open).
 * Turnstile is always skipped — the Bloom checkout has no widget, regardless of env.
 *
 * @returns {Promise<{ ok: true } | { ok: false, status: number, body: object }>}
 */
export async function gateOrderSubmit({ telefono, email, emailRequired = true } = {}) {
  const contact = validateOrderContact({ telefono, email, emailRequired });
  if (!contact.ok) {
    const first = contact.errors.telefono || contact.errors.email || 'Revisá los campos marcados para continuar.';
    return {
      ok: false,
      status: 400,
      body: {
        error: first,
        message: 'Revisá los campos marcados para continuar.',
        errors: contact.errors,
        missingFields: Object.keys(contact.errors),
        emailSuggestion: contact.emailSuggestion || undefined
      }
    };
  }

  const emailValue = String(email || '').trim();
  if (!emailValue) return { ok: true };

  const emailResult = await checkEmail(emailValue, {
    skipDns: process.env.ORDER_CHECKS_DNS === 'off'
  });
  if (!emailResult.ok) {
    return {
      ok: false,
      status: 400,
      body: {
        error: 'Invalid fields',
        message: 'Revisá los campos marcados para continuar.',
        errors: { email: emailResult.message },
        missingFields: ['email']
      }
    };
  }

  return { ok: true };
}
