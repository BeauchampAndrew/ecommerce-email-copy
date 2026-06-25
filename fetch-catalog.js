#!/usr/bin/env node
/**
 * Fetch a Shopify brand's full product catalog from its public /products.json
 * feed and cache it LOCALLY as JSON — one file per brand. Zero dependencies:
 * pure Node built-ins + global fetch (Node 22 LTS recommended; runs on 18+). No install, no API key.
 *
 * Pairs with brand_guidelines_prompt.txt — pull the catalog, then feed both the
 * catalog and the brand voice profile into a prompt to write on-brand emails.
 *
 * Output: ./catalogs/{slug}.json
 *   {
 *     brand, domain, fetchedAt, productCount,
 *     products: [{ handle, title, productType, vendor, tags, url,
 *                  description, priceMin, priceMax, available, image,
 *                  variants: [{ title, price, available }] }]
 *   }
 *
 * Usage:
 *   node fetch-catalog.js --shop allbirds.com
 *   node fetch-catalog.js --shop https://www.ridge.com --slug ridge
 *   node fetch-catalog.js --shop graza.co --raw   # also dump untouched feed
 *
 * Flags:
 *   --shop <domain>   (required) Shopify store URL or domain (apex or *.myshopify.com)
 *   --slug <name>     (optional) Output filename stem (default: derived from domain)
 *   --out <dir>       (optional) Output directory (default: ./catalogs)
 *   --raw             (optional) Also write {slug}.raw.json with the untouched feed
 */

const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------------------
// Shopify public-feed fetch (self-contained)
// ---------------------------------------------------------------------------

// Browser-like User-Agent — some Shopify stores (via Cloudflare/bot protection)
// block generic UAs. A realistic browser UA gets past most bot detection.
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const FEED_HEADERS = {
  'User-Agent': BROWSER_UA,
  'Accept': 'application/json,text/html,*/*',
  'Accept-Language': 'en-US,en;q=0.9',
};

async function fetchFeedPage(url, attempt = 1) {
  const maxAttempts = 3;
  const res = await fetch(url, { headers: FEED_HEADERS });
  if (res.ok) return res;
  // Retry transient 5xx / 429 with backoff: 500ms, 1s, 2s
  if ((res.status >= 500 || res.status === 429) && attempt < maxAttempts) {
    const delayMs = 500 * Math.pow(2, attempt - 1);
    console.warn(`Feed ${res.status} on attempt ${attempt}, retrying in ${delayMs}ms...`);
    await new Promise((r) => setTimeout(r, delayMs));
    return fetchFeedPage(url, attempt + 1);
  }
  return res;
}

/**
 * Paginate the public /products.json feed. Probes (host, pageSize) combos
 * because some shops 500 on limit=250 but serve limit=50 cleanly, and some
 * only serve the feed on www (apex 404s).
 */
async function fetchAllProductsPublic(storeDomain) {
  const products = [];
  const maxPages = 50; // safety cap

  const candidates = [];
  for (const pageSize of [250, 50]) {
    candidates.push({ host: storeDomain, limit: pageSize });
    if (!storeDomain.startsWith('www.')) {
      candidates.push({ host: `www.${storeDomain}`, limit: pageSize });
    }
  }

  let host = storeDomain;
  let limit = 250;
  let firstRes;
  for (const c of candidates) {
    firstRes = await fetchFeedPage(`https://${c.host}/products.json?limit=${c.limit}&page=1`);
    if (firstRes.ok) { host = c.host; limit = c.limit; break; }
  }
  if (!firstRes || !firstRes.ok) {
    const status = firstRes ? firstRes.status : 'no response';
    throw new Error(`Public feed fetch failed (${status}). Make sure this is a Shopify store.`);
  }

  let page = 1;
  const firstData = await firstRes.json();
  if (Array.isArray(firstData.products)) {
    products.push(...firstData.products);
    page = firstData.products.length === limit ? 2 : maxPages + 1;
  } else {
    page = maxPages + 1;
  }

  while (page <= maxPages) {
    const res = await fetchFeedPage(`https://${host}/products.json?limit=${limit}&page=${page}`);
    if (!res.ok) throw new Error(`Public feed fetch failed (${res.status}).`);
    const data = await res.json();
    if (!Array.isArray(data.products) || data.products.length === 0) break;
    products.push(...data.products);
    if (data.products.length < limit) break;
    page++;
  }

  return products;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function stripHtml(html) {
  if (!html) return '';
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Accepts findwunder.com, https://findwunder.com/, store.myshopify.com, etc. */
function normalizeShopDomain(input) {
  if (!input || typeof input !== 'string') return '';
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
}

// Lowercase first label before the first dot, after stripping www. / .myshopify.com
function deriveSlug(domain) {
  return domain
    .replace(/^www\./, '')
    .replace(/\.myshopify\.com$/, '')
    .split('.')[0]
    .toLowerCase();
}

function toNumber(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeProduct(p, domain) {
  const variants = Array.isArray(p.variants) ? p.variants : [];
  const prices = variants.map((v) => toNumber(v.price)).filter((n) => n !== null);
  const images = Array.isArray(p.images) ? p.images : [];
  return {
    handle: p.handle,
    title: p.title,
    productType: p.product_type || '',
    vendor: p.vendor || '',
    tags: Array.isArray(p.tags) ? p.tags : (p.tags ? String(p.tags).split(',').map((t) => t.trim()) : []),
    url: `https://${domain}/products/${p.handle}`,
    description: stripHtml(p.body_html),
    priceMin: prices.length ? Math.min(...prices) : null,
    priceMax: prices.length ? Math.max(...prices) : null,
    available: variants.some((v) => v.available),
    image: images.length ? images[0].src : null,
    variants: variants.map((v) => ({
      title: v.title,
      price: toNumber(v.price),
      available: !!v.available,
    })),
  };
}

function parseArgs(argv) {
  const args = { raw: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--raw') args.raw = true;
    else if (a === '--shop') args.shop = argv[++i];
    else if (a === '--slug') args.slug = argv[++i];
    else if (a === '--out') args.out = argv[++i];
  }
  return args;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.shop) {
    console.error('Error: --shop <domain> is required.\n  e.g. node fetch-catalog.js --shop allbirds.com');
    process.exit(1);
  }

  const domain = normalizeShopDomain(args.shop);
  if (!domain) {
    console.error(`Error: could not parse a domain from "${args.shop}".`);
    process.exit(1);
  }

  const slug = args.slug || deriveSlug(domain);
  const outDir = args.out || path.join(__dirname, 'catalogs');

  console.log(`Fetching catalog for ${slug} (${domain})...`);
  let rawProducts;
  try {
    rawProducts = await fetchAllProductsPublic(domain);
  } catch (err) {
    console.error(`Fetch failed: ${err.message}`);
    process.exit(1);
  }

  if (!rawProducts.length) {
    console.error(`No products returned for ${domain}. Is it a Shopify store with a public feed?`);
    process.exit(1);
  }

  const catalog = {
    brand: slug,
    domain,
    fetchedAt: new Date().toISOString(),
    productCount: rawProducts.length,
    products: rawProducts.map((p) => normalizeProduct(p, domain)),
  };

  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `${slug}.json`);
  fs.writeFileSync(outPath, JSON.stringify(catalog, null, 2));
  console.log(`Cached ${catalog.productCount} products → ${path.relative(process.cwd(), outPath)}`);

  if (args.raw) {
    const rawPath = path.join(outDir, `${slug}.raw.json`);
    fs.writeFileSync(rawPath, JSON.stringify(rawProducts, null, 2));
    console.log(`Wrote untouched feed → ${path.relative(process.cwd(), rawPath)}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
