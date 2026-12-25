/**
 * AI demographic extraction tab, beta (device_pilot.js): the pilot in which three models read one FDA
 * document per device.
 *
 * Runs the module in a vm on the files the site serves and on short records made here. What the tab
 * must not do again: show the empty answers of a document that describes no study as a finding about
 * the device. It does not render in a browser; the served-page check is separate (verify.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const json = (p) => JSON.parse(read(p));
const module = (extra = {}) => { const ctx = { globalThis: {}, ...extra }; vm.runInNewContext(read('device_pilot.js'), ctx); return ctx.globalThis.DevicePilot; };
const P = module();
const text = (html) => html.replace(/<\/(?:div|small|td|th|dd|dt|p|h\d)>|<small>/g, ' ').replace(/<[^>]+>/g, '').replace(/&rsquo;/g, '’').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const served = { answers: json('data/fda_demographics_extracted.json'), documents: json('data/devices/documents.json').documents,
  tokens: json('data/fda_token_metrics.json'), papers: json('data/lit_ses_extracted.json') };
const rows = (html) => [...html.matchAll(/<tr role="row">\s*<th role="rowheader"[\s\S]*?<\/tr>/g)].map((m) => m[0]);
const cells = (row) => [...row.matchAll(/<td role="cell" data-label="([^"]*)">([\s\S]*?)<\/td>/g)].map((m) => [text(m[1]), text(m[2])]);

const wrap = (value, page = 1) => ({ value, exact_quote: 'a quote', page_number: page });
const model = (label, data) => ({ label, data });
const FDA = 'https://www.accessdata.fda.gov/cdrh_docs/';
const record = (number, models, over = {}) => ({ submission_number: number, device_name: `Device ${number}`, panel: 'Radiology', decision_date: '3/2/21',
  source_url: `${FDA}pdf/${number}.pdf`, page_count: 5, models: Object.fromEntries(models.map((m, i) => [`m${i}`, m])), ...over });
const letter = (number) => ({ url: `${FDA}pdf/${number}.pdf`, category: 'granting_letter', demographic_summary_candidate: false, availability: 'retrieved', n_pages: 5, retrieved_at: '2026-04-16' });
const summary = (number, folder = 'reviews') => ({ url: `${FDA}${folder}/${number}.pdf`, category: 'decision_summary', demographic_summary_candidate: true, availability: 'retrieved', n_pages: 12, retrieved_at: '2026-11-13' });
const nothing = () => model('Model A', { total_participants: wrap('Not Reported', 0), sex: { female_evidence: '', female: wrap(-1, 0) } });

// ---------------------------------------------------------------- the pilot served here

test('the served pilot: every device was read from a letter, and the tab says so before any answer', () => {
  const html = P.view(served);
  assert.match(html, /<h3 class="tab-headline">The pilot read the wrong FDA document for all 8 devices<\/h3>/);
  assert.match(text(html), /granting letters, which do not describe a study, so an empty answer says nothing about the device\. FDA’s decision summaries do describe the studies\. No model has read them\./);
  assert.match(text(html), /8 devices, documents fetched 16 April 2026/);
  assert.equal(rows(html).length, served.answers.length);
  rows(html).forEach((row, i) => {
    const r = served.answers[i];
    const held = served.documents[r.submission_number];
    assert.equal(held.find((d) => d.url === r.source_url).category, 'granting_letter', r.submission_number);
    const right = held.find((d) => d.category === 'decision_summary');
    assert.deepEqual([...row.matchAll(/href="([^"]+)"/g)].map((m) => m[1]), [r.source_url, right.url], 'the letter, then the summary of the same submission');
    assert.deepEqual(cells(row).slice(1, 3), [['Granting letter, read', `${r.page_count} pages`], ['Decision summary, not read', `${right.n_pages} pages`]]);
  });
  assert.doesNotMatch(text(html), /not reported|0%/i, 'an empty answer is never put as a fact about the device');
});

test('the served pilot: the ages it found are shown with the models that found them, and a broken answer is named', () => {
  const found = rows(P.view(served)).map((row) => cells(row)[3][1]);
  assert.deepEqual(found, [
    'Ages the device is for: 18–80 years Sonnet 4.6 and Opus 4.7, page 1 Haiku 4.5’s answer was broken',
    'Ages the device is for: ≥18 years Haiku 4.5 and Sonnet 4.6, page 1',
    'Nothing',
    'Nothing Part of Haiku 4.5’s answer was broken',
    'Ages the device is for: Above the age of 6 and under 65 years old Sonnet 4.6 and Opus 4.7, page 1 Haiku 4.5’s answer was broken',
    'Nothing',
    'Nothing',
    'Ages the device is for: 5 through 67 years of age All three models, page 1',
  ]);
});

test('the notes hold for the served files: what was asked, the tokens, and the papers', () => {
  const answers = served.answers.flatMap((r) => Object.values(r.models).map((m) => m.data.data || m.data)).filter((a) => 'sex' in a);
  assert.equal(answers.length, 22, 'two of the 24 answers have no fields at all');
  for (const a of answers) {
    for (const asked of ['total_participants', 'sex', 'gender', 'race_nih_omb', 'ethnicity', 'geography', 'socioeconomic_status']) assert.ok(asked in a, asked);
    for (const not of ['age', 'disability_and_functional_limitations']) assert.ok(!(not in a), `${not} was asked for after all`);
  }
  const notes = text(P.view(served).split('labeled-notes')[1]);
  for (const m of Object.values(served.tokens.per_model)) assert.ok(notes.includes(`${m.label} read ${m.total_input_tokens.toLocaleString('en-US')} and wrote ${m.total_output_tokens.toLocaleString('en-US')}.`));
  assert.match(notes, /also read 8 papers\. None gives an FDA submission number, so none can be set beside a device\./);
  assert.doesNotMatch(P.view(served), /\$\d/, 'no cost: the file holds three times the list price for one model');
});

// ---------------------------------------------------------------- other pilots

test('the headline counts only the devices whose document describes no study', () => {
  const a = record('DEN1', [nothing()]);
  const b = record('DEN2', [nothing()], { source_url: `${FDA}reviews/DEN2.pdf` });
  const html = P.view({ answers: [a, b], documents: { DEN1: [letter('DEN1'), summary('DEN1')], DEN2: [letter('DEN2'), summary('DEN2')] } });
  assert.match(text(html), /wrong FDA document for 1 of 2 devices/);
  // the columns now hold two kinds, so each row names its own
  assert.deepEqual(rows(html).map((r) => cells(r).slice(1, 3)), [
    [['The models read', 'Granting letter, 5 pages'], ['Describes the study', 'Decision summary, 12 pages']],
    [['The models read', 'Decision summary, 5 pages'], ['Describes the study', 'The document they read']]]);
  const right = text(P.view({ answers: [b], documents: { DEN2: [summary('DEN2')] } }));
  assert.match(right, /^AI demographic extraction Beta: a pilot on 1 device, documents fetched 13 November 2026 One AI model read an FDA document for one device/);
  assert.match(right, /An empty answer is a fact about the document, not about the device\./);
  assert.doesNotMatch(right, /wrong|says nothing/);
});

test('without the list of documents the tab makes no claim about them, and says why', () => {
  const html = P.view({ answers: [record('DEN1', [nothing()])], documents: null });
  assert.match(text(html), /did not load, so this page cannot say which were the right ones/);
  assert.doesNotMatch(text(html), /wrong/);
  assert.deepEqual(cells(rows(html)[0]).slice(1, 3), [['The models read', 'FDA document, 5 pages'], ['Describes the study', 'Not known']]);
});

test('an answer: 0 is a value; "Not Reported", -1, an empty text and an empty list are not', () => {
  const a = P.answer(model('Model A', { total_participants: wrap(120, 3), sex: { female_evidence: 'a quote', female: wrap(0, 4), male: wrap(120, 4), unknown: wrap(-1, 0) },
    gender: { woman: wrap('Not Reported', 0) }, ethnicity: { hispanic_or_latino: wrap('', 0) }, geography: { countries: wrap(['Japan', 'France'], 2), us_states: wrap([], 0) } }));
  assert.equal(a.state, 'read');
  assert.deepEqual(JSON.parse(JSON.stringify(a.found)), [{ label: 'People', text: '120', page: 3 }, { label: 'Sex', text: 'female 0, male 120', page: 4 }, { label: 'Places', text: 'countries Japan, France', page: 2 }]);
  assert.equal(P.answer(model('Model B', { data: { total_participants: wrap(9) } })).found[0].text, '9', 'one level too deep still reads');
  assert.equal(P.answer(model('Model C', { company_sponsor_name: '\n<parameter name="value">' })).state, 'broken');
  assert.equal(P.answer(model('Model D', { sex: '{"female">', total_participants: wrap(9) })).state, 'partly broken');
});

test('models that disagree stand on their own lines', () => {
  const html = P.view({ answers: [record('DEN1', [model('Model A', { total_participants: wrap(120) }), model('Model B', { total_participants: wrap(12) })]), record('DEN2', [])], documents: null });
  assert.equal(cells(rows(html)[0])[3][1], 'People: 120 Model A, page 1 People: 12 Model B, page 1');
  assert.equal(cells(rows(html)[1])[3][1], 'No model answered');
});

test('names are escaped, and only an address at FDA becomes a link', () => {
  const html = P.view({ answers: [record('DEN1', [nothing()], { device_name: '<b>"A"</b>', source_url: 'https://example.org/x.pdf' })], documents: null });
  assert.ok(html.includes('&lt;b&gt;&quot;A&quot;&lt;/b&gt;'));
  assert.doesNotMatch(html, /<b>|href=/);
});

// "Decision summary, not read" stood 4px from the pages beside it, and read as one line with them.
test('on a phone a label keeps clear of its value, and breaks where it does not fit', () => {
  const [, rule] = read('styles.css').match(/\.device-pilot tbody td \{ display: grid;([^}]*)\}/);
  assert.match(rule, /grid-template-columns: minmax\(0, 12rem\) minmax\(6\.25rem, 1fr\);/);
  assert.match(rule, /column-gap: 0\.5rem;/);
});

test('the tab loads once; after a failure the next visit tries again', async () => {
  const el = { dataset: {}, innerHTML: '' };
  let up = false; const asked = [];
  const tab = module({ fetch: async (url) => { asked.push(url); return up && !url.includes('documents') ? { ok: true, json: async () => json(url) } : { ok: false, status: 503 }; } });
  await tab.open(el);
  assert.match(text(el.innerHTML), /did not load\. Open this tab again to retry\./);
  up = true; await tab.open(el);
  assert.equal(rows(el.innerHTML).length, 8, 'the tab stands without the list of documents');
  const n = asked.length; await tab.open(el);
  assert.equal(asked.length, n, 'a drawn tab is not fetched again');
});
