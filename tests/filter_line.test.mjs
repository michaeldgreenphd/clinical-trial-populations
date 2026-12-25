/**
 * The line above the tabs names every filter that is set, and the filter
 * panel has a chip to remove each of them.
 *
 * The panel is closed by default, so a filter that the line left out narrowed
 * every number on the page without a sign of it. Until December 2026 the line
 * said "all sponsors, purposes and conditions" while the Sponsor or the
 * Purpose filter was on, because it asked for controls by ids that the page
 * does not have, and it left out twelve more filters. Purpose, Design,
 * Masking, Enrollment Type and Healthy Volunteers had no chip either.
 *
 * Both functions run on index.html's own panel, so a filter that is added to
 * the panel and forgotten here fails.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { pageStub } from './page_stub.mjs';

const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

const between = (from, to) => {
    const at = app.indexOf(from), end = app.indexOf(to, at);
    assert.ok(at >= 0 && end > at, `app.js lost ${from}`);
    return app.slice(at, end);
};
const fnSource = (signature) => between(signature, '\n}\n') + '\n}\n';

const markup = html.slice(html.indexOf('<div id="filter-summary"'), html.indexOf('<!-- Overview Tab -->'));
const SOURCES = [
    between('const YEAR_WINDOW_MIN', 'function initFilters()'),
    between('const ENROLLMENT_SCOPES', '\n]);\n') + '\n]);\n',
    between('const SG_STATE_LABELS', '\n};\n') + '\n};\n',
    ...['function countryFilterLabel(', 'function renderFilterSummary(', 'function updateActiveFilters()', 'function removeFilter('].map(fnSource)
].join('\n');

// The page as a reader finds it, its menus filled as app.js fills them from the records.
function page({ total = 1234 } = {}) {
    const p = pageStub(markup);
    const el = p.document.getElementById;
    const fill = (id, options) => {
        el(id).innerHTML += options.map(([value, text]) => `<option value="${value}">${text}</option>`).join('');
    };
    fill('condition-primary', [['Oncology', 'Oncology']]);
    fill('condition-secondary', [['Breast', 'Breast']]);
    fill('condition', [['Heart &amp; &lt;Lung&gt;', 'Heart &amp; &lt;Lung&gt;']]);
    fill('country', [['scope:us_only', 'United States only'], ['Canada', 'Canada']]);
    const context = vm.createContext({
        document: p.document, total,
        escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
        industryActive: () => false, updateShareUrl() {}
    });
    vm.runInContext(`let data = null, dashboardSummary = null;
        function renderDashboard() { renderFilterSummary(total); }
        ${SOURCES}`, context);
    const run = (src) => vm.runInContext(src, context);
    const draw = () => run('renderFilterSummary(total); updateActiveFilters();');
    draw();
    const chips = () => el('active-filters').querySelectorAll('.filter-tag');
    return {
        el, draw,
        /** A control as the reader leaves it. One that is off until something else is chosen is on by then. */
        choose(id, value) {
            const control = el(id);
            control.disabled = false;
            if (control.attrs.type === 'checkbox') control.checked = value; else control.value = value;
            draw();
        },
        line: () => el('filter-summary-text').innerHTML,
        /** What each chip says; its × says the same to a screen reader. */
        chips: () => chips().map((chip) => {
            const label = chip.childNodes[0].trim();
            assert.equal(chip.children[0].getAttribute('aria-label'), `Remove ${label}`);
            return label;
        }),
        /** Presses the × of a chip, the first unless told otherwise; returns what has the focus then. */
        remove(i = 0) {
            context.button = chips()[i].children[0];
            run('removeFilter(button, { preventDefault() {} })');
            const now = p.document.activeElement;
            return now.id || now.getAttribute('aria-label');
        }
    };
}

// Every control of the panel but the years, which the line always names.
const CONTROLS = page().el('filters').querySelectorAll('select, input').map((c) => c.id)
    .filter((id) => id !== 'year-start' && id !== 'year-end');

/** Sets a control to the first thing that narrows, and returns the words the line should then hold. */
function narrow(p, id) {
    const control = p.el(id);
    if (control.localName === 'select') {
        const option = control.options.find((o) => o.value !== 'all' && o.value !== control.value);
        p.choose(id, option.value);
        return option.text;
    }
    const checkbox = control.attrs.type === 'checkbox';
    p.choose(id, checkbox || '1200');
    return checkbox ? 'AI studies only' : '1,200';
}

const OPENING = '<b>1,234</b> trials · <b>interventional</b> · results posted <b>2009–2026</b>';

test('with no filter set the line lists none, and the panel has no chip', () => {
    const p = page();
    assert.equal(p.line(), OPENING);
    assert.deepEqual(p.chips(), []);
    assert.equal(page({ total: 1 }).line(), OPENING.replace('<b>1,234</b> trials', '<b>1</b> trial'));
});

test('each control of the panel is named in the line and has a chip that removes it', () => {
    assert.ok(CONTROLS.length >= 22, `the panel has ${CONTROLS.length} controls`);
    for (const id of CONTROLS) {
        const p = page();
        const said = narrow(p, id);
        const shown = p.el('filter-summary-text').textContent;
        assert.ok(shown.toLowerCase().includes(said.toLowerCase()), `#${id} is set and the line says "${shown}"`);
        assert.equal(p.chips().length, 1, `#${id} is set and the panel's chips are: ${p.chips().join(', ') || 'none'}`);
        p.remove();
        assert.equal(p.line(), OPENING, `the chip of #${id} does not take it off`);
        assert.deepEqual(p.chips(), [], id);
    }
});

test('the line and the chip say what the option chosen says', () => {
    for (const [id, value, phrase, chip] of [
        ['study-type', 'OBSERVATIONAL', '<b>observational</b>', 'Type: Observational'],
        ['study-type', 'all', 'all study types', 'Type: All'],
        ['sponsor-class', 'FED', 'sponsor: <b>Federal (Non-NIH)</b>', 'Sponsor: Federal (Non-NIH)'],
        ['primary-purpose', 'SUPPORTIVE_CARE', 'purpose: <b>Supportive Care</b>', 'Purpose: Supportive Care'],
        ['condition-primary', 'Oncology', 'condition: <b>Oncology</b>', 'Category: Oncology'],
        ['condition-secondary', 'Breast', 'subcategory: <b>Breast</b>', 'Subcategory: Breast'],
        ['fda-status', 'unreported', 'FDA-regulated product: <b>No answer</b>', 'FDA-regulated product: No answer'],
        ['phase', 'PHASE2', 'phase: <b>Phase 2</b>', 'Phase: Phase 2'],
        ['intervention-model', 'SINGLE_GROUP', 'design: <b>Single Group</b>', 'Design: Single Group'],
        ['masking', 'NONE', 'masking: <b>None (Open Label)</b>', 'Masking: None (Open Label)'],
        ['enrollment-type', 'ACTUAL', 'enrollment type: <b>Actual</b>', 'Enrollment type: Actual'],
        ['healthy-volunteers', 'false', 'healthy volunteers: <b>No</b>', 'Healthy volunteers: No'],
        ['population-age', 'Adult Only', 'age: <b>Adults Only (18+)</b>', 'Age: Adults Only (18+)'],
        ['condition', 'Heart & <Lung>', 'condition (verbatim): <b>Heart &amp; &lt;Lung&gt;</b>', 'Condition: Heart & <Lung>'],
        ['country', 'scope:us_only', 'enrolled: <b>United States only</b>', 'Enrolled: United States only'],
        ['country', 'Canada', 'country: <b>Canada</b>', 'Country: Canada'],
        ['ai-study-filter', true, '<b>AI studies only</b>', 'AI Studies Only'],
        ['sg-status', 'not_reported', 'sex and gender reporting status: <b>Not reported</b>', 'Sex/gender status: Not reported'],
        ['sg-reported-gender', 'true', 'reported gender: <b>Yes</b>', 'Reported gender: yes']
    ]) {
        const p = page();
        p.choose(id, value);
        const parts = p.line().split(' · ');
        if (id === 'study-type') assert.deepEqual([parts[1], parts.length], [phrase, 3], id);
        else assert.deepEqual(parts.slice(3), [phrase], id);
        assert.deepEqual(p.chips(), [chip], id);
    }
});

test('only a count of interventional studies is one of trials', () => {
    for (const { value } of page().el('study-type').options) {
        const nouns = value === 'INTERVENTIONAL' ? ['trial', 'trials'] : ['study', 'studies'];
        for (const [total, noun] of [[0, nouns[1]], [1, nouns[0]], [2, nouns[1]]]) {
            const p = page({ total });
            p.choose('study-type', value);
            assert.equal(p.line().split(' · ')[0], `<b>${total}</b> ${noun}`, value);
        }
    }
});

test('the two participant bounds are one phrase', () => {
    for (const [least, most, phrase] of [['100', '', '100 or more'], ['', '2500', '2,500 or fewer'], ['0', '40', '0 to 40']]) {
        const p = page();
        p.choose('min-participants', least);
        p.choose('max-participants', most);
        assert.equal(p.line(), `${OPENING} · participants: <b>${phrase}</b>`);
    }
});

test('the filters stand in the order of the panel, however they were set', () => {
    const p = page(), alone = [];
    for (const id of [...CONTROLS].reverse()) {
        const one = page();
        narrow(one, id);
        narrow(p, id);
        // The study type stands where it always does, and the two bounds are one phrase.
        if (id === 'min-participants') alone.unshift('participants: <b>1,200 to 1,200</b>');
        else if (id !== 'study-type' && id !== 'max-participants') alone.unshift(one.line().split(' · ').at(-1));
    }
    assert.deepEqual(p.line().split(' · ').slice(3), alone);
});

test('the keyboard goes on from the chip in the place of the one removed, then from Reset', () => {
    const p = page();
    for (const [id, value] of [['sponsor-class', 'NIH'], ['phase', 'PHASE1'], ['masking', 'DOUBLE']]) p.choose(id, value);
    assert.equal(p.remove(1), 'Remove Masking: Double');
    assert.equal(p.remove(1), 'Remove Sponsor: NIH');
    assert.equal(p.remove(), 'reset-filters');
    assert.equal(p.line(), OPENING);
});

test('the × of a chip can be hit with a finger: 24px each way', () => {
    const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
    const [, rule] = css.match(/\n\.filter-tag button \{([^}]*)\}/);
    assert.match(rule, /min-width: 1\.5rem;/);
    assert.match(rule, /min-height: 1\.5rem;/);
});

// Off the parser's counts (an archive from before them), the sex and gender
// controls are disabled and filter nothing (sgApplyMode, sgReadFilters).
test('a control that is off is not named', () => {
    const p = page();
    p.choose('sg-reported-sex', 'false');
    assert.match(p.line(), /reported sex: <b>No<\/b>$/);
    p.el('sg-reported-sex').disabled = true;
    p.draw();
    assert.equal(p.line(), OPENING);
    assert.deepEqual(p.chips(), []);
});

// A shared link can name an option that a menu does not have, which leaves
// the menu with nothing chosen; getFilteredData reads that as "all".
test('a menu with nothing chosen filters nothing and is not named', () => {
    const p = page();
    p.choose('sponsor-class', 'NOT_A_CLASS');
    assert.equal(p.el('sponsor-class').value, '');
    assert.equal(p.line(), OPENING);
    assert.deepEqual(p.chips(), []);
    p.choose('study-type', 'NOT_A_TYPE');
    assert.equal(p.line(), '<b>1,234</b> studies · all study types · results posted <b>2009–2026</b>');
    assert.deepEqual(p.chips(), ['Type: All']);
    p.remove();
    assert.equal(p.line(), OPENING);
});
