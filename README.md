# Program Impact Ledger

A Dec 2, 2026 post from an A/B testing platform, "My tests kept winning. Why isn't my revenue up?", explains why a store's test wins don't add up to its revenue, and how to count the year from the low end instead. The platform's optimization team is asked to "hold the program accountable to revenue" and write the performance summaries customers see. This agent does that count for one merchant and drafts the summary, as a repeatable step a forward-deployed manager can run next to the platform's own tools.

## What it does
Input: one merchant's ended tests (lift in revenue per visitor with its 95% range, the share of revenue each test reached, rollout and turn-off dates) and monthly revenue. Optionally a 90-day target.

Code counts the program the way the post describes:
- the low end of each 95% range,
- each winner only from the day it went live, and only until it was turned off,
- each lift only on the share of revenue it reached,
- among tests that pull the same lever, only the largest live winner on each day,
- changes live at the same time compound rather than add, and observed revenue already includes them, so nothing is counted twice.

Output: the program as a range (low end, high end, and the plain sum of lifts it replaces), a ledger row per test saying what it counts for and why, what is live now is worth a year, the last 90 days against the target, flags (winners never shipped, a shipped test with no clear win, revenue wins where profit may have fallen, short tests, wins that may have faded, overlaps), the one holdback check the post recommends, questions for the merchant, a CSV, and a summary ready to send.

## How the agent works
The one judgment call in the method is which tests pull the same lever. A free shipping threshold, a progress bar toward it and a spend-$100 discount sit on different pages but win the same shoppers. The agent reads the program (`get_program`), proposes the grouping, has code compute the ledger from it (`check_ledger`), writes the merchant summary, checks it again, and submits (`submit_ledger`).

The server rebuilds everything from the submitted grouping. Unknown test ids are rejected. Every number in the summary is checked against the ledger, test names and dates; a summary that quotes anything else is replaced with one written from the ledger, and the page says so. The model never produces a number the page shows.

## Try it
`demo/tests.csv` and `demo/revenue.csv` are a made-up coffee store with 14 tests over 12 months. Its 12 winners add up to +39.4%, about $2.46M on the year's $6.24M revenue. Counted from the low end, the program added at least $105,100, and up to $615,500 if every shipped win held at its reported size. One winner that was never shipped is worth at least $61,800 a year. Grouping by page alone gives $126,700, because it misses the overlaps across pages that the agent catches.

```
npm test         # 39 tests, no key needed
npm start        # builds docs/ and serves the page and API on http://localhost:3000
```
With no model key the page still works: the sample uses a stored grouping, and other files are grouped by the `lever` or `page` column.

## Deploy on Cloudflare
```
npx wrangler secret put GEMINI_API_KEY    # or GROQ_API_KEY; both have free tiers
npx wrangler secret put ACCESS_CODE       # optional, gates agent runs
npx wrangler deploy                       # builds docs/ and deploys the Worker with the page
```
Gemini is used first (`gemini-flash-latest`), then Groq (`openai/gpt-oss-120b`). Optional: `LLM_PROVIDER`, `LLM_MODEL`, `ALLOWED_ORIGIN`, `RUNS_PER_HOUR` (default 12). For local runs with a key, put it in `.dev.vars` and use `npx wrangler dev`. Keys never go in the repo.

## Limits
- Revenue is monthly and spread evenly over each month's days.
- Reach is the share of revenue a test's shoppers or products make up; the merchant supplies it.
- The low end is cautious by design, not a forecast. Only a holdback test shows whether a win is still earning.
- All data here is synthetic. Nothing connects to a store.
