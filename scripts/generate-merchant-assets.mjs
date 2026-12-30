/**
 * Writes Merchant feed + sitemap into the Vite public dir (copied to dist on build).
 * Source of truth: shared/catalog.js (same pricing the checkout uses).
 *
 * Usage: node scripts/generate-merchant-assets.mjs [outDir]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMerchantFeedXml, buildSitemapXml } from '../shared/catalog.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(process.argv[2] || path.join(__dirname, '../public'));

await mkdir(outDir, { recursive: true });
const feedPath = path.join(outDir, 'feed.xml');
const sitemapPath = path.join(outDir, 'sitemap.xml');

await writeFile(feedPath, buildMerchantFeedXml(), 'utf8');
await writeFile(sitemapPath, buildSitemapXml(), 'utf8');

console.log(`Wrote ${feedPath}`);
console.log(`Wrote ${sitemapPath}`);
