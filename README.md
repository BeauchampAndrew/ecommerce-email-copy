# Writing ecommerce email copy with AI

A small, self-contained workflow for planning and writing on-brand ecommerce
marketing emails. Two zero-dependency Node scripts pull your real data; three
prompts turn that data into a brand voice profile, a monthly calendar, and
finished email copy. No accounts, no installs, no API keys except your own
Klaviyo key (which never leaves your machine).

## The pieces

| File | What it does |
|------|--------------|
| `fetch-catalog.js` | Pulls a Shopify store's full product catalog from its public feed into `catalogs/<slug>.json`. |
| `brand_guidelines_prompt.txt` | Reverse-engineers a reusable **Brand Voice Profile** from a store's own copy. |
| `fetch-klaviyo.js` | Pulls your sent email campaigns and their performance from **your own** Klaviyo account into `klaviyo/<slug>.json`. |
| `calendar_prompt.txt` | Plans next month's campaign **calendar** from your history, and writes a brief per send. |
| `writing_prompt.txt` | Copywriting foundations for turning a single brief into finished email copy. |

## The flow

```
fetch-catalog.js ─┐
                  ├─→ calendar_prompt.txt ─→ (a brief per send) ─→ writing_prompt.txt ─→ email copy
fetch-klaviyo.js ─┤
brand voice ──────┘
```

## Try it now

The `samples/` folder has an example built around Olipop (a real public brand,
used only as a demo). Fetch the catalog with one command (no key needed), then
paste `calendar_prompt.txt` into your AI chat with the Olipop voice profile and
campaign history from `samples/`, and you'll get a full monthly calendar in one
shot. See [`samples/README.md`](samples/README.md). Note the campaign history
there is synthetic demo data, not Olipop's real numbers.

## Requirements

- **Node 22** (current LTS) for the two `fetch-*.js` scripts. They use built-in `fetch` and need no `npm install`. The code runs on Node 18+, but Node 18 reached end-of-life in April 2025, so use 22.
- An AI chat (Claude or ChatGPT) for the three prompt files.
- A Shopify store URL for the catalog.
- A **Klaviyo private API key** for the campaign history. Create one at
  Klaviyo → Settings → API keys → Create Private API Key. Read-only scopes are
  enough (Campaigns, Lists, Segments, Metrics: Read).

## Step by step

### 1. Pull the product catalog

```bash
node fetch-catalog.js --shop allbirds.com --slug allbirds
# → catalogs/allbirds.json
```

### 2. Build the Brand Voice Profile

Open `brand_guidelines_prompt.txt`, paste it into your AI chat, and replace the
store URL placeholder. Save the profile block it returns. You'll reuse it.

### 3. Pull your campaign history

Add your Klaviyo private API key once: copy `.env.example` to `.env` and paste
your key in. (Or pass `--key pk_...` on the command line.)

```bash
cp .env.example .env        # then edit .env and paste your KLAVIYO_API_KEY
node fetch-klaviyo.js --slug allbirds --months 12
# → klaviyo/allbirds.json
```

Use the same `--slug` as your catalog so the files pair up. If the performance
report isn't available on your key, the script still writes the campaign list
(dates, audiences, subject lines), and the planner falls back to those.

### 4. Plan the calendar

Open `calendar_prompt.txt`, paste it into your AI chat, and fill in the inputs:
target month, the Brand Voice Profile from step 2, the catalog JSON from step 1,
the campaign history from step 3, and a few planning notes the data can't know
(upcoming launches, standard offers, segments to exclude). You get back:

1. a dated calendar table,
2. a structured brief for each send,
3. a standalone `calendars/<slug>-<month>.csv` file you can import straight into
   a spreadsheet (parts 1, 2, and the rationale are saved alongside it as
   `calendars/<slug>-<month>.md`).

### 5. Write the emails

For each send, paste `writing_prompt.txt` plus that send's brief (and the Brand
Voice Profile) into your AI chat to write the finished copy.

## Notes

- Your Klaviyo key is read locally and sent only to Klaviyo's API. Nothing is
  uploaded anywhere else. The `catalogs/` and `klaviyo/` output folders are
  yours to keep or delete.
- Both scripts retry on rate limits and transient errors, and degrade gracefully
  when an optional call (performance report, audience names) isn't available.
- Klaviyo's API is revision-dated. The default revision is set in
  `fetch-klaviyo.js`; override it with `--revision YYYY-MM-DD` if Klaviyo changes
  the response shape.
