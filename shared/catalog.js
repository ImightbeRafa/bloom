/**
 * Single source of truth for Bloom catalog, pricing and stock.
 * Used by the storefront, API pricing and the Merchant feed generator.
 */

export const CANONICAL_HOST = 'https://www.bloomcr.shopping';

export const UNIT_PRICE = 5900;
export const TWO_PACK_PRICE = 11900;
export const PROMO_THRESHOLD = 2;
export const SHIPPING_COST = 3000;
export const PATCHES_PER_PACKAGE = 9;
export const MAX_QTY = 5;

/** Promo totals (shipping included) keyed by package quantity. */
export const PROMO_TOTALS = {
  2: 11900,
  3: 15900,
  4: 18900,
  5: 21900
};

export const PRODUCT = {
  id: 'bloom-patch',
  title: 'Bloom Dermal Micro-Infusion Patch',
  description:
    'Parche de micro-agujas para acne con acido hialuronico. Micro-infusion nocturna para una piel calmada, clara y radiante al despertar. Cada paquete trae 9 parches individuales.',
  brand: 'Bloom',
  linkPath: '/#order',
  imagePath: '/images/product-gallery-3.webp',
  /** No live inventory system — purchasable quantities are treated as in stock. */
  availability: 'in_stock'
};

/**
 * Server-trusted order totals. Matches historical api/utils/order.js behaviour.
 * @param {number|string} qty
 */
export function calculateOrder(qty) {
  const quantity = Math.max(1, Math.min(MAX_QTY, parseInt(qty, 10) || 1));
  const promoTotal = PROMO_TOTALS[quantity];
  const shipping = promoTotal ? 0 : SHIPPING_COST;
  const subtotal = promoTotal || UNIT_PRICE * quantity;
  return {
    quantity,
    subtotal,
    shipping,
    total: subtotal + shipping,
    packageCount: quantity,
    patchCount: quantity * PATCHES_PER_PACKAGE
  };
}

/**
 * Storefront summary helper (includes savings vs regular unit+shipping pricing).
 * @param {number|string} qty
 */
export function calculateOrderSummary(qty) {
  const base = calculateOrder(qty);
  const regularTotal = UNIT_PRICE * base.quantity + SHIPPING_COST;
  const saved = Math.max(0, regularTotal - base.total);
  return { ...base, saved, regularTotal };
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function absoluteUrl(path) {
  if (!path) return CANONICAL_HOST;
  if (/^https?:\/\//i.test(path)) return path;
  return `${CANONICAL_HOST}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * One purchasable row per package quantity (1–5). Prices match checkout totals (CRC).
 */
export function getPurchasableVariants() {
  const variants = [];
  for (let qty = 1; qty <= MAX_QTY; qty += 1) {
    const { total, patchCount } = calculateOrder(qty);
    const sizeLabel = qty === 1
      ? `1 paquete (${PATCHES_PER_PACKAGE} parches)`
      : `${qty} paquetes (${patchCount} parches)`;
    const title = qty === 1
      ? PRODUCT.title
      : `${PRODUCT.title} — ${qty} paquetes`;

    variants.push({
      id: `${PRODUCT.id}-${qty}`,
      itemGroupId: PRODUCT.id,
      title,
      description: PRODUCT.description,
      link: absoluteUrl(PRODUCT.linkPath),
      imageLink: absoluteUrl(PRODUCT.imagePath),
      availability: PRODUCT.availability,
      price: `${total} CRC`,
      priceAmount: total,
      brand: PRODUCT.brand,
      size: sizeLabel
    });
  }
  return variants;
}

/** Google Merchant Center RSS 2.0 feed (namespace http://base.google.com/ns/1.0). */
export function buildMerchantFeedXml() {
  const variants = getPurchasableVariants();
  const items = variants.map((v) => `    <item>
      <g:id>${escapeXml(v.id)}</g:id>
      <g:item_group_id>${escapeXml(v.itemGroupId)}</g:item_group_id>
      <g:title>${escapeXml(v.title)}</g:title>
      <g:description>${escapeXml(v.description)}</g:description>
      <g:link>${escapeXml(v.link)}</g:link>
      <g:image_link>${escapeXml(v.imageLink)}</g:image_link>
      <g:availability>${escapeXml(v.availability)}</g:availability>
      <g:price>${escapeXml(v.price)}</g:price>
      <g:brand>${escapeXml(v.brand)}</g:brand>
      <g:size>${escapeXml(v.size)}</g:size>
      <g:condition>new</g:condition>
    </item>`).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>${escapeXml(PRODUCT.brand)} product feed</title>
    <link>${escapeXml(CANONICAL_HOST)}/</link>
    <description>${escapeXml(PRODUCT.title)} — feed de productos</description>
${items}
  </channel>
</rss>
`;
}

export function buildSitemapXml() {
  const today = new Date().toISOString().slice(0, 10);
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${escapeXml(CANONICAL_HOST)}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${escapeXml(CANONICAL_HOST)}/#order</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.9</priority>
  </url>
  <url>
    <loc>${escapeXml(CANONICAL_HOST)}/feed.xml</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.5</priority>
  </url>
</urlset>
`;
}

/** schema.org Product with Offer rows in CRC for the initial HTML. */
export function buildProductJsonLd() {
  const variants = getPurchasableVariants();
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: PRODUCT.title,
    description: PRODUCT.description,
    image: absoluteUrl(PRODUCT.imagePath),
    sku: PRODUCT.id,
    brand: {
      '@type': 'Brand',
      name: PRODUCT.brand
    },
    offers: variants.map((v) => ({
      '@type': 'Offer',
      sku: v.id,
      url: v.link,
      priceCurrency: 'CRC',
      price: String(v.priceAmount),
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition'
    }))
  };
}
