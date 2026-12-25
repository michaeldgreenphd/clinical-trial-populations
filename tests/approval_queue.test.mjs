/**
 * Approval queue tab, beta (approval_queue.js): what AI models found about people in documents, for a
 * person to approve or reject.
 *
 * Runs the module in a vm on the files the site serves and on short files made here. What the tab must not
 * do again: show a missing count as an answer, call an approximate match explicit, hide a failed file behind
 * an empty queue, or promise that a decision is kept. It does not render in a browser; see verify.md.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';

const at = (p) => new URL(`../${p}`, import.meta.url);
const file = (p) => readFileSync(at(p), 'utf8');
const module = (extra = {}) => { const ctx = { globalThis: {}, ...extra }; vm.runInNewContext(file('approval_queue.js'), ctx); return ctx.globalThis.ApprovalQueue; };
const Q = module();
const plain = (value) => JSON.parse(JSON.stringify(value));
const text = (html) => html.replace(/<\/(?:div|small|td|th|dd|dt|p|h\d|summary|span|button|label|option)>|<small[^>]*>/g, ' ').replace(/<[^>]+>/g, '')
  .replace(/&rsquo;/g, '’').replace(/&[lr]dquo;/g, '"').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const served = { fda: file('data/fda_extracted_latest.csv'), papers: file('data/lit_extracted_latest.csv'), pilot: JSON.parse(file('data/trials_lit_extracted.json')) };

/** The sections of the list by heading, each with its rows: the document, what was found, the record's key. */
const sections = (html) => Object.fromEntries(html.split('<section class="tab-section">').slice(1).map((part) => [text(part.split('</h3>')[0]), {
  lead: text((/<p class="tab-lead">([\s\S]*?)<\/p>/.exec(part) || [, ''])[1]),
  rows: part.split('<details')[0].split(/<th role="rowheader" scope="row">/).slice(1).map((row) => {
    const [head, found] = row.split('</th>');
    return { head: text(head), html: row, found: [...found.matchAll(/<div>([\s\S]*?)<\/div>/g)].map((m) => text(m[1])), key: (/data-record="(\d+)"/.exec(found) || [])[1] };
  }) }]));
const folded = (html) => (html.split('<details class="fold queue-empty">')[1] || '').split('</details>')[0];

const csv = (rows, columns) => [columns.join(','), ...rows.map((row) => columns.map((c) => `"${String(row[c] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n') + '\n';
const FDA = Q.rows(served.fda), LIT = Q.rows(served.papers);
const NONE = 'Not Reported';
const device = (over = {}) => ({ submission_number: 'DEN1', device_name: 'A device', panel: 'Neurology', total_participants: -1, total_participants_evidence: NONE, sex: '{"male": -1, "female": -1}', sex_evidence: NONE,
  race: '{"white": -1, "unknown": -1}', race_evidence: NONE, age_range: NONE, age_range_evidence: NONE, source_url: 'https://www.accessdata.fda.gov/cdrh_docs/pdf14/DEN1.pdf', model: 'm-1', model_label: 'Model 1', ...over });
const paper = (over = {}) => ({ doi: NONE, nct_id: 'NCT00000001', nct_id_evidence: NONE, study_title: 'A cohort study.', ses_notes: 'None', ses_indicators_evidence: NONE, income_reported: 'False', education_reported: 'False',
  detailed_race_breakdown: 'None', detailed_race_breakdown_evidence: NONE, tier: 'Tier 1', model: 'm-1', model_label: 'Model 1', ...over });
const files = (devices, papers, pilot = null) => ({ fda: csv(devices, Object.keys(FDA[0])), papers: csv(papers, Object.keys(LIT[0])), pilot });
const answers = (row) => plain(Q.records(row.device_name ? files([row], []) : files([], [row]))[0].found.map(({ label, text: words, quote }) => [label, words, quote]));

// ---------------------------------------------------------------- the files served here

test('the served queue: the headline counts the records that hold an answer', () => {
  assert.deepEqual([FDA.length, LIT.length], [8, 28]);
  // Counted from the cells themselves, without the module's reading of them.
  const says = (cell) => cell && !/^(-1|none|not reported.*)$/is.test(cell);
  const holds = (r) => (r.device_name
    ? says(r.total_participants) || says(r.age_range) || /: \d/.test(r.sex + r.race)
    : /: \d/.test(r.detailed_race_breakdown) || /%/.test(r.detailed_race_breakdown_evidence) || r.ses_notes.split(/; (?=[a-z_]+: )/).some((part) => /^(?!value|page_number)[a-z_]+: (?!Not Reported)/.test(part)));
  const all = [...FDA, ...LIT];
  assert.equal(all.filter(holds).length, 11);
  const html = Q.view(served);
  assert.match(html, /<h3 class="tab-headline">11 of the 36 records hold an answer to check<\/h3>/);
  assert.match(text(html), /^Approval queue Beta: 36 documents read by AI models /);
  assert.deepEqual(plain(Q.records(served).filter((r) => r.found.length).map((r) => r.key)), all.flatMap((r, i) => (holds(r) ? [i] : [])));
  assert.match(html, /data-tally>11 waiting, 0 approved, 0 rejected<\/p>/);
  assert.match(text(folded(html)), /^25 records hold no answer about people /);
  assert.equal((folded(html).match(/role="rowheader"/g) || []).length, 25);
  assert.doesNotMatch(folded(html), /data-decide/, 'there is nothing in them to approve');
});

test('the served queue: every record says where its document comes from, and an approximate match is never called explicit', () => {
  const html = Q.view(served), parts = sections(html);
  assert.deepEqual(Object.entries(parts).map(([name, part]) => [name, part.rows.length]),
    [['Papers that the trial’s own record lists', 2], ['FDA documents', 4], ['Papers from an approximate search', 5], ['About the queue', 0]]);
  assert.match(parts['Papers from an approximate search'].lead, /^These papers do not name the trial they were matched to\. Check first whether the paper is about that trial\.$/);
  assert.match(parts['FDA documents'].lead, /^An age range here is the one the device is for\. It does not say who took part in a study\.$/);
  assert.doesNotMatch(html, /explicit/i);
  const pdf = Object.fromEntries(served.pilot.map((r) => [r.local_pdf_path, r.nct_id]));
  const links = [...html.matchAll(/Matched to <a href="https:\/\/clinicaltrials\.gov\/study\/(NCT\d{8})"[\s\S]*?href="(data\/[^"]+\.pdf)"/g)].map((m) => [m[2], m[1]]);
  assert.deepEqual(Object.fromEntries(links), pdf, 'each of the 20 papers on trials is linked, beside the trial that the pilot matched it to');
  for (const [path] of links) assert.ok(existsSync(at(path)), path);
  assert.match(text(folded(html)), /Matched to NCT05838664, names NCT06283966 Paper \(PDF, 11 pages\)/, 'the number that the file gives for this paper is another trial’s');
  for (const row of LIT.filter((r) => !r.tier)) assert.ok(html.includes(`href="https://doi.org/${row.doi}"`), row.doi);
  for (const row of FDA) assert.ok(html.includes(`href="${row.source_url}"`), row.submission_number);
});

test('the served queue: values and quotes read as the file has them', () => {
  const parts = sections(Q.view(served));
  const [own, payers] = parts['Papers that the trial’s own record lists'].rows;
  assert.match(own.head, /^Postlicensure observational retrospective safety cohort study.* Matched to NCT03694392 Paper \(PDF, 13 pages\)$/);
  assert.match(own.found[0], /^Race: White 17,172; Black 2,209; Asian 14,536; Hispanic or Latino 12,348; American Indian or Alaska Native 148; Other 2,862; Unknown 11,854 Opus 4\.7: "Native American 46 0\.3 .*"$/);
  assert.equal(own.found.length, 1, '"Not Reported - though notes very lowest incomes are underrepresented" is no answer');
  assert.match(payers.found[0], /^Race: Percentages only Haiku 4\.5: "Race or ethnicity, %: Full-support clinics Asian 1\.6/);
  assert.match(payers.found[1], /^Income: Payer mix data reported showing Medicaid as primary payer .* Haiku 4\.5: "Proportions of patients/);
  assert.deepEqual(parts['FDA documents'].rows.map((r) => [r.head, r.found[0]]).at(-1), ['EyeBOX DEN170091, Neurology FDA document (PDF)',
    'Ages the device is for: 5 through 67 years of age Opus 4.7: "as an aid in the diagnosis of concussion within one week of head injury in patients 5 through 67 years of age"']);
  const iran = parts['Papers from an approximate search'].rows[3];
  assert.match(iran.head, /^Qualitative study/);
  assert.equal(iran.found[0], 'Race: Unknown 26 Haiku 4.5: "Iran is an ethnically diverse country"');
});

test('the page says what a decision is worth, and names nobody', () => {
  const html = Q.view(served);
  assert.match(text(html), /Decisions are lost when the page is reloaded, and nothing else on this site uses them\./);
  assert.doesNotMatch(html, /last gate|public dashboard/i);
  assert.match(html, /<label>Reviewer <input type="text" class="text-field" data-reviewer autocomplete="off" maxlength="40"><\/label>/);
  assert.match(text(html), /Tier 1: the trial’s own record lists the paper \(5\)\. Tiers 2 and 3: an approximate search found it \(5 and 10\)\./);
  // Nothing else reads the queue's two files: if that changes, the sentence above is no longer true.
  for (const other of ['app.js', 'industry_outcomes.js', 'census_benchmarks.js', 'device_links.js']) assert.doesNotMatch(file(other), /_extracted_latest/, other);
});

// ---------------------------------------------------------------- short files

test('a missing value is no answer, and zero is', () => {
  assert.deepEqual(answers(device()), []);
  assert.deepEqual(answers(device({ total_participants: '', sex: '', race: '', age_range: '' })), []);
  assert.deepEqual(answers(device({ total_participants: 0, sex: '{"male": 0, "female": 12}', sex_evidence: 'twelve women' })), [['People', '0', ''], ['Sex', 'Male 0; Female 12', 'twelve women']]);
  assert.deepEqual(answers(device({ total_participants: 1234, race: "{'white': 1000, 'black': -1, 'south_asian': 7}", race_evidence: 'Table 1' })), [['People', '1,234', ''], ['Race', 'White 1,000; south asian 7', 'Table 1']],
    'a group that the page has no name for keeps the file’s');
  assert.deepEqual(answers(paper()), []);
  assert.deepEqual(answers(paper({ ses_notes: 'income: Not Reported; the authors note low incomes; education: None' })), []);
});

test('a note on income and education keeps every part, and only its last part carries the quote', () => {
  assert.deepEqual(answers(paper({ ses_notes: 'education: No degree: 30 (66%); Degree: 14 (32%); Unknown: 1 (2%); adi_area_deprivation_index: mean −2.15; family_size: 3.1', ses_indicators_evidence: 'Table 2' })),
    [['Education', 'No degree: 30 (66%); Degree: 14 (32%); Unknown: 1 (2%)', ''], ['Area deprivation', 'mean −2.15', ''], ['Household size', '3.1', 'Table 2']]);
  assert.deepEqual(answers(paper({ ses_notes: "value: {'education': 'Not Reported'}; page_number: 0" })), [], 'a broken answer');
  assert.deepEqual(answers(paper({ income_reported: 'True', education_reported: 'True' })), [], 'a mark without words is no answer');
  assert.deepEqual(answers(paper({ detailed_race_breakdown_evidence: 'White 61%, Black 12%' })), [['Race', 'Percentages only', 'White 61%, Black 12%']]);
  assert.deepEqual(answers(paper({ detailed_race_breakdown_evidence: 'none of the studies reported ethnic groups' })), []);
});

test('the trial beside a paper is the one it was matched to, or the one it names, and the page tells them apart', () => {
  const source = (row, pilot) => /<small>([\s\S]*?)<\/small><small>([\s\S]*?)<\/small>/.exec(Q.view(files([], [{ detailed_race_breakdown: 'white: 5', ...row }], pilot))).slice(1).map(text);
  const pilot = [{ nct_id: 'NCT00000001', local_pdf_path: 'data/pilot_trials_manuscripts/a_01.pdf', page_count: 1, models: { a: { model_id: 'm-1', data: { extracted_data: { study_design: { value: 'A cohort study.' } } } } } }];
  assert.deepEqual(source(paper(), pilot), ['Matched to NCT00000001', 'Paper (PDF, 1 page)']);
  assert.deepEqual(source(paper({ nct_id: 'NCT00000009', nct_id_evidence: 'see NCT00000009' }), pilot), ['Matched to NCT00000001, names NCT00000009', 'Paper (PDF, 1 page)']);
  // Without the pilot's file the number that a paper names cannot be told from the trial it was matched to.
  assert.deepEqual(source(paper(), null), ['Matched to NCT00000001', 'No link to the paper']);
  assert.deepEqual(source(paper({ nct_id: 'NCT00000009', nct_id_evidence: 'see NCT00000009' }), null), ['names NCT00000009', 'No link to the paper']);
  assert.deepEqual(source(paper({ model: 'm-2' }), pilot), ['Matched to NCT00000001', 'No link to the paper'], 'another model’s description is no match');
  assert.deepEqual(source(paper(), [{ ...pilot[0], local_pdf_path: 'javascript:alert(1).pdf' }]), ['Matched to NCT00000001', 'No link to the paper']);
  // The pilot holds some answers one level deeper, and some written out as text.
  for (const given of [{ data: { study_design: { value: 'A cohort study.' } } }, { study_design: '{"value": "A cohort study."}' }, { study_design: 'A cohort study.' }]) {
    assert.deepEqual(source(paper(), [{ ...pilot[0], models: { a: { model_id: 'm-1', data: { extracted_data: given } } } }])[1], 'Paper (PDF, 1 page)');
  }
});

test('the warning about approximate matches stands only where it is true', () => {
  const lead = (row) => (sections(Q.view(files([], [paper({ tier: 'Tier 2', detailed_race_breakdown: 'white: 5', ...row })], null)))['Papers from an approximate search'] || {}).lead;
  assert.match(lead({}), /^These papers do not name/);
  assert.match(lead({ nct_id_evidence: 'NCT00000001 is registered', nct_id: 'NCT00000001' }), /^These papers do not name/, 'without the pilot’s file nobody can tell');
  const pilot = [{ nct_id: 'NCT00000001', models: { a: { model_id: 'm-1', data: { extracted_data: { study_design: 'A cohort study.' } } } } }];
  const html = Q.view(files([], [paper({ tier: 'Tier 2', detailed_race_breakdown: 'white: 5', nct_id_evidence: 'NCT00000001 is registered' })], pilot));
  assert.equal(sections(html)['Papers from an approximate search'].lead, '');
  assert.equal(sections(Q.view(files([device({ total_participants: 5 })], [])))['FDA documents'].lead, '', 'no age range, nothing to say about one');
});

test('everything from the files is escaped, and only known addresses become links', () => {
  const bad = '<img src=x onerror=alert(1)>"';
  const html = Q.view(files([device({ device_name: bad, panel: bad, submission_number: bad, age_range: bad, age_range_evidence: bad, source_url: 'javascript:alert(1)', model_label: bad }), device({ device_name: bad })],
    [paper({ study_title: bad, detailed_race_breakdown_evidence: `${bad} 5%`, model_label: bad }), paper({ tier: '', doi: `10.1000/x"onclick="alert(1)`, study_title: bad, ses_notes: `income: ${bad}` })]));
  assert.doesNotMatch(html, /<img|javascript:|"onclick/);
  assert.equal((html.match(/No link to the document/g) || []).length, 1);
  assert.equal((html.match(/No link to the paper/g) || []).length, 2);
});

test('the headline and the page hold for a queue of any size', () => {
  const head = (f) => /tab-headline">([^<]*)</.exec(Q.view(f))[1];
  const full = device({ total_participants: 5 });
  assert.equal(head(files([], [])), 'The queue is empty');
  assert.doesNotMatch(Q.view({ fda: '', papers: '', pilot: null }), /data-filter|data-tally/, 'an empty queue has nothing to filter');
  assert.equal(head(files([device(), device()], [])), 'None of the 2 records holds an answer to check');
  assert.equal(head(files([device(), full], [])), '1 of the 2 records holds an answer to check');
  assert.equal(head(files([full], [])), 'The one record holds an answer to check');
  assert.equal(head(files([full, full], [])), 'All 2 records hold an answer to check');
  assert.match(text(folded(Q.view(files([device(), full], [])))), /^1 record holds no answer about people/);
  assert.match(text(Q.view(files([full], []))), /Beta: 1 document read by AI models/);
});

test('the CSV reader keeps commas, line breaks and quotes inside a cell', () => {
  assert.deepEqual(plain(Q.rows('﻿a,b\r\n"x, y","said ""no""\nthen"\r\nlast,\r\n')), [{ a: 'x, y', b: 'said "no"\nthen' }, { a: 'last', b: '' }]);
  assert.deepEqual(plain(Q.rows('a,b\n1,2')), [{ a: '1', b: '2' }]);
  assert.deepEqual(plain(Q.rows('')), []);
});

// ---------------------------------------------------------------- the page

/** A page with just what open() touches: the root, one cell for the record in hand, the reviewer's field, the list and the tally. */
function page(fetch) {
  const nodes = { '[data-tally]': { textContent: '' }, '[data-list]': { innerHTML: '' }, '[data-reviewer]': { value: '' } };
  const el = { dataset: {}, innerHTML: '', querySelector: (s) => nodes[s] };
  const cells = {};
  const cell = (key) => (cells[key] ||= { dataset: { record: String(key) }, innerHTML: '', focused: 0, querySelector() { return { focus: () => { this.focused++; } }; } });
  return { el, nodes, cell, queue: module({ fetch }),
    press: (key, act) => el.onclick({ target: { closest: () => ({ dataset: { decide: act }, closest: () => cell(key) }) } }),
    choose: (name, value) => el.onchange({ target: { value, dataset: { filter: name } } }) };
}
const answered = (over = {}) => async (url) => {
  const name = url.split('/').pop();
  if (over[name] instanceof Error) throw over[name];
  if (over[name]) return { ok: false, status: over[name], text: async () => 'Not found, sorry\nTry the front page, or go back\n', json: async () => ({}) };
  return { ok: true, text: async () => (name.startsWith('fda') ? served.fda : served.papers), json: async () => served.pilot };
};

test('a decision shows in its row, counts, can be undone, and moves nothing', async () => {
  const p = page(answered());
  await p.queue.open(p.el);
  assert.match(p.el.innerHTML, /11 of the 36 records/);
  p.nodes['[data-reviewer]'].value = ' A <b> ';
  p.press(0, 'approved');
  assert.match(p.cell(0).innerHTML, /^<span>Approved by A &lt;b&gt;, \d{1,2}:\d\d [AP]M<\/span><button type="button" class="text-link" data-decide="waiting" aria-label="Undo: BrainScope Ahead 100">Undo<\/button>$/);
  assert.equal(p.cell(0).focused, 1, 'the keyboard stays in the row');
  p.nodes['[data-reviewer]'].value = '';
  p.press(1, 'rejected');
  assert.match(p.cell(1).innerHTML, /^<span>Rejected, \d/);
  assert.equal(p.nodes['[data-tally]'].textContent, '9 waiting, 1 approved, 1 rejected');
  assert.equal(p.nodes['[data-list]'].innerHTML, '', 'the list itself is not drawn again');
  p.press(0, 'waiting');
  assert.match(p.cell(0).innerHTML, /data-decide="approved"[\s\S]*data-decide="rejected"/);
  assert.equal(p.nodes['[data-tally]'].textContent, '10 waiting, 0 approved, 1 rejected');
  const drawn = p.el.innerHTML;
  await p.queue.open(p.el);
  assert.equal(p.el.innerHTML, drawn);
  p.choose('decision', 'rejected');
  assert.equal(p.nodes['[data-tally]'].textContent, '10 waiting, 0 approved, 1 rejected. Showing 1 of the 11', 'a second visit keeps the decisions');
  p.el.onclick({ target: { closest: () => null } });
});

test('each filter leaves the records it names, and the tally says how many are on the page', async () => {
  const p = page(answered());
  await p.queue.open(p.el);
  const left = (name, value) => { p.choose(name, value); const html = p.nodes['[data-list]'].innerHTML;
    return [(html.match(/data-record/g) || []).length, (folded(html).match(/role="rowheader"/g) || []).length, p.nodes['[data-tally]'].textContent]; };
  assert.deepEqual(left('documents', 'fda'), [4, 4, '11 waiting, 0 approved, 0 rejected. Showing 4 of the 11']);
  assert.deepEqual(left('documents', 'papers').slice(0, 2), [7, 21]);
  assert.deepEqual(left('match', '1').slice(0, 2), [2, 3]);
  assert.deepEqual(left('documents', '').slice(0, 2), [2, 3]);
  assert.deepEqual(left('match', '2').slice(0, 2), [2, 3]);
  assert.deepEqual(left('match', '3').slice(0, 2), [3, 7]);
  assert.deepEqual(left('model', 'Haiku 4.5').slice(0, 2), [1, 2]);
  assert.deepEqual(left('match', ''), [2, 6, '11 waiting, 0 approved, 0 rejected. Showing 2 of the 11']);
  assert.deepEqual(left('model', ''), [11, 25, '11 waiting, 0 approved, 0 rejected']);
  p.press(0, 'approved');
  assert.deepEqual(left('decision', 'approved'), [1, 0, '10 waiting, 1 approved, 0 rejected. Showing 1 of the 11']);
  assert.match(p.nodes['[data-list]'].innerHTML, /<span>Approved, /);
  assert.deepEqual(left('decision', 'waiting').slice(0, 2), [10, 0]);
  p.press(1, 'approved');
  assert.equal(p.nodes['[data-tally]'].textContent, '9 waiting, 2 approved, 0 rejected. Showing 10 of the 11', 'the row just decided is still on the page');
  assert.deepEqual(left('decision', 'rejected').slice(0, 2), [0, 0]);
  assert.match(p.nodes['[data-list]'].innerHTML, /No record matches these filters\./);
  p.el.onchange({ target: { value: 'x', dataset: {} } });
  const options = Object.fromEntries([...p.el.innerHTML.matchAll(/<select class="text-field" data-filter="(\w+)">([\s\S]*?)<\/select>/g)].map((m) => [m[1], [...m[2].matchAll(/<option value="([^"]*)">([^<]*)</g)].map((o) => o[2])]));
  assert.deepEqual(options, { documents: ['All', 'FDA documents', 'Papers'], match: ['Any', 'Tier 1', 'Tier 2', 'Tier 3'], model: ['Any', 'Haiku 4.5', 'Opus 4.7', 'Sonnet 4.6'], decision: ['Any', 'Waiting', 'Approved', 'Rejected'] });
});

test('a file that fails is said to have failed, and the next visit tries again', async () => {
  for (const [name, how] of [['fda_extracted_latest.csv', 404], ['lit_extracted_latest.csv', new Error('offline')]]) {
    let down = true;
    const p = page((url) => answered(down ? { [name]: how } : {})(url));
    await p.queue.open(p.el);
    assert.match(p.el.innerHTML, /role="alert">The queue&rsquo;s files did not load\. Open this tab again to retry\.</, name);
    assert.doesNotMatch(p.el.innerHTML, /empty|0 records/);
    down = false;
    await p.queue.open(p.el);
    assert.match(p.el.innerHTML, /11 of the 36 records/, name);
  }
  const p = page(answered({ 'trials_lit_extracted.json': 500 }));
  await p.queue.open(p.el);
  assert.match(p.el.innerHTML, /11 of the 36 records/, 'without the pilot’s file only the links to its papers are missing');
  assert.doesNotMatch(p.el.innerHTML, /href="data\//);
  assert.match(p.el.innerHTML, /No link to the paper/);
});

test('the tab is drawn by this module and loads nothing from another site', () => {
  const html = file('index.html'), app = file('app.js');
  assert.match(html, /<section id="approval-queue" class="tab-content">\s*<div id="approval-queue-root">/);
  assert.ok(html.indexOf('src="approval_queue.js?v=') > 0 && html.indexOf('src="approval_queue.js?v=') < html.indexOf('src="app.js?v='), 'the module is loaded before app.js');
  assert.match(app, /function loadApprovalQueueTab\(\) \{ return ApprovalQueue\.open\(document\.getElementById\('approval-queue-root'\)\); \}/);
  assert.doesNotMatch(app, /cdn\.tailwindcss\.com|@babel\/standalone|react@18|_loadScriptOnce/);
  assert.doesNotMatch(file('approval_queue.js').replace(/\/\*[\s\S]*?\*\//g, ''), /<script|\beval\b|localStorage|sessionStorage/);
});
