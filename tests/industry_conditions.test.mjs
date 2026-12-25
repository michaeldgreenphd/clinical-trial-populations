/**
 * The columns of the Industry tab's By condition table: how many it opens
 * with, what a reader's own choice keeps, and that a cell reads the same
 * whichever columns stand beside it. The tab's own code runs on index.html's
 * markup over the shipped sponsor file (industry_page.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { industryPage } from './industry_page.mjs';

const open = (width = 'wide') => industryPage({ hash: '#industry?view=heatmap', width });
const choose = (p, names) => {
    const boxes = p.el('industry-condition-options').querySelectorAll('input');
    for (const box of boxes) if (box.checked !== names.includes(box.value)) { box.checked = !box.checked; box.dispatchEvent({ type: 'change' }); }
};
const status = (p) => p.text('industry-condition-status');

test('condition defaults follow viewport size; all and custom survive resizing', async () => {
    const p = await open();
    const heads = () => p.table().heads;
    const desktop = heads();
    assert.equal(desktop.length, 10);
    assert.equal(p.text('industry-condition-top'), '10 largest');
    p.resize('phone');
    assert.deepEqual(heads(), desktop.slice(0, 5));
    assert.equal(p.text('industry-condition-top'), '5 largest');
    p.el('industry-condition-all').click();
    assert.ok(heads().length > 100);
    const all = heads();
    p.resize('wide');
    assert.deepEqual(heads(), all);
    choose(p, ['Asthma', 'Hepatitis']);
    const chosen = heads();
    assert.deepEqual([...chosen].sort(), ['Asthma', 'Hepatitis']);
    p.resize('phone');
    assert.deepEqual(heads(), chosen);
    p.el('industry-condition-top').click();
    assert.deepEqual(heads(), desktop.slice(0, 5));
});

test('custom selections retain unavailable categories and respect sex-specific exclusions', async () => {
    const p = await open();
    p.el('industry-sexspec').click();
    choose(p, ['Asthma', 'Breast Cancer']);
    assert.equal(p.table().heads.length, 2);
    assert.doesNotMatch(status(p), /chosen/);
    p.el('industry-sexspec').click();
    assert.deepEqual(p.table().heads, ['Asthma'], 'a sex-specific condition stays off the Sex tier until it is asked for');
    assert.match(status(p), /^1 of \d+ conditions, most reporting trials first\. 1 chosen condition has no reporting trials under the current filters\.$/);
    assert.equal(p.run('industryConditionSelected.size'), 2, 'the choice is kept for when it can be shown');
    // Race and ethnicity always include them.
    p.press('industry-demo-toggle', 'idemo', 'race');
    assert.equal(p.table().heads.length, 2);
    // A filter that leaves no trial says so, and keeps the choice too.
    p.run("industryFilteredRows = () => []; renderIndustry()");
    assert.equal(p.text('industry-view-heatmap'), 'No conditions have reporting trials under the current filters.');
    assert.match(status(p), /^0 of 0 conditions, most reporting trials first\. 2 chosen conditions have no reporting trials under the current filters\.$/);
    assert.equal(p.run('industryConditionSelected.size'), 2);
    const q = await open();
    q.el('industry-condition-clear').click();
    assert.match(q.text('industry-view-heatmap'), /^No conditions are chosen\./);
});

// Every cell of the table as it is drawn: its color, its title and its text.
function cells(p) {
    const table = p.document.querySelector('#industry-view-heatmap table'), names = p.table().heads;
    return table.querySelectorAll('tbody tr').flatMap((row) => row.children.slice(1).map((td, i) =>
        [`${row.children[0].textContent}:${names[i]}`, [td.className, td.getAttribute('style'), td.getAttribute('title'), td.textContent].join('|')]));
}

test('limiting or choosing columns preserves every corresponding rendered cell across tiers and benchmarks', async () => {
    const p = await open();
    for (const [demo, benchmark] of [['sex', 'cohort'], ['sex', 'parity'], ['race', 'cohort'], ['race', 'census'], ['ethnicity', 'census']]) {
        p.press('industry-demo-toggle', 'idemo', demo);
        p.press('industry-benchmark-toggle', 'ibench', benchmark);
        p.el('industry-condition-all').click();
        const full = new Map(cells(p));
        assert.ok(full.size > 100);
        assert.ok([...full.values()].filter((c) => /median [\d.]+% against [\d.]+%/.test(c)).length > 20, `${demo}/${benchmark} has colored cells`);
        for (const mode of ['top', 'custom']) {
            if (mode === 'top') p.el('industry-condition-top').click();
            else choose(p, ['Asthma', 'Hepatitis']);
            const subset = cells(p);
            assert.ok(subset.length > 0 && subset.length < full.size);
            for (const [key, cell] of subset) assert.equal(cell, full.get(key), `${demo}/${benchmark}: ${key}`);
        }
    }
});

test('shared links round-trip custom names, all mode and deliberately empty selections', async () => {
    const p = await open();
    const reopened = async () => { const q = await industryPage({ hash: p.address() }); return [q.state('industryConditionMode'), q.state('[...industryConditionSelected]'), q.table().heads]; };
    p.el('industry-condition-all').click();
    const [mode, , heads] = await reopened();
    assert.equal(mode, 'all');
    assert.deepEqual(heads, p.table().heads);
    choose(p, ["Alzheimer's Disease and Dementia", 'Asthma']);
    assert.deepEqual(await reopened(), ['custom', p.state('[...industryConditionSelected]'), p.table().heads]);
    assert.equal(p.table().heads.length, 2);
    p.el('industry-condition-clear').click();
    assert.deepEqual(await reopened(), ['custom', [], []]);
});
