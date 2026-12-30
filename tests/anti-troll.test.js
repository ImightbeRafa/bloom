import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { checkCrPhone, isObviousFakePhone } from '../shared/anti-troll/phone.js';
import { isValidEmailSyntax, suggestEmailFix } from '../shared/anti-troll/email.js';
import {
  checkEmail,
  domainAcceptsMail,
  setOrderCheckDeps,
  isDisposableDomain
} from '../shared/anti-troll/server.js';
import { validateOrderContact } from '../shared/validate.js';
import { gateOrderSubmit } from '../api/utils/order-checks.js';

afterEach(() => {
  setOrderCheckDeps({});
});

describe('anti-troll phone', () => {
  it('accepts formatted CR mobiles', () => {
    assert.equal(checkCrPhone('8712-3456').ok, true);
    assert.equal(checkCrPhone('+506 8712 3456').digits, '87123456');
    assert.equal(checkCrPhone('(506) 2222-3333').ok, true);
  });

  it('rejects fake and invalid numbers', () => {
    assert.equal(checkCrPhone('8888-8888').ok, false);
    assert.equal(checkCrPhone('12345678').ok, false);
    assert.equal(isObviousFakePhone('87654321'), true);
    assert.equal(checkCrPhone('88888888').reason, 'fake');
    assert.equal(checkCrPhone('11111111').reason, 'prefix');
    assert.equal(checkCrPhone('91234567').reason, 'prefix');
    assert.equal(checkCrPhone('871234').reason, 'length');
  });
});

describe('anti-troll email', () => {
  it('checks syntax and suggests typos without blocking', () => {
    assert.equal(isValidEmailSyntax('ana@gmail.com'), true);
    assert.equal(isValidEmailSyntax('bad@'), false);
    assert.equal(suggestEmailFix('ana@gmial.com'), 'ana@gmail.com');
    assert.equal(suggestEmailFix('ana@gmail.com'), null);
  });

  it('flags disposable domains from the bundled list', () => {
    assert.equal(isDisposableDomain('mailinator.com'), true);
    assert.equal(isDisposableDomain('gmail.com'), false);
  });
});

describe('anti-troll DNS (mocked)', () => {
  it('accepts domains with MX records', async () => {
    const resolver = {
      resolveMx: async () => [{ exchange: 'mx.example.com', priority: 10 }],
      resolve4: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); },
      resolve6: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); }
    };
    assert.equal(await domainAcceptsMail('example.com', { resolver }), 'ok');
  });

  it('falls back to A records when MX is missing', async () => {
    const resolver = {
      resolveMx: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); },
      resolve4: async () => ['1.2.3.4'],
      resolve6: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); }
    };
    assert.equal(await domainAcceptsMail('a-only.example', { resolver }), 'ok');
  });

  it('treats null MX as missing', async () => {
    const resolver = {
      resolveMx: async () => [{ exchange: '.', priority: 0 }],
      resolve4: async () => ['1.2.3.4'],
      resolve6: async () => []
    };
    assert.equal(await domainAcceptsMail('nullmx.example', { resolver }), 'missing');
  });

  it('returns missing on NXDOMAIN across MX/A/AAAA', async () => {
    const resolver = {
      resolveMx: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); },
      resolve4: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); },
      resolve6: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); }
    };
    assert.equal(await domainAcceptsMail('missing.example', { resolver }), 'missing');
  });

  it('fails open on SERVFAIL / timeout', async () => {
    const resolver = {
      resolveMx: async () => { throw Object.assign(new Error('x'), { code: 'SERVFAIL' }); },
      resolve4: async () => { throw Object.assign(new Error('x'), { code: 'SERVFAIL' }); },
      resolve6: async () => { throw Object.assign(new Error('x'), { code: 'SERVFAIL' }); }
    };
    assert.equal(await domainAcceptsMail('flaky.example', { resolver }), 'unknown');

    const timeoutResolver = {
      resolveMx: () => new Promise(() => {}),
      resolve4: () => new Promise(() => {}),
      resolve6: () => new Promise(() => {})
    };
    assert.equal(await domainAcceptsMail('slow.example', { resolver: timeoutResolver, timeoutMs: 20 }), 'unknown');
  });

  it('checkEmail blocks disposable and missing domains, allows good ones', async () => {
    setOrderCheckDeps({
      resolver: {
        resolveMx: async () => [{ exchange: 'mx.gmail.com', priority: 1 }],
        resolve4: async () => ['1.1.1.1'],
        resolve6: async () => []
      }
    });
    const good = await checkEmail('ana@gmail.com', { resolver: {
      resolveMx: async () => [{ exchange: 'mx.gmail.com', priority: 1 }],
      resolve4: async () => ['1.1.1.1'],
      resolve6: async () => []
    } });
    assert.equal(good.ok, true);

    const disposable = await checkEmail('x@mailinator.com', { skipDns: true });
    assert.equal(disposable.ok, false);
    assert.equal(disposable.reason, 'disposable');

    const missing = await checkEmail('x@no-such-domain.invalid', {
      resolver: {
        resolveMx: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); },
        resolve4: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); },
        resolve6: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); }
      }
    });
    assert.equal(missing.ok, false);
    assert.equal(missing.reason, 'domain');
  });
});

describe('order gate wiring', () => {
  it('blocks bad phone before DNS', async () => {
    const result = await gateOrderSubmit({
      telefono: '88888888',
      email: 'ana@gmail.com',
      req: { headers: {} }
    });
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
    assert.ok(result.body.errors.telefono);
  });

  it('blocks disposable email via gateOrderSubmit (Turnstile never consulted)', async () => {
    process.env.TURNSTILE_SITE_KEY = 'site';
    process.env.TURNSTILE_SECRET = 'secret';
    process.env.ORDER_CHECKS_DNS = 'off';
    const result = await gateOrderSubmit({
      telefono: '87001122',
      email: 'troll@mailinator.com'
    });
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
    assert.ok(result.body.errors.email);
    delete process.env.TURNSTILE_SITE_KEY;
    delete process.env.TURNSTILE_SECRET;
  });

  it('validateOrderContact keeps required-field style errors', () => {
    const bad = validateOrderContact({ telefono: '', email: 'nope' });
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.telefono);
    assert.ok(bad.errors.email);

    const good = validateOrderContact({ telefono: '8700-1122', email: 'ana@outlook.com' });
    assert.equal(good.ok, true);
  });

  it('fails open when DNS is inconclusive and Turnstile is off', async () => {
    setOrderCheckDeps({
      env: {},
      resolver: {
        resolveMx: async () => { throw Object.assign(new Error('x'), { code: 'SERVFAIL' }); },
        resolve4: async () => { throw Object.assign(new Error('x'), { code: 'SERVFAIL' }); },
        resolve6: async () => { throw Object.assign(new Error('x'), { code: 'SERVFAIL' }); }
      }
    });
    const result = await gateOrderSubmit({
      telefono: '87001122',
      email: 'ana@flaky-dns.example',
      req: { headers: {} }
    });
    assert.equal(result.ok, true);
  });
});
