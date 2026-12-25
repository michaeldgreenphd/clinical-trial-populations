/**
 * The Studies tab's table: what a row says, how it is found and ordered, and
 * the controls around it (app.js "The Studies table"; its marks and columns).
 *
 * The real functions run in a vm on made-up records. What the table must not
 * do again: show a missing enrollment as 0, promise a search in conditions
 * and not look there, keep the search and the order from a phone, or sort
 * only for a mouse. Where a cell stands while its extras load is
 * tests/study_sidecars.test.mjs's; the column menu's place on screen is
 * tests/column_picker.test.mjs's.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const app = read('app.js');
const html = read('index.html');
const css = read('styles.css');

const between = (text, start, end) => {
    const at = text.indexOf(start);
    assert.ok(at >= 0 && text.indexOf(end, at) > at, `lost ${start}`);
    return text.slice(at, text.indexOf(end, at) + end.length);
};
const fn = (sig) => between(app, sig, '\n}\n');
const SECTION = between(html, '<section id="studies"', '</section>');
const NARROW = between(css, '@media (max-width: 68.75em) {', '\n}\n');

/** The tab with these records in view, and its controls as a reader uses them. */
function tab(records, { summary = null, phone = false } = {}) {
    const els = {};
    const listeners = {};
    const element = (id, more = {}) => ({
        id, value: '', textContent: '', innerHTML: '', hidden: false, dataset: {}, attrs: {}, scrolled: 0,
        setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
        addEventListener(type, run) { (listeners[id] ||= []).push([type, run]); },
        focus() { doc.activeElement = this; }, scrollIntoView() { this.scrolled += 1; }, ...more
    });
    const heads = [...SECTION.matchAll(/<th [^>]*data-sort="(\w+)"/g)].map(([, sort]) => element(`th ${sort}`, { dataset: { sort } }));
    const sorts = heads.map((th) => element(`sort ${th.dataset.sort}`, { closest: () => th }));
    const rows = [15, 25, 50].map((n) => element(`rows ${n}`, { dataset: { rows: String(n) } }));
    const doc = {
        activeElement: null,
        getElementById(id) {
            assert.ok(SECTION.includes(`id="${id}"`), `index.html lost #${id}`);
            return (els[id] ||= element(id));
        },
        querySelectorAll: (sel) => ({
            '#studies-table th[data-sort]': heads, '#studies-table th[data-sort] button': sorts, '#studies-rows button': rows
        })[sel]
    };
    const context = vm.createContext({
        document: doc, data: records, dashboardSummary: summary, isMobileDevice: phone,
        window: { __dataExtractedAt: '2026-12-20T06:00:00', addEventListener() {} },
        currentSort: { field: 'results_date', direction: 'desc' }, currentPage: 0, studiesPageSize: 15,
        getFilteredData: () => [...records], getTimeToReport: (s) => s.completion_to_report_days ?? null,
        studyView: (_, study) => ({ study, states: { core: { state: 'ready' }, studies_tab: { state: 'ready' } } }),
        renderDemographicCell: () => 'mark', renderGeographyCell: () => 'place', renderPublications: () => 'papers',
        stateCell: () => 'state', escapeHtml: (t) => String(t).replaceAll('<', '&lt;'), ARCHIVE_NO_STUDY_LIST: 'no list',
        ABSENT_PHONE: 'phone', datasetReader: { absentText: phone ? 'phone' : 'archive' }
    });
    vm.runInContext([between(app, '// ── The Studies table: one row for each study', '// ── end Studies table'),
        between(app, 'const REPORTED_DIMENSIONS = [', '];'), fn('function renderFdaCell(value)'), fn('function initTable()')].join('\n'), context);
    const press = (id, event = {}) => listeners[id].filter(([type]) => type === (event.type || 'click')).forEach(([, run]) => run(event));
    const body = () => els['studies-table-body'].innerHTML;
    return {
        run: (src) => vm.runInContext(src, context), press, heads, doc, listeners,
        el: (id) => doc.getElementById(id), text: (id) => doc.getElementById(id).textContent,
        ids: () => [...body().matchAll(/class="nct-link">(\w+)</g)].map((m) => m[1]),
        cell: (key) => new RegExp(`<td [^>]*col-${key}"[^>]*>([^<]*)</td>`).exec(body())[1],
        search(words) { els['study-table-search'].value = words; press('study-table-search', { type: 'input' }); },
        start() { vm.runInContext('initTable(); renderStudiesTable();', context); return this; }
    };
}
const study = (n, more = {}) => ({
    nct_id: `NCT${n}`, brief_title: `Study ${n}`, conditions: ['Asthma'], results_date: '2026-12-18', enrollment: 10, enrollment_type: 'ACTUAL', ...more
});

test('a number or a date that the record lacks is said to be missing, never shown as 0', () => {
    const t = tab([study(1)]).start();
    const says = (name, record) => t.run(`${name}(${JSON.stringify(record)})`);
    assert.equal(says('studyEnrollment', { enrollment: 1067, enrollment_type: 'ACTUAL' }), '1,067');
    assert.equal(says('studyEnrollment', { enrollment: 0, enrollment_type: 'ACTUAL' }), '0', 'a study that enrolled nobody');
    assert.equal(says('studyEnrollment', { enrollment: 0, enrollment_type: 'N/A' }), 'Not given', 'the pipeline writes 0 for no number');
    assert.equal(says('studyEnrollment', { enrollment: null }), 'Not given');
    for (const word of ['ESTIMATED', 'ANTICIPATED']) assert.equal(says('studyEnrollment', { enrollment: 120, enrollment_type: word }), '120 planned');
    assert.equal(says('dayMonthYear', '2026-12-08'), '8 Dec 2026');
    assert.equal(says('dayMonthYear', '2009-10'), 'Oct 2009', 'a month is not made into a day');
    assert.equal(says('dayMonthYear', null), 'Not given');
    assert.equal(says('studyCompletion', { primary_completion_date: '2020-01-02', completion_date: '2021-01-02' }), '2 Jan 2020');
    assert.equal(says('studyCompletion', { primary_completion_date: null, completion_date: '2021-01-02' }), '2 Jan 2021 (study completion)');
    assert.equal(says('studyCompletion', {}), 'Not given');
    assert.deepEqual([1, 365, 1200, -12, null].map((d) => says('studyDaysText', d)), ['1 day', '365 days', '1,200 days', '−12 days', 'Not given']);
    assert.deepEqual([true, false, null, undefined].map((v) => t.run(`renderFdaCell(${v})`)), ['Yes', 'No', 'No answer', 'No answer']);
});

test('every phase in the published lists has its words, and a study without one says None', () => {
    const t = tab([]);
    const phases = new Set(JSON.parse(read('data/dashboard-summary.json')).recentStudies.map((s) => s.phase || ''));
    assert.ok(phases.size > 5);
    for (const phase of phases) {
        const words = t.run(`studyPhase({ phase: ${JSON.stringify(phase)} })`);
        assert.ok(!/PHASE|^NA$|^$/.test(words), `${phase || 'no phase'} shows as "${words}"`);
    }
    assert.equal(t.run("studyPhase({ phase: '' })"), 'None');
    assert.equal(t.run("studyPhase({ phase: 'PHASE2, PHASE3' })"), '2/3');
    assert.equal(t.run("studyPhase({ phase: 'NA' })"), 'Not applicable');
});

test('the newest results come first, and a column puts studies without its value last either way', () => {
    const t = tab([study(1, { results_date: '2026-01-01' }), study(2, { results_date: null }), study(3, { results_date: '2026-06-01' }), study(4, { results_date: '2026-06-01' })]).start();
    assert.deepEqual(t.ids(), ['NCT3', 'NCT4', 'NCT1', 'NCT2'], 'equal dates keep the order of the file');
    assert.equal(t.text('study-count'), '1 to 4 of 4, newest results first');
    t.press('sort results_date');
    assert.deepEqual(t.ids(), ['NCT1', 'NCT3', 'NCT4', 'NCT2']);
    const people = tab([study(1, { enrollment: 0, enrollment_type: 'N/A' }), study(2, { enrollment: 9 }), study(3, { enrollment: 100 }), study(4, { enrollment: 0 })]).start();
    people.press('sort enrollment');
    assert.deepEqual(people.ids(), ['NCT3', 'NCT2', 'NCT4', 'NCT1'], 'most first; a 0 that means no number is last');
    people.press('sort enrollment');
    assert.deepEqual(people.ids(), ['NCT4', 'NCT2', 'NCT3', 'NCT1']);
    const phases = tab(['PHASE3', 'NA', 'EARLY_PHASE1', '', 'PHASE1, PHASE2'].map((phase, i) => study(i, { phase }))).start();
    phases.press('sort phase');
    assert.deepEqual(phases.ids(), ['NCT2', 'NCT4', 'NCT0', 'NCT1', 'NCT3'], 'early 1, 1/2, 3, not applicable, none');
});

test('a heading sorts by keyboard and says so, and the order list on a narrow screen does the same', () => {
    const t = tab([study(1, { brief_title: 'b' }), study(2, { brief_title: 'A' })]).start();
    const sorted = () => t.heads.filter((th) => th.attrs['aria-sort']).map((th) => [th.dataset.sort, th.attrs['aria-sort']]);
    assert.deepEqual(sorted(), [['results_date', 'descending']]);
    t.press('sort brief_title');
    assert.deepEqual([t.ids(), sorted(), t.el('studies-sort').value], [['NCT2', 'NCT1'], [['brief_title', 'ascending']], 'brief_title:asc']);
    t.press('studies-sort', { type: 'change', target: { value: 'enrollment:asc' } });
    assert.deepEqual(sorted(), [['enrollment', 'ascending']]);
    for (const [, head] of SECTION.matchAll(/<th [^>]*data-sort="\w+">(.*?)<\/th>/g)) assert.match(head, /^<button type="button"><span>[^<]+<\/span><\/button>$/);
    const fields = t.heads.map((th) => th.dataset.sort);
    for (const [, value] of SECTION.matchAll(/<option value="([^"]+)"/g)) {
        const [field, direction] = value.split(':');
        assert.ok(fields.includes(field) && ['asc', 'desc'].includes(direction), value);
    }
});

test('a narrow screen clips the headings, so no key press lands on their buttons, and their words stay', () => {
    assert.match(NARROW, /\.study-list thead \{[^}]*clip: rect\(0 0 0 0\)/);
    assert.match(NARROW, /\.study-list thead button \{ visibility: hidden; \}/);
    assert.match(NARROW, /\.study-list thead button > span \{ visibility: visible; \}/);
    // With the arrow left in, Chrome reads the sorted column's heading as empty.
    assert.match(NARROW, /\.study-list thead \[aria-sort\] button::after \{ content: none; \}/);
    assert.match(NARROW, /\.study-controls > \.study-sort \{ display: grid; \}/, 'the order list takes their place');
});

test('the search looks in titles, NCT numbers and conditions, and its label says only that', () => {
    const t = tab([study(11, { conditions: ['Lupus Nephritis'] }), study(12, { brief_title: 'A lupus <trial>' }), study(13)]).start();
    t.search(' lupus ');
    assert.deepEqual(t.ids(), ['NCT11', 'NCT12']);
    assert.equal(t.text('studies-headline'), '2 studies match “lupus”');
    t.search('nct13');
    assert.equal(t.text('studies-headline'), '1 study matches “nct13”');
    t.search('nothing like it');
    assert.deepEqual([t.ids(), t.text('studies-headline'), t.el('pagination').hidden], [[], 'None of these studies match “nothing like it”', true]);
    assert.match(css, /#pagination\[hidden\] \{ display: none; \}/, 'the pager\'s own display outranks hidden');
    t.search('');
    assert.equal(t.text('studies-headline'), '3 studies with posted results');
    assert.equal(t.text('study-search-label'), 'Search by title, NCT number or condition');
    // A phone's rows carry no conditions.
    const { conditions, ...row } = study(1);
    const phone = tab([row, { ...row, nct_id: 'NCT2', brief_title: 'Other' }], { phone: true, summary: { totalStudies: 900, recentStudies: [row, row] } }).start();
    assert.equal(phone.text('study-search-label'), 'Search by title or NCT number');
    assert.equal(phone.text('studies-headline'), 'The 2 newest of 900 studies');
    assert.match(phone.text('studies-limit'), /^A phone lists only the newest\./);
    // An archive's list is as short on a computer, so no words send a reader there.
    const archive = tab([row], { phone: false, summary: { totalStudies: 900, recentStudies: [row] } }).start();
    assert.equal(archive.text('studies-limit'), 'This archive lists only its newest.');
    phone.search('other');
    assert.deepEqual([phone.ids(), phone.text('studies-headline')], [['NCT2'], '1 of the 2 newest studies matches “other”']);
});

test('the pager names the rows it shows, and a reader at its last page keeps their place', () => {
    const t = tab(Array.from({ length: 40 }, (_, i) => study(100 + i))).start();
    const pager = () => [t.text('study-count'), ...['studies-previous', 'studies-next'].map((id) => (t.el(id).hidden ? null : t.text(id)))];
    assert.deepEqual(pager(), ['1 to 15 of 40, newest results first', null, 'Next 15']);
    t.press('studies-next');
    assert.deepEqual(pager(), ['16 to 30 of 40, newest results first', 'Previous 15', 'Next 10']);
    assert.equal(t.el('studies-table-wrapper').scrolled, 1, 'the new page starts at its first row');
    t.el('studies-next').focus();
    t.press('studies-next');
    assert.deepEqual(pager(), ['31 to 40 of 40, newest results first', 'Previous 15', null]);
    assert.equal(t.doc.activeElement.id, 'studies-previous', 'focus fell off the hidden button');
    t.press('rows 50');
    assert.deepEqual([t.ids().length, ...pager()], [40, '1 to 40 of 40, newest results first', null, null]);
    assert.equal(t.run('studiesPageSize'), 50);
});

test('the controls work on a phone too, and are wired once', () => {
    const t = tab([study(1)]).start();
    const wired = () => Object.values(t.listeners).flat().length;
    const once = wired();
    t.run('initTable()');
    assert.equal(wired(), once, 'a second start wired the controls twice');
    // Start-up calls it after the branch that tells a phone from a computer.
    const branch = between(app, "            // Mobile summary mode: disable filters, show \"desktop only\" on heavy tabs\n", 'initSubcategoryButtons();');
    assert.match(branch, /^.*\n\s*disableFiltersForMobile\(\);\n\s*\}\n\s*initTable\(\);\n/);
});

test('each column is one heading, one cell, one choice in the menu and one rule that hides it', () => {
    const t = tab([study(1)]).start();
    const heads = [...SECTION.slice(SECTION.indexOf('</tr>', SECTION.indexOf('<thead'))).matchAll(/<th [^>]*\bcol-([\w-]+)"/g)].map((m) => m[1]);
    const row = t.el('studies-table-body').innerHTML;
    assert.deepEqual([...row.matchAll(/<t[hd] [^>]*\bcol-([\w-]+)"/g)].map((m) => m[1]), heads, 'the cells follow the headings');
    const { columns, marks } = vm.runInNewContext(`${between(app, 'const STUDY_COLUMNS = [', '];')}${between(app, 'const REPORTED_DIMENSIONS = [', '];')}
        ({ columns: STUDY_COLUMNS, marks: REPORTED_DIMENSIONS })`);
    assert.deepEqual(heads.join(), ['title', ...marks.map((m) => m.field), ...columns.map((c) => c.key)].join());
    for (const { key } of columns) assert.ok(css.includes(`.study-list.hide-${key} .col-${key}`), `no rule hides ${key}`);
    // A narrow screen hides the headings, so each cell carries its own.
    const names = [...SECTION.matchAll(/<th [^>]*\bcol-([\w-]+)"[^>]*>(?:<button type="button"><span>)?([^<]+)</g)].slice(1);
    assert.equal(names.length, heads.length - 1, 'every heading but the title');
    for (const [, key, name] of names) assert.match(row, new RegExp(`col-${key}" data-label="${name}"`));
    assert.match(NARROW, /td:not\(\.text-center\)::before \{ content: attr\(data-label\)/);
    assert.match(NARROW, /td\.text-center::after \{ content: attr\(data-label\)/);
});

test('the columns a reader chose come back on the next visit, even when they put every one away', () => {
    const after = (saved) => {
        const columns = vm.createContext({ localStorage: { getItem: () => saved } });
        vm.runInContext(between(app, 'const STUDY_COLUMNS = [', '];') + between(app, "const STUDY_COLUMNS_KEY = '", ';')
            + fn('function loadStudyColumns()'), columns);
        return vm.runInContext("[...loadStudyColumns()].join(' ')", columns);
    };
    const usual = 'results-date enrollment phase';
    assert.equal(after(null), usual, 'a first visit');
    assert.equal(after('["start","phase"]'), 'phase start');
    assert.equal(after('[]'), '', 'the columns a reader put away came back');
    // Saved before the five marks were always shown: the usual columns, two
    // picks, and every column that could be put away put away.
    assert.equal(after('["reported","nct","title","results-date","details","enrollment","phase"]'), usual);
    assert.equal(after('["reported","nct","title","race","start"]'), 'start');
    assert.equal(after('["reported","nct","title"]'), '');
    for (const broken of ['[[[', '{"a":1}', '"phase"']) assert.equal(after(broken), usual, broken);
});

test('the publications cell shows all of three or fewer, and a button for more', () => {
    // The page's own escapeHtml, on a div that gives its text back as a browser
    // does: quotation marks untouched.
    const div = () => ({
        set textContent(t) { this.text = String(t); },
        get innerHTML() { return this.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
    });
    const papers = vm.createContext({ READY: { state: 'ready' }, stateCell: () => 'state', document: { createElement: div } });
    vm.runInContext(fn('function escapeHtml(text)') + fn('function pubLabel(ref, index)')
        + fn('function renderPublications(study, tab = READY)'), papers);
    const refs = (n) => Array.from({ length: n }, (_, i) => ({ pmid: String(900 + i), title: `Paper "${i}"`, journal: 'J' }));
    const cell = (study) => papers.renderPublications({ nct_id: 'NCT1', ...study });
    assert.equal(cell({ references: [] }), 'None');
    assert.equal(cell({ references: refs(3) }).match(/<a href="https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/90\d\/"/g).length, 3);
    assert.doesNotMatch(cell({ references: refs(3) }), /<button/);
    assert.equal(cell({ references: refs(9) }).match(/<a /g).length, 2);
    assert.match(cell({ references: refs(9) }), /onclick="showPublications\('NCT1'\)">All 9 publications<\/button>$/);
    assert.match(cell({ references: [{ citation: 'No number' }] }), /^<span class="study-paper" title="No number">No number<\/span>$/, 'a paper without a PubMed number links to nothing');
    // Real titles hold quotation marks. One must not end the tooltip, or add to the tag.
    const quoted = '"Off-label" use" onmouseover="alert(1)';
    const safe = quoted.replaceAll('"', '&quot;');
    assert.equal(cell({ references: [{ citation: quoted }] }), `<span class="study-paper" title="${safe}">${safe}</span>`);
    assert.match(cell({ references: [{ pmid: '900', title: quoted }] }), new RegExp(`title="${safe.replace(/[()]/g, '\\$&')}">`));
    // A phone's row has their number alone.
    assert.match(cell({ reference_count: 4 }), /^<span title="[^"]+">4<\/span>$/);
    assert.equal(cell({ reference_count: 0 }), 'None');
});

test('a check has its measure\'s color and a name; a dash is read as not reported', () => {
    const context = vm.createContext({ escapeHtml: (t) => String(t) });
    vm.runInContext(between(app, 'const REPORTED_DIMENSIONS = [', '];') + fn('function reportedMark(field, open, tip)')
        + fn("function notReportedMark(tip = 'Not reported', words = 'Not reported')"), context);
    assert.match(context.reportedMark('ethnicity', 'open()', 'tip'), /^<button class="demo-badge" type="button" onclick="open\(\)" title="tip" aria-label="Ethnicity reported\. See the details\."><span class="demo-badge-check" aria-hidden="true">✓<\/span><\/button>$/);
    assert.match(context.notReportedMark(), /<span aria-hidden="true">–<\/span><span class="sr-only">Not reported<\/span>/);
    for (const measure of ['race', 'ethnicity', 'sex', 'gender']) {
        assert.match(css, new RegExp(`\\.col-${measure} \\{ --mark: var\\(--series-${measure}\\); \\}`));
        assert.match(css, new RegExp(`--series-${measure}: #[0-9A-F]{6};`));
    }
});

test('"Anticipated/Estimated" finds a planned enrollment under either of the registry\'s words', () => {
    const line = between(app, "        // \"Anticipated/Estimated\" is one choice", 'return false;');
    const kept = (study, enrollmentType) => vm.runInNewContext(`(() => { ${line} return true; })()`, { study, enrollmentType });
    assert.match(html, /<option value="ANTICIPATED">Anticipated\/Estimated<\/option>/);
    assert.deepEqual(['ESTIMATED', 'ANTICIPATED', 'ACTUAL'].map((enrollment_type) => kept({ enrollment_type }, 'ANTICIPATED')), [true, true, false]);
    assert.deepEqual(['ESTIMATED', 'ANTICIPATED', 'ACTUAL'].map((enrollment_type) => kept({ enrollment_type }, 'ACTUAL')), [false, false, true]);
    assert.equal(kept({ enrollment_type: 'N/A' }, 'all'), true);
});
