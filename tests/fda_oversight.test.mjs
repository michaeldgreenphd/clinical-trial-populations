/**
 * The FDA Oversight tab's rows, headline and notes.
 *
 * Each trial is in one row, by the sponsor's two answers. What the tab must
 * not do again: count a trial without an answer as a no, count a device that
 * is not yet approved in trials that are not device trials, or show an
 * archive without the answers as zeros. The real functions run in a vm on
 * made-up records, on data/dashboard-summary.json and on the published
 * archives' summaries.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const app = read('app.js');
const html = read('index.html');
const css = read('styles.css');
const summary = (path) => JSON.parse(read(`${path}/dashboard-summary.json`));

const START = 'const FDA_CLASS_ORDER';
const SOURCE = app.slice(app.indexOf(START), app.indexOf('\n}\n', app.indexOf('function renderFdaOversight(')) + 2);
/** One function of app.js as it stands there. */
const fn = (name) => app.slice(app.indexOf(`function ${name}(`), app.indexOf('\n}\n', app.indexOf(`function ${name}(`)) + 2);
// The rule of the Studies table's check marks, and what it reads of a record.
const RULE = ['studyReportsDimension', 'sgDimensionReported', 'sgRow'].map(fn).join('\n');
const SECTION = html.slice(html.indexOf('<section id="fda-oversight"'), html.indexOf('<!-- AI Devices Tab -->'));

/** The tab drawn from records of one study type, or from a summary. `parser`:
 *  whether the dataset carries the sex and gender parser's rows. */
function draw(trials, dashboardSummary = null, studyType = 'INTERVENTIONAL', parser = false) {
    const els = {};
    const context = vm.createContext({
        sgActive: () => parser, sgTable: null,
        dashboardSummary, trials, window: { __dataExtractedAt: '2026-12-20' },
        document: { getElementById: (id) => {
            if (id === 'study-type') return { value: studyType };
            assert.ok(SECTION.includes(`id="${id}"`), `index.html lost #${id}`);
            return (els[id] ||= { textContent: 'before', innerHTML: 'before', hidden: false });
        } }
    });
    vm.runInContext(`${RULE}\n${SOURCE}\nrenderFdaOversight(trials);`, context);
    // Each cell as the wide table shows it, without the name and trials it repeats on a narrow screen.
    const cellText = (cell) => cell.replace(/<span class="fda-name".*?<\/span>/, '').replace(/<[^>]+>/g, '');
    const rows = [...els['fda-rows'].innerHTML.matchAll(/<tr role="row">(.*?)<\/tr>/g)]
        .map(([, row]) => [...row.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/g)].map((m) => cellText(m[1])));
    return { rows, els, text: (id) => els[id].textContent };
}

const trial = (drug, device, race = true, more = {}) => ({
    is_fda_regulated_drug: drug, is_fda_regulated_device: device,
    race: { reported: race }, ethnicity: { reported: false }, sex: { reported: true }, ...more
});
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));

test('each trial is in one row, and a missing answer is never a no', () => {
    const { rows, text } = draw([
        trial(true, false), trial(true, null), trial(false, true), trial(true, true),
        trial(false, false), trial(false, null, false), trial(null, null), trial(undefined, undefined)
    ]);
    assert.deepEqual(rows.map(([name, n]) => [name, n]), [['Drug only', '2'], ['Device only', '1'], ['Drug and device', '1'], ['None', '2'], ['No answer', '2']]);
    assert.deepEqual(rows[3].slice(2), ['50.0%', '0.0%', '100.0%'], 'race, ethnicity, sex: the order of the headings');
    assert.equal(text('fda-lead'), 'Sponsors say that 4 of these 8 trials (50.0%) study a drug or device that FDA regulates. For 2 there is no answer.');
    assert.equal(text('fda-date'), 'Data of 20 December 2026');
});

// The older sex record misses a trial whose table is titled "Gender" and lists
// women and men. In the data of 27 December 2026 that put the trials without an
// answer at 96.2%, while the Overview counted 99.1% of the same trials.
test('sex is counted by the rule of the other tabs, and by the older record in an older archive', () => {
    const older = (reported, flag) => trial(null, null, true, { sex: { reported }, sex_gender: { reported_sex: flag } });
    const trials = [older(false, true), older(false, true), older(true, true), older(true, false), trial(true, false, false, { sex_gender: { reported_sex: true } })];
    const sex = (parser) => draw(trials, null, 'INTERVENTIONAL', parser).rows.map((r) => r[4]);
    assert.deepEqual(sex(true), ['100.0%', undefined, undefined, undefined, '75.0%']);
    assert.deepEqual(sex(false), ['100.0%', undefined, undefined, undefined, '50.0%']);
    const race = (parser) => draw(trials, null, 'INTERVENTIONAL', parser).rows.map((r) => r[2]);
    assert.deepEqual(race(true), race(false), 'race has one record');
});

test('devices not yet approved are counted in device trials alone', () => {
    const flag = { is_unapproved_device: true };
    const { text, els } = draw([trial(false, true, true, flag), trial(true, true, true, flag), trial(false, true), trial(true, false, true, flag), trial(null, null, true, flag)]);
    assert.equal(els['fda-unapproved'].hidden, false);
    assert.match(text('fda-unapproved-count'), /^2 of the 3 device trials study a device that FDA had not yet approved or cleared/);
});

test('the headline gives a percentage only for a group of 50 trials or more', () => {
    const drug = (n) => times(n, (i) => trial(true, false, i % 10 !== 0));
    const device = (n) => times(n, (i) => trial(false, true, i % 4 !== 0));
    const texts = (trials) => { const { text } = draw(trials); return [text('fda-headline'), text('fda-lead')]; };
    assert.deepEqual(texts([...drug(100), ...device(52), ...times(48, () => trial(false, false))]), [
        '90% of FDA-regulated drug-only trials report race, and 75% of device-only trials do.',
        'Sponsors say that 152 of these 200 trials (76.0%) study a drug or device that FDA regulates.']);
    assert.deepEqual(texts([...drug(100), ...device(49)]), ['90% of FDA-regulated drug-only trials report race.',
        'Sponsors say that all of these 149 trials study a drug or device that FDA regulates.']);
    assert.equal(texts([...drug(49), ...device(52)])[0], '75% of FDA-regulated device-only trials report race.');
    assert.deepEqual(texts(times(60, () => trial(false, false))), ['Too few drug-only or device-only trials match these filters to compare them.',
        'Sponsors say that none of these 60 trials study a drug or device that FDA regulates.']);
    assert.equal(texts(times(60, () => trial(null, null)))[1], 'None of these 60 trials has an answer.');
    // Trials of both have a row of their own: they do not move the drug share, and the headline does not speak for them.
    const both = times(500, () => trial(true, true));
    assert.equal(texts([...drug(100), ...both])[0], '90% of FDA-regulated drug-only trials report race.');
    assert.equal(texts(both)[0], 'Too few drug-only or device-only trials match these filters to compare them.');
});

// A phone, and an archive with totals only, count every study type whatever the menu says.
test('the sentences are about trials only where every study counted is interventional', () => {
    const device = trial(false, true, true, { is_unapproved_device: true });
    const one = [device, trial(false, true), trial(false, false)], many = [...one, device];
    const sentences = (...args) => { const { text } = draw(...args); return ['fda-headline', 'fda-lead', 'fda-unapproved-count'].map(text); };
    const both = (n) => [...times(n, () => trial(true, false)), ...times(n, () => trial(false, true))];
    for (const type of ['all', 'OBSERVATIONAL', '']) {
        assert.deepEqual(sentences(one, null, type), ['Too few drug-only or device-only studies match these filters to compare them.',
            'Sponsors say that 2 of these 3 studies (66.7%) look at a drug or device that FDA regulates.',
            '1 of the 2 device studies looks at a device that FDA had not yet approved or cleared, by the sponsor’s answer.']);
        assert.match(sentences(many, null, type)[2], /^2 of the 3 device studies look at a device/);
        assert.equal(sentences(both(50), null, type)[0], '100% of FDA-regulated drug-only studies report race, and 100% of device-only studies do.');
        assert.equal(sentences(times(50, () => device), null, type)[0], '100% of FDA-regulated device-only studies report race.');
        assert.equal(draw([], null, type).text('fda-headline'), 'No studies match these filters.');
    }
    assert.match(sentences(one)[1], /^Sponsors say that 2 of these 3 trials \(66\.7%\) study a drug/);
    assert.match(sentences(one)[2], /^1 of the 2 device trials studies a device/);
    assert.match(draw([trial(true, false), trial(false, false)]).text('fda-lead'), /^Sponsors say that 1 of these 2 trials \(50\.0%\) studies a drug/);
    for (const text of sentences([], summary('data'))) { assert.match(text, /\bstudies\b/); assert.doesNotMatch(text, /\btrials?\b/); }

    // The table: its headings, and the count that stands under each name on a narrow screen.
    const table = (...args) => { const { text, els } = draw(...args), rows = els['fda-rows'].innerHTML;
        return [text('fda-count-head'), text('fda-share-noun'), ...[...rows.matchAll(/<small>(.*?)<\/small>/g)].map((m) => m[1]), /no \w+ to compare/.exec(rows)[0]]; };
    assert.deepEqual(table(one, null, 'all'), ['Studies', 'studies', '0 studies', '2 studies', '0 studies', '1 study', '0 studies', 'no studies to compare']);
    assert.deepEqual(table(one), ['Trials', 'trials', '0 trials', '2 trials', '0 trials', '1 trial', '0 trials', 'no trials to compare']);
});

test('filters that leave a group, or everything, empty show no 0% and no old rows', () => {
    const { rows } = draw([trial(true, false)]);
    assert.deepEqual(rows[1], ['Device only', '0', 'no trials to compare']);
    const none = draw([]);
    assert.equal(none.text('fda-headline'), 'No trials match these filters.');
    assert.equal(none.els['fda-table'].hidden, true);
    assert.deepEqual(none.rows, []);
    assert.equal(none.els['fda-unapproved'].hidden, true);
});

test('the published summary gives the rows it holds', () => {
    const s = summary('data');
    const { counts, order, reporting, unapproved_in_device: unapproved } = s.fda.classes;
    const { rows, text } = draw([], s);
    assert.equal(rows.length, order.length);
    ['drug', 'device', 'both', 'none', 'unreported'].forEach((k, i) => {
        assert.equal(rows[i][1], counts[k].toLocaleString());
        assert.deepEqual(rows[i].slice(2), ['race', 'ethnicity', 'sex'].map((m) => `${reporting[m][order.indexOf(k)].toFixed(1)}%`), k);
    });
    assert.equal(Object.values(counts).reduce((a, b) => a + b), s.totalStudies, 'the rows add up to every trial');
    assert.match(text('fda-unapproved-count'), new RegExp(`^${unapproved.toLocaleString()} of the ${(counts.device + counts.both).toLocaleString()} device studies`));
});

test('an archive with four overlapping groups says so, and keeps no and no answer in one row', () => {
    const s = summary('snapshots/2026-04-26');
    const { rows, text, els } = draw([], s);
    assert.deepEqual(rows.map((r) => r[0]), ['Drug', 'Device', 'Device not yet approved or cleared', 'None, or no answer']);
    assert.deepEqual(rows[0], ['Drug', s.fda.counts.drug.toLocaleString(), `${s.fda.reporting.race[0]}%`, `${s.fda.reporting.ethnicity[0]}%`, `${s.fda.reporting.sex[0]}%`]);
    assert.match(text('fda-lead'), /A study of both is in both rows\.$/);
    assert.equal(els['fda-unapproved'].hidden, true, 'its count is not of device trials alone');
});

test('the two archives without the answers show no zeros', () => {
    // 2026-02-22 holds a block of zeros with every trial under nonRegulated.
    const first = summary('snapshots/2026-02-22');
    assert.deepEqual([first.fda.counts.drug, first.fda.counts.device, first.fda.counts.nonRegulated], [0, 0, first.totalStudies]);
    for (const s of [first, summary('snapshots/2026-03-29')]) {
        const { text, els, rows } = draw([], s);
        assert.equal(text('fda-headline'), 'This archive did not record whether FDA regulates what a trial studies.');
        assert.equal(els['fda-table'].hidden, true);
        assert.deepEqual(rows, []);
    }
    // Every later archive has them, as the line under the headline says. The
    // newest date is served from data/ and has no folder of its own yet.
    const later = JSON.parse(read('history.json')).dates.filter((d) => d > '2026-04-01' && existsSync(new URL(`snapshots/${d}/`, root)));
    assert.ok(later.length > 3);
    for (const d of later) assert.ok(summary(`snapshots/${d}`).fda.counts.drug > 0, d);
});

test('the page ships the table hidden, with its headings in the order of the cells', () => {
    assert.match(SECTION, /<table class="plain-table fda-table" id="fda-table"[^>]* hidden>/);
    const measures = /FDA_MEASURES = \['(\w+)', '(\w+)', '(\w+)'\]/.exec(app).slice(1);
    const heads = [...SECTION.matchAll(/class="fda-share fda-(\w+)"><span class="fda-rate"><span class="fda-measure">(\w+)</g)].map((m) => [m[1], m[2].toLowerCase()]);
    assert.deepEqual(heads, measures.map((m) => [m, m]));
    for (const m of measures) assert.ok(css.includes(`.fda-${m} i { background: var(--series-${m}); }`), `${m} lost its color`);
});

test('a narrow screen shows every measure in the order of the headings, with the row named in each cell', () => {
    const { els } = draw([trial(true, false), trial(false, true, false)]);
    const drug = /<tr role="row">(.*?)<\/tr>/.exec(els['fda-rows'].innerHTML)[1];
    assert.equal(drug.match(/<span class="fda-name" aria-hidden="true">Drug only/g).length, 3);
    assert.equal(drug.match(/<small>1 trial<\/small>/g).length, 1, 'the trials stand in the first measure alone');
    const narrow = css.slice(css.indexOf('/* Too narrow for three bars side by side.'), css.indexOf('/* ══ Geography tab'));
    /FDA_MEASURES = \['(\w+)', '(\w+)', '(\w+)'\]/.exec(app).slice(1).forEach((m, i) =>
        assert.ok(narrow.includes(`.fda-${m} { order: ${i + 1}; }`), `${m} lost its place`));
});

test('the filter and the FAQ use the names of the rows, and each choice holds the trials of its rows', () => {
    const rule = /if \(fdaStatus !== 'all'\) \{([\s\S]*?)\n        \}\n/.exec(app)?.[1];
    assert.ok(rule, 'getFilteredData lost the FDA filter');
    const { keeps, classOf, labels } = vm.runInNewContext(`${SOURCE}
        ({ keeps: (study, fdaStatus) => { ${rule}
            return true; }, classOf: fdaClassOf, labels: FDA_CLASS_LABELS })`);
    const rows = { drug: ['drug', 'both'], device: ['device', 'both'], 'non-regulated': ['none'], unreported: ['unreported'] };
    const answers = [true, false, null];
    for (const drug of answers) for (const device of answers) for (const unapproved of answers) {
        const study = { is_fda_regulated_drug: drug, is_fda_regulated_device: device, is_unapproved_device: unapproved };
        for (const [choice, classes] of Object.entries(rows)) {
            assert.equal(keeps(study, choice), classes.includes(classOf(study)), `${choice}: ${JSON.stringify(study)}`);
        }
        assert.equal(keeps(study, 'unapproved'), unapproved === true);
    }
    const select = /<label for="fda-status">FDA-regulated product:<\/label>\s*<select id="fda-status">([\s\S]*?)<\/select>/.exec(html)[1];
    const choices = Object.fromEntries([...select.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map(([, value, name]) => [value, name]));
    assert.deepEqual(choices, { all: 'All', drug: 'Drug', device: 'Device', unapproved: 'Device not yet approved',
        'non-regulated': labels.none, unreported: labels.unreported });
    const at = html.indexOf('<summary>What does “FDA-regulated product” mean?</summary>');
    assert.ok(at > 0, 'the FAQ lost the question');
    const named = [...html.slice(at, html.indexOf('</details>', at)).matchAll(/<dt>([^<]+)<\/dt>/g)].map((m) => m[1]);
    assert.deepEqual(named, Object.values(choices).slice(1));
});
