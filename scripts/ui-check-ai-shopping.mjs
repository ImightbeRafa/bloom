import { chromium } from 'playwright';
import path from 'node:path';

const outDir = '/opt/cursor/artifacts';
const url = 'http://127.0.0.1:4173/#order';

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  recordVideo: { dir: outDir, size: { width: 1280, height: 900 } }
});
const page = await context.newPage();

await page.goto(url, { waitUntil: 'networkidle' });
await page.locator('#order').scrollIntoViewIfNeeded();

const label = page.locator('label[for="comentarios"]');
const labelText = (await label.textContent())?.trim();
const labelOk = labelText === 'Comentarios para la entrega';
console.log('comments_label', labelOk, labelText);

await page.locator('label[for="comentarios"]').scrollIntoViewIfNeeded();
await page.screenshot({
  path: path.join(outDir, 'bloom-comments-label.png'),
  fullPage: false
});

const savingsRow = page.locator('#summary-savings-row');
const qtyMinus = page.locator('#qty-minus');
const qtyPlus = page.locator('#qty-plus');
const total = page.locator('#summary-total');

await page.locator('.checkout-summary').scrollIntoViewIfNeeded();
const visibleAt2 = await savingsRow.isVisible();
const totalAt2 = (await total.textContent())?.trim();
console.log('savings_visible_qty2', visibleAt2, 'total', totalAt2);
await page.screenshot({ path: path.join(outDir, 'bloom-savings-qty2.png') });

await qtyMinus.click();
await page.waitForTimeout(300);
const visibleAt1 = await savingsRow.isVisible();
const hiddenAttr = await savingsRow.getAttribute('hidden');
const totalAt1 = (await total.textContent())?.trim();
console.log('savings_visible_qty1', visibleAt1, 'hidden_attr', hiddenAttr, 'total', totalAt1);
await page.screenshot({ path: path.join(outDir, 'bloom-savings-qty1-hidden.png') });

await qtyPlus.click();
await page.waitForTimeout(300);
const visibleBack = await savingsRow.isVisible();
console.log('savings_visible_back_to_2', visibleBack);
await page.screenshot({ path: path.join(outDir, 'bloom-savings-qty2-restored.png') });

const videoPath = await page.video()?.path();
await context.close();
await browser.close();

const pass = labelOk && visibleAt2 && !visibleAt1 && visibleBack && /8\s*900/.test(totalAt1 || '');
console.log(JSON.stringify({
  pass,
  labelOk,
  visibleAt2,
  visibleAt1,
  visibleBack,
  totalAt1,
  videoPath
}, null, 2));
process.exit(pass ? 0 : 1);
