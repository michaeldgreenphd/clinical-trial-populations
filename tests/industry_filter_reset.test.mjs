/**
 * Reset and a filter chip's × redraw the Industry Sponsors view.
 *
 * By condition and Over time honour the global Year Range and Condition
 * filters, and redraw on their 'change' events. Reset (resetFilters) and a
 * chip's × (removeFilter) set the controls' values directly, so no 'change'
 * fires: the filter line and industryFilteredRows() moved to the cleared
 * filter while #industry-meta and the charts kept the old one (e.g. "49 of
 * 30,229 trials" over a view the controls said was unfiltered). Both now
 * redraw the view when it is the active tab, as the 'change' listeners do.
 *
 * The tab's own code, Reset, the chips and removeFilter run on index.html's
 * markup over the shipped sponsor file (industry_page.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fnSource, industryPage, published } from './industry_page.mjs';

// `active`: whether the Industry Sponsors section is the tab on screen.
async function harness({ active = true, hash = '#industry?view=heatmap' } = {}) {
    const p = await industryPage({ active, hash });
    p.run(`let dashboardRenders = 0, industryRenders = 0;
        const SG_STATE_LABELS = {};
        function renderDashboard() { dashboardRenders++; }
        function updateShareUrl() {}
        ${fnSource('function resetFilters()')}\n${fnSource('function updateActiveFilters()')}\n${fnSource('function removeFilter(')}
        const drawIndustry = renderIndustry;
        renderIndustry = () => { industryRenders++; drawIndustry(); };`);
    // The desktop default: Interventional, every other control at "all" or empty.
    p.el('study-type').value = 'INTERVENTIONAL';
    p.run('updateActiveFilters()');
    const chips = () => p.el('active-filters').querySelectorAll('.filter-tag');
    const label = (chip) => chip.childNodes[0].trim();
    assert.deepEqual(chips().map(label), [], 'the page opens with a filter on');
    return {
        ...p,
        // The trials the title row says the view is drawn over. With no filter on, that is all of them.
        shown() {
            const m = p.text('industry-meta').match(/^([\d,]+)(?: of [\d,]+)? industry-sponsored trials( match the current choices)?/);
            assert.ok(m, `#industry-meta reads "${p.text('industry-meta')}"`);
            assert.equal(!!m[2], / of /.test(m[0]), 'a share of the trials says why it is one');
            return parseInt(m[1].replace(/,/g, ''), 10);
        },
        // The table itself, every head and cell.
        drawn: () => p.el('industry-view-heatmap').textContent,
        // What the filters on the controls select right now.
        filtered: () => p.run('industryFilteredRows().length'),
        renders: () => p.run('industryRenders'),
        // The reader picks a value: the control's 'change' event, as a browser fires it.
        choose(id, value) {
            if (id.startsWith('year-')) { p.el(id).value = value; p.run(`noteYearChoice(document.getElementById('${id}'))`); }
            p.choose(id, value);
            p.run('updateActiveFilters()');
        },
        chips: () => chips().map(label),
        // The reader clicks a chip's ×.
        removeChip(name) {
            const chip = chips().find((c) => label(c) === name);
            assert.ok(chip, `no chip ${name} among ${chips().map(label).join(', ')}`);
            p.context.__button = chip.children[0];
            p.run('removeFilter(__button, { preventDefault() {} })');
        }
    };
}

// The most common primary condition category in the shipped data, so the
// narrowed view is never empty.
function commonPrimary() {
    const counts = new Map();
    for (const t of published.trials) counts.set(t[4], (counts.get(t[4]) || 0) + 1);
    const [index] = [...counts].sort((a, b) => b[1] - a[1])[0];
    return published.primaries[index];
}

test('Reset redraws the Industry view under the cleared filters', async () => {
    const h = await harness();
    const all = h.shown(), table = h.drawn();
    assert.equal(all, published.cohort_n);
    assert.equal(all, h.filtered());
    h.choose('condition-primary', commonPrimary());
    h.choose('year-start', '2020');
    const narrowed = h.shown();
    assert.ok(narrowed > 0 && narrowed < all, `the filters did not narrow the view (${narrowed} of ${all})`);
    assert.equal(narrowed, h.filtered(), 'a change event no longer redraws the view');
    assert.notEqual(h.drawn(), table);
    h.run('resetFilters()');
    assert.equal(h.filtered(), all, 'Reset did not clear the filters the view reads');
    assert.equal(h.shown(), all, `after Reset #industry-meta still counts ${narrowed} trials, the old filter`);
    assert.equal(h.drawn(), table, 'after Reset the table still shows the old filter');
});

test("a chip's × redraws the Industry view without that filter", async () => {
    const h = await harness();
    const all = h.shown(), table = h.drawn();
    const primary = commonPrimary();
    h.choose('condition-primary', primary);
    const byCondition = h.shown();
    h.choose('year-start', '2020');
    const both = h.shown();
    assert.ok(both < byCondition && byCondition < all, `the filters did not narrow the view (${both} < ${byCondition} < ${all})`);
    h.removeChip(`Years: 2020-${h.el('year-end').value}`);
    assert.equal(h.filtered(), byCondition);
    assert.equal(h.shown(), byCondition, "after the Years chip's × #industry-meta still applies the year bound");
    h.removeChip(`Category: ${primary}`);
    assert.equal(h.filtered(), all);
    assert.equal(h.shown(), all, "after the Category chip's × #industry-meta still applies the condition");
    assert.equal(h.drawn(), table);
    assert.deepEqual(h.chips(), []);
});

test('off the Industry tab, Reset and the chips leave the hidden view alone', async () => {
    // Chart.js draws a hidden canvas at 0x0; the tab click redraws the view
    // (loadIndustryView) when the reader comes back to it.
    const h = await harness({ active: false, hash: '' });
    h.run("industryData = page; industryView = 'heatmap'");   // the reader has been to the tab before
    h.choose('condition-primary', commonPrimary());
    h.removeChip(`Category: ${commonPrimary()}`);
    h.choose('year-start', '2020');
    h.run('resetFilters()');
    assert.equal(h.renders(), 0, 'the Industry view was drawn while another tab is on screen');
    assert.equal(h.run('dashboardRenders'), 2, 'Reset and the × still redraw the dashboard');
});

// Codex (PR 285, P2): a view the filters do not reach still read "N of M cohort trials in the current filter",
// so a filter that matches nothing showed 0 above a full table. With other sponsors is such a view.
test('With other sponsors counts and shows the whole file whatever the filters say', async () => {
    const h = await harness({ hash: '#industry' });
    const count = published.cohort_n.toLocaleString('en-US');
    const says = () => [h.text('industry-meta'), h.text('industry-view-question'), h.el('industry-view-sponsors').textContent, h.el('industry-areas').textContent];
    const opened = says();
    assert.match(opened[0], new RegExp(`^${count} industry-sponsored trials, primary completion 2009 or later`));
    h.choose('year-start', '2026');
    h.choose('year-end', '2026');
    h.choose('condition-primary', commonPrimary());
    assert.ok(h.filtered() < published.cohort_n);
    assert.deepEqual(says(), opened);
    h.run('resetFilters()');
    assert.deepEqual(says(), opened);
    // The other two views do read the filters.
    h.choose('condition-primary', commonPrimary());
    for (const view of ['heatmap', 'trend']) {
        h.press('industry-view-toggle', 'iview', view);
        assert.equal(h.shown(), h.filtered(), view);
        assert.match(h.text('industry-meta'), new RegExp(` of ${count} industry-sponsored trials match the current choices`));
    }
});

test('a chip names the FDA choice in the words of its menu, and a link with an unknown value draws no chip', async () => {
    const h = await harness();
    h.choose('fda-status', 'unapproved');
    assert.deepEqual(h.chips(), ['FDA-regulated product: Device not yet approved']);
    h.removeChip('FDA-regulated product: Device not yet approved');
    assert.equal(h.el('fda-status').value, 'all');
    // applyShareParams puts the link's words into the menu, which then has nothing selected
    h.choose('fda-status', 'approved');
    assert.deepEqual(h.chips(), []);
});
