/**
 * Paper data extraction tab, beta (paper_pilot.js): the pilot in which three models read published
 * papers that had been matched to registered trials.
 *
 * Runs the module in a vm on the files the site serves and on short records made here. What the tab must
 * not do again: compare a paper with a trial it is not about, call percentages "missing", or read a group
 * the registry does not report as zero. It does not render in a browser; see verify.md for that check.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';

const at = (p) => new URL(`../${p}`, import.meta.url);
const json = (p) => JSON.parse(readFileSync(at(p), 'utf8'));
const module = (extra = {}) => { const ctx = { globalThis: {}, ...extra }; vm.runInNewContext(readFileSync(at('paper_pilot.js'), 'utf8'), ctx); return ctx.globalThis.PaperPilot; };
const P = module();
const plain = (value) => JSON.parse(JSON.stringify(value));
const text = (html) => html.replace(/<\/(?:div|small|td|th|dd|dt|p|h\d|summary|span|button)>|<small[^>]*>/g, ' ').replace(/<[^>]+>/g, '')
  .replace(/&rsquo;/g, '’').replace(/&[lr]dquo;/g, '"').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const served = { papers: json('data/trials_lit_extracted.json'), tokens: json('data/trials_lit_token_metrics.json') };

/** The page in parts: its sections, the rows of the table of papers that name their trial, and each one's comparison. */
const section = (html, heading) => html.split('<section class="tab-section">').find((part) => text(part.split('</h3>')[0]).startsWith(heading)) || '';
const named = (html) => section(html, 'What the').split('<tr role="row">\n                <th role="rowheader" scope="row">').slice(1).map((part) => {
  const [row, fold] = part.split('<details class="fold">');
  return { row, fold, head: text(row.split('</th>')[0]), cells: [...row.matchAll(/<td role="cell" data-label="[^"]*">([\s\S]*?)<\/td>/g)].map((m) => text(m[1])) };
});
const fields = (fold) => Object.fromEntries([...fold.matchAll(/<tr role="row"><th role="rowheader" scope="row">([\s\S]*?)<\/th>([\s\S]*?)<\/tr>/g)]
  .map(([, label, rest]) => [text(label), Object.fromEntries([...rest.matchAll(/<td role="cell" data-label="([^"]*)">([\s\S]*?)<\/td>/g)].map((m) => [m[1], text(m[2])]))]));

const wrap = (value, quote = '', page = 1) => ({ value, exact_quote: quote, page_number: page });
const model = (label, extracted_data) => ({ label, data: { extracted_data } });
const paper = (nct, models, over = {}) => ({ nct_id: nct, tier: 'Tier 1', local_pdf_path: `data/pilot_trials_manuscripts/${nct}_01.pdf`, page_count: 9,
  metadata: { condition: 'Oncology', ctgov_total_participants: 900 }, models: Object.fromEntries(models.map((m, i) => [`m${i}`, m])), ...over });
const about = (nct, more = {}) => ({ associated_nct_ids: wrap([nct]), study_design: wrap('A cohort study.'), ...more });
const A = 'NCT00000001', B = 'NCT00000002';
const record = (nct, over = {}) => ({ nct_id: nct, brief_title: `Trial ${nct}`, enrollment: 1000, countries: [{ country: 'Côte d’Ivoire' }, { country: 'Kenya' }], study_sites: [{}, {}],
  sex: { reported: true, totals: { female: 600, male: 400, unknown: 0 } }, race: { reported: true, omb_totals: { asian: 0, white: 700 } },
  ethnicity: { reported: false, omb_totals: { hispanic_latino: 0, not_hispanic_latino: 0, unknown_not_reported: 0 } }, ...over });
const curator = { study: (nct) => record(nct), decision: () => null, confirm() {}, deny() {} };

// ---------------------------------------------------------------- the pilot served here

test('the served pilot: the headline counts the papers in which a model found the trial’s number', () => {
  const names = (r) => Object.values(r.models).some((m) => JSON.stringify((m.data.extracted_data.data || m.data.extracted_data).associated_nct_ids || '').includes(r.nct_id));
  const own = served.papers.filter(names);
  assert.equal(own.length, 5);
  assert.ok(served.papers.every((r) => names(r) === (r.tier === 'Tier 1')), 'and those are the papers that the engine calls tier 1');
  const html = P.view(served);
  assert.match(html, /<h3 class="tab-headline">Only 5 of the 20 papers name the trial they were matched to<\/h3>/);
  assert.match(text(html), /^Paper data extraction Beta: a pilot on 20 papers /);
  assert.match(text(html), /Five of these papers are listed on that record\. The other 15 came from an approximate search, and their numbers cannot be compared with the trial’s\./);
  assert.deepEqual(named(html).map((p) => p.fold.match(/data-paper="([^"]+)"/)[1]), own.map((r) => r.local_pdf_path.split('/').pop()));
});

test('the served pilot: every paper is linked once, and only those five are compared', () => {
  const html = P.view(served, curator);
  const links = [...html.matchAll(/href="(data\/[^"]+\.pdf)"/g)].map((m) => m[1]);
  assert.deepEqual([...links].sort(), served.papers.map((r) => r.local_pdf_path).sort());
  for (const link of links) assert.ok(existsSync(at(link)), link);
  const others = section(html, 'The 15 that do not name their trial');
  assert.equal((others.match(/\.pdf"/g) || []).length, 15);
  assert.equal((others.match(/role="rowheader"/g) || []).length, new Set(served.papers.filter((r) => r.tier !== 'Tier 1').map((r) => r.nct_id)).size);
  assert.doesNotMatch(others, /Confirm|Deny|in the registry/, 'a paper about another study has nothing to confirm');
  assert.match(text(others), /Cohort study of 517 patients with myocardial infarction at eight sites in Sweden and the United Kingdom.*Paper \(PDF, 11 pages\), names NCT06283966 instead/);
});

test('the served pilot: percentages are shown as percentages, never as missing', () => {
  const html = P.view(served);
  assert.deepEqual(named(html).map((p) => p.cells), [
    ['15,725 2,622,164 in the registry', 'Percentages only', 'Percentages only', 'Percentages only'],
    ['48,781 2,776,278 in the registry', 'Models disagree', 'Counts', 'Counts'],
    ['Nothing found 1,238,835 in the registry', 'Percentages only', 'Percentages only', 'Percentages only'],
    ['1,991,401 4,159,533 in the registry', 'Nothing found', 'Nothing found', 'Nothing found'],
    ['Nothing found 4,159,533 in the registry', 'Nothing found', 'Nothing found', 'Nothing found'],
  ]);
  assert.match(text(html), /One gives race and ethnicity as counts, two only as percentages and two not at all\./);
  const [diabetes, vaccine] = named(html);
  assert.match(fields(diabetes.fold)['Black or African American'].Paper, /^Percentages only Sonnet 4\.6, page 3 Note: .*28\.8% were non-Hispanic Black.*21\.0% were non-Hispanic Black$/);
  assert.match(text(diabetes.fold), /Haiku 4\.5’s answer on sex, race and ethnicity came back broken\./);
  assert.match(fields(vaccine.fold).Female.Paper, /^23,017 Haiku 4\.5 and Sonnet 4\.6, page 6: ".*" Note: .*For the infant cohort.* 48,781 Opus 4\.7, page 1: /, 'two models took the newborns; their note says so');
  assert.match(fields(vaccine.fold).Asian.Paper, /^14,536 All three models, page 5: "Asian 4620 [^"]*14,536 [^"]*"$/);
  assert.doesNotMatch(text(html), /missing in PDF|conflict/i);
});

test('the notes hold for the served files: what was asked, the tiers and the tokens', () => {
  for (const { data, broken } of served.papers.flatMap((r) => Object.values(r.models).map(P.answer))) {
    for (const asked of ['total_participants', 'geography', 'sex', 'gender', 'race_nih_omb', 'ethnicity', 'age', 'disability_and_functional_limitations', 'religion', 'socioeconomic_status']) assert.ok(asked in data, asked);
    for (const group of ['sex', 'race_nih_omb', 'ethnicity'].filter((g) => !broken.includes(g))) for (const [key, given] of Object.entries(data[group])) {
      const value = given && typeof given === 'object' ? given.value : given;
      if (!key.endsWith('_evidence')) assert.ok(Number.isInteger(value) || value === 'Not Reported', `a count is a whole number or "Not Reported": ${group}.${key} ${value}`);
    }
  }
  const notes = text(section(P.view(served), 'About the pilot'));
  const tier = (n) => served.papers.filter((r) => r.tier === `Tier ${n}`).length;
  assert.ok(notes.includes(`the trial’s own record lists the paper (${tier(1)}). Tiers 2 and 3: an approximate search found it (${tier(2)} and ${tier(3)}).`));
  for (const m of Object.values(served.tokens.per_model)) assert.ok(notes.includes(`${m.label} read ${m.total_input_tokens.toLocaleString('en-US')} and wrote ${m.total_output_tokens.toLocaleString('en-US')}.`));
  assert.doesNotMatch(P.view(served), /\$\d/, 'no cost: the file holds three times the list price for one model');
});

// ---------------------------------------------------------------- a paper beside its record

const compared = (data, over, site = curator) => fields(named(P.view({ papers: [paper(A, [model('Model A', about(A, data))], over)] }, site))[0].fold);

test('a group that the record does not report is "Not in the record", not zero', () => {
  const site = { ...curator, study: (nct) => record(nct, { race: { reported: false, omb_totals: { asian: 0, white: 0 } } }) };
  const data = { ethnicity: { hispanic_or_latino: wrap(12) }, race_nih_omb: { asian: wrap(0), white: wrap(5) } };
  const own = compared(data, {}, site);
  assert.equal(own['Hispanic or Latino']['Registry record'], 'Not in the record');
  assert.equal(own.White['Registry record'], 'Not in the record');
  assert.match(own.Asian.Paper, /^0 Model A/, 'a zero in the paper is a value');
  assert.equal(compared(data).Asian['Registry record'], '0', 'and so is a zero in a group the record reports');
  const [p] = named(P.view({ papers: [paper(A, [model('Model A', about(A, data))])] }, site));
  assert.deepEqual(p.cells.slice(1), ['Nothing found', 'Counts Not in the registry', 'Counts Not in the registry']);
});

test('every registry field the tab reads is in the contract with the engine', () => {
  const contract = json('tests/record_contract.json');
  const listed = [...contract.classes.core, ...contract.optional].map((path) => path.replaceAll('[]', ''));
  const read = new Set();
  // A record that notes each path asked of it; a list passes its own path on to its items.
  const watch = (value, path) => (!value || typeof value !== 'object' ? value : new Proxy(value, { get: (o, key) => {
    if (typeof key === 'symbol' || (Array.isArray(o) && !/^\d+$/.test(key))) return o[key];
    const at = Array.isArray(o) ? path : [path, key].filter(Boolean).join('.');
    read.add(at);
    return watch(o[key], at);
  } }));
  P.view({ papers: [paper(A, [model('Model A', about(A))])] }, { study: (nct) => watch(record(nct, { brief_title: '' }), '') });
  const known = (path) => listed.some((p) => p === path || p.startsWith(`${path}.`) || (/totals$/.test(p) && path.startsWith(`${p}.`)));
  assert.deepEqual([...read].filter((path) => !known(path)), []);
  assert.ok(read.has('official_title') && read.has('race.omb_totals.asian') && read.has('countries.country'));
});

test('the same value needs no decision; any other value has its own Confirm and Deny', () => {
  const own = compared({ total_participants: wrap(1000), sex: { female: wrap(601) }, age: wrap('Mean 57 years'),
    geography: { countries: wrap(['Kenya', "CÔTE D'IVOIRE"]), total_sites: wrap(3) } });
  assert.equal(own.People.Paper, '1,000 Model A, page 1 Same as the record');
  assert.equal(own.Countries.Paper, "Kenya, CÔTE D'IVOIRE Model A, page 1 Same as the record");
  assert.deepEqual(own.Female, { 'Registry record': '600', Paper: '601 Model A, page 1 Confirm Deny' });
  assert.deepEqual(own.Male, { 'Registry record': '400', Paper: 'Nothing found' });
  assert.equal(own.Sites['Registry record'], '2');
  assert.deepEqual(own.Age, { 'Registry record': 'Not loaded on this site', Paper: 'Mean 57 years Model A, page 1 Confirm Deny' });
  assert.ok(!('Asian' in own) && !('Religion' in own), 'a field with nothing on either side is left out');
  const [two] = P.paper(paper(A, ['25-34', '25–34 ', '25−34', '25 to 34'].map((years, i) => model(`Model ${i}`, about(A, { age: wrap(years) }))))).fields.filter((f) => f.path === 'age');
  assert.deepEqual(plain(two.values.map((v) => v.models)), [['Model 0', 'Model 1', 'Model 2'], ['Model 3']], 'the kind of dash makes no other value');
});

test('without the record, as on a phone, the paper stands alone and the tab says why', () => {
  const html = P.view({ papers: [paper(A, [model('Model A', about(A, { total_participants: wrap(50) }))])] }, { ...curator, study: () => null });
  const [p] = named(html);
  assert.match(text(p.fold), /The trial’s registry record is not loaded here, so only the paper’s side is shown\./);
  assert.deepEqual(plain(fields(p.fold)), { People: { Paper: '50 Model A, page 1 Confirm Deny' } });
  assert.equal(p.cells[0], '50 900 in the registry', 'the number of people comes with the pilot');
  assert.match(p.head, /^NCT00000001 Oncology A cohort study\./);
});

test('an answer: "Not Reported", with or without a remark, -1, an empty text and an empty list say nothing; broken fields are named', () => {
  const a = P.answer(model('Model A', { data: { sex: '{"female": {"value": 3}}', ethnicity: '{"hispanic">', age: 'Not Reported', total_participants_evidence: 'x' } }));
  assert.deepEqual(plain(a), { name: 'Model A', data: { sex: { female: { value: 3 } }, ethnicity: null, age: 'Not Reported', total_participants_evidence: 'x' }, broken: ['ethnicity'] });
  assert.deepEqual(plain(P.answer(model('Model A', { sex: { value: { female: 7 }, exact_quote: 'q' }, geography: { countries: wrap(['Kenya']) }, age: wrap('57') }))).data,
    { sex: { female: 7 }, geography: { countries: wrap(['Kenya']) }, age: wrap('57') }, 'a group one level too deep still reads');
  const p = P.paper(paper(A, [model('Model A', about(A, { total_participants: wrap(-1), age: wrap('Not Reported; the authors give a range'), religion: wrap(''), geography: { countries: wrap([]) } }))]));
  assert.ok(p.fields.every((f) => !f.values.length && !f.percent));
  assert.equal(P.state(P.paper(paper(A, [model('Model A', about(A, { sex: { female_evidence: '', female: wrap('Not Reported', '53% were women') } }))])), 'sex'), 'Percentages only');
});

// ---------------------------------------------------------------- which papers are compared

test('the headline and the lead for other pilots', () => {
  const other = (nct, over) => paper(nct, [model('Model A', { associated_nct_ids: wrap([]), study_design: wrap('A survey.') })], over);
  const own = (nct) => paper(nct, [model('Model A', about(nct))]);
  const head = (papers) => text(P.view({ papers }).split('<section')[0]);
  assert.match(head([own(A), own(B)]), /All 2 papers name the trial they were matched to One AI model read published papers, to find what they add to a trial’s ClinicalTrials\.gov record\.$/);
  assert.match(head([own(A), other(B, { tier: 'Tier 3' }), other(B, { tier: 'Tier 2' })]), /Only 1 of the 3 papers names the trial it was matched to .*One of these papers is listed on that record\. The other two came from an approximate search, and their numbers cannot/);
  assert.match(head([own(A), own(B), other(B, { tier: 'Tier 1' })]), /a pilot on 3 papers 2 of the 3 papers name the trial they were matched to .*Where a paper does not name the trial, its numbers cannot be compared/, 'no word on lists and searches when the tiers say otherwise');
  const none = P.view({ papers: [other(A, { tier: 'Tier 3' })] });
  assert.match(text(none), /None of the 1 papers names the trial it was matched to/);
  assert.equal(section(none, 'What the'), '');
});

test('the sentence on race and ethnicity counts what each paper gives', () => {
  const race = { race_nih_omb: { asian: wrap(3) } }, ethnicity = { ethnicity: { hispanic_or_latino: wrap(4) } }, share = { race_nih_omb: { white: wrap('Not Reported', '61% were White') } };
  const line = (...each) => text(section(P.view({ papers: each.map((data) => paper(A, [model('Model A', about(A, data))])) }), 'What the').split('<table')[0].split('</h3>')[1]);
  assert.equal(line({ ...race, ...ethnicity }, { ...race, ...ethnicity }), 'Two give race and ethnicity as counts.');
  assert.equal(line(race, share, {}), 'One gives race as counts, one only as percentages and one not at all.', 'race alone, when ethnicity differs');
  assert.equal(line({}, {}), 'None of them gives race and ethnicity.');
});

test('a count from one model stands before a percentage from another', () => {
  const p = P.paper(paper(A, [model('Model A', about(A, { sex: { female: wrap('Not Reported', '53% were women', 4) } })), model('Model B', about(A, { sex: { female: wrap(530) } }))]));
  const [female] = p.fields.filter((f) => f.path === 'sex.female');
  assert.equal(P.state(p, 'sex'), 'Counts');
  assert.deepEqual(plain([female.values.map((v) => v.value), female.percent]), [[530], null]);
});

test('texts from the files are escaped, and only a trial number and a paper on this site become links', () => {
  const html = P.view({ papers: [paper(A, [model('<i>M</i>', about(A, { age: wrap('<b>9</b>', '"<u>q</u>"') }))], { local_pdf_path: 'https://example.org/x.pdf' }),
    paper('NCT1" onclick="x', [], { metadata: { condition: '<b>c</b>' } })] }, curator);
  assert.doesNotMatch(html, /<b>|<i>|<u>|onclick="x|example\.org\/x/);
  assert.match(text(html), /The paper is not on this site/);
  assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]), [`https://clinicaltrials.gov/study/${A}`]);
});

// ---------------------------------------------------------------- decisions, and the page

test('a decision belongs to one value of one field in one paper', async () => {
  const two = [0, 1].map((i) => paper(A, [model('Model A', about(A, { sex: { female: wrap(601) } })), model('Model B', about(A, { sex: { female: wrap(7) } }))], { local_pdf_path: `data/pilot/p_${i}.pdf` }));
  const made = {};
  const decide = (status) => async (slug, path) => { made[`${slug}::${path}`] = { status, curator: 'A <b>' }; tab.decided(el); };
  const site = { ...curator, decision: (slug, path) => made[`${slug}::${path}`], confirm: decide('confirmed'), deny: decide('denied') };
  // The page as the click finds it: one cell per value, each inside its paper's table.
  const cells = [];
  const el = { dataset: {}, set innerHTML(html) {
    cells.length = 0;
    for (const table of html.split('data-paper="').slice(1)) for (const [, path, what, inner] of table.matchAll(/data-path="([^"]+)" data-what="([^"]+)">([\s\S]*?)<\/span><\/div>/g)) {
      const cell = { dataset: { path, what }, innerHTML: inner, focused: 0, closest: () => ({ dataset: { paper: table.split('"')[0] } }), querySelector: (s) => (cell.innerHTML.includes(`<${s} tabindex="-1"`) ? { focus: () => { cell.focused++; } } : null) };
      cells.push(cell);
    }
  }, querySelectorAll: () => cells };
  const tab = module({ fetch: async () => ({ ok: true, json: async () => two }) });
  await tab.open(el, site);
  assert.deepEqual(cells.map((c) => c.dataset.path), ['sex.female=601', 'sex.female=7', 'sex.female=601', 'sex.female=7']);
  const press = (cell, act) => el.onclick({ target: { closest: () => ({ dataset: { decide: act }, closest: (s) => (s === '[data-path]' ? cell : cell.closest()) }) } });
  await press(cells[2], 'confirm');
  assert.deepEqual(Object.keys(made), ['p_1.pdf::sex.female=601']);
  assert.deepEqual(cells.map((c) => text(c.innerHTML)), ['ConfirmDeny', 'ConfirmDeny', 'Confirmed by A &lt;b>', 'ConfirmDeny'].map((s) => s.replace('ConfirmDeny', 'Confirm Deny')));
  assert.equal(cells[2].focused, 1, 'the keyboard stays where the button was');
  await press(cells[1], 'deny');
  assert.equal(text(cells[1].innerHTML), 'Denied by A &lt;b>');
  await el.onclick({ target: { closest: () => null } });
});

test('the tab loads once, draws again when the site holds other records, and tries again after a failure', async () => {
  const el = { dataset: {}, innerHTML: '' };
  let up = false; const asked = [];
  const tab = module({ fetch: async (url) => { asked.push(url); return up && !url.includes('token') ? { ok: true, json: async () => (up === 'broken' ? { error: 'x' } : json(url)) } : { ok: false, status: 503 }; } });
  for (up of [false, 'broken']) {
    el.innerHTML = '';
    await tab.open(el, {});
    assert.match(text(el.innerHTML), /did not load\. Open this tab again to retry\./, `with files that are ${up || 'missing'}`);
  }
  up = true; const one = [], two = [];
  await tab.open(el, { ...curator, records: one });
  assert.equal(named(el.innerHTML).length, 5, 'the tab stands without the tokens');
  assert.doesNotMatch(el.innerHTML, /Tokens/);
  const n = asked.length; el.innerHTML = 'as it was';
  await tab.open(el, { ...curator, records: one });
  assert.equal(el.innerHTML, 'as it was', 'a drawn tab is left alone');
  await tab.open(el, { ...curator, records: two });
  assert.equal(named(el.innerHTML).length, 5);
  assert.equal(asked.length, n, 'and nothing is fetched twice');
});
