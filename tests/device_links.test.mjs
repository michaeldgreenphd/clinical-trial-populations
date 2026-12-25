/**
 * AI Devices tab, "Study links" pane (device_links.js). The Device list pane, whose way of
 * writing a device's name and FDA address this one shares, is in device_list.test.mjs.
 *
 * Runs the module in a vm against a fictional family written by the engine itself
 * (tests/fixtures/devices/, see SOURCE.json there: the engine's test fixture, built and exported
 * by civicsample-engine tests/devices/site_fixture.py). Covers the consumer contract, the names
 * of the seven coverage states, the wording that says what a link is, the submissions with their
 * studies, filters, the opened entry, draft reviews and their export, the fallback when the data
 * is absent, the wiring in index.html and app.js, and the published data when it is present. It
 * does not render in a browser; the served-page check is separate (verify.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const at = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(at(p), 'utf8');
const sources = ['device_list.js', 'device_links.js'].map(read);      // in index.html's order
// The module keeps the open pane's state, so a test that opens the pane takes its own copy.
const fresh = (globals = {}) => { const ctx = { globalThis: { ...globals } }; for (const js of sources) vm.runInNewContext(js, ctx); return ctx.globalThis.DeviceLinks; };
const D = fresh();
const fx = (f) => JSON.parse(read(`tests/fixtures/devices/${f}`));
const clone = (o) => JSON.parse(JSON.stringify(o));
const family = () => ({ run: fx('run.json'), summary: fx('summary.json'), submissions: fx('submissions.json'),
  families: fx('families.json'), evidence: fx('evidence.json'), setAside: fx('evidence_set_aside.json'), documents: fx('documents.json') });
const parts = (f) => ({ submissions: f.submissions, families: f.families, evidence: f.evidence, setAside: f.setAside, documents: f.documents });
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const store = () => D.draftStore(null);
const blank = (over = {}) => ({ unit: 'submissions', coverage: '', pathway: '', query: '', page: 0, open: null,
  evidence: null, evidenceError: null, allLinked: false, narrow: false, detail: null,
  detailError: null, setAside: null, setAsideError: null, setAsideLoading: false, showSetAside: false, working: {}, messages: {},
  toggles: {}, exportOpen: false, exportMessage: '', confirmClear: false, ...over });
const bySource = (file) => { const by = {}; for (const r of file.records) (by[r.source.id] = by[r.source.id] || []).push(r); return by; };
const loaded = (f) => { const docsById = {}; for (const l of Object.values(f.documents.documents)) for (const d of l) docsById[d.document_id] = d;
  return { evidence: f.evidence, documents: f.documents, docsById, bySource: bySource(f.evidence) }; };
const studies = (f) => ({ file: f.evidence, bySource: bySource(f.evidence) });     // as the pane holds evidence.json
const row = (f, sn) => f.submissions.submissions.find((s) => s.submission_number === sn);

const STATES = {
  verified_link: 'Shares an ID number',
  no_candidate_in_completed_scope: 'Nothing found',
  search_incomplete_or_blocked: 'Search not finished',
  candidate_awaiting_review: 'Possible match, not checked',
  not_searched: 'Not searched',
  available_document_insufficient: 'Source can’t answer',
  document_unavailable: 'No document found',
};

// ---------------------------------------------------------------- the consumer contract

test('the fixture family, as the engine wrote it, passes the consumer contract', () => {
  const f = family();
  assert.equal(D.dataProblem(f.run, f.summary, parts(f)), null);
  assert.equal(D.dataProblem(f.run, f.summary, null), null);
  const src = fx('SOURCE.json');
  assert.equal(src.run_id, f.run.run_id, 'SOURCE.json names another run than the fixture files');
  assert.match(src.written_by, /civicsample-engine tests\/devices\/site_fixture\.py/);
  for (const [name, digest] of Object.entries(f.run.files)) {
    assert.equal(createHash('sha256').update(readFileSync(at(`tests/fixtures/devices/${name}`))).digest('hex'), digest, `${name} was edited after the engine wrote it`);
  }
});

test('the contract refuses files of mixed run ids', () => {
  const f = family();
  assert.match(D.dataProblem(f.run, { ...f.summary, run_id: 'devices-other' }, null), /summary\.json belongs to a different build/);
  for (const [key, name] of [['submissions', 'submissions.json'], ['families', 'families.json'], ['evidence', 'evidence.json'],
    ['setAside', 'evidence_set_aside.json'], ['documents', 'documents.json']]) {
    assert.match(D.dataProblem(f.run, f.summary, { [key]: { ...f[key], run_id: 'devices-other' } }), new RegExp(name.replace('.', '\\.') + ' belongs to a different build'));
  }
  assert.match(D.dataProblem({ ...f.run, schema_version: 2 }, f.summary, null), /schema this view does not read/);
});

test('the contract refuses a coverage state it has no label for, wherever it stands', () => {
  const f = family();
  let run = clone(f.run); run.vocabularies.coverage_states.push('probably_linked');
  assert.match(D.dataProblem(run, f.summary, null), /coverage state this view does not know \(probably_linked\)/);
  let s = clone(f.submissions); s.submissions[0].coverage_overall = 'probably_linked';
  assert.match(D.dataProblem(f.run, f.summary, { submissions: s }), /K990001 has a coverage state this view does not know \(probably_linked\)/);
  s = clone(f.submissions); s.submissions[0].coverage[3][0] = 'linked';
  assert.match(D.dataProblem(f.run, f.summary, { submissions: s }), /coverage state this view does not know \(linked\)/);
  s = clone(f.submissions); s.submissions[0].coverage[3][1] = 999;
  assert.match(D.dataProblem(f.run, f.summary, { submissions: s }), /coverage cell without its reason/);
  s = clone(f.submissions); s.submissions[0].coverage.pop();
  assert.match(D.dataProblem(f.run, f.summary, { submissions: s }), /one coverage cell per route/);
  const summary = clone(f.summary); summary.tables.coverage_overall.linked = 3;
  assert.match(D.dataProblem(f.run, summary, null), /summary\.json counts a coverage state this view does not know \(linked\)/);
});

test('the contract refuses a family-level record marked validated and a name match at submission level', () => {
  const f = family();
  const name = (e) => e.records.find((r) => r.method === 'device_name_and_organisation_match');
  let e = clone(f.evidence); name(e).automated_validation = 'identifier_confirmed';
  assert.match(D.dataProblem(f.run, f.summary, { evidence: e }), /family-level record marked identifier_confirmed; a family-level record is never validated/);
  e = clone(f.evidence); name(e).automated_validation = 'quote_confirmed_in_source';
  assert.match(D.dataProblem(f.run, f.summary, { evidence: e }), /family-level record marked quote_confirmed_in_source/);
  e = clone(f.evidence); e.records.find((r) => r.method === 'nct_id_in_parent_submission_document').automated_validation = 'identifier_confirmed';
  assert.match(D.dataProblem(f.run, f.summary, { evidence: e }), /a family-level record is never validated/);
  e = clone(f.evidence); name(e).level = 'submission';
  assert.match(D.dataProblem(f.run, f.summary, { evidence: e }), /is a name match at submission level; a name match reaches a family only/);
  e = clone(f.evidence); Object.assign(name(e).source, { entity_type: 'submission', id: 'K990001' });
  assert.match(D.dataProblem(f.run, f.summary, { evidence: e }), /a name match reaches a family only/);
  e = clone(f.evidence); name(e).automated_validation = 'identifier_not_resolved';
  assert.match(D.dataProblem(f.run, f.summary, { evidence: e }), /is a name match marked identifier_not_resolved/);
});

test('the contract refuses unknown statuses, a review without its record, and a record in the wrong file', () => {
  const f = family();
  const change = (fn) => { const e = clone(f.evidence); fn(e.records[0], e); return D.dataProblem(f.run, f.summary, { evidence: e }); };
  assert.match(change((r) => { r.human_review = 'approved'; }), /human review status this view does not know/);
  assert.match(change((r) => { r.automated_validation = 'verified'; }), /automated validation status this view does not know/);
  assert.match(change((r) => { r.method = 'fuzzy_match'; }), /method this view does not know/);
  assert.match(change((r) => { r.human_review = 'accepted'; r.review = null; }), /human review status without its recorded review/);
  assert.match(change((r) => { r.evidence.quote = ' '; }), /no quote, or no page or registry field/);
  assert.match(change((r) => { r.evidence.location = {}; }), /no quote, or no page or registry field/);
  assert.match(change((r) => { r.confidence_reasons = [99]; }), /outside the file's table/);
  assert.match(change((r) => { r.timing.by_submission[0].relation = 'before'; }), /timing relation this view does not know/);
  assert.match(change((r) => { r.target.id = 'ISRCTN1'; }), /does not name a registered study/);
  // a record rejected by rule belongs in the set-aside file, and only such records do
  assert.match(change((r) => { r.automated_validation = 'rejected_by_rule'; }), /rejected by rule and is not in the set-aside file/);
  const aside = clone(f.setAside); aside.records[0].automated_validation = 'not_validated';
  assert.match(D.dataProblem(f.run, f.summary, { setAside: aside }), /in the set-aside file and was not rejected by rule/);
  const s = clone(f.submissions); s.submissions[0].evidence_counts.pop();
  assert.match(D.dataProblem(f.run, f.summary, { submissions: s }), /one evidence count per kind/);
  const fam = clone(f.families); Object.values(fam.families)[0].status = 'product';
  assert.match(D.dataProblem(f.run, f.summary, { families: fam }), /neither a candidate nor a curated family/);
  const summary = clone(f.summary); summary.metrics = summary.metrics.filter((m) => m.id !== 'evidence_records_human_reviewed');
  assert.match(D.dataProblem(f.run, summary, null), /lacks one of the metrics/);
  const tables = clone(f.summary); delete tables.tables.evidence_records_by_method_and_validation;
  assert.match(D.dataProblem(f.run, tables, null), /summary\.json lacks the table of evidence records by method/);
});

// ---------------------------------------------------------------- names and wording

test('each coverage state has one name and its meaning, and none but one says that nothing was found', () => {
  const f = family();
  assert.deepEqual({ ...D.COVERAGE_LABELS }, STATES);
  assert.deepEqual(Object.keys(D.COVERAGE_MEANING), Object.keys(STATES), 'a state without a meaning, or the other way round');
  assert.deepEqual(f.run.vocabularies.coverage_states.slice().sort(), Object.keys(STATES).sort(), 'the engine vocabulary and the names differ');
  assert.equal(D.NEGATIVE_FINDING, 'no_candidate_in_completed_scope');
  const html = D.outcomesHTML(f.run, f.summary);
  const drawn = [...html.matchAll(/<th scope="row">([^<]*)<\/th><td class="num">(\d+)<\/td><td class="tab-bar">(.*?)<\/td><td>([^<]*)<\/td>/g)];
  // the counts are the summary's own: a state that no submission is in is a counted zero, with no bar
  assert.deepEqual(drawn.map((m) => [m[1], +m[2]]), Object.entries(STATES).map(([s, name]) => [name, f.summary.tables.coverage_overall[s] || 0]));
  assert.deepEqual(drawn.map((m) => m[3] !== ''), drawn.map((m) => +m[2] > 0));
  assert.deepEqual(drawn.map((m) => m[4]), Object.values(D.COVERAGE_MEANING));
  // an empty search says where it looked, never that there is nothing to find
  assert.match(D.COVERAGE_MEANING.no_candidate_in_completed_scope, /only the sources searched/);
  assert.match(D.COVERAGE_MEANING.document_unavailable, /at the addresses we tried/);
  // the five states that are no answer stand apart, under a line that says so and carries no sum
  const apart = html.slice(html.indexOf('dl-no-answer'));
  assert.match(text(apart), /No answer yet None of these means that no study exists\. Search not finished/);
  for (const [state, name] of Object.entries(STATES)) assert.equal(apart.includes(`<th scope="row">${name}<`), !['verified_link', 'no_candidate_in_completed_scope'].includes(state), name);
});

test('the bars are drawn to one scale from zero', () => {
  const f = family();
  f.summary.tables.coverage_overall = { verified_link: 5, no_candidate_in_completed_scope: 200, search_incomplete_or_blocked: 50 };
  assert.deepEqual([...D.outcomesHTML(f.run, f.summary).matchAll(/--w:([\d.]+)/g)].map((m) => +m[1]), [0.025, 1, 0.25]);
});

test('the headline counts submissions that share a number, and the line under it says what that does not show', () => {
  const f = family();
  const head = (n) => { const s = clone(f.summary); if (n === undefined) delete s.tables.coverage_overall.verified_link; else s.tables.coverage_overall.verified_link = n; return text(D.headHTML(s)); };
  assert.equal(text(D.headHTML(f.summary)), '2 of 8 FDA submissions for AI devices share an ID number with a registered study. '
    + 'A shared number shows that one record cites the other. It does not show that the study tested the device.');
  assert.match(head(1), /^1 of 8 FDA submissions for AI devices shares an ID number/);
  assert.match(head(undefined), /^None of the 8 FDA submissions for AI devices shares an ID number/);
  // what the pane says of itself never upgrades a status: no "validated link", "confirmed link" or "proven"
  const all = text(D.headHTML(f.summary) + D.outcomesHTML(f.run, f.summary) + D.evidenceSummaryHTML(f.summary) + D.notesHTML(f.run, f.summary) + D.methodsHTML(f.run, f.summary, true));
  assert.doesNotMatch(all, /validated link|confirmed link|verified link|\bproven\b|\bproves\b/i);
});

test('the title line names FDA’s date for the list only when the build read the list drawn on the tab', () => {
  const f = family(); const { sha256 } = f.run.sources.inventory;
  assert.equal(D.metaText(f.run, sha256), 'FDA’s list of 5 March 2026 · searched 13 November 2026');
  assert.equal(D.metaText(f.run, sha256.toUpperCase()), 'FDA’s list of 5 March 2026 · searched 13 November 2026');
  for (const other of [null, undefined, '', 'ab'.repeat(32)]) assert.equal(D.metaText(f.run, other), 'Searched 13 November 2026');
  const spans = (from, to) => { const run = clone(f.run); run.sources = { inventory: {}, registry: { first_fetched_at: from, last_fetched_at: to } }; return D.metaText(run, null); };
  assert.equal(spans('2026-11-13T08:00:00Z', '2026-11-14T10:00:00Z'), 'Searched 13 to 14 November 2026');
  assert.equal(spans('2026-10-30T08:00:00Z', '2026-11-02T10:00:00Z'), 'Searched 30 October to 2 November 2026');
  assert.equal(spans('2026-12-31T08:00:00Z', '2027-01-02T10:00:00Z'), 'Searched 31 December 2026 to 2 January 2027');
  assert.equal(spans(null, null), '');
});

test('the evidence table shows the summary\'s counts, and its rows add up to every record', () => {
  const f = family();
  const rows = (s) => [...D.evidenceSummaryHTML(s).matchAll(/<th scope="row">([^<]*)<\/th><td class="num">([\d,]+)</g)].map((m) => [m[1], +m[2].replace(/,/g, '')]);
  assert.deepEqual(rows(f.summary), [['ID number found', 2], ['Same device name and organization', 2], ['Same device name only', 3],
    ['ID number in the original approval of a supplement', 1], ['ID number that the registry does not hold', 1], ['Set aside by rule', 1]]);
  assert.equal(rows(f.summary).reduce((n, [, k]) => n + k, 0), f.summary.denominators.evidence_records.n);
  // a kind the build holds none of has no row; the four that every build searches for always do
  const few = clone(f.summary); few.metrics.find((m) => m.id === 'evidence_records_identifier_not_resolved').numerator = 0;
  few.tables.evidence_records_by_method_and_validation = { documentary_statement: { quote_confirmed_in_source: 1 } };
  assert.deepEqual(rows(few).map(([name]) => name), ['ID number found', 'Same device name and organization', 'Same device name only', 'Statement entered by a person', 'Set aside by rule']);
});

test('the notes read the reviews and the demographic extractions from the summary', () => {
  const f = family();
  const notes = (change = () => {}) => { const g = family(); change(g); return text(D.notesHTML(g.run, g.summary)); };
  const set = (g, id, n) => { g.summary.metrics.find((m) => m.id === id).numerator = n; };
  assert.match(notes(), /Checked by a person 1 of the 10 evidence records\. A match by name is a lead, not a link\./);
  assert.match(notes((g) => set(g, 'evidence_records_human_reviewed', 0)), /Checked by a person None of the 10 evidence records\./);
  assert.match(notes(), /Scanned pages are not read A study number printed on a scan would be missed\./);
  assert.doesNotMatch(notes((g) => { g.run.sources.text_extraction.ocr = true; }), /Scanned pages/);
  assert.match(notes(), /3 demographic extractions from FDA documents exist so far\. None holds a value\./);
  assert.match(notes((g) => set(g, 'demographic_extractions_with_any_value', 2)), /exist so far\. 2 hold a value\./);
  assert.match(notes((g) => { g.summary.denominators.demographic_extractions.n = 0; }), /No demographic data has been extracted from FDA documents so far\./);
  assert.equal(f.run.sources.text_extraction.ocr, false);
});

test('the methods say what a link is, define every unit as run.json does, and name the build', () => {
  const f = family();
  const html = D.methodsHTML(f.run, f.summary, true); const t = text(html);
  for (const claim of ['A link is one piece of text found in one source', 'It does not say that a study supported, tested or followed a device',
    'A submission is linked only where an ID number was found', 'points to a product family, never to one submission',
    'A match is not dropped when they differ, and agreement alone makes none', 'They decide nothing',
    'Counts from FDA filings are never added to registry counts', 'They do not show that a link is right']) assert.ok(t.includes(claim), claim);
  for (const definition of [...Object.values(f.run.counting_units), ...Object.values(f.run.evidence_kinds)]) assert.ok(t.includes(text(definition)), definition);
  assert.ok(t.includes(`Build ${f.run.run_id}`)); assert.match(t, /engine commit not recorded\./);
  assert.match(t, /API 2\.0\.5, data of 13 Nov 2026/); assert.match(t, /text layer only, no reading of scans/);
  assert.match(t, /Reviews by a person applied: 1 of 1 rows/); assert.match(t, /were made on 1 document, and 1 is malformed/);
  assert.match(t, /grouped by rule and none is curated, so their number is not a number of products/);
  const curated = clone(f.summary); curated.metrics.find((m) => m.id === 'families_curated').numerator = 2;
  assert.match(text(D.methodsHTML(f.run, curated, true)), /Families not marked as curated are grouped by rule and are not a count of products/);
  assert.match(html, /^\s*<details class="fold" open>/); assert.match(D.methodsHTML(f.run, f.summary, false), /^\s*<details class="fold">/);
});

// ---------------------------------------------------------------- the submissions with their studies

test('the submissions that share a number are listed with their studies and where the number stands', () => {
  const f = family();
  const html = D.linkedHTML({ ...f }, blank({ evidence: studies(f) })); const t = text(html);
  assert.equal((html.match(/<tbody>/g) || []).length, f.summary.tables.coverage_overall.verified_link);
  assert.match(t, /2 Mar 2021 Zorbex Scan \(v2\.1\) Fictional Imaging, Inc\., 510\(k\) K990001 Reader study of an imaging aid Fictional Imaging Inc\., NCT99000001 510\(k\) summary, page 3 See the quote for NCT99000001/);
  assert.match(t, /13 Feb 2018 Quanta Triage Viza Labs Ltd, De Novo DEN990005 Stroke workflow evaluation Fictional University, NCT99000003 Study’s record: intervention name See the quote for NCT99000003/);
  assert.match(html, /data-dl-goto="submissions\|K990001\|NCT99000001"/);
  assert.match(html, /href="https:\/\/clinicaltrials\.gov\/study\/NCT99000001"/);
  assert.match(html, /href="https:\/\/www\.accessdata\.fda\.gov\/scripts\/cdrh\/cfdocs\/cfPMN\/pmn\.cfm\?ID=K990001"/);
  assert.doesNotMatch(t, /K990002|NCT99009999/, 'a number the registry does not hold is no shared number');
});

test('a study is listed once for a submission, with every document and field that carries the number', () => {
  const f = family();
  const [rec] = f.evidence.records.filter((r) => r.source.id === 'K990001');
  const also = (over) => { const r = clone(rec); r.link_id += over.id; Object.assign(r.evidence, over.evidence); return r; };
  const found = D.studiesOf([rec, also({ id: 'b', evidence: { document_type: '510k_decision_summary', location: { page: 5 }, other_pages: [7, 9] } }),
    also({ id: 'c', evidence: { source_kind: 'registry_record', location: { registry_field: 'protocolSection.armsInterventionsModule.interventions[].name' } } }),
    also({ id: 'd', evidence: { source_kind: 'registry_record', location: { registry_field: 'protocolSection.referencesModule.seeAlsoLinks[].url' } } })]);
  assert.equal(found.length, 1);
  assert.deepEqual(clone(found[0].places), ['510(k) summary, page 3', '510(k) decision summary, pages 5, 7 and 9', 'Study’s record: intervention name, web link']);
  // records that are not a confirmed number, or that a person rejected, name no study here
  const rejected = clone(rec); rejected.human_review = 'rejected';
  assert.equal(D.studiesOf([rejected, ...f.evidence.records.filter((r) => r.source.id !== 'K990001' && r.automated_validation !== 'identifier_confirmed')]).length, 0);
  assert.equal(D.studiesOf(undefined).length, 0);
  // two studies stand in two rows beside one submission
  const second = clone(rec); second.target.id = 'NCT99000002'; second.link_id += 'e'; f.evidence.records.push(second);
  const html = D.linkedHTML({ ...f }, blank({ evidence: studies(f) }));
  assert.match(html, /<td class="dl-date" data-label="Decision" rowspan="2">2 Mar 2021<\/td>\s*<th scope="rowgroup" rowspan="2">/);
});

test('before the studies are read the list says so, and a failed read has a button', () => {
  const f = family();
  assert.match(text(D.linkedHTML({ ...f }, blank())), /K990001 Loading…/);
  const failed = D.linkedHTML({ ...f }, blank({ evidenceError: 'HTTP 503' }));
  assert.match(text(failed), /K990001 Not loaded.* The studies could not be loaded \(HTTP 503\)\. Try again/);
  assert.match(failed, /data-dl-evidence="1"/); assert.doesNotMatch(failed, /Loading…/);
});

test('a phone shows the first four submissions and a button for the rest', () => {
  const f = family();
  const linked = f.submissions.submissions.find((s) => s.coverage_overall === 'verified_link');
  f.submissions.submissions = Array.from({ length: 6 }, (_, i) => ({ ...clone(linked), submission_number: `K99100${i}` }));
  const drawn = (over) => { const html = D.linkedHTML({ ...f }, blank(over)); return [(html.match(/<tbody>/g) || []).length, /data-dl-all="1">Show all 6</.test(html)]; };
  assert.deepEqual(drawn({ narrow: true }), [4, true]);
  assert.deepEqual(drawn({ narrow: true, allLinked: true }), [6, false]);
  assert.deepEqual(drawn({}), [6, false]);
});

// ---------------------------------------------------------------- rows, filters, list

test('rows expand to route, state and reason, and to tallies by kind, as the engine wrote them', () => {
  const f = family();
  const cells = D.coverageOf(row(f, 'K990001'), f.submissions);
  assert.deepEqual(cells.map((c) => c.route), f.run.vocabularies.coverage_routes);
  const scan = cells.find((c) => c.route === 'nct_citation_scan');
  assert.equal(scan.state, 'verified_link'); assert.match(scan.reason, /1 identifier-confirmed evidence record/);
  assert.deepEqual({ ...D.countsOf(row(f, 'K990001'), f.submissions) }, { submission_identifier: 1, family_name_and_organisation: 1,
    family_name_only: 0, parent_submission: 0, set_aside_by_rule: 0, other: 0 });
  assert.equal(D.countsOf(row(f, 'P990007/S002'), f.submissions).parent_submission, 1);
});

test('filters select rows by coverage state, pathway and text; families are listed by their members', () => {
  const f = family(); const rows = f.submissions.submissions;
  const numbers = (flt) => D.filterSubmissions(rows, { coverage: '', pathway: '', query: '', ...flt }).map((s) => s.submission_number);
  assert.equal(numbers({}).length, 8);
  assert.deepEqual(numbers({ coverage: 'verified_link' }), ['K990001', 'DEN990005']);
  assert.deepEqual(numbers({ pathway: 'pma_supplement' }), ['P990007/S002']);
  assert.deepEqual(numbers({ query: 'k990003' }), ['K990003']);
  assert.deepEqual(numbers({ query: 'zorbex' }), ['K990001', 'K990002']);           // device name
  assert.deepEqual(numbers({ query: 'Pearl, Co.' }), ['K990003']);                  // a raw spelling of the company
  assert.deepEqual(numbers({ query: 'viza labs' }), ['DEN990005']);                 // organisation
  assert.deepEqual(numbers({ coverage: 'verified_link', pathway: 'de_novo' }), ['DEN990005']);
  assert.deepEqual(numbers({ query: 'no such device' }), []);
  const fams = (flt) => [...D.filterFamilies(f.families.families, rows, { coverage: '', pathway: '', query: '', ...flt })];   // a plain array of this realm
  assert.equal(fams({}).length, 7);
  assert.deepEqual(clone(fams({ query: 'zorbex' }).map((x) => x.submission_numbers)), [['K990001', 'K990002']]);
  assert.deepEqual(fams({ coverage: 'verified_link' }).map((x) => x.family_name), ['Zorbex Scan (v2.1)', 'Quanta Triage']);
  assert.deepEqual(fams({ query: 'K990008' }).map((x) => x.family_name), ['Lumora']);
});

test('the submission list shows the date, device, company, route, number, result and tallies by kind', () => {
  const f = family();
  const html = D.listHTML({ ...f }, blank(), store());
  assert.deepEqual([...html.matchAll(/<th scope="col">([^<]*)<\/th>/g)].map((m) => m[1]), ['Decision', 'Device and company', 'Route', 'Submission', 'Result']);
  const rows = html.split('<tr class="dl-row">').slice(1).map(text);
  assert.equal(rows.length, 8);
  assert.equal(rows[0], '2 Mar 2021 Zorbex Scan (v2.1) Fictional Imaging, Inc. 510(k) K990001 Shares an ID number Records: 1 by ID number, 1 by name and organization Details K990001');
  // a record set aside by rule is no match, so the row does not tally it (the opened entry names it)
  assert.equal(D.countsOf(row(f, 'K990003'), f.submissions).set_aside_by_rule, 1);
  assert.equal(rows[2], '5 Jan 2022 Auto Segmentation Pearl Co 510(k) K990003 Not searched Details K990003');
  assert.match(html, /<p role="status">1 to 8 of 8<\/p>/);
  assert.match(text(html), /A match by name belongs to the whole product family, so it is listed on each of the family’s submissions\./);
  assert.equal((html.match(/data-dl-open="[^"]+" aria-expanded="false"/g) || []).length, 8);
  assert.match(D.listHTML({ ...f }, blank({ query: 'nothing' }), store()), /role="status">No submission matches\./);
});

test('a page holds 25 entries, and only the pages there are have a button', () => {
  const f = family(); const one = row(f, 'K990001');
  f.submissions.submissions = Array.from({ length: 60 }, (_, i) => ({ ...one, submission_number: `K9${String(i).padStart(5, '0')}` }));
  const page = (n) => { const html = D.listHTML({ ...f }, blank({ page: n }), store());
    return [(html.match(/class="dl-row"/g) || []).length, /role="status">([^<]*)</.exec(html)[1], ...[...html.matchAll(/data-dl-page="(\d+)">([^<]*)</g)].map((m) => `${m[1]} ${m[2]}`)]; };
  assert.deepEqual(page(0), [25, '1 to 25 of 60', '1 Next 25']);
  assert.deepEqual(page(1), [25, '26 to 50 of 60', '0 Previous 25', '2 Next 10']);
  assert.deepEqual(page(2), [10, '51 to 60 of 60', '1 Previous 25']);
  assert.deepEqual(page(9), page(2), 'a page past the end is the last one');
  f.submissions.submissions.length = 1;
  assert.deepEqual(page(0), [1, '1 of 1']);
});

test('the family list shows the dates, name, company, members and tallies, and says who made the families', () => {
  const f = family();
  const html = D.listHTML({ ...f }, blank({ unit: 'families' }), store());
  const rows = html.split('<tr class="dl-row">').slice(1).map(text);
  assert.equal(rows.length, 7);
  assert.equal(rows[0], '2 Mar 2021 to 9 Jun 2023 Zorbex Scan (v2.1) Fictional Imaging, Inc. 2 K990001, K990002 1 by ID number, 1 by name and organization, 1 of another kind Details Zorbex Scan (v2.1)');
  assert.equal(rows[1], '5 Jan 2022 Auto Segmentation Pearl Co 1 K990003 None Details Auto Segmentation');
  assert.match(text(html), /A rule puts submissions in one family when the organization and the core name of the device are the same\. No person has checked the families\./);
  assert.doesNotMatch(html, /Curated by a person/);
  const [first] = Object.values(f.families.families); first.status = 'curated';
  f.summary.metrics.find((m) => m.id === 'families_curated').numerator = 1;
  const curated = D.listHTML({ ...f }, blank({ unit: 'families' }), store());
  assert.match(curated, /<small>Curated by a person<\/small>/); assert.match(text(curated), /Families curated by a person are marked\./);
  assert.match(D.listHTML({ ...f }, blank({ unit: 'families', query: 'nothing' }), store()), /No product family matches\./);
});

test('values from the data are escaped', () => {
  const f = family();
  row(f, 'K990001').device_name = '<img src=x onerror=1>';
  f.evidence.records.find((r) => r.source.id === 'K990001').evidence.quote = 'NCT99000001 <script>alert(1)</script>';
  const html = D.listHTML({ ...f }, blank({ open: { unit: 'submissions', id: 'K990001' }, detail: loaded(f) }), store());
  assert.doesNotMatch(html, /<img|<script/); assert.match(html, /&lt;img/); assert.match(html, /&lt;script&gt;/);
  f.evidence.records.find((r) => r.source.id === 'K990001').study.brief_title = '<b onclick=1>';
  const linked = D.linkedHTML({ ...f }, blank({ evidence: studies(f) }));
  assert.doesNotMatch(linked, /<img|<b onclick/); assert.match(linked, /&lt;b onclick/);
});

// ---------------------------------------------------------------- the detail view

const detail = (f, sn, over = {}, drafts = store()) => D.submissionDetailHTML(row(f, sn), { ...f }, blank({ open: { unit: 'submissions', id: sn }, detail: loaded(f), ...over }), drafts);

test('an open submission shows its rows and spellings on the list, its family and what a name cannot tell', () => {
  const f = family();
  const zorbex = text(detail(f, 'K990001'));
  assert.match(zorbex, /^Zorbex Scan \(v2\.1\) K990001 510\(k\), decided 2 Mar 2021\. Fictional Imaging, Inc\. Review panel: Radiology\. Product code: QIH\./);
  assert.match(zorbex, /2 rows \(numbers 1, 2\): the rows are identical in every column\./);
  assert.match(zorbex, /Company as listed: “Fictional Imaging, Inc\.”\. Device as listed: “Zorbex Scan \(v2\.1\)”\. Decision date as listed: “3\/2\/21”\./);
  assert.match(zorbex, /Product family: 2 submissions “Zorbex Scan \(v2\.1\)”\. Grouped by rule: same organization and same core name\./);
  assert.match(zorbex, /A match by name cannot tell these 2 submissions apart: a study that names the device may be about any of them\./);
  assert.match(zorbex, /K990002 , Zorbex Scan, decided 9 Jun 2023: Possible match, not checked/);
  assert.match(zorbex, /The list and FDA’s own record do not differ in the four fields compared/);
  const pearl = text(detail(f, 'K990003'));
  assert.match(pearl, /the rows differ only in a spelling of the company or device\. Company as listed: “Pearl Co”, “Pearl, Co\.”/);
  assert.match(pearl, /Values that differ between the rows: Company: “Pearl Co”, “Pearl, Co\.”/);
  assert.match(pearl, /not grouped with any other submission, because the listed name is only a type of device/);
  assert.doesNotMatch(pearl, /cannot tell these/);
  assert.match(text(detail(f, 'K990004')), /the rows disagree on something other than a spelling.*Primary Product Code: “AAA”, “BBB”/);
});

test('official-record differences are shown with both values, and no comparison is claimed without a record', () => {
  const f = family();
  row(f, 'K990001').official_differs_from_list = { applicant: { listed: ['Fictional Imaging, Inc.'], official: 'Fictional Imaging Holdings' },
    product_code: { listed: 'QIH', official: 'LLZ' } };
  const t = text(detail(f, 'K990001'));
  assert.match(t, /applicant: the list has “Fictional Imaging, Inc\.”; FDA’s record has “Fictional Imaging Holdings”/);
  assert.match(t, /product code: the list has “QIH”; FDA’s record has “LLZ”/); assert.match(t, /neither is chosen over the other/);
  row(f, 'K990002').official_record_available = false;
  assert.match(text(detail(f, 'K990002')), /No FDA record was retrieved for this number, so the list was not compared with one\./);
});

test('documents show type, link, text status, retrieval date and short checksum; a granting letter is not a summary', () => {
  const f = family();
  const html = detail(f, 'DEN990005'); const t = text(html);
  assert.match(t, /De Novo granting letter FDA’s label: Classification Order DEN990005\.pdf Text read 1 of 1 pages with text 13 Nov 2026 8cdcda8f58db Kept as regulatory evidence; not treated as a decision summary or a demographic summary\. Not expected to describe who was studied:/);
  assert.match(t, /De Novo decision summary FDA’s label: Decision Summary DEN990005\.pdf Text read 2 of 2 pages with text 13 Nov 2026 10bb993aa998 May describe who was studied:/);
  assert.match(html, /<a href="https:\/\/www\.accessdata\.fda\.gov\/cdrh_docs\/reviews\/DEN990005\.pdf" target="_blank" rel="noopener">DEN990005\.pdf<\/a>/);
  assert.match(html, /<code title="[0-9a-f]{64}">8cdcda8f58db<\/code>/);
  assert.match(t, /Not retrieved FDA’s label: Classification Order DEN990005\.pdf Not read No: not found None None/);
  const pma = text(detail(f, 'P990006'));
  assert.match(pma, /Summary of safety and effectiveness \(PMA\).*Scan with no text layer, not read/);
  assert.match(pma, /PMA approval order.*Kept as regulatory evidence; not treated as a decision summary or a demographic summary\./);
  assert.match(text(detail(f, 'P990007/S002')), /A document of the original submission, not of this supplement\./);
  // a URL that is not FDA's is text, not a link
  f.documents.documents.K990001[0].url = 'javascript:alert(1)';
  assert.doesNotMatch(detail(f, 'K990001'), /href="javascript/);
});

test('the result is shown search by search with its name and the engine\'s reason', () => {
  const f = family();
  const t = text(detail(f, 'K990001'));
  assert.match(t, /The result is Shares an ID number , from: text of every document held for the submission, scanned for NCT ids\./);
  for (const cell of D.coverageOf(row(f, 'K990001'), f.submissions)) {
    assert.ok(t.includes(`${f.run.coverage_routes[cell.route]} ${STATES[cell.state]} ${cell.reason}`), cell.route);
  }
});

test('an evidence record shows every field, and the published review apart from any draft', () => {
  const f = family();
  const html = detail(f, 'K990001');
  const own = html.slice(html.indexOf('Evidence records for this submission'), html.indexOf('Evidence records for its product family'));
  const o = text(own);
  assert.match(own, /<article class="dl-record" data-dl-study="NCT99000001" tabindex="-1" aria-label="Evidence record, NCT99000001">/);
  assert.match(o, /^Evidence records for this submission Reader study of an imaging aid NCT99000001 /);
  assert.match(own, /<blockquote>A clinical study \(ClinicalTrials\.gov NCT99000001\) enrolled 412 patients at three sites\.<\/blockquote>/);
  assert.match(o, /Where it is 510\(k\) summary, page 3 \( open the document at FDA \)\. Matched text: “NCT99000001”/);
  assert.match(o, /What it belongs to Submission K990001 /);
  assert.match(o, /What it shows A document of the submission cites the study /);
  assert.match(o, /How it was found The study’s number is in a document of this submission /);
  assert.match(o, /Version of the source document checksum 61dd9b421c23 ; retrieved 13 Nov 2026; .*text extraction pypdf-[\w.-]+; registry data of 13 Nov 2026 \(API 2\.0\.5\); study record retrieved 13 Nov 2026/);
  assert.match(o, /Confidence ID number NCT id in the text of a 510k_summary \(page 3\)/);
  assert.match(o, /Automatic check ID number confirmed: the citation exists, and the number belongs to a real record the cited id resolves to a registry record with that id the document belongs to this submission/);
  assert.match(o, /Study Lead sponsor Fictional Imaging Inc\.; status completed/);
  assert.match(own, /href="https:\/\/clinicaltrials\.gov\/study\/NCT99000001"/);
  assert.match(o, /Dates, for reference only Study start 1 Mar 2019; primary completion 15 Jan 2020; completion not recorded; first posted not recorded K990001, decided 2 Mar 2021: primary completion on or before the FDA decision date/);
  // the one published review of the fixture, as the engine applied it
  assert.match(o, /Checked by a person: Accepted, Explicitly cited supporting study, reviewed 13 Nov 2026\. Reason: Fictional review:/);
  assert.match(o, /This record already has a row in devices\/reviews\.csv/);
  assert.doesNotMatch(o, /Draft review, not yet recorded/);
});

test('a family-level record is marked as not for the submission alone, with the organization as evidence', () => {
  const f = family();
  const html = detail(f, 'K990001');
  const t = text(html.slice(html.indexOf('Evidence records for its product family'), html.indexOf('Set aside by rule')));
  assert.equal(D.FAMILY_MARK, 'Possible match for the product family, not for this submission alone');
  assert.match(t, /What it belongs to Possible match for the product family, not for this submission alone What it shows/);
  assert.match(t, /Where it is Field intervention_name of NCT99000001\. Matched text: “zorbex scan”/);
  assert.match(t, /Organization Listed manufacturer “Fictional Imaging, Inc\.” and the study’s lead sponsor “Fictional Imaging Inc\.” \(normalised exact\)\. Agreement supports a match and is not required for one\./);
  assert.match(t, /Automatic check Not confirmed string evidence only; no identifier joins the study to any submission of the family/);
  assert.match(t, /K990001, decided 2 Mar 2021: .* K990002, decided 9 Jun 2023: /);
  assert.match(t, /Checked by a person: Not reviewed/);
  // the supplement: evidence of the original submission, family level, never the supplement's own
  const supp = text(detail(f, 'P990007/S002'));
  assert.match(supp, /not for this submission alone\. The evidence belongs to the original submission, not to this supplement/);
  assert.match(supp, /How it was found The study’s number is in a document of the original submission, not of this supplement/);
  // a cited id the registry does not hold: absent study facts are said to be absent
  const unresolved = text(detail(f, 'K990002'));
  assert.match(unresolved, /No title held for this study NCT99009999/);
  assert.match(unresolved, /ID number not found: the registry holds no study with it/);
  assert.match(unresolved, /Lead sponsor not held; status not held; registry lookup: not found/);
});

test('records set aside by rule load only on request, with the rule', () => {
  const f = family();
  const before = detail(f, 'K990003');
  assert.match(before, /<h5>Set aside by rule<\/h5>/);
  assert.match(before, /data-dl-setaside="1">Show the 1 record<\/button>/);
  assert.doesNotMatch(before, /NCT99000004/);
  const after = detail(f, 'K990003', { setAside: { file: f.setAside, bySource: bySource(f.setAside) }, showSetAside: true });
  assert.match(after, /id="dl-setaside" tabindex="-1"/); assert.match(after, /NCT99000004/);
  assert.match(text(after), /the device’s name returns 50 or more studies and no sponsor agrees, or the submission’s number is in no field of the study’s record\. None is a possible match\./);
  assert.match(text(after), /Automatic check Rejected by rule the submission number stands in no field of the returned record/);
  assert.match(text(detail(f, 'K990001')), /No record was set aside here\./);
});

test('an open family shows its members, the statement and the records of the family and of each member', () => {
  const f = family();
  const fid = row(f, 'K990001').family_id;
  const fam = { family_id: fid, ...f.families.families[fid] };
  const html = D.familyDetailHTML(fam, { ...f }, blank({ unit: 'families', open: { unit: 'families', id: fid }, detail: loaded(f) }), store());
  const t = text(html);
  assert.match(t, /^Zorbex Scan \(v2\.1\) Fictional Imaging, Inc\. Grouped by rule: same organization and same core name\. A match by name cannot tell these 2 submissions apart/);
  assert.match(t, /Evidence records for the family/); assert.match(t, /Evidence records for K990001/); assert.match(t, /Evidence records for K990002/);
  assert.match(html, /Possible match for the product family, not for one of its submissions/);
  assert.equal((html.match(/<article class="dl-record/g) || []).length, 3);
});

// ---------------------------------------------------------------- draft reviews

const draft = (over = {}) => ({ human_review: 'rejected', reviewed_relationship: '', note: 'The quote is about a predicate.', reviewed_on: '2026-11-14', run_id: fx('run.json').run_id, ...over });

test('a draft must satisfy the rules the engine loader applies to devices/reviews.csv', () => {
  const run = fx('run.json');
  assert.equal(D.draftProblem(draft(), run), null);
  assert.equal(D.draftProblem(draft({ human_review: 'accepted', reviewed_relationship: 'related_validation_study' }), run), null);
  assert.match(D.draftProblem(draft({ human_review: '' }), run), /Choose a decision: accepted, rejected, unresolved\./);
  assert.match(D.draftProblem(draft({ human_review: 'unreviewed' }), run), /Choose a decision/);
  assert.match(D.draftProblem(draft({ human_review: 'accepted' }), run), /must say which relationship was accepted/);
  assert.match(D.draftProblem(draft({ reviewed_relationship: 'supports_the_device' }), run), /not one the engine accepts/);
  assert.match(D.draftProblem(draft({ note: '   ' }), run), /note giving the reason is required/);
  assert.match(D.draftProblem(draft({ reviewed_on: '14/11/2026' }), run), /YYYY-MM-DD/);
  assert.equal(D.localDate(new Date(2026, 0, 5)), '2026-01-05');
});

test('review rows export in the column order of devices/reviews.csv, quoted as CSV', () => {
  const run = fx('run.json');
  assert.deepEqual([...D.REVIEW_COLUMNS], ['link_id', 'human_review', 'reviewed_relationship', 'reviewed_on', 'note']);
  const out = D.reviewRowsCSV({
    'link:bbbb': draft({ human_review: 'accepted', reviewed_relationship: 'documented_postmarket_study', note: 'Says "post-market", page 4, then\nnames the device.' }),
    'link:aaaa': draft({ note: ' plain reason ' }),
    'link:cccc': draft({ human_review: 'accepted' }),                       // incomplete: left out and named
  }, run);
  assert.equal(out.text,
    'link_id,human_review,reviewed_relationship,reviewed_on,note\n' +
    'link:aaaa,rejected,,2026-11-14,plain reason\n' +
    'link:bbbb,accepted,documented_postmarket_study,2026-11-14,"Says ""post-market"", page 4, then\nnames the device."\n');
  assert.equal(out.n_rows, 2); assert.deepEqual([...out.skipped], ['link:cccc']);
  assert.equal(D.reviewRowsCSV({}, run).text, 'link_id,human_review,reviewed_relationship,reviewed_on,note\n');
  // a complete draft saved while an earlier build was shown is left out and named, never exported
  const mixed = D.reviewRowsCSV({ 'link:aaaa': draft(), 'link:dddd': draft({ run_id: 'devices-2026-01-01-0000000000-00000000' }),
    'link:eeee': draft({ run_id: undefined }) }, run);
  assert.equal(mixed.n_rows, 1); assert.deepEqual([...mixed.earlier_build], ['link:dddd', 'link:eeee']);
  assert.doesNotMatch(mixed.text, /link:dddd|link:eeee/);
  assert.equal(D.EXPORT_SENTENCE, 'Decisions made here take effect only when these rows are added to devices/reviews.csv in the engine repository and the build is rerun.');
});

test('drafts are held in memory and mirrored to storage; the pane works when storage is missing or throws', () => {
  const kept = {};
  const good = { getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = v; }, removeItem: (k) => { delete kept[k]; } };
  let s = D.draftStore(good);
  s.set('link:1', draft());
  assert.equal(s.persisted(), true); assert.deepEqual(JSON.parse(kept[D.STORAGE_KEY]), { 'link:1': draft() });
  assert.deepEqual({ ...D.draftStore(good).get('link:1') }, draft(), 'a later visit reads the mirror back');
  s.clear(); assert.equal(D.STORAGE_KEY in kept, false); assert.deepEqual({ ...s.all() }, {});
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('denied'); } };
  for (const storage of [null, throwing]) {
    s = D.draftStore(storage);
    s.set('link:2', draft()); assert.deepEqual({ ...s.get('link:2') }, draft()); assert.equal(s.persisted(), false);
    s.remove('link:2'); assert.equal(s.get('link:2'), null); s.clear();
  }
  kept[D.STORAGE_KEY] = '{not json'; assert.deepEqual({ ...D.draftStore(good).all() }, {});
  kept[D.STORAGE_KEY] = JSON.stringify({ 'link:3': 'accepted', 'link:4': draft() });
  assert.deepEqual(Object.keys(D.draftStore(good).all()), ['link:4'], 'an entry that is not a draft is dropped');
  const f = family();
  assert.match(text(D.draftsHTML(blank(), f.run, D.draftStore(null))), /does not allow storage here, so drafts last only until the page is closed or reloaded\. No draft review in this browser\./);
});

// A pane element without a DOM: it records what was drawn, what was given focus and what was
// scrolled into view. The list of linked submissions is the one part that is refilled by itself.
function pane() {
  const focused = [], scrolled = [];
  const el = { innerHTML: '', contains: () => true,
    querySelector: (sel) => {
      const node = { focus: () => focused.push(sel), scrollIntoView: () => scrolled.push(sel), value: '', setSelectionRange() {} };
      if (sel === '#dl-linked') Object.defineProperty(node, 'innerHTML', { set: (html) => {
        el.innerHTML = el.innerHTML.replace(/(<div id="dl-linked">)[\s\S]*?(<\/div><\/section>)/, (all, from, to) => from + html + to);
      } });
      return node;
    } };
  const click = (dataset, open = false) => el.onclick({ target: { closest: () => ({ dataset, parentElement: { open } }) } });
  return { el, focused, scrolled, click };
}
const serve = (f, over = {}) => (path) => {
  const name = path.replace('data/devices/', '');
  if (name in over) return over[name]();
  const key = { 'run.json': 'run', 'summary.json': 'summary', 'submissions.json': 'submissions', 'families.json': 'families',
    'evidence.json': 'evidence', 'evidence_set_aside.json': 'setAside', 'documents.json': 'documents' }[name];
  return key ? Promise.resolve(clone(f[key])) : Promise.reject(new Error('HTTP 404'));
};
const tick = () => new Promise((r) => setTimeout(r, 0));

test('a draft review never changes the published status or any count, and is labelled as not yet recorded', async () => {
  const f = family(); const L = fresh(); const { el, click, focused } = pane();
  const id = f.evidence.records.find((r) => r.source.id === 'DEN990005').link_id;       // published status: unreviewed
  await L.open(el, { fetchJSON: serve(f), storage: null, today: () => '2026-11-14' }); await tick();
  // every count the pane publishes: the headline, the results, the linked submissions, the evidence and the notes
  const published = () => el.innerHTML.slice(0, el.innerHTML.indexOf('id="dl-browse-h"'));
  const before = published();
  assert.match(text(before), /1 of the 10 evidence records/);
  click({ dlOpen: 'DEN990005' }); await tick(); await tick();
  assert.match(el.innerHTML, /id="dl-detail"/);
  assert.match(text(el.innerHTML), /Checked by a person: Not reviewed/);
  // saving with nothing chosen is refused, and nothing is stored
  click({ dlSave: id });
  assert.match(text(el.innerHTML), /Choose a decision: accepted, rejected, unresolved\./);
  assert.match(text(el.innerHTML), /No draft review in this browser\./);
  el.onchange({ target: { dataset: { dlDecision: id }, value: 'accepted', checked: true } });
  el.oninput({ target: { dataset: { dlNote: id }, value: 'The record names the cleared device as its intervention.' } });
  click({ dlSave: id });
  assert.match(text(el.innerHTML), /An accepted link must say which relationship was accepted\./);
  assert.match(el.innerHTML, /value="accepted" data-dl-decision="[^"]+" checked/, 'what the reader entered survives the redraw');
  assert.match(el.innerHTML, />The record names the cleared device as its intervention\.<\/textarea>/);
  el.onchange({ target: { dataset: { dlRelationship: id }, value: 'documented_postmarket_study' } });
  click({ dlSave: id });
  const t = text(el.innerHTML);
  assert.match(t, /Draft review, not yet recorded: Accepted, Documented post-market study, dated 14 Nov 2026\. Reason: The record names the cleared device as its intervention\./);
  assert.match(t, /Checked by a person: Not reviewed/, 'the published status is unchanged');
  assert.match(t, /1 draft review, not yet recorded\./);
  assert.equal(focused.at(-1), `[data-dl-save="${id}"]`);
  assert.equal(published(), before, 'every published count is as it was');
  // export: the sentence, the rows, in order
  click({ dlExport: '1' });
  assert.ok(el.innerHTML.includes(`<b>${L.EXPORT_SENTENCE}</b>`));
  assert.ok(el.innerHTML.includes(`link_id,human_review,reviewed_relationship,reviewed_on,note\n${id},accepted,documented_postmarket_study,2026-11-14,The record names the cleared device as its intervention.\n</textarea>`));
  assert.equal(focused.at(-1), '#dl-export-text');
  // clearing asks first, then removes the drafts and nothing else
  click({ dlClear: '1' }); assert.match(text(el.innerHTML), /Clear 1 draft from this browser\?/);
  click({ dlClearNo: '1' }); assert.match(text(el.innerHTML), /1 draft review, not yet recorded\./);
  click({ dlClear: '1' }); click({ dlClearYes: '1' });
  assert.match(text(el.innerHTML), /No draft review in this browser\./);
  assert.doesNotMatch(el.innerHTML, /Draft review, not yet recorded/);
  assert.equal(published(), before);
});

test('a draft saved against an earlier build stays readable, with the evidence it was on, even when the record has a new link id', async () => {
  const f = family(); const L = fresh(); const { el, click, focused } = pane();
  const rec = f.evidence.records.find((r) => r.source.id === 'DEN990005');
  const famId = Object.keys(f.families.families)[0]; const fam = f.families.families[famId];
  const earlier = 'devices-2026-01-01-0000000000-00000000';
  const kept = { [L.STORAGE_KEY]: JSON.stringify({
    'link:00000000000000aa': draft({ run_id: earlier, note: 'Quote names the predicate.',
      about: { level: 'submission', entry: 'DEN990005', study: rec.target.id, method: rec.method, quote: rec.evidence.quote } }),
    'link:00000000000000bb': draft({ run_id: earlier, note: 'Saved before drafts recorded their evidence.' }),
    'link:00000000000000cc': draft({ run_id: earlier, about: { level: 'family', entry: famId, study: 'NCT00000000', method: 'device_name_match', quote: 'A name' } }),
  }) };
  const storage = { getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = v; }, removeItem: (k) => { delete kept[k]; } };
  await L.open(el, { fetchJSON: serve(f), storage, today: () => '2026-11-14' }); await tick();
  const drafts = () => el.innerHTML.slice(el.innerHTML.indexOf('id="dl-drafts-h"'), el.innerHTML.indexOf('id="dl-methods-h"'));
  let t = text(drafts());
  assert.match(t, /3 drafts were saved against an earlier build/);
  assert.match(t, new RegExp(`link:00000000000000aa , saved against build ${earlier} : Rejected, dated 14 Nov 2026\\. Reason: Quote names the predicate\\.`));
  assert.ok(t.includes(`On submission DEN990005 and study ${rec.target.id}. `), 'the entry and study it was on');
  assert.ok(t.includes(`Quoted: “${rec.evidence.quote.replace(/\s+/g, ' ').trim()}”`), 'the quoted evidence it was on');
  assert.match(t, /link:00000000000000bb .*Reason: Saved before drafts recorded their evidence\. Saved before drafts recorded the evidence they were on; the link id is all that names it\./);
  assert.ok(t.includes(`On family ${fam.family_name} and study NCT00000000`));
  assert.equal((drafts().match(/data-dl-goto=/g) || []).length, 2, 'an entry still in this build can be shown');
  // none is exported, and the export says where they are
  click({ dlExport: '1' });
  assert.match(text(el.innerHTML), /0 rows.*3 drafts saved against an earlier build are left out and listed above\./);
  // clearing names them before discarding them
  click({ dlClear: '1' }); assert.match(text(el.innerHTML), /Clear 3 drafts from this browser, including 3 saved against an earlier build\?/);
  click({ dlClearNo: '1' });
  // "Show this entry" clears the filters, finds the entry and opens it
  click({ dlGoto: `families|${famId}` }); await tick(); await tick();
  assert.match(el.innerHTML, /id="dl-detail"/);
  assert.ok(el.innerHTML.includes(`id="dl-search" class="text-field" value="${fam.submission_numbers[0]}"`));
  click({ dlGoto: 'submissions|DEN990005' }); await tick(); await tick();
  assert.match(el.innerHTML, /id="dl-detail"/); assert.ok(el.innerHTML.includes('id="dl-search" class="text-field" value="DEN990005"'));
  // one can be removed on its own
  click({ dlRemoveEarlier: 'link:00000000000000bb' });
  assert.equal(focused.at(-1), '#dl-drafts-h');
  assert.deepEqual(Object.keys(JSON.parse(kept[L.STORAGE_KEY])).sort(), ['link:00000000000000aa', 'link:00000000000000cc']);
  assert.match(text(el.innerHTML), /2 drafts were saved against an earlier build/);
  // a draft saved now carries the evidence it is on
  el.onchange({ target: { dataset: { dlDecision: rec.link_id }, value: 'rejected', checked: true } });
  el.oninput({ target: { dataset: { dlNote: rec.link_id }, value: 'About a predicate.' } });
  click({ dlSave: rec.link_id });
  assert.deepEqual(JSON.parse(kept[L.STORAGE_KEY])[rec.link_id].about,
    { level: 'submission', entry: 'DEN990005', study: rec.target.id, method: rec.method, quote: rec.evidence.quote });
  t = text(el.innerHTML);
  assert.match(t, /2 drafts were saved against an earlier build/, 'a draft for this build is not listed with them');
});

// ---------------------------------------------------------------- loading and focus

test('two opens of the pane while its first load is in flight share it, and a failed load is asked again', async () => {
  const f = family(); const L = fresh(); const { el } = pane();
  let release; const held = new Promise((r) => { release = r; });
  let asked = 0, attempt = 0;
  // The first request for submissions.json is held, and any second request would fail: the
  // reader switching panes and back must not start one.
  const fetchJSON = serve(f, { 'submissions.json': () => { asked++; return ++attempt === 1 ? held.then(() => clone(f.submissions)) : Promise.reject(new Error('HTTP 503')); } });
  const first = L.open(el, { fetchJSON, storage: null, today: () => '2026-11-14' });
  const second = L.open(el, { fetchJSON, storage: null, today: () => '2026-11-14' });
  await tick(); release(); await Promise.all([first, second]); await tick();
  assert.equal(asked, 1, 'one request for the first load');
  assert.match(el.innerHTML, /class="plain-table dl-list/);
  assert.doesNotMatch(el.innerHTML, /role="alert"/);
  // A load that fails is drawn as a failure, and the next open asks again.
  const M = fresh(); const p2 = pane(); let tries = 0;
  const flaky = serve(f, { 'submissions.json': () => (++tries === 1 ? Promise.reject(new Error('HTTP 503')) : Promise.resolve(clone(f.submissions))) });
  await M.open(p2.el, { fetchJSON: flaky, storage: null, today: () => '2026-11-14' });
  assert.match(text(p2.el.innerHTML), /The study-link data could not be read: HTTP 503\./);
  await M.open(p2.el, { fetchJSON: flaky, storage: null, today: () => '2026-11-14' });
  assert.equal(tries, 2); assert.doesNotMatch(p2.el.innerHTML, /role="alert"/);
});

test('the manifest is read past the cache, and a file from an earlier build is read once more', async () => {
  const f = family(); const L = fresh(); const { el, click } = pane();
  const calls = [];
  const fetchJSON = (path, reload) => {
    const name = path.replace('data/devices/', '');
    calls.push([name, Boolean(reload)]);
    return serve(f)(path).then((file) => ((name === 'families.json' || name === 'evidence.json') && !reload ? { ...file, run_id: 'devices-an-earlier-build' } : file));
  };
  await L.open(el, { fetchJSON, storage: null });
  assert.deepEqual(calls.slice(0, 5), [['run.json', true], ['summary.json', false], ['submissions.json', false], ['families.json', false], ['families.json', true]]);
  assert.match(el.innerHTML, /dl-list/); assert.doesNotMatch(el.innerHTML, /role="alert"/);
  // the evidence is read once the pane is drawn, for the studies it names, and only once
  await tick(); await tick();
  assert.deepEqual(calls.slice(5), [['evidence.json', false], ['evidence.json', true]]);
  assert.match(el.innerHTML, /NCT99000001/);
  // the documents are fetched when a row is first opened, not before, and only once
  click({ dlOpen: 'K990001' }); await tick(); await tick();
  assert.deepEqual(calls.slice(7), [['documents.json', false]]);
  assert.match(text(el.innerHTML), /510\(k\) summary FDA’s label: Summary K990001\.pdf/);
  click({ dlClose: '1' }); click({ dlOpen: 'K990002' }); await tick();
  assert.equal(calls.length, 8);
  // the set-aside file is fetched only when asked for
  assert.ok(!calls.some(([name]) => name === 'evidence_set_aside.json'));
  click({ dlClose: '1' }); click({ dlOpen: 'K990003' }); await tick();
  click({ dlSetaside: '1' }); await tick(); await tick();
  assert.deepEqual(calls.at(-1), ['evidence_set_aside.json', false]);
  assert.match(el.innerHTML, /NCT99000004/);
});

test('the studies are filled in without a redraw of the pane, and a failed read of them is asked again', async () => {
  const f = family(); const L = fresh(); const { el, click, focused } = pane();
  let tries = 0;
  const fetchJSON = serve(f, { 'evidence.json': () => (++tries === 1 ? Promise.reject(new Error('HTTP 503')) : Promise.resolve(clone(f.evidence))) });
  await L.open(el, { fetchJSON, storage: null });
  assert.match(text(el.innerHTML), /K990001 Loading…/);
  // what a reader has typed since the first draw is not taken from them when the file lands
  el.innerHTML = el.innerHTML.replace('id="dl-search"', 'id="dl-search" data-typed');
  await tick(); await tick();
  assert.match(el.innerHTML, /data-typed/); assert.deepEqual(focused, []);
  assert.match(text(el.innerHTML), /K990001 Not loaded.*The studies could not be loaded \(HTTP 503\)\. Try again/);
  click({ dlEvidence: '1' });
  assert.equal(focused.at(-1), '#dl-linked-h'); assert.match(text(el.innerHTML), /K990001 Loading…/);
  await tick(); await tick();
  assert.equal(tries, 2);
  assert.match(text(el.innerHTML), /510\(k\) summary, page 3 See the quote for NCT99000001/);
  assert.doesNotMatch(el.innerHTML, /role="alert"/);
});

test('“See the quote” opens the submission at the record of that study, past any filter', async () => {
  const f = family(); const L = fresh(); const { el, click, focused, scrolled } = pane();
  await L.open(el, { fetchJSON: serve(f), storage: null }); await tick();
  el.onchange({ target: { id: 'dl-coverage', value: 'not_searched', dataset: {} } });
  click({ dlGoto: 'submissions|K990001|NCT99000001' });
  assert.match(text(el.innerHTML), /Loading the evidence records and documents…/);
  await tick(); await tick();
  assert.ok(el.innerHTML.includes('id="dl-search" class="text-field" value="K990001"'));
  assert.match(el.innerHTML, /data-dl-open="K990001" aria-expanded="true"/);
  assert.deepEqual([focused.at(-1), scrolled.at(-1)], ['[data-dl-study="NCT99000001"]', '[data-dl-study="NCT99000001"]']);
  // a row opened from the list itself stays where the reader sees it
  const n = scrolled.length; click({ dlClose: '1' }); click({ dlOpen: 'K990001' });
  assert.equal(scrolled.length, n);
});

test('on a phone the long list is a section that opens, and “See the quote” opens it', async () => {
  const f = family(); const { el, click } = pane();
  const narrow = { matches: true }; const L = fresh({ matchMedia: () => narrow });
  await L.open(el, { fetchJSON: serve(f), storage: null }); await tick();
  assert.match(el.innerHTML, /<details class="fold"><summary id="dl-browse-h" data-dl-toggle="browse">Browse every submission<\/summary>/);
  assert.match(el.innerHTML, /<details class="fold"><summary id="dl-drafts-h"/); assert.match(el.innerHTML, /<details class="fold"><summary id="dl-methods-h"/);
  click({ dlGoto: 'submissions|K990001|NCT99000001' }); await tick(); await tick();
  assert.match(el.innerHTML, /<details class="fold" open><summary id="dl-browse-h"/);
  // a section the reader opens or closes is remembered by the next draw
  click({ dlToggle: 'methods' }, false); click({ dlClose: '1' });
  assert.match(el.innerHTML, /<details class="fold" open><summary id="dl-methods-h"/);
  // a wider window shows the list outright
  narrow.matches = false; narrow.onchange();
  assert.match(el.innerHTML, /<h3 id="dl-browse-h">Browse every submission<\/h3>/);
});

test('a failed load of the set-aside records keeps a button that asks again', async () => {
  const f = family(); const L = fresh(); const { el, click, focused } = pane();
  let fail = true; const asked = [];
  const fetchJSON = (path, reload) => {
    if (path.endsWith('evidence_set_aside.json')) {
      asked.push(Boolean(reload));
      if (fail) return Promise.reject(new Error('HTTP 503'));
    }
    return serve(f)(path);
  };
  await L.open(el, { fetchJSON, storage: null });
  click({ dlOpen: 'K990003' }); await tick(); await tick();
  click({ dlSetaside: '1' }); await tick(); await tick();
  assert.match(text(el.innerHTML), /Could not load the records set aside \(HTTP 503\)\./);
  assert.match(el.innerHTML, /data-dl-setaside="1">Try again<\/button>/);
  assert.doesNotMatch(el.innerHTML, /NCT99000004/);
  assert.equal(focused.at(-1), '[data-dl-setaside]', 'focus moves to the retry button, not out of the pane');
  fail = false;
  click({ dlSetaside: '1' }); await tick(); await tick();
  assert.equal(asked.length, 2, 'asked once more');
  assert.doesNotMatch(el.innerHTML, /Could not load the records set aside/);
  assert.match(el.innerHTML, /NCT99000004/);
  assert.equal(focused.at(-1), '#dl-setaside');
});

test('a set-aside load that lands after the row was reopened redraws the open row, not leaving its button disabled', async () => {
  const f = family(); const L = fresh(); const { el, click, focused } = pane();
  let release;
  const held = new Promise((r) => { release = r; });
  await L.open(el, { fetchJSON: serve(f, { 'evidence_set_aside.json': () => held.then(() => clone(f.setAside)) }), storage: null });
  click({ dlOpen: 'K990003' }); await tick(); await tick();
  click({ dlSetaside: '1' }); await tick();
  assert.match(el.innerHTML, /data-dl-setaside="1" disabled>Loading…<\/button>/);
  click({ dlClose: '1' }); click({ dlOpen: 'K990003' }); await tick(); await tick();     // a new request
  assert.match(el.innerHTML, /data-dl-setaside="1" disabled>Loading…<\/button>/);
  const before = focused.length;
  release(); await tick(); await tick();
  assert.match(el.innerHTML, /data-dl-setaside="1">Show the 1 record<\/button>/, 'the open row is redrawn when the load lands');
  assert.doesNotMatch(el.innerHTML, /id="dl-setaside"/, 'the records are not forced open for the row reopened');
  assert.equal(focused.length, before, 'focus is not moved');
});

test('the stylesheet is balanced: every rule block that opens is closed', () => {
  // The site has no build step, so a brace left open is served as committed and can swallow every
  // rule after it into a media query.
  const css = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  for (const ch of css) {
    depth += ch === '{' ? 1 : ch === '}' ? -1 : 0;
    assert.ok(depth >= 0, 'a block closes that was never opened');
  }
  assert.equal(depth, 0, 'a block is left open');
  // the device pane's rules stand at the top level, outside any media query
  const at = css.indexOf('#ai-devices {');
  assert.ok(at > 0, 'the stylesheet lost the AI Devices rules');
  let d = 0; for (const ch of css.slice(0, at)) d += ch === '{' ? 1 : ch === '}' ? -1 : 0;
  assert.equal(d, 0, 'the AI Devices rules are not nested in another block');
});

test('a rule that prints a column name before a cell names its own table', () => {
  // Other tabs use data-label too, on a button or with a label of their own, so a bare [data-label] doubles their words.
  const css = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{[^{}]*attr\(data-label\)[^{}]*\}/g)].map(([, selector]) => selector.trim());
  assert.ok(rules.some(selector => selector.includes('.dl-list')), 'the device tables lost their labels');
  assert.deepEqual(rules.filter(selector => !/^(:is\()?[.#][\w-]+/.test(selector)), []);
});

test('absent data says so, and data that fails the contract is refused rather than half-drawn', async () => {
  const f = family();
  let L = fresh(); let p = pane();
  await L.open(p.el, { fetchJSON: () => Promise.reject(new Error('HTTP 404')), storage: null });
  assert.match(p.el.innerHTML, /The study-link data is not available on this site\./);
  assert.doesNotMatch(p.el.innerHTML, /<table/);
  L = fresh(); p = pane();
  await L.open(p.el, { fetchJSON: serve(f, { 'summary.json': () => Promise.resolve({ ...clone(f.summary), run_id: 'devices-other' }) }), storage: null });
  assert.match(p.el.innerHTML, /could not be read: summary\.json belongs to a different build/);
  L = fresh(); p = pane();
  const bad = clone(f.submissions); bad.submissions[2].coverage_overall = 'linked';
  await L.open(p.el, { fetchJSON: serve(f, { 'submissions.json': () => Promise.resolve(bad) }), storage: null });
  assert.match(p.el.innerHTML, /could not be read: K990003 has a coverage state this view does not know \(linked\)/);
  assert.doesNotMatch(p.el.innerHTML, /<table/);
  // an evidence file that breaks a rule is refused when a row is opened; the list stays
  L = fresh(); p = pane();
  const ev = clone(f.evidence); ev.records.find((r) => r.method === 'device_name_match').level = 'submission';
  await L.open(p.el, { fetchJSON: serve(f, { 'evidence.json': () => Promise.resolve(ev) }), storage: null });
  p.click({ dlOpen: 'K990001' }); await tick(); await tick();
  assert.match(text(p.el.innerHTML), /Could not load the evidence records \(.*a name match reaches a family only\)/);
  assert.doesNotMatch(p.el.innerHTML, /<article class="dl-record/);
  // loadHead, which the Device list pane's counts use, rejects in the same cases
  await assert.rejects(fresh().loadHead(() => Promise.reject(new Error('HTTP 404'))), /HTTP 404/);
  await assert.rejects(fresh().loadHead(serve(f, { 'summary.json': () => Promise.resolve({ ...clone(f.summary), run_id: 'x' }) })), /different build/);
});

test('opening moves focus to the detail, Escape closes it and returns focus, and controls keep focus', async () => {
  const f = family(); const L = fresh(); const { el, click, focused } = pane();
  await L.open(el, { fetchJSON: serve(f), storage: null });
  assert.deepEqual(focused, [], 'opening the pane does not move focus');
  click({ dlOpen: 'P990007/S002' }); await tick(); await tick();
  assert.equal(focused.at(-1), '#dl-detail');
  assert.match(el.innerHTML, /data-dl-open="P990007\/S002" aria-expanded="true" aria-controls="dl-detail"/);
  assert.match(el.innerHTML, /id="dl-detail" role="region" tabindex="-1" aria-label="Evidence for P990007\/S002"/);
  let prevented = false;
  el.onkeydown({ key: 'Escape', preventDefault: () => { prevented = true; } });
  assert.ok(prevented); assert.doesNotMatch(el.innerHTML, /id="dl-detail"/);
  assert.equal(focused.at(-1), '[data-dl-open="P990007/S002"]');
  el.onkeydown({ key: 'Escape', preventDefault: () => { throw new Error('nothing is open'); } });
  click({ dlOpen: 'K990001' }); await tick(); click({ dlOpen: 'K990001' });                 // the row's own button closes it too
  assert.doesNotMatch(el.innerHTML, /id="dl-detail"/); assert.equal(focused.at(-1), '[data-dl-open="K990001"]');
  el.onchange({ target: { id: 'dl-coverage', value: 'verified_link', dataset: {} } });
  assert.equal(focused.at(-1), '#dl-coverage'); assert.match(text(el.innerHTML), / 1 to 2 of 2 /);
  el.oninput({ target: { id: 'dl-search', value: 'quanta', dataset: {} } });
  assert.equal(focused.at(-1), '#dl-search'); assert.match(text(el.innerHTML), / 1 of 1 A match by name/);
  click({ dlUnit: 'families' });
  assert.equal(focused.at(-1), '[data-dl-unit="families"]'); assert.match(text(el.innerHTML), / 1 of 1 A rule puts/);
  assert.match(el.innerHTML, /data-dl-unit="families" aria-pressed="true"/);
});

test('a file that arrives after the row was closed draws nothing', async () => {
  const f = family(); const L = fresh(); const { el, click, focused } = pane();
  let release;
  const held = new Promise((resolve) => { release = () => resolve(clone(f.evidence)); });
  await L.open(el, { fetchJSON: serve(f, { 'evidence.json': () => held }), storage: null });
  click({ dlOpen: 'K990001' }); await tick();
  assert.match(text(el.innerHTML), /Loading the evidence records and documents…/);
  click({ dlClose: '1' });
  // the late file names the studies of the linked submissions; the rest of the pane, the closed row included, is as it was
  const rest = () => el.innerHTML.replace(/<div id="dl-linked">[\s\S]*?<\/div><\/section>/, '');
  const closed = rest(), moves = focused.length;
  release(); await tick(); await tick();
  assert.equal(rest(), closed, 'the late file must not reopen the row');
  assert.equal(focused.length, moves, 'nor move the focus');
  assert.match(el.innerHTML, /data-dl-goto="submissions\|K990001\|NCT99000001"/);
});

test('a row opened while another row\'s files are loading is drawn when they land', async () => {
  const f = family(); const L = fresh(); const { el, click } = pane();
  let release; let asked = 0;
  const held = new Promise((resolve) => { release = () => resolve(clone(f.evidence)); });
  await L.open(el, { fetchJSON: serve(f, { 'evidence.json': () => { asked++; return held; } }), storage: null });
  click({ dlOpen: 'K990001' }); await tick();
  click({ dlOpen: 'K990002' }); await tick();
  assert.match(text(el.innerHTML), /Loading the evidence records and documents…/);
  release(); await tick(); await tick();
  assert.doesNotMatch(text(el.innerHTML), /Loading the evidence records and documents…/);
  assert.match(el.innerHTML, /data-dl-open="K990002" aria-expanded="true"/);
  assert.match(el.innerHTML, /id="dl-detail"/);
  assert.equal(asked, 1, 'the two rows share one request');
});

test('a failed load of a row\'s files is asked again when a row is next opened', async () => {
  const f = family(); const L = fresh(); const { el, click } = pane();
  let calls = 0;
  await L.open(el, { fetchJSON: serve(f, { 'evidence.json': () => (++calls === 1 ? Promise.reject(new Error('HTTP 503')) : Promise.resolve(clone(f.evidence))) }), storage: null });
  click({ dlOpen: 'K990001' }); await tick(); await tick();
  assert.match(text(el.innerHTML), /HTTP 503/);
  click({ dlOpen: 'K990002' }); await tick(); await tick();
  assert.equal(calls, 2);
  assert.doesNotMatch(text(el.innerHTML), /HTTP 503|Loading the evidence records/);
});

// ---------------------------------------------------------------- the tab: wiring

const app = read('app.js');
function slice(startMarker, endMarker = '\n}\n') {
  const start = app.indexOf(startMarker);
  assert.ok(start >= 0, `app.js lost ${startMarker}`);
  return app.slice(start, app.indexOf(endMarker, start) + endMarker.length);
}

test('index.html loads the two modules keyed, in order and before app.js, and app.js opens them from the pane switch', () => {
  const html = read('index.html');
  const at = ['device_list.js', 'device_links.js', 'app.js'].map((name) => html.indexOf(`src="${name}?v=`));
  assert.ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2], 'device_list.js, then device_links.js, must load, keyed, before app.js');
  const section = html.slice(html.indexOf('<section id="ai-devices"'), html.indexOf('</section>', html.indexOf('<section id="ai-devices"')));
  assert.match(section, /id="ai-devices-pane-switch" role="group" aria-label="AI devices view"/);
  assert.match(section, /<button type="button" data-dpane="list" aria-pressed="true">Device list</);
  assert.match(section, /<button type="button" data-dpane="links" aria-pressed="false">Study links</);
  assert.match(section, /id="ai-devices-links-pane" hidden/); assert.doesNotMatch(section, /id="ai-devices-list-pane"[^>]*hidden/);
  assert.match(section, /id="ai-devices-links-meta" hidden/); assert.doesNotMatch(section, /id="ai-devices-list-meta"[^>]*hidden/);
  assert.match(app, /'#ai-devices-pane-switch \[data-dpane\]'\)\.forEach\(b => b\.addEventListener\('click'/);
  for (const name of ['device_list.js', 'device_links.js']) assert.match(read('tests/docs_wiring.test.mjs'), new RegExp(`KEYED_ASSETS = \\[[^\\]]*'${name.replace('.', '\\.')}'`));
});

test('the pane switch shows one pane with its title line, marks its button, and opens the study links only when chosen', () => {
  const opened = [];
  const nodes = Object.fromEntries(['list', 'links'].flatMap((name) => ['pane', 'meta'].map((part) => [`ai-devices-${name}-${part}`, { hidden: name === 'links', innerHTML: '' }])));
  const hidden = () => ['list', 'links'].map((name) => [nodes[`ai-devices-${name}-pane`].hidden, nodes[`ai-devices-${name}-meta`].hidden]);
  const buttons = ['list', 'links'].map((dpane) => ({ dataset: { dpane }, state: {}, setAttribute(k, v) { this.state[k] = v; } }));
  const retried = [];
  const ctx = { document: { getElementById: (id) => nodes[id], querySelectorAll: () => buttons },
    window: { DeviceLinks: { open: (el, deps) => opened.push([el, typeof deps.fetchJSON, deps.meta, deps.listSha256]) } }, outcomesFetchJSON: () => {},
    retryAIDeviceUnits: () => retried.push(1) };
  vm.runInNewContext(`let aiDevicesPane = 'list'; let aiDevicesSourceSha256 = 'ab12';\n${slice('function setAIDevicesPane(pane) {')}\nthis.set = setAIDevicesPane;`, ctx);
  ctx.set('links');
  assert.equal(retried.length, 1, 'a pane switch asks again for the counts of submissions and families if they are lacking');
  assert.deepEqual(hidden(), [[true, true], [false, false]]);
  assert.deepEqual(buttons.map((b) => b.state['aria-pressed']), ['false', 'true']);
  assert.deepEqual(opened, [[nodes['ai-devices-links-pane'], 'function', nodes['ai-devices-links-meta'], 'ab12']]);
  ctx.set('list');
  assert.deepEqual(hidden(), [[false, false], [true, true]]);
  assert.equal(opened.length, 1, 'the list pane does not open the study links');
  ctx.set(null);
  assert.deepEqual(hidden(), [[false, false], [true, true]], 'null keeps the pane last open');
  ctx.window.DeviceLinks = undefined; ctx.set('links');
  assert.match(nodes['ai-devices-links-pane'].innerHTML, /did not load \(device_links\.js\)/);
});

// ---------------------------------------------------------------- the published data

const DIR = 'data/devices/';
const published = existsSync(at(DIR + 'run.json'));
const FAMILY = ['documents.json', 'evidence.json', 'evidence_set_aside.json', 'families.json', 'run.json', 'submissions.json', 'summary.json'];
const PRIVATE_KEY = /reviewer|model|prompt|raw_?response|email|token|api_?key|local_pdf_path/i;
function privateKeys(value, path = '') {
  if (Array.isArray(value)) return value.flatMap((v, i) => privateKeys(v, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => (PRIVATE_KEY.test(k) ? [`${path}.${k}`] : []).concat(privateKeys(v, `${path}.${k}`)));
  }
  return [];
}

test('the published family is one build whose files match the sha256 in run.json', { skip: !published && 'data/devices/ is not published' }, () => {
  assert.deepEqual(readdirSync(at(DIR)).sort(), FAMILY, 'only the artifact family may be in data/devices/');
  const load = (name) => JSON.parse(read(DIR + name));
  const run = load('run.json');
  assert.deepEqual(Object.keys(run.files).sort(), FAMILY.filter((n) => n !== 'run.json'));
  for (const [name, digest] of Object.entries(run.files)) {
    assert.equal(createHash('sha256').update(readFileSync(at(DIR + name))).digest('hex'), digest, `${name} differs from run.json`);
  }
  const f = { run, summary: load('summary.json'), submissions: load('submissions.json'), families: load('families.json'),
    evidence: load('evidence.json'), setAside: load('evidence_set_aside.json'), documents: load('documents.json') };
  assert.equal(D.dataProblem(f.run, f.summary, parts(f)), null);
  assert.match(run.run_id, /-[0-9a-f]{8}$/, 'the run id ends with a digest of the build\'s files');
  assert.equal(run.scheduled, false);
  // rows and records are the units the summary counts; nothing is recounted here beyond lengths
  const n = (key) => f.summary.denominators[key].n;
  assert.equal(f.submissions.submissions.length, n('submissions'));
  assert.equal(Object.keys(f.families.families).length, n('families'));
  assert.equal(f.evidence.records.length + f.setAside.records.length, n('evidence_records'));
  assert.deepEqual(run.records, { 'evidence.json': f.evidence.records.length, 'evidence_set_aside.json': f.setAside.records.length });
  // nothing private or machine-local reaches a published file, and no source URL carries a query string
  assert.deepEqual(FAMILY.flatMap((name) => privateKeys(load(name), name)), []);
  assert.doesNotMatch(JSON.stringify(run), /https?:\/\/[^\s"]*\?/);
  for (const list of Object.values(f.documents.documents)) for (const d of list) assert.match(d.url, /^https:\/\/www\.accessdata\.fda\.gov\/[^?#\s]*$/, d.document_id);
});

test('what the pane shows of the published build agrees with its files', { skip: !published && 'data/devices/ is not published' }, () => {
  const load = (name) => JSON.parse(read(DIR + name));
  const summary = load('summary.json'), submissions = load('submissions.json').submissions, evidence = load('evidence.json');
  // the seven results are every submission, once each
  const states = summary.tables.coverage_overall;
  for (const [state, n] of Object.entries(states)) assert.equal(submissions.filter((s) => s.coverage_overall === state).length, n, state);
  assert.equal(Object.values(states).reduce((n, k) => n + k, 0), summary.denominators.submissions.n);
  // the kinds of match are every record, once each
  const kinds = [...D.evidenceSummaryHTML(summary).matchAll(/<td class="num">([\d,]+)</g)].map((m) => +m[1].replace(/,/g, ''));
  assert.equal(kinds.reduce((n, k) => n + k, 0), summary.denominators.evidence_records.n);
  // every submission said to share a number has its study, and every place has words of its own
  const by = bySource(evidence);
  for (const s of submissions.filter((x) => x.coverage_overall === 'verified_link')) {
    const found = D.studiesOf(by[s.submission_number]);
    assert.ok(found.length > 0, s.submission_number);
    for (const x of found) { assert.ok(x.facts.brief_title, x.id); assert.doesNotMatch(x.places.join(' '), /another field|undefined|Other document/, `${s.submission_number} ${x.id}`); }
  }
});
