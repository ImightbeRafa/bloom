/**
 * Preload for vps-order-smoke: mock Tilopay / Betsy / Resend / Meta outbound calls.
 */
const originalFetch = globalThis.fetch;

globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (url.includes('tilopay.test') && url.includes('/login')) {
    return Response.json({ access_token: 'tok' });
  }
  if (url.includes('tilopay.test') && url.includes('/processPayment')) {
    return Response.json({ urlPaymentForm: 'https://pay.test/form', transaction_id: 'tx-vps' });
  }
  if (url.includes('betsy.test') || url.includes('api.resend.com') || url.includes('graph.facebook.com')) {
    return Response.json({ id: 'ok', events_received: 1 });
  }
  if (typeof originalFetch === 'function') return originalFetch(input, init);
  return new Response('not mocked', { status: 500 });
};
