/**
 * Shared server-side anti-troll gate for every order-creation path.
 * Touches api/ so VPS deploy restarts the service when this lands.
 */
import { validateOrderContact } from '../../shared/validate.js';
import { runOrderChecks } from '../../shared/anti-troll/server.js';

/**
 * Phone + email syntax, then disposable/MX (fail-open). Turnstile stays off unless keys are set.
 *
 * @returns {Promise<{ ok: true } | { ok: false, status: number, body: object }>}
 */
export async function gateOrderSubmit({ telefono, email, emailRequired = true, turnstileToken, req } = {}) {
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

  const domainChecks = await runOrderChecks({
    email: String(email || '').trim() || undefined,
    turnstileToken,
    req
  });
  if (!domainChecks.ok) return domainChecks;

  return { ok: true };
}
