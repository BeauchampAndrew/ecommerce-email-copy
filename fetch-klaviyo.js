#!/usr/bin/env node
/**
 * Fetch a brand's SENT email campaigns (and their performance) from YOUR OWN
 * Klaviyo account and cache them LOCALLY as JSON. Zero dependencies: pure Node
 * built-ins + global fetch (Node 22 LTS recommended; runs on 18+). No install.
 * Your API key never leaves your machine — calls go straight to Klaviyo.
 *
 * Pairs with calendar_prompt.txt — pull your campaign history, then feed it
 * (plus your catalog from fetch-catalog.js and your Brand Voice Profile) into
 * the planner prompt to build next month's calendar from what actually worked.
 *
 * Output: ./klaviyo/{slug}.json
 *   {
 *     brand, fetchedAt, monthsBack, channel, hasPerformance, campaignCount,
 *     campaigns: [{
 *       id, name, subject, previewText,
 *       sentAt, sentDate, sentMonth,
 *       audiences: { included: [names], excluded: [names] },
 *       performance: {                       // null if the report was unavailable
 *         delivered, openRate, clickRate, opens, clicks,
 *         revenue, revenuePerRecipient, unsubscribes, spamComplaints
 *       } | null
 *     }]
 *   }
 *
 * Get a private API key: Klaviyo → Settings → API keys → Create Private API Key.
 * Read-only scopes are enough (Campaigns, Lists, Segments, Metrics: Read).
 *
 * Three ways to supply the key (first one found wins):
 *   1. cp .env.example .env, paste your key, then: node fetch-klaviyo.js
 *   2. node fetch-klaviyo.js --key pk_xxxxxxxx
 *   3. KLAVIYO_API_KEY=pk_xxx node fetch-klaviyo.js
 *
 * Usage:
 *   node fetch-klaviyo.js                                 # key from .env
 *   node fetch-klaviyo.js --key pk_xxx --slug allbirds --months 18
 *   node fetch-klaviyo.js --key pk_xxx --no-performance   # skip the values report
 *
 * Flags:
 *   --key <pk_...>        (required) Klaviyo PRIVATE API key. Or set KLAVIYO_API_KEY,
 *                         or put KLAVIYO_API_KEY=pk_xxx in a .env file.
 *   --slug <name>         (optional) Output filename stem (default: "klaviyo").
 *                         Use the same slug as your catalog so the files pair up.
 *   --months <N>          (optional) How far back to pull (default: 12).
 *   --channel <email|sms> (optional) Campaign channel (default: email).
 *   --out <dir>           (optional) Output directory (default: ./klaviyo).
 *   --revision <date>     (optional) Klaviyo API revision (default: 2025-07-15).
 *   --conversion-metric-id <id>  (optional) Force the revenue metric. By default
 *                         the script finds your "Placed Order" metric.
 *   --no-performance      (optional) List campaigns only; skip the values report.
 */

const fs = require('fs');
const path = require('path');

const KLAVIYO_BASE = 'https://a.klaviyo.com';
const DEFAULT_REVISION = '2025-07-15';

// ---------------------------------------------------------------------------
// HTTP (self-contained, with rate-limit + 5xx retry)
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * One Klaviyo request. `path` may be a relative "/api/..." path or a full URL
 * (the pagination `links.next` is a full URL, so this handles both).
 */
async function klFetch(reqPath, ctx, opts = {}, attempt = 1) {
  const maxAttempts = 5;
  const { method = 'GET', body } = opts;
  const url = reqPath.startsWith('http') ? reqPath : `${KLAVIYO_BASE}${reqPath}`;
  const headers = {
    Authorization: `Klaviyo-API-Key ${ctx.key}`,
    revision: ctx.revision,
    accept: 'application/json',
  };
  const fetchOpts = { method, headers };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    fetchOpts.body = JSON.stringify(body);
  }

  const res = await fetch(url, fetchOpts);
  if (res.ok) return res.json();

  // 429: honor Retry-After (seconds). The campaign-values report is heavily
  // rate-limited, so this matters.
  if (res.status === 429 && attempt < maxAttempts) {
    const retryAfter = parseFloat(res.headers.get('retry-after'));
    const waitMs = Math.min((Number.isFinite(retryAfter) ? retryAfter : Math.pow(2, attempt)) * 1000, 30000);
    console.warn(`Rate limited (429). Waiting ${Math.round(waitMs / 1000)}s, retry ${attempt + 1}/${maxAttempts}...`);
    await sleep(waitMs);
    return klFetch(reqPath, ctx, opts, attempt + 1);
  }
  if (res.status >= 500 && attempt < maxAttempts) {
    const waitMs = 500 * Math.pow(2, attempt - 1);
    console.warn(`Server error ${res.status}. Retrying in ${waitMs}ms...`);
    await sleep(waitMs);
    return klFetch(reqPath, ctx, opts, attempt + 1);
  }

  let detail = '';
  try {
    const errBody = await res.json();
    if (errBody && Array.isArray(errBody.errors)) {
      detail = errBody.errors.map((e) => e.detail).filter(Boolean).join('; ');
    }
  } catch (_) { /* non-JSON error body */ }
  throw new Error(`Klaviyo API ${res.status} on ${method} ${reqPath}${detail ? ` — ${detail}` : ''}`);
}

/** Follow links.next, collecting data[] and included[] across all pages. */
async function klPaginate(startPath, ctx) {
  const data = [];
  const included = [];
  let next = startPath;
  let pages = 0;
  const maxPages = 100; // safety cap
  while (next && pages < maxPages) {
    const page = await klFetch(next, ctx);
    if (Array.isArray(page.data)) data.push(...page.data);
    if (Array.isArray(page.included)) included.push(...page.included);
    next = page.links && page.links.next ? page.links.next : null;
    pages++;
  }
  return { data, included };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toNumber(v) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function round(n, places) {
  const f = Math.pow(10, places);
  return Math.round(n * f) / f;
}

const pad2 = (x) => String(x).padStart(2, '0');

// "2025-06-18T00:00:00Z" — for the campaigns scheduled_at filter (must be unquoted).
function isoZ(d) {
  return `${d.toISOString().split('.')[0]}Z`;
}

// "2025-06-18T00:00:00" (no timezone) — the report timeframe wants this shape.
function isoNoTz(d, endOfDay) {
  const t = endOfDay ? '23:59:59' : '00:00:00';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${t}`;
}

function monthsAgo(n) {
  const d = new Date();
  d.setMonth(d.getMonth() - n);
  return d;
}

/**
 * Minimal .env loader (zero-dependency). Reads KEY=VALUE lines from a .env file
 * in the current directory (or next to this script) and puts them on
 * process.env without overwriting anything already set. Lets viewers drop their
 * key in a .env file instead of typing it on the command line.
 */
function loadDotEnv() {
  for (const dir of [process.cwd(), __dirname]) {
    let text;
    try {
      text = fs.readFileSync(path.join(dir, '.env'), 'utf8');
    } catch (_) {
      continue; // no .env here, try the next location
    }
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m) continue; // skips blanks and # comments
      let val = m[2];
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[m[1]] === undefined) process.env[m[1]] = val;
    }
    return; // first .env found wins
  }
}

function parseArgs(argv) {
  const args = { noPerformance: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-performance') args.noPerformance = true;
    else if (a === '--key') args.key = argv[++i];
    else if (a === '--slug') args.slug = argv[++i];
    else if (a === '--months') args.months = parseInt(argv[++i], 10);
    else if (a === '--channel') args.channel = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--revision') args.revision = argv[++i];
    else if (a === '--conversion-metric-id') args.conversionMetricId = argv[++i];
  }
  return args;
}

// ---------------------------------------------------------------------------
// Klaviyo reads
// ---------------------------------------------------------------------------

/** id -> name map for every list and segment (used to label campaign audiences). */
async function fetchAudienceNames(ctx) {
  const map = {};
  for (const [resource, field] of [['lists', 'list'], ['segments', 'segment']]) {
    const { data } = await klPaginate(`/api/${resource}/?fields[${field}]=name`, ctx);
    for (const item of data) {
      map[item.id] = (item.attributes && item.attributes.name) || item.id;
    }
  }
  return map;
}

/** All sent campaigns on `channel` since `sinceDate`, newest first, with subjects. */
async function fetchSentCampaigns(ctx, channel, sinceDate) {
  const filter = [
    `equals(messages.channel,'${channel}')`,
    "equals(status,'Sent')",
    `greater-or-equal(scheduled_at,${isoZ(sinceDate)})`, // datetime must NOT be quoted
  ].join(',');
  const query = [
    `filter=${encodeURIComponent(filter)}`,
    'sort=-scheduled_at',
    `fields[campaign]=${encodeURIComponent('name,status,send_time,scheduled_at,audiences')}`,
    'include=campaign-messages',
    `fields[campaign-message]=${encodeURIComponent('definition')}`,
    'page[size]=100',
  ].join('&');

  const { data, included } = await klPaginate(`/api/campaigns/?${query}`, ctx);

  // Map campaign-message id -> { subject, preview }
  const messages = {};
  for (const inc of included) {
    if (inc.type !== 'campaign-message') continue;
    const content = (inc.attributes && inc.attributes.definition && inc.attributes.definition.content) || {};
    messages[inc.id] = { subject: content.subject || '', preview: content.preview_text || '' };
  }
  return { campaigns: data, messages };
}

/** Find the revenue metric ("Placed Order", Shopify first), or null. */
async function fetchConversionMetricId(ctx) {
  const { data } = await klPaginate('/api/metrics/', ctx);
  let fallback = null;
  for (const m of data) {
    const name = ((m.attributes && m.attributes.name) || '').toLowerCase();
    const integration = (m.attributes && m.attributes.integration && m.attributes.integration.name) || '';
    if (name === 'placed order' && integration === 'Shopify') return m.id;
    if (name === 'placed order' && !fallback) fallback = m.id;
  }
  return fallback;
}

/** campaign_id -> performance object, from the Campaign Values report. */
async function fetchPerformance(ctx, { conversionId, channel, start, end }) {
  const body = {
    data: {
      type: 'campaign-values-report',
      attributes: {
        timeframe: { start: isoNoTz(start, false), end: isoNoTz(end, true) },
        statistics: [
          'delivered', 'opens_unique', 'clicks_unique',
          'conversion_value', 'revenue_per_recipient',
          'unsubscribes', 'spam_complaints',
        ],
        filter: `equals(send_channel,'${channel}')`,
      },
    },
  };
  if (conversionId) body.data.attributes.conversion_metric_id = conversionId;

  const data = await klFetch('/api/campaign-values-reports/', ctx, { method: 'POST', body });
  const results = (data.data && data.data.attributes && data.data.attributes.results) || [];

  const byId = {};
  for (const r of results) {
    const cid = r.groupings && r.groupings.campaign_id;
    if (!cid) continue;
    const s = r.statistics || {};
    const delivered = toNumber(s.delivered);
    const opens = toNumber(s.opens_unique);
    const clicks = toNumber(s.clicks_unique);
    byId[cid] = {
      delivered,
      openRate: delivered ? round(opens / delivered, 4) : null,
      clickRate: delivered ? round(clicks / delivered, 4) : null,
      opens,
      clicks,
      revenue: round(toNumber(s.conversion_value), 2),
      revenuePerRecipient: round(toNumber(s.revenue_per_recipient), 4),
      unsubscribes: toNumber(s.unsubscribes),
      spamComplaints: toNumber(s.spam_complaints),
    };
  }
  return byId;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  loadDotEnv();
  const args = parseArgs(process.argv.slice(2));
  const key = args.key || process.env.KLAVIYO_API_KEY;
  if (!key) {
    console.error('Error: a Klaviyo private API key is required.\n  node fetch-klaviyo.js --key pk_xxxx   (or set KLAVIYO_API_KEY)');
    process.exit(1);
  }
  if (!/^pk_/.test(key)) {
    console.warn('Warning: private API keys usually start with "pk_". Double-check you used the private key, not the public site ID.');
  }

  const ctx = { key, revision: args.revision || DEFAULT_REVISION };
  const slug = args.slug || 'klaviyo';
  const channel = args.channel || 'email';
  const months = Number.isFinite(args.months) && args.months > 0 ? args.months : 12;
  const outDir = args.out || path.join(__dirname, 'klaviyo');

  const start = monthsAgo(months);
  const end = new Date();

  console.log(`Fetching ${channel} campaigns for "${slug}" (last ${months} months)...`);

  // Audience names (best-effort — campaigns still resolve to raw IDs if this fails).
  let nameMap = {};
  try {
    nameMap = await fetchAudienceNames(ctx);
  } catch (err) {
    console.warn(`Could not resolve list/segment names (${err.message}). Audiences will show as IDs.`);
  }

  let campaigns;
  let messages;
  try {
    ({ campaigns, messages } = await fetchSentCampaigns(ctx, channel, start));
  } catch (err) {
    console.error(`Failed to fetch campaigns: ${err.message}`);
    process.exit(1);
  }

  // Performance (best-effort — degrade to campaign list only if it fails).
  let perf = {};
  let hasPerformance = false;
  if (!args.noPerformance) {
    try {
      let conversionId = args.conversionMetricId;
      if (!conversionId) {
        conversionId = await fetchConversionMetricId(ctx);
        if (!conversionId) {
          console.warn('No "Placed Order" metric found. Pulling engagement without revenue.');
        }
      }
      perf = await fetchPerformance(ctx, { conversionId, channel, start, end });
      hasPerformance = true;
    } catch (err) {
      console.warn(`Performance report unavailable (${err.message}). Writing campaign list without metrics.`);
    }
  }

  const records = campaigns.map((c) => {
    const attrs = c.attributes || {};
    const sentAt = attrs.send_time || attrs.scheduled_at || '';
    const aud = attrs.audiences || {};
    const rel = c.relationships && c.relationships['campaign-messages'] && c.relationships['campaign-messages'].data;
    let subject = '';
    let previewText = '';
    if (Array.isArray(rel) && rel.length && messages[rel[0].id]) {
      subject = messages[rel[0].id].subject;
      previewText = messages[rel[0].id].preview;
    }
    return {
      id: c.id,
      name: attrs.name || '',
      subject,
      previewText,
      sentAt,
      sentDate: sentAt ? sentAt.split('T')[0] : '',
      sentMonth: sentAt ? sentAt.slice(0, 7) : '',
      audiences: {
        included: (aud.included || []).map((id) => nameMap[id] || id),
        excluded: (aud.excluded || []).map((id) => nameMap[id] || id),
      },
      performance: perf[c.id] || null,
    };
  });

  records.sort((a, b) => (a.sentAt < b.sentAt ? 1 : a.sentAt > b.sentAt ? -1 : 0));

  const out = {
    brand: slug,
    fetchedAt: new Date().toISOString(),
    monthsBack: months,
    channel,
    hasPerformance,
    campaignCount: records.length,
    campaigns: records,
  };

  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `${slug}.json`);
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));

  const withPerf = records.filter((r) => r.performance).length;
  console.log(`Cached ${records.length} campaigns (${withPerf} with performance) → ${path.relative(process.cwd(), outPath)}`);
  if (!records.length) {
    console.warn('No sent campaigns in the window. Try a larger --months value or a different --channel.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
