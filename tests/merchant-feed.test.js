import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  buildMerchantFeedXml,
  getPurchasableVariants,
  calculateOrder,
  buildProductJsonLd
} from '../shared/catalog.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const publicFeed = path.join(root, 'public', 'feed.xml');
const distFeed = path.join(root, 'dist', 'feed.xml');

function parseItems(xml) {
  const items = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/g;
  let match;
  while ((match = itemRe.exec(xml))) {
    const block = match[1];
    const get = (tag) => {
      const m = block.match(new RegExp(`<g:${tag}>([\\s\\S]*?)</g:${tag}>`));
      return m ? m[1].trim() : null;
    };
    items.push({
      id: get('id'),
      itemGroupId: get('item_group_id'),
      title: get('title'),
      price: get('price'),
      availability: get('availability'),
      link: get('link'),
      imageLink: get('image_link'),
      brand: get('brand')
    });
  }
  return items;
}

describe('merchant feed', () => {
  before(async () => {
    await execFileAsync(process.execPath, ['scripts/generate-merchant-assets.mjs'], { cwd: root });
    await execFileAsync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build'], {
      cwd: root,
      env: { ...process.env }
    });
  });

  it('writes valid RSS 2.0 XML with the Google namespace', async () => {
    const xml = await readFile(distFeed, 'utf8');
    assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    assert.match(xml, /<rss version="2\.0" xmlns:g="http:\/\/base\.google\.com\/ns\/1\.0">/);
    assert.doesNotThrow(() => parseItems(xml));
    // Basic well-formedness: balanced rss/channel
    assert.equal((xml.match(/<rss\b/g) || []).length, 1);
    assert.equal((xml.match(/<\/rss>/g) || []).length, 1);
    assert.equal((xml.match(/<channel>/g) || []).length, 1);
    assert.equal((xml.match(/<\/channel>/g) || []).length, 1);
  });

  it('matches catalog prices and availability for every purchasable variant', async () => {
    const xml = await readFile(distFeed, 'utf8');
    const items = parseItems(xml);
    const variants = getPurchasableVariants();

    assert.equal(items.length, variants.length);
    assert.equal(items.length, 5);

    for (const variant of variants) {
      const item = items.find((row) => row.id === variant.id);
      assert.ok(item, `missing feed item ${variant.id}`);
      assert.equal(item.price, variant.price);
      assert.equal(item.availability, variant.availability);
      assert.equal(item.itemGroupId, variant.itemGroupId);
      assert.equal(item.brand, variant.brand);
      assert.equal(item.link, variant.link);
      assert.equal(item.imageLink, variant.imageLink);

      const qty = Number(variant.id.split('-').pop());
      const computed = calculateOrder(qty);
      assert.equal(item.price, `${computed.total} CRC`);
      assert.equal(item.availability, 'in_stock');
    }
  });

  it('keeps public/feed.xml identical to the catalog builder output', async () => {
    const publicXml = await readFile(publicFeed, 'utf8');
    assert.equal(publicXml, buildMerchantFeedXml());
    await access(path.join(root, 'public', 'sitemap.xml'));
  });

  it('keeps JSON-LD offer prices aligned with the catalog', () => {
    const jsonLd = buildProductJsonLd();
    assert.equal(jsonLd['@type'], 'Product');
    assert.equal(jsonLd.offers.length, 5);
    for (const offer of jsonLd.offers) {
      const qty = Number(String(offer.sku).split('-').pop());
      assert.equal(offer.price, String(calculateOrder(qty).total));
      assert.equal(offer.priceCurrency, 'CRC');
    }
  });
});
