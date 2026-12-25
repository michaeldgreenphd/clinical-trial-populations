/**
 * AI Devices tab, "Device list" pane (device_list.js), and how app.js reads the list for it.
 *
 * Runs the module in a vm: on short lists made here, on the CSV files the site serves, and on the
 * fictional device-linkage build of tests/fixtures/devices/ for the counts of submissions and
 * product families. A small stand-in for the pane's elements covers search, filters, paging and
 * where focus goes. It does not render in a browser; the served-page check is separate (verify.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const at = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(at(p), 'utf8');
const source = read('device_list.js');
const app = read('app.js');
const fresh = () => { const ctx = { globalThis: {} }; vm.runInNewContext(source, ctx); return ctx.globalThis.DeviceList; };
const D = fresh();
const clone = (o) => JSON.parse(JSON.stringify(o));
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
function slice(startMarker, endMarker = '\n}\n') {
  const start = app.indexOf(startMarker);
  assert.ok(start >= 0, `app.js lost ${startMarker}`);
  return app.slice(start, app.indexOf(endMarker, start) + endMarker.length);
}
const parse = (() => { const ctx = {}; vm.runInNewContext(`${slice('function parseCSV(text) {')}\nthis.parse = parseCSV;`, ctx); return (csv) => clone(ctx.parse(csv)); })();
const ENRICHED = 'data/ai-ml-enabled-devices-enriched.csv';
const RAW = readdirSync(at('data/')).filter((name) => /^ai-ml-enabled-devices-csv_\d{8}\.csv$/.test(name));
const listed = parse(read(ENRICHED));
const units = () => ({ run: JSON.parse(read('tests/fixtures/devices/run.json')), summary: JSON.parse(read('tests/fixtures/devices/summary.json')) });

const entry = (number, over = {}) => ({ 'Date of Final Decision': '3/2/21', 'Submission Number': number, Device: `Device ${number}`, Company: 'Fictional Imaging, Inc.',
  'Panel (Lead)': 'Radiology', 'Primary Product Code': 'QIH', ...over });
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));

// ---------------------------------------------------------------- the list served here

test('the date shown for the list is the date in the raw file’s name, and app.js reads that file', () => {
  assert.equal(RAW.length, 1, 'one raw copy of FDA’s list');
  assert.equal(D.LIST_DATE.replace(/-/g, ''), /(\d{8})\.csv$/.exec(RAW[0])[1]);
  assert.ok(slice('async function loadAIDevicesTab() {').includes(`'data/${RAW[0]}'`));
  assert.match(text(D.notesHTML(D.count(listed), null, null)), /This is FDA’s list of 5 March 2026\. FDA adds to its list from time to time/);
});

test('the counts are the served list’s lines: every entry has one route, one panel and one column', () => {
  const c = D.count(listed);
  assert.equal(c.total, listed.length);
  const sum = (a) => a.reduce((n, x) => n + x, 0);
  // the same lines, counted here from the text of the file
  const starts = (p) => listed.filter((r) => r['Submission Number'].startsWith(p)).length;
  assert.deepEqual(clone(c.routes.map((r) => [r.name, r.n])), [['510(k)', starts('K')], ['De Novo', starts('DEN')], ['PMA', starts('P')]]);
  assert.equal(sum(c.routes.map((r) => r.n)), c.total, 'an entry has a route this page does not know');
  for (const r of c.routes) assert.equal(sum(r.years), r.n, r.name);
  assert.equal(c.undated, 0);
  assert.equal(sum(c.panels.map(([, n]) => n)), c.total);
  const years = listed.map((r) => +('20' + r['Date of Final Decision'].split('/')[2].slice(-2)) - (+r['Date of Final Decision'].split('/')[2].slice(-2) >= 90 ? 100 : 0));
  assert.deepEqual([c.first, c.last], [Math.min(...years), Math.max(...years)]);
  assert.deepEqual([...c.columns.slice(0, 3)], ['to 2009', '2010', '2011']); assert.equal(c.columns.at(-1), String(c.last));
  const drawn = (year) => sum(c.routes.map((r) => r.years[c.columns.indexOf(String(year))]));
  for (const y of [2010, 2016, 2025]) assert.equal(drawn(y), years.filter((v) => v === y).length, String(y));
  assert.equal(sum(c.routes.map((r) => r.years[0])), years.filter((v) => v < 2010).length);
});

test('the finding, the title line and the panel heading state what the counts give', () => {
  const c = D.count(listed);
  const cleared = c.routes[0];
  assert.ok(text(D.findingHTML(c)).startsWith(`${Math.round(100 * cleared.n / c.total)}% of the entries on FDA’s AI device list were cleared as equivalent to a device already on the market.`));
  const inYear = (y) => c.routes.reduce((n, r) => n + r.years[c.columns.indexOf(String(y))], 0);
  assert.match(text(D.findingHTML(c)), new RegExp(`The list has ${inYear(2016)} entries decided in 2016 and ${inYear(2025)} decided in 2025\\.$`));
  assert.equal(D.metaText(c), `${c.total.toLocaleString('en-US')} entries on FDA’s list of 5 March 2026 · decisions from ${c.first} to ${c.last}`);
  assert.match(text(D.panelsHTML(c)), new RegExp(`^${Math.round(100 * c.panels[0][1] / c.total)}% of the entries are for ${c.panels[0][0].toLowerCase()} `));
});

test('the growth sentence never ends on a year the list covers in part', () => {
  const decided = (y, n) => many(n, (i) => entry(`K${y}${i}`, { 'Date of Final Decision': `1/5/${y}` }));
  // the list is of 2026, so 2026 is not complete in it, and the ten years end with 2025
  const partial = D.count([...decided(2016, 2), ...decided(2025, 4), ...decided(2026, 9)]);
  assert.match(text(D.findingHTML(partial)), /The list has 2 entries decided in 2016 and 4 decided in 2025\.$/);
  // with no column for the first of the ten years there is no sentence
  assert.match(text(D.findingHTML(D.count(decided(2025, 3)))), /That route is called 510\(k\)\.$/);
});

// ---------------------------------------------------------------- reading a line

test('a number’s start names its route and FDA’s record of it', () => {
  assert.deepEqual(['K253532', ' den200055', 'P230022', 'P990007/S002', 'X1', '', null].map((n) => D.routeOf(n).name), ['510(k)', 'De Novo', 'PMA', 'PMA', 'Other', 'Other', 'Other']);
  assert.equal(D.recordUrl('K253532'), 'https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfPMN/pmn.cfm?ID=K253532');
  assert.equal(D.recordUrl('DEN200055'), 'https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpmn/denovo.cfm?id=DEN200055');
  assert.equal(D.recordUrl('P230022'), 'https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfpma/pma.cfm?id=P230022');
  assert.equal(D.recordUrl('X1'), null, 'no address is made up for a number of another kind');
  assert.match(text(D.routesHTML(D.count([entry('K1'), entry('X1')]))), /Other A submission number of a kind this page does not know 1 50\.0%/);
  assert.doesNotMatch(text(D.routesHTML(D.count([entry('K1')]))), /Other/);
});

test('dates are read in both of FDA’s forms, and anything else is no date', () => {
  const read_ = (v) => D.dateText(D.dateOf({ 'Date of Final Decision': v }));
  assert.deepEqual(['12/30/25', '3/2/2021', '9/27/95', '', undefined, '2021-03-02', '13/1/21'].map(read_), ['30 Dec 2025', '2 Mar 2021', '27 Sep 1995', 'Not recorded', 'Not recorded', 'Not recorded', 'Not recorded']);
  const c = D.count([entry('K1'), entry('K2', { 'Date of Final Decision': '' })]);
  assert.equal(c.undated, 1); assert.equal(c.routes[0].n, 2);
  assert.match(text(D.routesHTML(c)), /1 entry has no decision date and is not drawn\./);
});

test('a route with few entries a year is drawn one dot an entry, the others as bars, and each says its numbers', () => {
  const c = D.count([...many(21, (i) => entry(`K${i}`)), ...many(7, (i) => entry(`DEN${i}`)), entry('K99', { 'Date of Final Decision': '1/1/20' })]);
  const [k, deNovo] = D.routesHTML(c).split('<tr role="row">').slice(2);
  assert.match(k, /class="dv-bars" role="img" aria-label="510\(k\) entries by year of decision: 2020, 1; 2021, 21"/);
  assert.match(k, /<b>21<\/b><i style="--h:1\.0000">/); assert.match(k, /<b>1<\/b><i style="--h:0\.0476">/);
  assert.match(deNovo, /class="dv-dots" role="img" aria-label="De Novo entries by year of decision: 2021, 7"/);
  assert.deepEqual([...deNovo.matchAll(/<span>((?:<i><\/i>)+)<\/span>/g)].map((m) => m[1].length / 7), [5, 2], 'stacks of five');
  assert.match(text(D.routesHTML(c)), /510\(k\) bars are entries per year\. Each De Novo or PMA dot is one entry\.$/);
});

test('panels with fewer than ten entries share one row that opens', () => {
  const panel = (name, n) => many(n, (i) => entry(`K${name}${i}`, { 'Panel (Lead)': name }));
  const c = D.count([...panel('Radiology', 40), ...panel('Neurology', 10), ...panel('Dental', 9), ...panel('Hematology', 1)]);
  const rows = (open) => [...D.panelsHTML(c, open).matchAll(/<tr( class="dv-small-panel"( hidden)?)?><th scope="row">(.*?)<\/th><td class="num">(\d+)</g)].map((m) => [text(m[3]), +m[4], Boolean(m[2])]);
  assert.deepEqual(rows(false), [['Radiology', 40, false], ['Neurology', 10, false], ['2 other panels', 10, false], ['Dental', 9, true], ['Hematology', 1, true]]);
  assert.deepEqual(rows(true).map((r) => r[2]), [false, false, false, false, false]);
  assert.match(D.panelsHTML(c, true), /data-dv-panels aria-expanded="true"/);
  // one small panel needs no row of its own to open
  assert.doesNotMatch(D.panelsHTML(D.count([...panel('Radiology', 40), ...panel('Dental', 2)])), /data-dv-panels/);
});

// ---------------------------------------------------------------- finding a device

test('search reads what the table shows, and the route and the order apply with it', () => {
  const rows = [entry('K1', { Device: 'Zorbex Scan', 'Date of Final Decision': '1/5/20' }), entry('DEN2', { Company: 'Pearl Co', 'Date of Final Decision': '' }),
    entry('P3', { 'Panel (Lead)': 'Dental', 'Date of Final Decision': '12/30/25' }), entry('K4', { 'Primary Product Code': 'ZOR', 'Date of Final Decision': '6/9/23', pdf_url: 'https://example.org/zorbex.pdf' })];
  const found = (over) => D.find(rows, { query: '', route: 'all', oldest: false, ...over }).map((r) => r['Submission Number']);
  assert.deepEqual([...found({})], ['P3', 'K4', 'K1', 'DEN2'], 'newest first, an entry without a date last');
  assert.deepEqual([...found({ oldest: true })], ['K1', 'K4', 'P3', 'DEN2']);
  assert.deepEqual([...found({ query: 'ZORBEX' })], ['K1'], 'the address of a file is not on the page, so it is not searched');
  assert.deepEqual([...found({ query: 'pearl' })], ['DEN2']); assert.deepEqual([...found({ query: 'dental' })], ['P3']);
  assert.deepEqual([...found({ query: 'zor' })], ['K4', 'K1']); assert.deepEqual([...found({ query: 'k4' })], ['K4']);
  assert.deepEqual([...found({ query: '30 dec 2025' })], ['P3']); assert.deepEqual([...found({ query: '12/30/25' })], ['P3']);
  assert.deepEqual([...found({ route: '510(k)' })], ['K4', 'K1']); assert.deepEqual([...found({ route: '510(k)', query: 'scan' })], ['K1']);
  assert.deepEqual([...found({ query: 'no such device' })], []);
});

test('a long name is cut at a word, with a button for the rest', () => {
  assert.equal(D.shortName('Zorbex Scan (v2.1)'), 'Zorbex Scan (v2.1)');
  assert.equal(D.shortName('Assert-IQ (DM5000); Assert-IQ (DM5300); Assert-IQ (DM5500); more'), 'Assert-IQ (DM5000); Assert-IQ (DM5300); Assert-IQ (DM5500)…');
  assert.equal(D.shortName(''), 'Not recorded');
  assert.ok(D.shortName('Electrocardiographically-guided neurostimulation-programming workstation software').length <= 61);
  assert.equal(D.nameHTML('Zorbex <b>'), 'Zorbex &lt;b&gt;');
  const html = D.nameHTML('One two three four five six seven');
  assert.equal(html, '<span>One two three four five six…</span><span hidden>One two three four five six seven</span> <button type="button" class="text-link" data-dv-name aria-expanded="false">more</button>');
  const spans = [{ hidden: false }, { hidden: true }];
  const button = { attrs: { 'aria-expanded': 'false' }, parentElement: { querySelectorAll: () => spans }, getAttribute(k) { return this.attrs[k]; }, setAttribute(k, v) { this.attrs[k] = v; } };
  D.toggleName(button);
  assert.deepEqual([spans[0].hidden, spans[1].hidden, button.attrs['aria-expanded'], button.textContent], [true, false, 'true', 'less']);
  D.toggleName(button);
  assert.deepEqual([spans[0].hidden, spans[1].hidden, button.attrs['aria-expanded'], button.textContent], [false, true, 'false', 'more']);
});

test('a row links FDA’s record, and the summary only where the file was found at that address', () => {
  const pdf = { pdf_url: 'https://www.accessdata.fda.gov/cdrh_docs/pdf25/K1.pdf', local_pdf_path: 'pdfs/K1.pdf' };
  const html = D.rowHTML(entry('K1', { Device: '<img src=x>', ...pdf }));
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /href="https:\/\/www\.accessdata\.fda\.gov\/cdrh_docs\/pdf25\/K1\.pdf" target="_blank" rel="noopener">PDF<span class="sr-only"> of K1<\/span>/);
  for (const missing of [{ ...pdf, local_pdf_path: 'Not Found' }, { ...pdf, pdf_url: '' }, {}]) {
    const row = D.rowHTML(entry('K1', missing));
    assert.match(row, /<td>No direct link<\/td>/); assert.doesNotMatch(row, /cdrh_docs/);
  }
});

// The pane's elements that the module looks up by selector, each a plain object that remembers
// what was set on it.
function pane() {
  const focused = [], nodes = {};
  const node = (name, attrs = {}) => (nodes[name] = nodes[name] || { attrs, hidden: false, innerHTML: '', textContent: '', dataset: {},
    getAttribute(k) { return this.attrs[k]; }, setAttribute(k, v) { this.attrs[k] = String(v); }, focus() { focused.push(name); } });
  const pages = [node('back'), node('on')];
  const el = { innerHTML: '', querySelector: (sel) => (sel === '[data-dv-page]:not([hidden])' ? pages.find((b) => !b.hidden) : node(sel)),
    querySelectorAll: (sel) => (sel === '[data-dv-page]' ? pages : []) };
  const click = (dataset, on = node('pressed')) => { on.dataset = dataset; el.onclick({ target: { closest: () => on } }); };
  return { el, nodes, pages, focused, click, shown: () => nodes['#dv-shown'].textContent, rows: () => (nodes['#dv-rows'].innerHTML.match(/<th scope="row">/g) || []).length };
}

test('the table pages, and a page button that goes away hands its focus to the other', () => {
  const L = fresh(); const { el, pages, focused, click, shown, rows, nodes } = pane();
  const meta = {};
  L.open(el, { rows: many(40, (i) => entry(`K${i}`, { 'Date of Final Decision': `1/${1 + (i % 28)}/21` })), sha256: null, meta });
  assert.equal(meta.textContent, '40 entries on FDA’s list of 5 March 2026 · decisions from 2021 to 2021');
  assert.deepEqual([shown(), rows(), pages[0].hidden, pages[1].hidden, pages[1].textContent], ['1 to 15 of 40, newest first', 15, true, false, 'Next 15']);
  click({ dvPage: '1' }, pages[1]);
  assert.deepEqual([shown(), pages[0].hidden, pages[1].textContent, focused.length], ['16 to 30 of 40, newest first', false, 'Next 10', 0]);
  click({ dvPage: '1' }, pages[1]);
  assert.deepEqual([shown(), rows(), pages[1].hidden, focused.at(-1)], ['31 to 40 of 40, newest first', 10, true, 'back']);
  click({ dvSize: '50' });
  assert.deepEqual([shown(), pages[0].hidden, pages[1].hidden], ['1 to 40 of 40, newest first', true, true]);
  click({ dvOldest: 'true' });
  assert.equal(shown(), '1 to 40 of 40, oldest first'); assert.equal(nodes['.dv-list thead th'].attrs['aria-sort'], 'ascending');
  el.oninput({ target: { id: 'dv-search', value: 'K39' } }); assert.equal(shown(), '1 to 1 of 1, oldest first');
  click({ dvRoute: 'PMA' }); assert.equal(shown(), 'No entries');
  assert.match(nodes['#dv-rows'].innerHTML, /No entry matches\. Try fewer words, or choose All routes\./);
});

// ---------------------------------------------------------------- submissions and product families

test('submissions and families are counted only by a build made from the very list drawn here', () => {
  const what = 'One entry is one line of FDA’s list, not one device. Some submission numbers stand on more than one line, and one product can have several submissions.';
  const u = units(); const { sha256 } = u.run.sources.inventory; const c = { total: 11 };
  assert.equal(D.unitText(c, sha256, u), `${what} The 11 entries are 8 submissions. A rule that compares maker and device name sorts those into 7 product families.`);
  assert.equal(D.unitText(c, sha256.toUpperCase(), u), D.unitText(c, sha256, u), 'the checksum is compared without regard to letter case');
  // absent, or not loaded yet: the text says what an entry is, and nothing more
  for (const none of [null, undefined, {}, { run: u.run }]) assert.equal(D.unitText(c, sha256, none), what);
  const why = (total, sha, value) => D.unitText({ total }, sha, value).replace(`${what} `, '');
  assert.equal(why(12, sha256, u), 'The numbers of submissions and product families are not shown: they were counted on a list of 11 entries, not this one.');
  // the same number of lines from another file: the fallback CSV has as many as the enriched one
  assert.equal(why(11, 'ab'.repeat(32), u), 'The numbers of submissions and product families are not shown: they were counted on a different copy of FDA’s list.');
  // the page could not take a checksum, or the build names none
  const unnamed = clone(u); delete unnamed.run.sources.inventory.sha256;
  for (const t of [why(11, null, u), why(11, sha256, unnamed)]) assert.equal(t, 'The numbers of submissions and product families are not shown: this page could not confirm that they were counted on this list.');
});

test('the counts of the build are written into the drawn note when they arrive', () => {
  const L = fresh(); const { el, nodes } = pane(); const u = units();
  L.setUnits(null);       // before the pane is drawn: nothing to write to
  L.open(el, { rows: many(11, (i) => entry(`K${i}`)), sha256: u.run.sources.inventory.sha256 });
  assert.doesNotMatch(el.innerHTML, /are 8 submissions/);
  L.setUnits(u);
  assert.match(nodes['#dv-units'].textContent, /The 11 entries are 8 submissions\./);
  // drawn again (a return to the tab), it has them at once
  L.open(el, { rows: many(11, (i) => entry(`K${i}`)), sha256: u.run.sources.inventory.sha256 });
  assert.match(el.innerHTML, /The 11 entries are 8 submissions\./);
});

test('the published build was made from the list served here, so its counts are shown', () => {
  const published = { run: JSON.parse(read('data/devices/run.json')), summary: JSON.parse(read('data/devices/summary.json')) };
  const sha256 = createHash('sha256').update(readFileSync(at(ENRICHED))).digest('hex');
  assert.match(D.unitText(D.count(listed), sha256, published), /entries are [\d,]+ submissions\./);
});

// ---------------------------------------------------------------- how app.js reads the list and the build

const loader = (globals, state = 'let aiDevicesData = null; let aiDevicesLoaded = false; let aiDevicesSourceSha256 = null; let aiDeviceUnits = null;') => {
  const ctx = { console: { warn: () => {} }, Uint8Array, Array, TextDecoder, outcomesFetchJSON: () => {}, renderAIDevicesTab: () => {}, ...globals };
  vm.runInNewContext(`${state}
${slice('async function aiDevicesSha256(bytes) {')}
${slice('async function loadAIDevicesTab() {')}
${slice('async function loadAIDeviceUnits() {')}
${slice('function retryAIDeviceUnits() {')}
this.tab = loadAIDevicesTab; this.load = loadAIDeviceUnits; this.sha = () => aiDevicesSourceSha256; this.hash = aiDevicesSha256;`, ctx);
  return ctx;
};
const tick = () => new Promise((r) => setTimeout(r, 0));

test('the list is hashed as served, so its counts can be matched to the build that describes it', async () => {
  const csv = readFileSync(at(ENRICHED)); const served = [];
  const ctx = loader({ crypto: globalThis.crypto, parseCSV: (t) => t.split('\n'),
    fetch: async (src) => { served.push(src); return { ok: true, arrayBuffer: async () => csv.buffer.slice(csv.byteOffset, csv.byteOffset + csv.length) }; } });
  await ctx.tab();
  assert.deepEqual(served, [ENRICHED]);
  assert.equal(ctx.sha(), createHash('sha256').update(csv).digest('hex'));
  // without Web Crypto (an insecure page) there is no checksum, and so no counts from the build
  ctx.crypto = undefined;
  assert.equal(await ctx.hash(new Uint8Array([1])), null);
});

test('a list that cannot be read says so', async () => {
  const node = { innerHTML: '' }; const asked = [];
  const ctx = loader({ document: { getElementById: (id) => (id === 'ai-devices-list-pane' ? node : null) },
    fetch: async (src) => { asked.push(src); if (asked.length === 1) throw new Error('offline'); return { ok: false }; } });
  await ctx.tab();
  assert.deepEqual(asked, [ENRICHED, `data/${RAW[0]}`]);
  assert.match(node.innerHTML, /FDA’s list did not load\. Reload the page to try again\./);
});

test('a failed read of the build leaves the list’s own counts, and a return to the tab asks again until it has them', async () => {
  const set = [], warned = []; let asked = 0, fail = true;
  const head = { run: { run_id: 'r' }, summary: { run_id: 'r' }, current: () => {} };
  const ctx = loader({ console: { warn: (...a) => warned.push(a.join(' ')) },
    window: { DeviceList: { setUnits: (u) => set.push(u) }, DeviceLinks: { loadHead: () => { asked++; return fail ? Promise.reject(new Error('HTTP 404')) : Promise.resolve(head); } } } },
  'let aiDevicesData = []; let aiDevicesLoaded = true; let aiDevicesSourceSha256 = null; let aiDeviceUnits = null;');
  await ctx.load();
  assert.deepEqual(set, [null]); assert.match(warned[0], /HTTP 404/);
  fail = false;
  await ctx.tab(); await tick();
  assert.equal(asked, 2); assert.deepEqual(clone(set.at(-1)), { run: head.run, summary: head.summary });
  await ctx.tab(); await tick();
  assert.equal(asked, 2, 'counts that are held are not asked for again');
});
