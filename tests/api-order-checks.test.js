import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setOrderCheckDeps } from '../shared/anti-troll/server.js';

afterEach(() => {
  setOrderCheckDeps({});
  delete global.fetch;
});

function mockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(key, value) { this.headers[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    end() { return this; }
  };
}

const baseOrder = {
  orderId: 'ORD-TEST-1',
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

describe('api order handlers anti-troll', () => {
  it('manual SINPE/COD reject fake phones and disposable emails', async () => {
    process.env.SINPE_NUMBER = '8000-0000';
    process.env.SINPE_ACCOUNT_NAME = 'Bloom Test';
    process.env.WHATSAPP_NUMBER = '50680000000';
    process.env.ORDER_CHECKS_DNS = 'off';

    const { default: handler } = await import('../api/orders/manual.js');

    let res = mockRes();
    await handler({
      method: 'POST',
      body: { order: { ...baseOrder, telefono: '88888888' }, method: 'sinpe' },
      headers: {},
      socket: {}
    }, res);
    assert.equal(res.statusCode, 400);
    assert.ok(res.body.errors?.telefono);

    res = mockRes();
    await handler({
      method: 'POST',
      body: { order: { ...baseOrder, email: 'x@mailinator.com' }, method: 'cod' },
      headers: {},
      socket: {}
    }, res);
    assert.equal(res.statusCode, 400);
    assert.ok(res.body.errors?.email);
  });

  it('tilopay create-payment rejects bad contact before charging', async () => {
    process.env.ORDER_CHECKS_DNS = 'off';
    const { default: createPayment } = await import('../api/tilopay/create-payment.js');

    const res = mockRes();
    await createPayment({
      method: 'POST',
      body: {
        ...baseOrder,
        telefono: '12345678',
        email: 'ana@gmial.com'
      },
      headers: {},
      socket: {}
    }, res);

    assert.equal(res.statusCode, 400);
    assert.ok(res.body.errors?.telefono || res.body.errors?.email);
    // Must not have attempted Tilopay auth/charge
    assert.equal(res.body.paymentUrl, undefined);
  });
});
