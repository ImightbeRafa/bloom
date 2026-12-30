/**
 * Smoke both production order handlers through scripts/vps-serve.mjs
 * (the VPS runtime: api/ handlers + dist/), with all outbound calls mocked.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const PORT = 4317;

process.env.ORDER_CHECKS_DNS = 'off';
process.env.RESEND_API_KEY = 'test';
process.env.ORDER_NOTIFICATION_EMAIL = 'ops@example.com';
process.env.BETSY_API_KEY = 'test';
process.env.BETSY_API_URL = 'https://betsy.test/orders';
process.env.META_PIXEL_ID = '123';
process.env.META_CAPI_ACCESS_TOKEN = 'token';
process.env.SINPE_NUMBER = '8000-0000';
process.env.SINPE_ACCOUNT_NAME = 'Bloom Test Account';
process.env.WHATSAPP_NUMBER = '50680000000';
process.env.TILOPAY_BASE_URL = 'https://tilopay.test/api/v1';
process.env.TILOPAY_API_KEY = 'api-key';
process.env.TILOPAY_USER = 'user';
process.env.TILOPAY_PASSWORD = 'pass';
process.env.TILOPAY_WEBHOOK_SECRET = 'secret';
process.env.ORDER_DATA_SECRET = 'secret';
process.env.APP_URL = 'https://bloomcr.shopping';
process.env.PORT = String(PORT);
process.env.APP_DIR = root;
process.env.STATIC_DIR = 'dist';

const child = spawn(process.execPath, ['--import', path.join(__dirname, 'vps-smoke-mock-fetch.mjs'), path.join(__dirname, 'vps-serve.mjs')], {
  cwd: root,
  env: process.env,
  stdio: ['ignore', 'pipe', 'pipe']
});

let ready = false;
child.stdout.on('data', (buf) => {
  const text = buf.toString();
  if (text.includes('listening')) ready = true;
  process.stdout.write(`[vps-serve] ${text}`);
});
child.stderr.on('data', (buf) => process.stderr.write(`[vps-serve:err] ${buf}`));

function stop() {
  if (!child.killed) child.kill('SIGTERM');
}

process.on('exit', stop);
process.on('SIGINT', () => { stop(); process.exit(1); });

const baseOrder = {
  orderId: 'ORD-VPS-1',
  nombre: 'Maria',
  apellido: 'Lopez',
  telefono: '87123456',
  email: 'maria@example.com',
  provincia: 'San Jose',
  canton: 'Central',
  distrito: 'Carmen',
  direccion: 'Casa azul',
  cantidad: 2
};

async function waitReady() {
  for (let i = 0; i < 40; i += 1) {
    if (ready) return;
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/healthz`);
      if (res.ok) { ready = true; return; }
    } catch { /* retry */ }
    await delay(100);
  }
  throw new Error('vps-serve did not become ready');
}

async function post(pathname, body) {
  const res = await fetch(`http://127.0.0.1:${PORT}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

try {
  await waitReady();

  const sinpe = await post('/api/orders/manual', {
    order: baseOrder,
    method: 'sinpe',
    eventId: 'lead_ORD-VPS-1_sinpe'
  });
  console.log('vps sinpe', sinpe.status, sinpe.json.ok, sinpe.json.orderId);
  if (sinpe.status !== 200 || !sinpe.json.ok) throw new Error('SINPE via vps-serve failed');

  const card = await post('/api/tilopay/create-payment', {
    ...baseOrder,
    orderId: undefined
  });
  console.log('vps card', card.status, card.json.success, Boolean(card.json.paymentUrl));
  if (card.status !== 200 || !card.json.success || !card.json.paymentUrl) {
    throw new Error(`card via vps-serve failed: ${JSON.stringify(card.json)}`);
  }

  const badEmail = await post('/api/orders/manual', {
    order: { ...baseOrder, email: 'troll@mailinator.com' },
    method: 'cod'
  });
  console.log('vps disposable', badEmail.status, badEmail.json.errors?.email ? 'blocked' : badEmail.json);
  if (badEmail.status !== 400 || !badEmail.json.errors?.email) {
    throw new Error('disposable email should be blocked via vps-serve');
  }

  console.log('vps-order-smoke OK');
  stop();
  process.exit(0);
} catch (err) {
  console.error(err);
  stop();
  process.exit(1);
}
