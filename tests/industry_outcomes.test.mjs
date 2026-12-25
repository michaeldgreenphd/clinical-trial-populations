/**
 * Industry tab, Trial outcomes pane (industry_outcomes.js).
 *
 * Runs the module's pure functions in a vm against the fictional artifact families copied from
 * the engine (tests/fixtures/outcomes/, see SOURCE.json there): the consumer-side contract, the
 * display boundary between reviewed and unreviewed assessments, list filtering, wording, and the
 * three layers of the evidence panel. Also checks the wiring in index.html and app.js. It does not render in a browser; the served-page check is separate (verify.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ctx = { globalThis: {} };
vm.runInNewContext(read('industry_outcomes.js'), ctx);
const O = ctx.globalThis.IndustryOutcomes;

function family(mode) {
  const base = `tests/fixtures/outcomes/${mode}/`;
  const shards = {};
  for (const f of readdirSync(new URL(`../${base}records/`, import.meta.url))) {
    shards[`records/${f}`] = JSON.parse(read(`${base}records/${f}`));
  }
  return { run: JSON.parse(read(`${base}run.json`)), summary: JSON.parse(read(`${base}summary.json`)),
           index: JSON.parse(read(`${base}index.json`)), shards };
}
const clone = (o) => JSON.parse(JSON.stringify(o));

test('both fixture builds pass the consumer contract', () => {
  for (const mode of ['evidence_only', 'provisional_preview']) {
    const f = family(mode);
    assert.equal(O.dataProblem(f.run, f.summary, f.index), null, mode);
    for (const shard of Object.values(f.shards)) {
      assert.equal(O.shardProblem(shard, f.run), null);
      assert.equal(O.shardProblem(shard, f.run, f.index), null, 'records agree with the trial list');
    }
  }
});

test('the contract refuses mixed runs, dropped states and machine rows in an evidence-only build', () => {
  const f = family('evidence_only');
  let s = clone(f.summary); s.run_id = 'outcomes-2026-11-09-0000000000';
  assert.match(O.dataProblem(f.run, s, f.index), /another run/);
  s = clone(f.summary); delete s.assessment_states.by_kind.human_reviewed.ROLL_UP_NOT_SUPPORTED;
  assert.match(O.dataProblem(f.run, s, f.index), /do not list every state/);
  const p = family('provisional_preview');
  const run = clone(p.run); run.display_mode = 'evidence_only';
  assert.match(O.dataProblem(run, p.summary, p.index), /evidence-only/);
  const idx = clone(f.index); idx.rows[0].results_state = 'OVERDUE';
  assert.match(O.dataProblem(f.run, f.summary, idx), /results state/);
  const idx2 = clone(f.index); idx2.rows.pop();
  assert.match(O.dataProblem(f.run, f.summary, idx2), /denominator/);
  assert.match(O.shardProblem({ ...f.shards['records/r01.json'], run_id: 'x' }, f.run), /another run/);
});

test('machine assessments show only on a local preview, labelled; never on a public host', () => {
  const p = family('provisional_preview');
  assert.equal(O.showsMachine(p.run, 'localhost'), true);
  assert.equal(O.showsMachine(p.run, 'civicsample.com'), false);
  assert.equal(O.showsMachine(family('evidence_only').run, 'localhost'), false);
  const publicRows = O.visibleRows(p.index.rows, p.run, 'civicsample.com');
  assert.deepEqual(publicRows.filter((r) => r.assessment_kind).map((r) => [r.nct_id, r.assessment_kind]),
    [['NCT99000001', 'human_reviewed']]);
  const local = O.listHTML(O.visibleRows(p.index.rows, p.run, 'localhost'), p.run, 100);
  assert.match(local, /Provisional, machine only/);
  const pub = O.listHTML(publicRows, p.run, 100);
  assert.doesNotMatch(pub, /Provisional, machine only/);
  assert.match(pub, /Awaiting review/);
  assert.match(pub, /shown once a person has reviewed it/);
  const rec = p.shards['records/r02.json'].records.NCT99000002;
  assert.doesNotMatch(O.recordHTML(rec, p.run, false), /Provisional, machine only|past the standard window<\/span>/);
  assert.match(O.recordHTML(rec, p.run, true), /Provisional, machine only/);
});

test('list filters select rows by the published fields only', () => {
  const { index } = family('evidence_only');
  const ids = (f) => O.filterRows(index.rows, f).map((r) => r.nct_id);
  assert.deepEqual(ids({ results: 'NO_RESULTS' }), ['NCT99000002', 'NCT99000003', 'NCT99000004', 'NCT99000008']);
  assert.deepEqual(ids({ results: 'UNREPORTED' }), ['NCT99000002', 'NCT99000008']);
  assert.deepEqual(ids({ collection: 'audit' }), ['NCT99000001', 'NCT99000002', 'NCT99000007']);
  assert.deepEqual(ids({ collection: 'reviewed' }), ['NCT99000001']);
  assert.deepEqual(ids({ docs: 'none' }), ['NCT99000002', 'NCT99000003', 'NCT99000004', 'NCT99000007', 'NCT99000008']);
  assert.deepEqual(ids({ q: 'other fictional' }), ['NCT99000002']);
  assert.deepEqual(ids({ area: 'Endocrine and Metabolic' }), ['NCT99000007']);
  assert.deepEqual(ids({ state: 'MET' }), ['NCT99000001']);
});

test('the results filter keeps unconfirmed completion apart from not-yet-due results', () => {
  const { index } = family('evidence_only');
  const ids = (rows, f) => O.filterRows(rows, f).map((r) => r.nct_id);
  // NCT99000003 is PENDING / STATUS_UNCERTAIN: its window cannot be placed, so it is not "not yet due".
  assert.deepEqual(ids(index.rows, { results: 'PENDING_DUE' }), []);
  assert.deepEqual(ids(index.rows, { results: 'PENDING_UNCERTAIN' }), ['NCT99000003']);
  const base = index.rows.find((r) => r.nct_id === 'NCT99000003');
  const rows = [
    { ...base, nct_id: 'NCT99100001', results_sub_reason: 'WITHIN_STANDARD_WINDOW' },
    { ...base, nct_id: 'NCT99100002', results_sub_reason: 'CERTIFIED_DELAY' },
    base,
  ];
  assert.deepEqual(ids(rows, { results: 'PENDING_DUE' }), ['NCT99100001', 'NCT99100002']);
  assert.deepEqual(ids(rows, { results: 'PENDING_UNCERTAIN' }), ['NCT99000003']);
  assert.deepEqual(ids(rows, { results: 'PENDING' }), ['NCT99100001', 'NCT99100002', 'NCT99000003']);
  const html = O.filtersHTML(index.rows, {});
  assert.match(html, /not yet due</);
  assert.match(html, /completion not confirmed</);
  assert.doesNotMatch(html, /not yet past/);
});

test('absence is worded as a dated fact, never as non-compliance or a confidence score', () => {
  const { run, index } = family('evidence_only');
  const row = index.rows.find((r) => r.nct_id === 'NCT99000002');
  assert.equal(O.resultsLabel(row, run.cutoff), 'No posted results as of 9 Nov 2026 (past the standard window)');
  const uncertain = index.rows.find((r) => r.nct_id === 'NCT99000003');
  assert.equal(O.resultsLabel(uncertain, run.cutoff), 'No posted results as of 9 Nov 2026 (completion not confirmed)');
  // Everything the view can render: labels, reasons and the HTML of every fixture record.
  const p = family('provisional_preview');
  const rendered = [JSON.stringify(O.STATE_LABELS), JSON.stringify(O.REASONS), O.overviewHTML(p.run, p.summary, true),
    O.listHTML(p.index.rows, p.run, 100),
    ...Object.values(p.shards).flatMap((sh) => Object.values(sh.records).map((r) => O.recordHTML(r, p.run, true)))].join('\n');
  assert.doesNotMatch(rendered.replace(/not a finding of non-compliance/gi, ''), /violat|complian|overdue|confidence score|certainty score/i);
  assert.match(O.REASONS.PAST_STANDARD_WINDOW, /not a finding of non-compliance/);
  for (const s of O.TRIAL_STATES) assert.ok(O.STATE_LABELS[s], `no label for ${s}`);
});

test('NO_DECISION_RULE: counted when the family has it, optional in an older family, reviewed only', () => {
  // Investigator's decision, 2026-11-17: estimation only is recorded only by a person's review (engine contract).
  assert.equal(O.STATE_LABELS.NO_DECISION_RULE, 'No decision rule');
  assert.match(O.REASONS.ESTIMATION_ONLY, /estimated, not tested against a prespecified criterion/);
  assert.doesNotMatch(O.STATE_LABELS.NO_DECISION_RULE + O.REASONS.ESTIMATION_ONLY, /fail|did not meet/i);
  const f = family('evidence_only');
  // An older family (eight counts) and a newer one (nine) are both read.
  const old = clone(f.summary); delete old.assessment_states.by_kind.human_reviewed.NO_DECISION_RULE;
  assert.equal(O.dataProblem(f.run, old, f.index), null);
  const nine = clone(f.summary); nine.assessment_states.by_kind.human_reviewed.NO_DECISION_RULE = 0;
  assert.equal(O.dataProblem(f.run, nine, f.index), null);
  // An unknown state, or a non-integer count, is still refused.
  const extra = clone(nine); extra.assessment_states.by_kind.human_reviewed.SOMETHING_ELSE = 0;
  assert.match(O.dataProblem(f.run, extra, f.index), /do not list every state/);
  const bad = clone(nine); bad.assessment_states.by_kind.human_reviewed.NO_DECISION_RULE = 'x';
  assert.match(O.dataProblem(f.run, bad, f.index), /do not list every state/);
  // The counts table shows its row only when the family counts it, rather than an invented 0.
  assert.doesNotMatch(O.reviewHTML(f.run, old, false), /<th scope="row">[^]*?No decision rule[^]*?<\/th>/);
  const one = clone(nine); one.assessment_states.by_kind.human_reviewed.NO_DECISION_RULE = 1;
  assert.match(O.reviewHTML(f.run, one, false), /No decision rule<\/span><\/th><td class="num">1<\/td>/);
  // Regression (Codex, PR 298, P2): a machine count for it is refused, since only review records it; 0 is accepted.
  const pv = family('provisional_preview');
  const machineZero = clone(pv.summary);
  for (const k of ['human_reviewed', 'machine_provisional']) machineZero.assessment_states.by_kind[k].NO_DECISION_RULE = 0;
  assert.equal(O.dataProblem(pv.run, machineZero, pv.index), null);
  const machineOne = clone(machineZero); machineOne.assessment_states.by_kind.machine_provisional.NO_DECISION_RULE = 1;
  assert.match(O.dataProblem(pv.run, machineOne, pv.index), /machine_provisional include a state only a person's review records/);
  // Regression (Codex, PR 298, P2): counting it for reviewed assessments only, with no machine count, is refused,
  // rather than the counts table dropping the reviewed row in a local preview.
  const half = clone(pv.summary); half.assessment_states.by_kind.human_reviewed.NO_DECISION_RULE = 1;
  delete half.assessment_states.by_kind.machine_provisional.NO_DECISION_RULE;
  assert.match(O.dataProblem(pv.run, half, pv.index), /a state for one kind of assessment and not another/);
  const both = clone(half); both.assessment_states.by_kind.machine_provisional.NO_DECISION_RULE = 0;
  assert.equal(O.dataProblem(pv.run, both, pv.index), null);
  assert.match(O.reviewHTML(pv.run, both, true), /No decision rule<\/span><\/th><td class="num">1<\/td><td class="num">0<\/td>/);
  // Regression (Codex, PR 298, P2): a trial listed in the state while the counts do not list it is refused.
  const listed = clone(f.index); listed.rows.find((r) => r.assessment_kind === 'human_reviewed').trial_state = 'NO_DECISION_RULE';
  assert.match(O.dataProblem(f.run, old, listed), /a trial in a state the assessment counts do not list/);
  // Regression (Codex, PR 298, P2): the record shard is checked too, not only the index row.
  const shardWith = (mutate) => { const sh = clone(pv.shards[Object.keys(pv.shards).find((k) => Object.values(pv.shards[k].records).some((r) => r.assessment))]);
    mutate(Object.values(sh.records).find((r) => r.assessment).assessment); return sh; };
  assert.equal(O.shardProblem(shardWith(() => {}), pv.run), null);
  assert.match(O.shardProblem(shardWith((a) => { a.assessment_kind = 'machine_provisional'; a.trial_state = 'NO_DECISION_RULE'; }), pv.run),
    /reviewed-only state on an assessment no person reviewed/);
  assert.match(O.shardProblem(shardWith((a) => { a.assessment_kind = 'machine_provisional'; (a.units || [])[0] && (a.units[0].state = 'NO_DECISION_RULE'); a.trial_state = (a.units || []).length ? a.trial_state : 'NO_DECISION_RULE'; }), pv.run),
    /reviewed-only state on an assessment no person reviewed/);
  assert.match(O.shardProblem(shardWith((a) => { a.review = { ...(a.review || {}), machine_trial_state: 'NO_DECISION_RULE' }; }), pv.run),
    /method's recorded state is one only a person's review records/);
  // Regression (Codex, PR 298, P2): a reviewed record in NO_DECISION_RULE whose trial-list row keeps another state
  // (counts that do not list it) is refused once the record is checked against the list.
  const eo = family('evidence_only');
  const reviewedShard = (state) => { const sh = clone(eo.shards[Object.keys(eo.shards).find((k) => Object.values(eo.shards[k].records).some((r) => r.assessment && r.assessment.assessment_kind === 'human_reviewed'))]);
    const a = Object.values(sh.records).find((r) => r.assessment && r.assessment.assessment_kind === 'human_reviewed').assessment;
    a.review.decision = 'AMEND'; Object.assign(a, { trial_state: state }); return sh; };
  assert.equal(O.dataProblem(eo.run, old, eo.index), null, 'an eight-count family with no row in the state');
  assert.match(O.shardProblem(reviewedShard('NO_DECISION_RULE'), eo.run, eo.index), /the record and the trial list disagree/);
  const missing = clone(eo.index); missing.rows = missing.rows.filter((r) => r.assessment_kind !== 'human_reviewed');
  assert.match(O.shardProblem(eo.shards[Object.keys(eo.shards).find((k) => Object.values(eo.shards[k].records).some((r) => r.assessment && r.assessment.assessment_kind === 'human_reviewed'))], eo.run, missing),
    /a record with no row in the trial list/);
  // Regression (Codex, PR 298, P2 x2): a reviewed-only state must come from an amendment.
  const reviewedRec = (mutate) => { const sh = clone(eo.shards[Object.keys(eo.shards).find((k) => Object.values(eo.shards[k].records).some((r) => r.assessment && r.assessment.assessment_kind === 'human_reviewed'))]);
    mutate(Object.values(sh.records).find((r) => r.assessment && r.assessment.assessment_kind === 'human_reviewed').assessment); return sh; };
  assert.match(O.shardProblem(reviewedRec((a) => { a.trial_state = 'NO_DECISION_RULE'; a.review.decision = 'CONFIRM'; }), eo.run),
    /a reviewed-only trial state without an amending review/);
  assert.equal(O.shardProblem(reviewedRec((a) => { a.trial_state = 'NO_DECISION_RULE'; a.review.decision = 'AMEND'; }), eo.run), null);
  assert.match(O.shardProblem(reviewedRec((a) => { a.units[0].state = 'NO_DECISION_RULE'; a.units[0].amended_by_review = false; }), eo.run),
    /a reviewed-only unit state not marked as amended by review/);
  assert.equal(O.shardProblem(reviewedRec((a) => { a.units[0].state = 'NO_DECISION_RULE'; a.units[0].amended_by_review = true; }), eo.run), null);
  // A reviewed trial may carry it; a machine assessment may not.
  const idx = clone(f.index); const row = idx.rows.find((r) => r.assessment_kind === 'human_reviewed');
  row.trial_state = 'NO_DECISION_RULE';
  assert.equal(O.dataProblem(f.run, nine, idx), null);
  const p = family('provisional_preview'); const pidx = clone(p.index);
  pidx.rows.find((r) => r.assessment_kind === 'machine_provisional').trial_state = 'NO_DECISION_RULE';
  assert.match(O.dataProblem(p.run, p.summary, pidx), /reviewed-only state on an assessment no person reviewed/);
});

test('an amended conclusion is shown as the person\'s, with the method\'s own beside it', () => {
  // Regression (Codex, PR 298, P2): an AMEND's reviewed state, NO_DECISION_RULE above all (method A never assigns
  // it), was shown under "What the method concludes".
  const f = family('evidence_only');
  const key = Object.keys(f.shards).find((k) => Object.values(f.shards[k].records).some((r) => r.assessment && r.assessment.assessment_kind === 'human_reviewed'));
  const rec = clone(Object.values(f.shards[key].records).find((r) => r.assessment && r.assessment.assessment_kind === 'human_reviewed'));
  const H2 = '</span> What the method concludes</h5>', H3 = '</span> What a person checked</h5>';
  const layers = (html) => ({ method: html.split(H2)[1].split(H3)[0], review: html.split(H3)[1] });
  // CONFIRM: the method layer shows the trial state, as before.
  const confirmed = layers(O.recordHTML(rec, f.run, false));
  assert.match(confirmed.method, new RegExp(O.STATE_LABELS[rec.assessment.trial_state]));
  assert.doesNotMatch(confirmed.method, /A person's review replaced it/);
  // AMEND to NO_DECISION_RULE: the method layer shows the method's own state; the reviewed one is with the review.
  const machine = rec.assessment.review.machine_trial_state;
  Object.assign(rec.assessment, { trial_state: 'NO_DECISION_RULE', trial_sub_reason: 'ESTIMATION_ONLY' });
  rec.assessment.review.decision = 'AMEND';
  const amended = layers(O.recordHTML(rec, f.run, false));
  assert.doesNotMatch(amended.method, /No decision rule/);
  assert.match(amended.method, new RegExp(O.STATE_LABELS[machine]));
  assert.match(amended.method, /A person's review replaced it/);
  assert.match(amended.review, /No decision rule/);
  assert.match(amended.review, /estimated, not tested against a prespecified criterion/);
  // Regression (Codex, PR 298, P2): an amended unit's reviewed state is not shown under the method either.
  for (const u of rec.assessment.units) Object.assign(u, { state: 'NO_DECISION_RULE', sub_reason: 'ESTIMATION_ONLY', amended_by_review: true });
  const units = layers(O.recordHTML(rec, f.run, false));
  assert.doesNotMatch(units.method, /No decision rule|estimated, not tested/);
  assert.match(units.method, /amended by a person (is|are) shown under “What a person checked”/);
  assert.match(units.review, new RegExp(`oc-unit-id">${rec.assessment.units[0].au_id}<`));
  // An unamended unit stays under the method.
  rec.assessment.units[0].amended_by_review = false; rec.assessment.units[0].state = machine; rec.assessment.units[0].sub_reason = null;
  assert.match(layers(O.recordHTML(rec, f.run, false)).method, new RegExp(`oc-unit-id">${rec.assessment.units[0].au_id}<`));
});

test('the overview names every denominator and lists every state', () => {
  const p = family('provisional_preview');
  const html = O.overviewHTML(p.run, p.summary, true);
  const FIG = /<span class="oc-fig"><strong>\d+<\/strong> of \d+ <span class="oc-pct">\d+%<\/span><\/span>/g;
  assert.match(html, /<strong>2<\/strong> of 6 <span class="oc-pct">33%<\/span>/);   // results posted, of the eligible trials
  assert.match(html, /<strong>1<\/strong> of 3 <span class="oc-pct">33%<\/span>/);   // reviewed by a person, of the eligible audit trials
  assert.doesNotMatch(html.replace(FIG, '').replace(/\(\d+%\)/g, '').replace(/style="[^"]*"/g, ''), /\d+%/, 'a percentage without its denominator');
  for (const s of O.TRIAL_STATES) assert.ok(html.includes(O.STATE_LABELS[s]), `overview drops ${s}`);
  assert.match(html, /Not a success rate|not a success rate/i);
  const pub = O.overviewHTML(p.run, p.summary, false);
  assert.doesNotMatch(pub, /Provisional, machine only/);
  assert.match(pub, /does not show which analysis it covers, or that it was finalised before results were known/);
});

test('the evidence panel keeps registry, method and person apart, with dates', () => {
  const f = family('evidence_only');
  const rec = f.shards['records/r01.json'].records.NCT99000001;
  const html = O.recordHTML(rec, f.run, false);
  for (const h of ['What the registry reports', 'What the method concludes', 'What a person checked', 'Dates and links']) {
    assert.ok(html.includes(h), h);
  }
  assert.match(html, /Reviewed by a person on 10 Nov 2026: confirmed/);
  assert.match(html, /Prot_SAP_000\.pdf, page 12/);
  assert.match(html, /Results availability as of 9 Nov 2026/);
  assert.match(html, /demographics data of 8 Nov 2026/);
  assert.match(html.replace(/<[^>]+>/g, ''), / · Week 12/);
  assert.doesNotMatch(html, / — /, 'a dash between two phrases');
  const withdrawn = O.recordHTML(f.shards['records/r04.json'].records.NCT99000004, f.run, false);
  assert.match(withdrawn, /No posted results as of 9 Nov 2026/);
  assert.match(withdrawn, /Not assessed\.<\/strong> Only trials in the development collection are assessed/);
  const hostile = clone(rec); hostile.facts.brief_title = '<img src=x onerror=alert(1)>';
  assert.doesNotMatch(O.recordHTML(hostile, f.run, false), /<img/);
});

test('evidence availability: overlapping measures on one scale, exclusive results states as one split', () => {
  const { summary } = family('evidence_only');
  const html = O.availabilityHTML(summary);
  assert.match(html, /overlap: a trial can have both\. Neither is a step toward the other/);
  assert.equal((html.match(/class="oc-meter-row"/g) || []).length, 2);
  assert.match(html, /class="oc-split"/, 'the five exclusive states sum to the eligible count, so the split is drawn');
  assert.match(html, /not that the trial met its objective/);
  assert.match(html, /A trial without posted results has not failed/);
  const broken = clone(summary); broken.metrics.find((m) => m.id === 'no_results_past_window').numerator += 1;
  assert.doesNotMatch(O.availabilityHTML(broken), /class="oc-split"/, 'parts that do not sum to the whole draw no split');
});

test('review progress has its own denominator, and an empty state while nothing is reviewed', () => {
  const { run, summary } = family('evidence_only');
  const html = O.reviewHTML(run, summary, false);
  assert.match(html, /its own denominator; it is not drawn on the cohort's scale/);
  assert.equal((html.match(/class="oc-cell( is-reviewed)?"/g) || []).length, summary.denominators.audit_eligible.n);
  assert.match(html, /oc-state-table/, 'the fixture has a reviewed assessment, so counts are shown');
  const none = clone(summary);
  none.metrics.find((m) => m.id === 'human_reviewed').numerator = 0;
  for (const s of O.TRIAL_STATES) none.assessment_states.by_kind.human_reviewed[s] = 0;
  const empty = O.reviewHTML(run, none, false);
  assert.match(empty, /No assessment has been reviewed by a person yet, so none is shown/);
  assert.match(empty, /What review adds/);
  assert.match(empty, /Clinical importance, regulatory approval, or a success rate/);
  assert.doesNotMatch(empty, /oc-state-table/, 'no table of zeros');
  for (const s of O.TRIAL_STATES) assert.ok(empty.includes(O.STATE_LABELS[s]), `the taxonomy keeps ${s}`);
  assert.equal((empty.match(/class="oc-cell is-reviewed"/g) || []).length, 0);
});

test('the list keeps not assessed, awaiting review and reviewed apart; the record states missing fields', () => {
  const f = family('evidence_only');
  const html = O.listHTML(f.index.rows, f.run, 100);
  assert.match(html, /Not assessed<\/span><div class="oc-sub">Outside the development collection/);
  assert.match(html, /Reviewed by a person/);
  assert.match(html, /aria-expanded="false" aria-controls="oc-detail"/);
  assert.match(O.listHTML([], f.run, 100), /No trial matches these filters/);
  const rec = f.shards['records/r01.json'].records.NCT99000001;
  const rec1 = O.recordHTML(rec, f.run, false);
  assert.match(rec1, /<dt>Analysis population<\/dt><dd><span class="oc-absent">Not recorded in this release/);
  for (const k of ['Objective', 'Comparison', 'Decision criterion', 'Reported finding', 'Interpretation', 'Sources']) {
    assert.ok(rec1.includes(`<dt>${k}</dt>`), k);
  }
  const nodocs = clone(rec); nodocs.facts.documents = [];
  assert.match(O.recordHTML(nodocs, f.run, false), /No protocol or statistical analysis plan is posted on the registry/);
});

test('an evidence record that arrives after another trial was opened is dropped', async () => {
  const f = family('evidence_only');
  const pending = {};
  const get = (path) => new Promise((resolve) => { pending[path] = () => resolve(f.shards[path]); });
  const panel = { hidden: true, innerHTML: '', focused: 0, focus() { this.focused += 1; },
    querySelector() { return { addEventListener() {} }; } };
  const el = { querySelector: () => panel };
  const data = { run: f.run, index: f.index, get };
  const mount = () => panel;
  const a = O.openRecord(el, 'NCT99000001', null, data, mount);   // records/r01.json
  const b = O.openRecord(el, 'NCT99000002', null, data, mount);   // records/r02.json
  pending['records/r02.json']();
  await b;
  assert.match(panel.innerHTML, /NCT99000002/);
  pending['records/r01.json']();                            // the earlier request resolves last
  await a;
  assert.match(panel.innerHTML, /NCT99000002/);
  assert.doesNotMatch(panel.innerHTML, /<h4>NCT99000001/);
  assert.equal(panel.focused, 1, 'only the current request moves focus');
});

test('index.html: the switch, the hidden outcomes pane and the keyed scripts before app.js', () => {
  const html = read('index.html');
  const section = html.slice(html.indexOf('<section id="industry"'), html.indexOf('</section>', html.indexOf('<section id="industry"')));
  assert.match(section, /id="industry-pane-switch"[^>]*role="group"/);
  assert.match(section, /data-ipane="demographics" aria-pressed="true">Participants</);
  assert.match(section, /data-ipane="outcomes" aria-pressed="false">Trial outcomes</);
  assert.match(section, /id="industry-demographics-pane"/);
  assert.match(section, /id="industry-outcomes-pane" hidden/);
  for (const name of ['industry_outcomes.js', 'industry_comparison.js']) {
    const at = html.indexOf(`src="${name}?v=`);
    assert.ok(at > 0 && at < html.indexOf('src="app.js?v='), `${name} must load, keyed, before app.js`);
  }
});

test('app.js switches panes, hides the global filters on outcomes and keeps pane in the share URL', () => {
  const app = read('app.js');
  assert.match(app, /function setIndustryPane\(pane\)/);
  assert.match(app, /getElementById\('industry-outcomes-pane'\)\?\.hidden === false\) p\.set\('pane', 'outcomes'\);/);
  assert.match(app, /window\.IndustryOutcomes\.open\(outcomes, \{ fetchJSON: outcomesFetchJSON \}\)/);
  assert.match(app, /async function outcomesFetchJSON\(path, reload\) \{\n {4}const resp = await keyedFetch\(path/);
  // data/outcomes/ is committed once published; tests/outcomes_publication.test.mjs refuses a preview build there.
  assert.doesNotMatch(read('.gitignore'), /^data\/outcomes\/$/m);
});

test('trial-table layout rules reach only the outer table, not the nested document table', () => {
  // The open evidence record holds its own table (.oc-doc-table) inside .oc-trials. A descendant
  // selector such as `.oc-trials td` or `.oc-trials thead` would also hide that table's column
  // headings at phone width and leave its registry and upload dates unlabelled.
  const css = read('styles.css');
  const leaks = css.match(/\.oc-trials\s+(?:thead|tbody|tr|td|th)\b/g) || [];
  assert.deepEqual(leaks, []);
  assert.match(css, /\.oc-trials > thead \{ position: absolute;/);
  assert.match(css, /\.oc-trials > tbody > tr > td:not\(:first-child\)::before/);
});

test('phone layout: an open row keeps only its toggle, and the selects sit two per row', () => {
  const css = read('styles.css');
  // The rules live in the outcomes pane's own narrow blocks (the stylesheet has other 720px
  // and 480px blocks), so locate them by the selector that only the outcomes block uses.
  const narrowAt = css.indexOf('.oc-meter-row { grid-template-columns: 1fr auto; }');
  const phoneAt = css.indexOf('.oc-filter select { max-width: 100%; }', narrowAt);
  assert.ok(narrowAt > 0 && phoneAt > narrowAt);
  const narrow = css.slice(narrowAt, phoneAt);
  // The evidence panel repeats every cell of the row it opens under, so the stacked row
  // hides all but the toggle while open, and only while open.
  assert.match(narrow, /tr:has\(\+ \.oc-detail-row\) > td:not\(:first-child\),\s*\.oc-trials > tbody > tr:has\(\+ \.oc-detail-row\) > td:first-child > :not\(\.oc-open\) \{ display: none; \}/);
  const phone = css.slice(phoneAt, css.indexOf('}', css.indexOf('.oc-detail-head { flex-direction: column; }', phoneAt)));
  assert.match(phone, /\.oc-filters \.oc-filter \{ flex: 1 1 calc\(50% - 0\.5rem\); \}/);
  assert.match(phone, /\.oc-filters \.oc-search \{ flex-basis: 100%; \}/);
  // The panel head still carries what the hidden cells showed.
  const src = read('industry_outcomes.js');
  assert.match(src, /<p class="oc-detail-title">\$\{esc\(f\.brief_title\)\}<\/p>/);
  assert.match(src, /\$\{esc\(rec\.sponsor\.display\)\}/);
});

// 2026-11-13 layout: one compact status line, read from summary.json, near the title; the trial
// browser before the review section; recoverable failure that never shows a count.
test('the head states the reviewed count from the data, for none, few and all reviewed', () => {
  const { run, summary } = family('evidence_only');
  const few = O.headHTML(run, summary);
  const m = summary.metrics.find((x) => x.id === 'human_reviewed');
  const n = summary.denominators[m.denominator].n;
  assert.match(few, new RegExp(`<strong>${m.numerator} of ${n}</strong> development-collection trials have an assessment reviewed by a person`));
  assert.match(few, /describe the development collection, not the cohort/);
  const none = clone(summary); none.metrics.find((x) => x.id === 'human_reviewed').numerator = 0;
  assert.match(O.headHTML(run, none), /<strong>0 of \d+<\/strong>[\s\S]*none is published yet/);
  assert.match(few, /class="oc-status-link"/);
  assert.doesNotMatch(few, /href="#/, 'a #fragment link would fire the site router');
  assert.match(few, /fixed cohort: the weekly “Last updated” date and snapshot selector do not apply to it/);
  // Regression (Codex, PR 285, P2): a local preview of a provisional build shows machine assessments too
  // (showsMachine), so the line must not say only the reviewed ones are shown.
  const preview = O.headHTML(run, summary, true);
  assert.doesNotMatch(preview, /only those are shown/);
  assert.match(preview, /unreviewed machine assessments are also shown, labelled as provisional/);
  assert.match(O.headHTML(run, none, true), /none is published yet[\s\S]*unreviewed machine assessments are also shown/);
  assert.doesNotMatch(O.headHTML(run, none), /machine assessments/);
  assert.doesNotMatch(O.headHTML(run), /oc-status/, 'with no summary there is no status line, not a zero');
});

test('links in the pane are the site\'s green, not the browser\'s blue', () => {
  assert.match(read('styles.css'), /\n\.industry-outcomes-pane a \{ color: var\(--primary-color\);/);
});

test('the trial browser comes before review progress, and a failed load offers recovery without a count', async () => {
  const src = read('industry_outcomes.js');
  const order = src.match(/el\.innerHTML = `\s*\$\{banner\}([\s\S]*?)`;/)?.[1] || '';
  assert.ok(order.indexOf('oc-browser') > 0 && order.indexOf('oc-browser') < order.indexOf('reviewHTML('),
    'review progress is back between the evidence and the trial browser');
  assert.doesNotMatch(order, /chart-footnote/, 'the footnote repeating the date line is back');
  const el = { innerHTML: '', querySelector: () => null };
  await O.open(el, { fetchJSON: () => Promise.reject(new Error('HTTP 503')) });
  assert.match(el.innerHTML, /Could not load the trial outcomes data \(HTTP 503\)/);
  assert.match(el.innerHTML, /class="oc-retry"/);
  assert.doesNotMatch(el.innerHTML.replace(/<[^>]*>/g, '').replace(/HTTP 503/, ''), /\d/, 'a failed load shows a number');
});

test('a lead sponsor published by category is not called "as registered"', () => {
  // The engine publishes a lead sponsor that reads as an individual person by category
  // (sponsor_individual_state); the fixture's unreviewed row stands in for one. Names are invented.
  const f = family('evidence_only');
  const row = clone(f.index.rows.find((r) => r.nct_id === 'NCT99000002'));
  assert.equal(row.sponsor_state, 'unreviewed');
  assert.match(O.listHTML([row], f.run, 100), /as registered; not yet curated/);
  for (const [state, label] of [['unreviewed_candidate', 'Name not shown (may be a person)'],
                                ['reviewed_person', 'Individual sponsor']]) {
    const hidden = { ...row, sponsor: label, sponsor_individual_state: state };
    const html = O.listHTML([hidden], f.run, 100);
    assert.match(html, new RegExp(label.replace(/[()]/g, '\\$&')));
    assert.doesNotMatch(html, /as registered/, state);
    const rec = clone(f.shards['records/r02.json'].records.NCT99000002);
    rec.sponsor = { ...rec.sponsor, display: label, lead_literal: label, individual_sponsor_state: state };
    assert.doesNotMatch(O.recordHTML(rec, f.run, false), /as registered/, state);
  }
  for (const state of ['reviewed_organization', 'not_screened', undefined]) {
    assert.equal(O.sponsorHidden(state), false, String(state));
  }
});

test('Methods explains the person-sponsor categories only when the build records them', () => {
  const f = family('evidence_only');
  const sentence = /reads as an individual person is shown by category/;
  // The engine's own fixture (copied after civicsample-engine #140) records the rule and a state on
  // every trial-list row; none of its invented sponsors is hidden.
  assert.ok(f.run.sponsor_attribution.individual_sponsors, 'fixture predates the person-sponsor rule');
  assert.match(O.methodsHTML(f.run, f.summary), sentence);
  for (const r of f.index.rows) {
    assert.ok(r.sponsor_individual_state, r.nct_id);
    assert.equal(O.sponsorHidden(r.sponsor_individual_state), false, r.nct_id);
  }
  const run = clone(f.run);
  delete run.sponsor_attribution.individual_sponsors;
  assert.doesNotMatch(O.methodsHTML(run, f.summary), sentence);
  run.sponsor_attribution.individual_sponsors = { lead_trials_by_state: { reviewed_person: 0 } };
  assert.match(O.methodsHTML(run, f.summary), sentence);
  assert.match(read('index.html'), /reads as an individual person is listed by category, not by name/);
});
