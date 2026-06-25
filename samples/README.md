# Demo data — Olipop

An example for trying `calendar_prompt.txt`. The brand is Olipop, a real public
DTC soda brand, used here only as a demo. Two files are saved here; the third
(the catalog) you fetch live with one command, no key needed.

| File | What it is | How it was made |
|------|------------|-----------------|
| `olipop-voice-profile.txt` | A Brand Voice Profile for Olipop | The format `brand_guidelines_prompt.txt` produces, grounded in Olipop's public copy |
| `olipop-klaviyo.json` | 12 months of "sent" email campaigns with performance | **Synthetic.** Same schema `fetch-klaviyo.js` outputs, but the numbers are invented |
| (catalog) | Olipop's real product catalog | Fetch it live: `node fetch-catalog.js --shop drinkolipop.com --slug olipop` → `catalogs/olipop.json` (public Shopify feed, no key) |

## Important: the campaign history is synthetic

`olipop-klaviyo.json` is **demo data**. The catalog and voice are real and public,
but Olipop is not a customer, so we don't have their Klaviyo account. The
campaign names, send dates, audiences, and performance numbers were generated to
look realistic (clear seasonal winners, a couple of flops, ~5 sends a month) so
the planner has something believable to learn from. These are **not** Olipop's
real figures.

When you run this for your own brand, `fetch-klaviyo.js` produces this same file
from your real account.

## How to use

First, fetch the catalog (no key needed):

```bash
node fetch-catalog.js --shop drinkolipop.com --slug olipop   # writes catalogs/olipop.json
```

Then paste `calendar_prompt.txt` into your AI chat and fill its inputs:

- **TARGET MONTH:** e.g. `July 2026`
- **BRAND VOICE PROFILE:** the contents of `olipop-voice-profile.txt`
- **PRODUCT CATALOG:** the contents of `catalogs/olipop.json` (from the fetch above)
- **CAMPAIGN HISTORY:** the contents of `olipop-klaviyo.json`
- **PLANNING NOTES:** anything you want to add (a launch, an offer, segments to exclude)

You'll get back a dated calendar table, a brief per send, and a standalone
`calendars/<slug>-<month>.csv` file you can import straight into a spreadsheet.
