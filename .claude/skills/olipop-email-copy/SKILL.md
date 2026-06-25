---
name: olipop-email-copy
description: >-
  Write OLIPOP marketing email copy that sounds like the brand and sells from
  real product facts. Use this whenever the user wants to draft, write, or revise
  an OLIPOP email — a campaign, a product launch, a promo, a flow message, or a
  send planned from a brief or calendar. Trigger it even when the user just says
  "write the Strawberry Vanilla email," "draft a promo for the limited-edition
  flavors," "turn this brief into copy," or names an OLIPOP flavor and an
  occasion, without saying the word "email skill." Pulls in the OLIPOP brand voice
  profile and searches the cached product catalog so the copy uses real flavors,
  descriptions, prices, and claims instead of invented ones.
---

# OLIPOP email copy

Write ecommerce marketing emails for OLIPOP that do two things at once: follow
the craft rules of good email copy, and sound unmistakably like OLIPOP. The
difference between a generic email and an on-brand one is that this skill grounds
every send in (a) the brand's own voice and (b) its real catalog — so you never
invent a flavor, a sugar number, or a health claim.

## The two inputs that make it on-brand

1. **Brand voice profile** — how OLIPOP sounds (tone, lexicon, rhetorical moves,
   claims guardrails). Read it at the project root:
   `olipop_brand_voice_profile.md`. Always read it before writing; the voice is
   the whole point.

2. **Product catalog** — the real lineup, with on-site descriptions, prices, and
   variants, cached at `catalogs/olipop.json`. Don't load the whole file. Search
   it for just the products this email is about, using the bundled script (below).
   Use the actual on-site description as your source of truth for flavor notes and
   specs — paraphrase it in OLIPOP's voice, but don't contradict it or make up
   tasting notes the site doesn't claim.

The third input is the **craft**: `references/copywriting-foundations.md`. These
are the brand-agnostic rules — benefits over features, earn every sentence,
section-by-section structure and word counts. Read it (or rely on it if already
in context) and apply it to the structure and persuasion.

## Workflow

Follow these in order. Steps 1–3 are quick and keep the copy honest; don't skip
to writing.

### 1. Pin down the brief
Identify, from the user's request or the brief they paste:
- **The occasion / angle** (launch, promo + offer, seasonal, restock, education,
  win-back, etc.)
- **The product(s)** featured, by name
- **The offer**, if any (discount code, shipping threshold, limited-edition
  urgency) — only use one if it's real / given
- **The audience or segment**, if specified

If the request is a one-liner ("write a launch email for the new flavor"), infer
the rest sensibly and note your assumptions at the end rather than stalling.

### 2. Load the voice
Read `olipop_brand_voice_profile.md`. Keep the tone dials, lexicon (use/avoid),
rhetorical moves, and the SENSITIVITY/CLAIMS section actively in mind while you
write — that last one is a guardrail, not a suggestion.

### 3. Pull the real product copy
Search the catalog for the featured product(s) so you write from fact:

```bash
node .claude/skills/olipop-email-copy/scripts/search-catalog.js "strawberry vanilla"
```

Useful forms:
- `... search-catalog.js cola` — keyword search (ranked by relevance)
- `... search-catalog.js --type "9g Fiber"` — a whole product line
- `... search-catalog.js` — full drink lineup (when the email spans the range)
- `... search-catalog.js limited --all` — include merch/gift cards if relevant
- add `--json` for structured output, `--list` for titles only

Take the title, real description, price, and variant sizes from the result. If a
product isn't in the catalog, say so rather than inventing it.

### 4. Write the email
Apply the copywriting foundations for structure and persuasion, and the voice
profile for sound. Concretely:
- Lead with the benefit (what the sipper gains), then bring the feature (fiber,
  low sugar, OLISMART®) as proof. This is OLIPOP's natural "feel good first,
  science second" order — it matches both the craft rule and the brand.
- Use OLIPOP's no-compromise frame ("have your craving AND your gut health"),
  nostalgia hooks, and sensory flavor language drawn from the real description.
- Keep every section to its job and its word count (see foundations §7).
- Earn every sentence; do a filler sweep before you finish.

### 5. Final check
Before delivering, verify against §8 of the foundations AND the voice profile's
formatting rules and claims guardrails:
- Word counts per section are within range.
- Health claims use "support" language ("digestive health support"), never
  cure/disease/weight-loss claims. Comparative sugar claims are qualified or
  footnoted with `*`. Fiber/sugar numbers match the catalog, not guesses.
- Punctuation matches the brand (ampersands, sparing exclamation points, minimal
  emoji); no AI tells.

## Output format

Deliver the copy as labeled, ready-to-build sections — this is what a designer or
ESP needs, in build order:

```
SUBJECT: ...
PREVIEW: ...

BANNER: ...

HEADER: ...
SUB-HEADER: ...
[BUTTON]: ...

MAIN COPY:
...

[BUTTON]: ...

— supporting blocks only if the email genuinely needs them —
SUB-HEADER: ...
COPY: ...
[BUTTON]: ...
```

After the copy, add a short note (2–4 lines): which catalog products you used,
any offer/urgency you assumed, and anything the user should confirm (e.g. a
discount code). Keep it brief.

## Notes
- This skill is OLIPOP-specific by design: it wires in OLIPOP's voice profile and
  catalog. To write for another brand, clone the folder, swap the two file paths
  (voice profile + `catalogs/<brand>.json`), and update the search script's
  default catalog path and drink-type filter.
- Refresh the catalog anytime with
  `node fetch-catalog.js --shop drinkolipop.com --slug olipop`; the script always
  reads the latest cache.
