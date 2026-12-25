/**
 * The Overview's rows: a label, its share of the total written at the end of
 * a bar of that length, and its count of studies.
 *
 * Each number stands once. The total is in the first row, and the heading over
 * the shares says that they are shares of it, so that no row has to repeat the
 * total beside its count.
 *
 * The painters run on index.html's own markup: a row that is in the page and
 * not in them, or the other way round, fails here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { pageStub } from './page_stub.mjs';

const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

const fnSource = (signature) => {
    const at = app.indexOf(signature), end = app.indexOf('\n}\n', at);
    assert.ok(at >= 0 && end > at, `app.js lost ${signature}`);
    return app.slice(at, end + 3);
};
const markup = html.slice(html.indexOf('<section id="overview"'), html.indexOf('</section>', html.indexOf('<section id="overview"')));
const menu = html.slice(html.indexOf('<select id="study-type">'), html.indexOf('</select>', html.indexOf('<select id="study-type">')) + 9);
const SOURCES = ['function renderOverviewTileContext(', 'function renderOverviewSexGender(', 'function renderOverviewFinding('].map(fnSource).join('\n');

// 2,000 trials unless a test says otherwise.
const COUNTS = { total: 2000, race: 1190, ethnicity: 810, both: 766, sex: 1980, gender: 18, sexGender: 16, allFour: 1 };

// studyType: the type chosen in the Filters panel. counted: the type that the caller names.
function overview(counts = {}, { studyType = 'INTERVENTIONAL', counted } = {}) {
    const p = pageStub(menu + markup);
    p.document.getElementById('study-type').value = studyType;
    const c = { ...COUNTS, ...counts };
    const context = vm.createContext({ document: p.document, c, counted });
    vm.runInContext(`${SOURCES}
        renderOverviewTileContext(c.total, c.race, c.ethnicity, c.both);
        renderOverviewSexGender(c.total, c.sex, c.gender, c.sexGender, c.allFour);
        renderOverviewFinding(c.total, c.race, c.ethnicity, c.both, counted);`, context);
    const cells = p.document.querySelector('.overview-rates').children;
    const is = (cell, name) => cell.classList.contains(name);
    const labels = cells.filter((cell) => is(cell, 'rate-label') && !is(cell, 'rate-top'));
    const rows = labels.map((label) => {
        const [bar, count] = cells.slice(cells.indexOf(label) + 1);
        return { label, bar, count, fill: bar.children[0], share: bar.children[1] };
    });
    return { p, cells, rows, is, text: (id) => p.document.getElementById(id).textContent };
}

test('a row reads as its label, its share at the end of its bar, and its count', () => {
    const { cells, rows, is } = overview();
    for (const { label, bar, count, fill, share } of rows) {
        const name = label.textContent;
        assert.ok(is(bar, 'rate-bar') && is(count, 'rate-count'), `${name}: the share and the count follow the label`);
        assert.equal(bar.children.length, 2, name);
        assert.ok(is(fill, 'rate-fill') && is(share, 'rate-value'), `${name}: the share stands after the bar`);
        assert.equal(share.closest('[aria-hidden]'), null, `${name}: a screen reader does not get the share`);
    }
    // renderDashboard writes the first three shares (tests/first_view.test.mjs).
    assert.deepEqual(rows.map((r) => [r.label.textContent, r.share.textContent, r.count.textContent]), [
        ['Report race', '-', '1,190'],
        ['Report ethnicity', '-', '810'],
        ['Report race and ethnicity', '-', '766'],
        ['Report sex', '99.0%', '1,980'],
        ['Report gender', '0.9%', '18'],
        ['Report sex and gender', '0.8%', '16'],
        ['Report race, ethnicity, sex, and gender', '0.1%', '1']
    ]);
    // Nothing in the list is left over: two groups, and the row with the total.
    const known = new Set(rows.flatMap((r) => [r.label, r.bar, r.count]));
    assert.deepEqual(cells.filter((cell) => !known.has(cell)).map((cell) => cell.textContent.trim()),
        ['', 'Total studies', '-', 'Share of total studies', 'Race/Ethnicity', 'Sex/Gender']);
});

test('the heading names what the shares are shares of, and the total stands once', () => {
    const { p, cells, rows, is, text } = overview();
    const [label, total, heading] = cells.filter((cell) => is(cell, 'rate-top') && !is(cell, 'rate-group-spacer'));
    assert.equal(total.id, 'total-studies');
    assert.equal(heading.textContent, `Share of ${label.textContent.toLowerCase()}`);
    assert.match(p.document.querySelector('.overview-rates').getAttribute('aria-label'), /share of total studies, then number of studies/);
    for (const { count } of rows) assert.match(count.textContent, /^[\d,]+$/, 'a count with words beside it');
    assert.equal(text('stat-sub-total'), 'Share of total studies', 'a painter wrote over the heading');
});

test('a bar is as long as its share, and a count above 0 is never a bar of no width', () => {
    const { rows } = overview({ gender: 0 });
    assert.ok(rows.every((r) => !r.fill.hidden), 'a share of 0% is a share: its row keeps its line to 100%');
    assert.deepEqual(rows.map((r) => [r.fill.style.width, r.fill.style.minWidth]), [
        ['59.5%', '3px'], ['40.5%', '3px'], ['38.3%', '3px'], ['99%', '3px'], ['0%', '0'], ['0.8%', '3px'], ['0.05%', '3px']
    ]);
});

test('a row whose count the data lacks says so, and gives no share', () => {
    const { rows } = overview({ sex: null, gender: undefined, sexGender: null, allFour: null });
    for (const { share, count, fill } of rows.slice(3)) {
        assert.deepEqual([share.textContent, count.textContent, fill.hidden], ['\u2014', 'not in this dataset', true]);
    }
    assert.deepEqual([rows[0].count.textContent, rows[0].fill.hidden], ['1,190', false], 'the other rows keep their counts and bars');
});

test('with no trials a share is a dash, not 0%, and a count is 0', () => {
    const { rows } = overview({ total: 0, race: 0, ethnicity: 0, both: 0, sex: 0, gender: 0, sexGender: 0, allFour: 0 });
    for (const { share } of rows.slice(3)) assert.equal(share.textContent, '\u2014');
    for (const { count, fill } of rows) assert.deepEqual([count.textContent, fill.hidden], ['0', true]);
});

test('under 100 trials the headline gives counts and says why', () => {
    const few = overview({ total: 99, race: 1, ethnicity: 3, both: 0 });
    assert.equal(few.text('finding-headline'), '1 of 99 trials reports race; 0 report race and ethnicity together.');
    assert.equal(few.text('finding-context'), 'Under 100 trials, the headline gives counts, not percentages. Widen the filters for a percentage.');
    assert.equal(few.p.document.getElementById('finding-context').hidden, false);
    const enough = overview({ total: 100, race: 60, ethnicity: 41, both: 38 });
    assert.equal(enough.text('finding-headline'), '60.0% of these trials report race, but only 38.0% report race and ethnicity together.');
    assert.equal(enough.p.document.getElementById('finding-context').hidden, true, 'the rows below give each number of that line');
});

test('the headline calls a count trials only where every study in it is interventional', () => {
    const said = (options) => [{ total: 0, race: 0, ethnicity: 0, both: 0 }, { total: 99, race: 1, ethnicity: 3, both: 0 }, {}]
        .map((counts) => overview(counts, options)).flatMap((p) => [p.text('finding-headline'), p.text('finding-context')]);
    const trials = said({}), studies = trials.map((line) => line.replaceAll('trials', 'studies'));
    assert.equal(trials.filter((line) => /\btrials\b/.test(line)).length, 5, 'each headline, and the line below two of them');
    for (const studyType of ['all', 'OBSERVATIONAL', 'NOT_A_TYPE']) assert.deepEqual(said({ studyType }), studies, studyType);
    // The firstView block names its type, whatever a browser put back in the menu.
    assert.deepEqual(said({ studyType: 'all', counted: 'INTERVENTIONAL' }), trials);
});
