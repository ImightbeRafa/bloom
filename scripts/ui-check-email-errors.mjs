/**
 * Local browser check: disposable email stays under the email field after catch,
 * and a valid mocked order still proceeds.
 */
import { chromium } from 'playwright';
import path from 'node:path';

const outDir = '/opt/cursor/artifacts';
const url = 'http://127.0.0.1:4173/#order';

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();

let createPaymentCalls = 0;

await page.route('**/api/tilopay/create-payment', async (route) => {
  const body = route.request().postDataJSON();
  if (String(body.email || '').includes('mailinator.com')) {
    return route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({
        error: 'Invalid fields',
        message: 'Revisá los campos marcados para continuar.',
        errors: { email: 'No aceptamos correos temporales o desechables. Usá tu correo personal.' },
        missingFields: ['email']
      })
    });
  }
  createPaymentCalls += 1;
  return route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      success: true,
      orderId: 'ORD-UI-OK',
      paymentUrl: 'http://127.0.0.1:4173/success.html?mock=1',
      metaEventId: 'ic_test'
    })
  });
});

await page.goto(url, { waitUntil: 'networkidle' });
await page.locator('#order').scrollIntoViewIfNeeded();

await page.fill('#nombre-completo', 'Maria Lopez');
await page.fill('#telefono', '8712-3456');
await page.fill('#email', 'troll@mailinator.com');
await page.selectOption('#provincia', 'San José');
await page.waitForTimeout(100);
await page.selectOption('#canton', 'Central');
await page.fill('#distrito', 'Carmen');
await page.fill('#direccion', 'Casa azul 100m norte');

await page.click('#submit-btn');
await page.waitForTimeout(500);

const emailError = page.locator('[data-field-error="email"]');
const emailErrorVisible = await emailError.isVisible();
const emailErrorText = (await emailError.textContent())?.trim() || '';
const formErrorVisible = await page.locator('#form-error').isVisible();

await page.screenshot({ path: path.join(outDir, 'bloom-email-disposable-error.png') });
console.log('disposable_field_error', emailErrorVisible, emailErrorText);
console.log('form_error_visible', formErrorVisible);

// Valid email should proceed to mocked payment URL
await page.fill('#email', 'maria@gmail.com');
await page.waitForTimeout(200);
const submitEnabled = await page.locator('#submit-btn').isEnabled();
console.log('submit_enabled_before_valid', submitEnabled);
await page.click('#submit-btn');
await page.waitForURL(/success\.html\?mock=1/, { timeout: 8000 }).catch((e) => console.log('nav_wait', e.message));
const landed = /success\.html\?mock=1/.test(page.url());
console.log('valid_order_redirect', landed, page.url(), 'createPaymentCalls', createPaymentCalls);

await context.close();
await browser.close();

const pass = emailErrorVisible
  && /temporales|desechables|correo/i.test(emailErrorText)
  && landed
  && createPaymentCalls >= 1;

console.log(JSON.stringify({ pass, emailErrorVisible, emailErrorText, landed, createPaymentCalls }, null, 2));
process.exit(pass ? 0 : 1);
