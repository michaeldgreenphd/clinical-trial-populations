# AGENTS.md

Guidance for AI agents working in this repository. This file is the source of
truth for code generation and for pull request review; `CLAUDE.md` points here
and adds only Claude-Code-specific notes.

## What this repository is

The GitHub Pages front end for [civicsample.com](https://civicsample.com): a
static dashboard of ClinicalTrials.gov demographics. There is no build step —
`index.html`, `app.js` and `styles.css` are served as written, alongside the
`geo/` contract layer and the data files under `data/`.

Numbers are produced elsewhere. The
[`civicsample-engine`](https://github.com/michaeldgreenphd/civicsample-engine)
repository computes them and pushes the published files here. A change to how
the dashboard *looks or behaves* belongs in this repo; a change to what the
numbers *are* belongs in the engine.

## Start here

Read this file, applicable ancestor and nested instructions, and
[verify.md](verify.md) before choosing checks and again before declaring work
complete. Codex instruction filenames are case-sensitive: AGENTS.override.md
takes precedence over AGENTS.md in the same directory; deeper instructions
apply to their subtree. Any override must retain this instruction to consult
the applicable nested instructions and verification guide. CLAUDE.md is a
linked companion, not a substitute for the effective Codex instructions.

| Source | Responsibility |
|---|---|
| [README.md](README.md) | Product overview and repository map |
| [verify.md](verify.md) | Canonical setup, check selection, browser evidence, and cross-repository readiness |
| `index.html`, `app.js`, `styles.css` | Hash routes, startup/mobile/snapshot loading, filters, charts and study details |
| `geo/`, [data/geo/README.md](data/geo/README.md) | Geography reader/render boundary and deliberate run-advance procedure |
| `data/geo/active_run.json`, `tests/run_expectations.json` | Pinned geography input and matching acceptance expectations; the run's CONTRACT.md defines its semantics |
| `industry_comparison.js`, `tests/industry_comparison.test.mjs` | Industry tab's With other sponsors view (beta): draws `sponsor_comparison` in `data/industry_sponsors.json`, which the engine's weekly run computes. It formats those figures and words the headline from the engine's tally; it computes no average, difference or interval. A sponsor or area with too few trials says so instead of showing a figure. The view reads version 2 of the block, whose adjusted difference holds the trial's location fixed, because its words say so; with a file that has no block or another version, the tab opens on By condition |
| `industry_outcomes.js`, `tests/fixtures/outcomes/` | Industry tab's Trial outcomes pane (beta): reads `data/outcomes/`, the evidence_only build the engine writes by hand (never scheduled; the weekly publish does not touch it); shows reviewed assessments only, except on a local preview, which must never be committed |
| `census_benchmarks.js`, `tests/fixtures/census/` | Geography tab's Site-area benchmarks pane: reads `data/census/`, the export the engine writes by hand from a census benchmark build (never scheduled; the weekly publish does not touch it). It presents published values only and computes no aggregate. Every figure is a site-area population benchmark, a proxy for a potential recruitment population; the pane's wording must keep saying so. `tests/census_benchmarks.test.mjs` checks the consumer contract, the two denominators, withheld areas and that the published files match their manifest. |
| `industry_outcomes.js`, `tests/fixtures/results_structure/`, `tests/results_structure.test.mjs` | The same pane's posted-results structure and subgroup states: reads `data/results_structure/` (run.json, summary.json, records.json), which the engine writes by hand (never scheduled). A trial absent from the file, or the file absent or failing its check, reads “Not yet processed”, never “none detected”; “Explicit subgroup results detected” needs a human review record; every count shown is one summary.json published |
| `device_list.js` | AI Devices tab's Device list pane: FDA's list as served here (`data/ai-ml-enabled-devices-enriched.csv`, else the raw CSV), counted line by line for the routes by year, the panels and the table. A line is an entry, never a device. The numbers of submissions and product families are the device-linkage build's, and are shown only when that build was made from the very file the page drew (same number of entries, same sha256). `LIST_DATE` is the date in the raw file's name. `tests/device_list.test.mjs` checks the counts, the date and that rule. |
| `device_links.js`, `tests/fixtures/devices/` | AI Devices tab's Study links pane, and the counts of submissions and product families in its Device list pane: reads `data/devices/`, the export the engine writes by hand from a device-linkage build (never scheduled; the weekly publish does not touch it). It computes no aggregate: every count comes from the build's summary. List rows, submissions and candidate families are different units and are never called devices. A link is an evidence record, not a finding; a name match is a family-level candidate and never a submission-level link; no status is worded beyond what its field says. Review controls make drafts in the browser and export rows for the engine's reviews file; they never change a published status or count. `tests/device_links.test.mjs` checks the consumer contract, the seven coverage labels, the draft export and that the published files match their manifest. |
| `device_pilot.js` | AI Demographic Extraction tab (beta): the pilot in which three models each read one FDA document per device (`data/fda_demographics_extracted.json`, `data/fda_token_metrics.json`, `data/lit_ses_extracted.json`). `data/devices/documents.json` says which kind of document each address holds. An empty answer is a fact about the document that was read, never about the device |
| `paper_pilot.js` | Paper Data Extraction tab (beta): the pilot in which three models each read published papers matched to registered trials (`data/trials_lit_extracted.json`, `data/trials_lit_token_metrics.json`). A paper is compared with a trial's registry record only when a model found that trial's own number in it. A percentage is said to be a percentage, never a missing value, and a group the registry does not report is absent, never zero |
| `approval_queue.js`, `tests/approval_queue.test.mjs` | Approval Queue tab (beta): reads the two `*_extracted_latest.csv` files, one record per document, and finds each trial paper's PDF and matched trial in the paper pilot's JSON. A record with no answer about people is listed but not up for approval; a paper that an approximate search matched is never called an explicit match. Decisions are held in the page's memory and nothing reads them; the tab says so, and any change that keeps or uses them must change that sentence |
| `data/`, `snapshots/`, `history.json`, `condition_ontology.json` | Engine-published inputs; historical readers remain a compatibility obligation |
| [tests/record_contract.json](tests/record_contract.json), [tests/data_budget.json](tests/data_budget.json) | Site-owned field/layout contract and size budgets consumed by the engine; split layout is an explicit owner switch |
| `tests/`, `.github/workflows/geo-contract-tests.yml`, `package.json` | Executable checks and CI gate; the suite covers more than geography |

The frontend/backend interface is static artifacts, not a running API.
The engine owns extraction, parser/attribution rules and artifact production;
this repository owns readers and browser compatibility. Geography is a
separate frozen contract. The site owns tests/record_contract.json and
tests/data_budget.json; the engine consumes both before publishing. The reader accepts inline and v1 split
records, but layout.enabled is false: the supported production path is inline.
Do not enable split layout as a verification workaround. Do not infer
compatibility from two independently green suites; see [the integration checks](verify.md#cross-repository-verification).

## Working on a change

1. Inspect branch, working tree and applicable instructions; preserve unrelated
   changes and coordinate one editor per branch. For new PR work use the
   branch-from-main workflow below; do not switch an active checkout blindly.
2. Read the relevant implementation, published inputs and tests. State the
   acceptance criteria, affected consumers and any unresolved assumptions.
3. Make a focused change in the repository that owns the behavior. Keep
   session results out of durable instructions.
4. Consult [verify.md](verify.md), run its quick path and relevant targeted,
   browser or cross-repository checks. Existing required gates still apply.
5. Inspect the complete diff, including new files, cache keys and snapshot
   compatibility; run `git diff --check`.
6. Before declaring completion, recheck the applicable nested instructions and
   verification guide. Report exact commands, observed results and limitations;
   distinguish fixtures, served-browser checks and an actual engine-to-site run.

## Repository workflow

Every pull request in this repository is independently reviewed by Codex
agents. Keep changes focused and testable, and include migration or
compatibility notes whenever a change affects published data files, stored
state, or anything another repository or a returning browser depends on.

Practical consequences:

- Prefer several small, single-purpose pull requests over one broad one; a
  reviewer that can hold the whole change in view finds more.
- State what you verified and how. Assertions about rendered output should be
  backed by something observable, not by inspection alone.
- Say plainly what you did *not* do, and why, rather than leaving it implied.

## Automated PR review

**Codex** is the only automated reviewer. It audits hunk-level diff logic, local
edge cases, syntax/types and isolated code correctness. A `@codex review`
comment requests it, on every pull request and after every push that changes
the diff (see the pull request workflow below); do not rely on opening a pull
request or marking it ready to start one.

Nothing automated checks cross-file effects: untouched callers elsewhere in
app.js, the published files the dashboard reads, or the contract between
civicsample-engine and clinical-trial-populations. The author covers these with
[verify.md](verify.md): its additional checks, served-browser verification and
cross-repository verification.

The Gemini PR review was removed on 2026-11-10 at the owner's request.

## Code Review Rules

- Flag changes that could corrupt, silently alter, or irreversibly delete
  stored data.
- Flag backward-incompatible API, database, configuration, or schema changes
  that lack a documented migration or compatibility path.
- For authentication and authorization changes, verify every relevant entry
  point—not only the primary request path.
- Prioritize concrete correctness, security, data-loss, and regression risks
  over stylistic preferences.
- Confirm that behavior-changing code has appropriate tests, or identify the
  specific untested behavior and resulting risk.
- Do not report formatting or lint issues that should be handled
  deterministically by CI.
- Include the affected scenario and evidence when reporting a finding; do not
  report speculative issues without a plausible failure path.

## Repository-specific review notes

These are the places where a change most easily causes the harm the rules
above are meant to catch.

**The geography tab renders one pinned, frozen pipeline run.** Its contract is
documented in `data/geo/README.md` and enforced by `tests/geo_contract.test.mjs`
(`npm test`). Five rules hold there, and a change that breaks any of them is a
correctness failure rather than a style question:

1. Never substitute an estimand for a withheld one — a `withheld` row renders
   its `gate_reason` text and carries no value under any key.
2. Never put `country` and `us_state` on one axis; they come from different
   registry tables and overlapping, non-nested trial sets.
3. Never put tier 1 and tier 3 on one axis or colour scale.
4. Never compute a difference estimand except the shipped `delta_from_raw_pp`.
5. Never compute client-side aggregates — every number rendered is a shipped
   row.

Blanks there mean absence with a reason (see `d3_blank_inventory.csv`), never
zero; three-state flags stay strings (`'true'` / `'false'` /
`'not_applicable'`); and the app must never follow `geo_rep_LATEST.txt`.
Advancing the pinned run is a deliberate act, reviewed as its own pull
request. The script that performs it, `scripts/geo/advance_run.py`, belongs
in this repository rather than in the engine, because every path it writes
resolves from its own repository root. If it is missing, that is the bug;
`tests/repo_wiring.test.mjs` checks that it stays here, and
`tests/docs_wiring.test.mjs` checks named paths and selected claims in this
file and `CLAUDE.md`, plus local Markdown references in the workflow docs.

**Asset cache keys.** `index.html` pins `styles.css` and `app.js` with `?v=`
query strings. A change to either file that does not bump its key ships new
markup to returning browsers running the old script — treat a missing bump as
a defect, not a nit. On a pull request, `tests/docs_wiring.test.mjs` fails
when either file, or a `geo/` script, changes without its key changing.

**Published data files** under `data/` are written by the engine's weekly job.
Editing them by hand, or changing how the app reads them, needs a
compatibility note covering the snapshots in `snapshots/` that the "View
snapshot" control still loads. The newest published date (`history.json`'s
`latest`, else the newest of its `dates`) is the latest dataset: the app reads
it from `data/` (`datasetKey`/`datasetBase` in `app.js`), never from
`snapshots/<that date>/`, which the engine's retention change stops writing.

**History is not rewritten here.** No force-pushes, no rebases of pushed
branches, no deletions of published history.

## Pull request workflow — required

1. Branch from `main` and open a pull request against `main`. Never push to
   `main` directly unless the owner explicitly says to.
2. Immediately after opening the PR, or after marking a draft ready, post a
   comment containing exactly `@codex review`. Do this for every PR, without
   being asked, and again after any push that changes the diff: a Codex
   review covers only the commit it ran on.
3. Address every Codex finding before the PR is considered done: verify it
   against the diff, push a fix for anything real, and reply on the thread
   saying what changed. Resolve the threads you addressed.
4. Ask before disputing. When a finding is unclear or looks wrong, do not
   argue with it or ignore it — post a comment addressed to `@codex` with the
   specific question, then act on the answer: fix, or reply with the reason
   it should not be taken. Codex answers direct questions; it does not
   respond to ordinary thread replies.
5. One editor per branch. Never use `@codex address that feedback`, or
   otherwise ask Codex to push commits, while an agent or session is working
   on the branch. Asking Codex questions is fine at any time.
6. Keep the PR title and description accurate as the branch changes.
7. Agents do not merge; the owner merges.

## Stack and environment

**Nothing here is built, and nothing here runs on a server.** The single
exception to "no Python" is `scripts/geo/advance_run.py`, a maintenance
script a person runs by hand to advance the geography pin. It is not part of
the site, is never served, and never runs in CI. Everything the browser
executes is JavaScript.

* **Core stack:** static HTML, CSS and vanilla JavaScript. There is no build
  step: nothing is compiled ahead of time, and what is committed is what
  ships.
* **No framework.** Every tab is plain JavaScript that runs as committed.
  Nothing is compiled in the browser.
* **Charting:** Chart.js v4 with chartjs-plugin-datalabels v2, and D3 with
  TopoJSON for the maps, all from CDN. The datalabels plugin is **not**
  auto-registered; a chart that wants it must pass it in `plugins:`.
* **Data:** static JSON and CSV under `data/` and `snapshots/`, written into
  this repository by the engine's scheduled job. Never edited by hand.
* **Hosting:** GitHub Pages, serving `main` directly from the branch. There
  is no deployment workflow — **merging to `main` is deploying.** The custom
  domain `civicsample.com` comes from the `CNAME` file, with DNS managed in
  Cloudflare outside this repository; nothing committed here can change it.
* **`.nojekyll`** is present and load-bearing. Removing it makes Pages drop
  every path beginning with an underscore.
* **Tests:** `npm test` runs `node --test tests/*.test.mjs`. No other runner.
* **Running it locally: serve the folder.** `python3 -m http.server 8000`,
  then `http://localhost:8000`. In VS Code the workspace's default build task
  runs the same command. Opening `index.html` as a `file://` URL does not
  work — the app `fetch()`es its JSON and gzip data over relative paths,
  which that origin blocks, so the page loads with no data and looks broken
  for a reason that has nothing to do with the change. A UI change is not
  verified until it has been seen on a served page.

## Agent responsibilities

* **Generator (Claude Code):** writes implementations, structures multi-file
  edits, runs the local checks, and opens the pull request. It states what it
  verified and how, and says plainly what it did not do.
* **Reviewer (Codex):** audits for security, data-loss and
  correctness; checks that the numbers a change renders still match the
  published files; checks UI consistency. Does not report formatting or lint
  nits, and does not report a stylistic preference as a finding unless it
  violates a constraint stated in this file.

## Coding constraints

Where a general rule below meets a specific carve-out, the carve-out wins —
several of them exist because the obvious reading of the rule is wrong here.
The geography tab's five rules, asset cache keys and the no-rewrite rule are
in the review notes above; no change outside a reviewed pin advance may alter
how that tab renders numbers.

**Separation of concerns.** This repository presents; it does not compute.
Anything that changes what a number *is* belongs in the engine. A pull request
here that derives a new statistic in JavaScript, rather than reading one the
engine published, is doing the engine's job in the wrong place and should be
challenged.

**Derived display values may not invent a denominator.** The app filters and
formats published counts. Every percentage it renders must name the
denominator it used, and that denominator must come from the same file as the
numerator. A ratio assembled from two different published files is a defect
even when both numbers are individually correct.

**Absence is not zero.** Blank, "not reported" and "not applicable" are
distinct states throughout the data and must stay distinct through to the
rendered cell. Coercing any of them to `0`, or to each other, silently
overstates coverage. Three-state flags stay strings — `'true'`, `'false'`,
`'not_applicable'` — and are never treated as booleans.

**Deployment safety.** Because Pages serves the branch, every merge to `main`
is live immediately, for everyone, with no staging step and no rollback but
another commit. Scrutinise anything touching `CNAME`, `.nojekyll`, the
redirect stubs, or `.github/workflows/`. A change to routing needs an explicit
justification in the pull request body.

**Routing stubs use absolute paths on purpose.** The twelve directory
`index.html` files (`race/`, `geography/`, `studies/`, …) are static redirects
that bounce a deep link to the hash route the app handles. They sit one level
down and must reach the site root, so they correctly use root-absolute paths
(`/#race`). Do not "fix" them to relative paths — that breaks every deep link.
Everywhere else, see the pull request requirements below.

**Accessibility and responsiveness.** Colour is never the only carrier of
meaning; every chart series is distinguishable without it. Interactive
controls are reachable and operable from the keyboard and keep a visible
focus ring. Layouts hold from 390px up — wide content scrolls inside its own
container rather than making the page scroll sideways. Any new palette is
checked for contrast and for colour-vision separation before it ships.
Colours, corners, shadows and textures are named once, in `:root` of
`styles.css`, and a chart takes its colours from the constants at the top of
`app.js`, which hold the same values; `tests/shared_tokens.test.mjs` keeps a
colour of its own out of every other rule, script and page element. Text comes
in five sizes, also named there: 14, 16, 20, 24 and 32px.

## Pull request requirements

* **Relative paths for assets**, with the routing-stub carve-out above. A
  root-absolute `/data/...` or `/app.js` works on the custom domain and breaks
  on any project-page or preview URL. Data fetches, scripts, styles and images
  outside the stubs must resolve relative to the page.
* **A change to a published number states its provenance** — which file it
  came from and which engine run wrote it.
* **The relevant local checks are run and their output reported**, not
  asserted. `npm test` must pass. A UI change is shown, not described.
* **A behaviour change carries a test**, or the pull request names the
  specific untested behaviour and the risk of leaving it untested.
