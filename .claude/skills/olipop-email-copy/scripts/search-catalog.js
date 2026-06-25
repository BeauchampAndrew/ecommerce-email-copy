#!/usr/bin/env node
/**
 * Search the cached OLIPOP product catalog so an email gets written from REAL
 * product copy (titles, on-site descriptions, prices, URLs) instead of invented
 * flavor notes or specs.
 *
 * Self-locating: by default it reads catalogs/olipop.json relative to the repo
 * root (three levels up from this script), so it works no matter what the
 * current working directory is. Override with --catalog <path>.
 *
 * Usage:
 *   node search-catalog.js cola                      # keyword search
 *   node search-catalog.js "strawberry vanilla"      # multi-term (ranked by hits)
 *   node search-catalog.js --type "9g Fiber"         # everything in a product line
 *   node search-catalog.js                           # overview: all drinks by line
 *   node search-catalog.js cherry --json             # full product objects
 *
 * Flags:
 *   --type <productType>   Filter to one product type (e.g. "9g Fiber", "6g Fiber", "Mixed Pack")
 *   --limit <n>            Max results (default 10)
 *   --all                  Include merch / gift cards (default: drinks only)
 *   --json                 Print full matched product objects as JSON
 *   --list                 Print titles only
 *   --catalog <path>       Override catalog file location
 */

const fs = require('fs');
const path = require('path');

const DRINK_TYPES = new Set(['9g Fiber', '6g Fiber', 'Mixed Pack']);

function parseArgs(argv) {
  const args = { terms: [], limit: 10 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--type') args.type = argv[++i];
    else if (a === '--limit') args.limit = parseInt(argv[++i], 10) || 10;
    else if (a === '--catalog') args.catalog = argv[++i];
    else if (a === '--all') args.all = true;
    else if (a === '--json') args.json = true;
    else if (a === '--list') args.list = true;
    else args.terms.push(a);
  }
  return args;
}

function loadCatalog(override) {
  const candidate = override
    ? path.resolve(override)
    : path.join(__dirname, '..', '..', '..', '..', 'catalogs', 'olipop.json');
  if (!fs.existsSync(candidate)) {
    console.error(
      `Catalog not found at ${candidate}\n` +
        `Run the fetcher first:  node fetch-catalog.js --shop drinkolipop.com --slug olipop\n` +
        `Or pass --catalog <path>.`
    );
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(candidate, 'utf8'));
}

// Relevance = number of query terms that appear in the product's searchable text.
function score(product, terms) {
  const hay = [
    product.title,
    product.description,
    product.productType,
    (product.tags || []).join(' '),
    product.handle,
  ]
    .join(' ')
    .toLowerCase();
  let hits = 0;
  for (const t of terms) if (hay.includes(t)) hits++;
  return hits;
}

function compact(p) {
  return {
    title: p.title,
    productType: p.productType,
    price: p.priceMin,
    available: p.available,
    url: p.url,
    description: p.description,
    variants: (p.variants || []).map((v) => v.title),
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const catalog = loadCatalog(args.catalog);
  let products = catalog.products || [];

  if (!args.all) products = products.filter((p) => DRINK_TYPES.has(p.productType));
  if (args.type) products = products.filter((p) => p.productType === args.type);

  const terms = args.terms.map((t) => t.toLowerCase());

  let results;
  if (terms.length === 0) {
    // No query: return an overview so the writer knows the full lineup.
    results = products;
  } else {
    results = products
      .map((p) => ({ p, s: score(p, terms) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.p);
  }

  results = results.slice(0, args.limit);

  if (!results.length) {
    console.log(`No matches for "${args.terms.join(' ')}". Try a flavor word, or run with no query for the full lineup.`);
    return;
  }

  if (args.json) {
    console.log(JSON.stringify(results.map(compact), null, 2));
    return;
  }
  if (args.list) {
    results.forEach((p) => console.log(`${p.title}  [${p.productType}]`));
    return;
  }

  results.forEach((p) => {
    console.log(`\n${p.title}  [${p.productType}]  $${p.priceMin}${p.available ? '' : '  (sold out)'}`);
    console.log(p.url);
    console.log(p.description);
    if (p.variants && p.variants.length) {
      console.log(`Sizes: ${p.variants.map((v) => v.title).join(', ')}`);
    }
  });
  console.log(`\n(${results.length} shown${catalog.fetchedAt ? `; catalog fetched ${catalog.fetchedAt.slice(0, 10)}` : ''})`);
}

main();
