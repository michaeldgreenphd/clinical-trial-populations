/**
 * The composition rows that replaced the Demographics doughnuts.
 *
 * The legacy renderers start every category at 0 and add what each study
 * reports, so a 0 can mean that nothing in the selection reported it. The
 * doughnut left such categories out; the rows must too, and a selection that
 * reported nothing is said in words, never drawn as a list of zeros (AGENTS.md:
 * absence is not zero).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { chartColorSource } from './chart_colors.mjs';

const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const fnAt = (sig) => {
    const at = app.indexOf(sig);
    assert.ok(at >= 0, `app.js lost ${sig}`);
    return app.slice(at, app.indexOf('\n}\n', at) + 2);
};
const lineAt = (sig) => {
    const at = app.indexOf(sig);
    assert.ok(at >= 0, `app.js lost ${sig}`);
    return app.slice(at, app.indexOf('\n', at) + 1);
};
// What a year chart's config is made with: the colors, the font and the year labels.
const CONFIG_SOURCE = chartColorSource(app) + lineAt('const DEMO_FONT =') + fnAt('function yearTick(value, index, ticks)')
    + fnAt('function demoConfig(config, spec = {})');

function harness() {
    const context = vm.createContext({
        escapeHtml: (t) => String(t).replaceAll('&', '&amp;').replaceAll('<', '&lt;'),
    });
    vm.runInContext(chartColorSource(app) + lineAt('const DONUT_ABSENT_LABELS =') + fnAt('function demoScale(maxPct)')
        + fnAt('function demoRowsHtml(rows, opts = {})') + fnAt('function demoRowsFromTotals(totals, colors)'), context);
    return (src) => vm.runInContext(src, context);
}

const RACE_ZERO = { 'American Indian/Alaska Native': 0, Asian: 0, 'Black/African American': 0,
    'Native Hawaiian/Pacific Islander': 0, White: 0, 'More than one race': 0, Unknown: 0, Other: 0 };

test('a selection that reported nothing is stated, not drawn as zeros', () => {
    const run = harness();
    assert.equal(run(`demoRowsFromTotals(${JSON.stringify(RACE_ZERO)}, { default: '#0F7A4F' }).length`), 0);
    const html = run(`demoRowsHtml(demoRowsFromTotals(${JSON.stringify(RACE_ZERO)}, { default: '#0F7A4F' }), { empty: 'No participants with reported race in this selection.' })`);
    assert.match(html, /class="demo-empty"/);
    assert.match(html, /No participants with reported race in this selection\./);
    assert.ok(!/demo-row/.test(html), 'an empty selection drew rows');
    assert.ok(!/>0</.test(html), 'an empty selection drew a zero count');
});

test('a category with no participants is left out, as it was from the doughnut', () => {
    const run = harness();
    const totals = { ...RACE_ZERO, White: 70, Asian: 20, Unknown: 10 };
    const rows = run(`demoRowsFromTotals(${JSON.stringify(totals)}, { default: '#0F7A4F' })`);
    assert.deepEqual([...rows.map((r) => r.label)].sort(), ['Asian', 'Unknown', 'White']);
    const html = run(`demoRowsHtml(demoRowsFromTotals(${JSON.stringify(totals)}, { default: '#0F7A4F' }))`);
    assert.equal((html.match(/class="demo-row/g) || []).length, 3);
    // shares are over the rows shown, as the doughnut's were
    assert.match(html, /70\.0%/);
    assert.match(html, /20\.0%/);
    assert.match(html, /10\.0%/);
    // Unknown stays below the rule, textured
    assert.match(html, /demo-absent demo-first-absent/);
});

test('every legacy composition renderer names its own empty state', () => {
    for (const [fn, dim] of [['renderRaceDistribution', 'race'], ['renderEthnicityDistribution', 'ethnicity'],
        ['renderSexDistribution', 'sex'], ['renderGenderDistribution', 'gender']]) {
        const src = fnAt(`function ${fn}(filtered)`);
        assert.ok(src.includes('demoRowsHtml(demoRowsFromTotals('), `${fn} no longer draws rows from its totals`);
        assert.ok(src.includes(`No participants with reported ${dim} in this selection.`), `${fn} lost its empty-state sentence`);
    }
});

test('a single series named by its end label keeps a legend on a narrow panel', () => {
    const run = (narrow, spec, n) => {
        const context = vm.createContext({
            demoNarrow: () => narrow, demoPattern: () => '#000', demoCompact: (v) => String(v), demoInkPlugin: {},
        });
        vm.runInContext(CONFIG_SOURCE, context);
        context.cfg = { type: 'line', data: { datasets: Array.from({ length: n }, (_, i) => ({ label: 'S' + i, data: [1, 2] })) }, options: {} };
        context.spec = spec;
        return vm.runInContext('demoConfig(cfg, spec).options.plugins.legend.display', context);
    };
    // Ethnicity Over Time: one series, end labels requested
    assert.equal(run(true, { endLabels: true }, 1), true, 'a phone lost the only series name');
    assert.equal(run(false, { endLabels: true }, 1), false, 'the end label already names it on a wide panel');
    // a single bar series without end labels stays without a legend, as before
    assert.equal(run(true, {}, 1), false);
    assert.equal(run(true, { endLabels: true }, 3), true);
});

// Runs demoInkPlugin over a plot 200px high with one step per year, and
// returns what it writes (text, place, color) and the swatches. Every
// character counts as 8px wide.
function inked({ type = 'bar', years = ['2024', '2025', '2026'], step = 100, sets, opts }) {
    const context = vm.createContext({});
    vm.runInContext(chartColorSource(app) + lineAt('const DEMO_FONT =') + fnAt('function demoCompact(v)')
        + app.slice(app.indexOf('const demoInkPlugin = {'), app.indexOf('\n};\n', app.indexOf('const demoInkPlugin = {')) + 4), context);
    const words = [], swatches = [], edges = [];
    let at = [0, 0];
    const g = { save() {}, restore() { at = [0, 0]; }, translate(x, y) { at = [x, y]; }, measureText: (t) => ({ width: 8 * String(t).length }),
        fillText(text, x, y) { words.push({ text, x, y, color: g.fillStyle, font: g.font }); },
        fillRect() { swatches.push({ fill: g.fillStyle, x: at[0], y: at[1] }); }, strokeRect() { edges.push(g.strokeStyle); } };
    const top = 40, bottom = 240, left = 50, max = type === 'bar' && sets.length > 1 ? 100 : Math.max(...sets.flatMap(([, d]) => d));
    const y = (v) => bottom - (bottom - top) * v / max;
    const base = years.map(() => 0);
    const metas = sets.map(([, data]) => ({ data: data.map((v, i) => {
        const from = base[i];
        if (type === 'bar') base[i] += v;
        return { x: left + step * (i + 0.5), y: y(from + v), base: y(from), width: 0.7 * step };
    }) }));
    const datasets = sets.map(([label, data, more]) => ({ label, data, backgroundColor: `fill of ${label}`, ...more }));
    context.chart = { ctx: g, chartArea: { left, right: left + step * years.length, top, bottom }, config: { type },
        data: { labels: years, datasets }, isDatasetVisible: () => true, getDatasetMeta: (i) => metas[i] };
    context.opts = { on: true, ...opts };
    vm.runInContext('demoInkPlugin.afterDatasetsDraw(chart, null, opts)', context);
    return { words, swatches, edges, right: left + step * years.length, top };
}

test('beside a stacked chart every series has its swatch, name and value, under the year they are for', () => {
    const pct = (v) => `${v}%`;
    const drawn = inked({ sets: [['White', [60, 60, 70]], ['Asian', [40, 40, 0]], ['Unknown', [0, 0, 30], { swatchEdge: '#8A968F' }], ['Other', [0, 0, 0]]],
        opts: { endLabels: true, format: pct } });
    const texts = drawn.words.map((w) => w.text);
    // Asian is empty in the last year only, so it reads 0% where it would sit;
    // a group nobody posted in any year is not called 0%
    assert.deepEqual(texts, ['2026', 'Unknown', '30%', 'Asian', '0%', 'White', '70%']);
    assert.ok(drawn.words[0].font.startsWith('600 ') && drawn.words[0].y < drawn.top, 'the year is not above the plot');
    assert.ok(drawn.words.every((w) => w.x > drawn.right), 'a label runs into the bars');
    assert.deepEqual(drawn.swatches.map((r) => r.fill), ['fill of Unknown', 'fill of Asian', 'fill of White']);
    assert.deepEqual(drawn.edges, ['#8A968F'], 'only a textured swatch has an edge');
    // each on a line of its own, its swatch beside it
    const lines = ({ words, swatches }) => words.filter((w, i) => i % 2 === 1).forEach((w, i, names) => {
        if (i) assert.ok(w.y - names[i - 1].y >= 19, `"${w.text}" runs into the name above it`);
        assert.ok(Math.abs(swatches[i].y + 7 - w.y) <= 0.5 && swatches[i].x + 12 < w.x, `"${w.text}" is away from its swatch`);
    });
    lines(drawn);
    // the reporting states count their zeros, so there a zero is named, the upper one first
    const states = inked({ sets: [['Reported', [100, 100, 100]], ['Uninformative', [0, 0, 0]], ['Not reported', [0, 0, 0]]],
        opts: { endLabels: true, zeros: true, format: pct } });
    assert.deepEqual(states.words.map((w) => w.text), ['2026', 'Not reported', '0%', 'Uninformative', '0%', 'Reported', '100%']);
    lines(states);
});

test('a line names its peak and its last year, the last one beside the line', () => {
    const at = (words, text) => words.find((w) => w.text === text);
    // points 20px apart, the last one at x = 100
    const wide = inked({ type: 'line', step: 20, sets: [['Trials', [10, 180, 144]]], opts: { peakLabels: true } });
    assert.deepEqual(wide.words.map((w) => w.text), ['180', ' in 2025', '144', ' in 2026']);
    const peakEnd = at(wide.words, ' in 2025').x + 8 * ' in 2025'.length, last = at(wide.words, '144').x;
    assert.ok(peakEnd < last, 'the peak label runs into the last one');
    assert.ok(last > 100, 'the last label is on the line that leads to it');
    // on a narrow panel the numbers alone
    assert.deepEqual(inked({ type: 'line', sets: [['Trials', [10, 180, 144]]], opts: { peakLabels: true, small: true } }).words.map((w) => w.text), ['180', '144']);
    // the last year is the peak: one label
    assert.deepEqual(inked({ type: 'line', sets: [['Trials', [10, 20, 30]]], opts: { peakLabels: true } }).words.map((w) => w.text), ['30', ' in 2026']);
});

test('the label over the last bar keeps off a taller bar on its left', () => {
    // bars 14px wide, 20px apart: the second ends at 87, the last is centred on 100
    const last = (data) => inked({ step: 20, sets: [['Participants', data]], opts: { peakLabels: true } }).words.at(-1);
    assert.deepEqual([last([1e6, 2e6, 2.2e6]).text, last([1e6, 2e6, 2.2e6]).x], ['2.2M', 84], 'beside a lower bar the label is centred on its own');
    assert.deepEqual([last([1e6, 7e6, 2.2e6]).text, last([1e6, 7e6, 2.2e6]).x], ['2.2M', 90], 'the label is written over the taller bar beside it');
});

test('on a narrow panel a line is named by a piece of that line', () => {
    const context = vm.createContext({
        demoNarrow: () => true, demoPattern: () => '#000', demoCompact: (v) => String(v), demoInkPlugin: {},
        Chart: { defaults: { plugins: { legend: { labels: { generateLabels: (chart) => chart.data.datasets.map((d, i) => ({ text: d.label, datasetIndex: i, strokeStyle: 'the point\'s white edge' })) } } } } },
    });
    vm.runInContext(CONFIG_SOURCE, context);
    context.cfg = { type: 'line', data: { datasets: [{ label: 'White', data: [1, 2] }, { label: 'Asian', data: [1, 2] }] }, options: {} };
    context.chart = { data: context.cfg.data };
    const labels = vm.runInContext("demoConfig(cfg, { endLabels: true, colors: { White: '#0B5137', Asian: '#43A57D' }, dashes: { Asian: [2, 3] } }).options.plugins.legend.labels", context);
    assert.equal(labels.usePointStyle, true);
    assert.equal(labels.pointStyle, 'line');
    const items = labels.generateLabels(context.chart);
    assert.deepEqual(items.map((it) => [it.text, it.strokeStyle, [...it.lineDash]]), [['White', '#0B5137', []], ['Asian', '#43A57D', [2, 3]]]);
    context.cfg = { type: 'bar', data: { datasets: [{ label: 'White', data: [1, 2] }, { label: 'Asian', data: [1, 2] }] }, options: {} };
    assert.equal(vm.runInContext('demoConfig(cfg, { endLabels: true }).options.plugins.legend.labels.usePointStyle', context), false, 'a bar keeps its box');
});

test('a stacked chart leaves room for its names and says whether it counts its zeros', () => {
    const context = vm.createContext({
        demoNarrow: () => false, demoPattern: () => '#000', demoCompact: (v) => String(v), demoInkPlugin: {},
        document: { createElement: () => ({ getContext: () => ({ measureText: (t) => ({ width: 8 * t.length }) }) }) },
    });
    vm.runInContext(CONFIG_SOURCE, context);
    const made = (spec) => {
        context.cfg = { type: 'bar', data: { datasets: [{ label: 'Reported', data: [1] }, { label: 'Not reported', data: [0] }] }, options: {} };
        context.spec = { endLabels: true, format: (v) => `${v}%`, ...spec };
        return vm.runInContext('demoConfig(cfg, spec).options', context);
    };
    // "Not reported 100%" at 8px a character, its swatch and the gap before it
    assert.ok(made({}).layout.padding.right >= 8 * 'Not reported 100%'.length + 28, 'the longest name does not fit beside the bars');
    assert.ok(made({}).layout.padding.top >= 24, 'the year does not fit above the names');
    assert.deepEqual([made({}).plugins.demoInk.zeros, made({ endZeros: true }).plugins.demoInk.zeros], [false, true]);
});

// The labels under an axis of these years, `width` pixels wide.
function yearLabels(years, width) {
    const context = vm.createContext({});
    vm.runInContext(fnAt('function yearTick(value, index, ticks)'), context);
    const axis = { width, getLabels: () => years, getLabelForValue: (value) => years[value] };
    return years.map((_, value) => value).map((value, i, all) => context.yearTick.call(axis, value, i, all.map((v) => ({ value: v })))).filter((label) => label !== null);
}
const ALL_YEARS = Array.from({ length: 18 }, (_, i) => String(2009 + i));   // 2009 to 2026

test('the years under a chart are evenly spaced, and name 2017 and the last one', () => {
    // The widths are those of the axes at 1240px and 320px: the Overview,
    // bars with names beside them, and a phone.
    const wide = ['2009', '2011', '2013', '2015', '2017', '2019', '2021', '2023', '2026'];
    assert.deepEqual(yearLabels(ALL_YEARS, 909), wide);
    assert.deepEqual(yearLabels(ALL_YEARS, 456), wide);
    assert.deepEqual(yearLabels(ALL_YEARS, 221), ['2009', '2013', '2017', '2021', '2026']);
    assert.deepEqual(yearLabels(ALL_YEARS, 192), ['2009', '2017', '2026']);
    // Without 2017 they are counted from the last year.
    assert.deepEqual(yearLabels(ALL_YEARS.slice(0, 8), 260), ['2010', '2012', '2014', '2016']);
    assert.deepEqual(yearLabels(['2010', '2011', '2012', '2013', '2014', '2015', '2016'], 260), ['2010', '2012', '2014', '2016']);
    assert.deepEqual(yearLabels(['2019', '2020', '2021'], 400), ['2019', '2020', '2021']);
    assert.deepEqual(yearLabels(['2024'], 400), ['2024']);
    // A selection can have no trial in some years: the labels keep their distance.
    assert.deepEqual(yearLabels(['2010', '2011', '2012', '2014', '2016', '2017', '2018', '2019', '2021', '2022', '2023', '2024', '2026'], 456),
        ['2011', '2014', '2017', '2019', '2022', '2026']);
    // Any width and any years: at most ten labels, none over another (a year
    // is 39px wide at 16px), the last year always, 2017 unless it stands
    // right before the last.
    for (let width = 160; width <= 1300; width += 19) {
        for (let from = 0; from < ALL_YEARS.length; from++) for (let to = from + 1; to <= ALL_YEARS.length; to++) {
            const years = ALL_YEARS.slice(from, to), labels = yearLabels(years, width), at = labels.map((l) => years.indexOf(l));
            const say = `${years[0]} to ${years.at(-1)} at ${width}px: ${labels.join(' ')}`;
            assert.equal(labels.at(-1), years.at(-1), say);
            assert.ok(labels.length <= 10, say);
            const gaps = at.slice(1).map((x, i) => x - at[i]);
            assert.ok(gaps.every((gap) => gap * width / years.length >= 40), say);
            assert.equal(new Set(gaps.slice(0, -1)).size <= 1, true, say);
            const rule = years.indexOf('2017');
            if (rule >= 0 && (years.length - 1 - rule) >= 8) assert.ok(labels.includes('2017'), say);
        }
    }
});

// The axes and bars demoConfig makes of a chart.
function made(config, spec = {}) {
    const context = vm.createContext({
        demoNarrow: () => false, demoPattern: (canvas, kind) => `a pattern of ${kind}`, demoCompact: (v) => String(v), demoInkPlugin: {},
    });
    vm.runInContext(CONFIG_SOURCE, context);
    context.cfg = { type: 'bar', options: {}, ...config };
    context.spec = spec;
    return { config: vm.runInContext('demoConfig(cfg, spec)', context), ink: vm.runInContext('CHART_INK', context), yearTick: context.yearTick };
}

test('a year chart has a strong base line, few grid lines and no parts of a trial on its axis', () => {
    const y = (scale) => made({ data: { labels: ['2025', '2026'], datasets: [{ label: 'Trials', data: [1, 1] }] }, options: { scales: { y: scale } } }).config.options.scales.y;
    const { ink } = made({ data: { labels: [], datasets: [] } });
    const line = y({}).grid.color;
    assert.deepEqual([0, 25, 100].map((value) => line({ tick: { value } })), [ink.ruleStrong, ink.rule, ink.rule]);
    assert.notEqual(ink.ruleStrong, ink.rule);
    // "0.2 trials" was on the axis of a selection with one trial a year
    assert.deepEqual([y({ beginAtZero: true }).ticks.maxTicksLimit, y({ beginAtZero: true }).ticks.precision], [7, 0]);
    // quarters of 100%, unless the chart gives its own step
    assert.equal(y({ max: 100 }).ticks.stepSize, 25);
    assert.equal(y({ max: 100, ticks: { stepSize: 50 } }).ticks.stepSize, 50);
    const zoomed = y({ max: 1.5, ticks: { stepSize: 0.5 } }).ticks;
    assert.deepEqual([zoomed.stepSize, zoomed.precision], [0.5, undefined], 'a zoomed axis lost its step');
});

test('yearTick labels an axis of years, and Chart.js any other', () => {
    const x = (labels) => made({ data: { labels, datasets: [{ label: 'Trials', data: labels.map(() => 1) }] } });
    const years = x(['2025', '2026']);
    assert.equal(years.config.options.scales.x.ticks.callback, years.yearTick);
    assert.equal(years.config.options.scales.x.ticks.autoSkip, false, 'Chart.js drops labels yearTick chose');
    assert.equal(x(['Phase 1', 'Phase 2']).config.options.scales.x.ticks.callback, undefined);
});

test('bars stand close together, and a hatched one has an outline', () => {
    const data = { labels: ['2025', '2026'], datasets: [{ label: 'White', data: [60, 60] }, { label: 'Not reported', data: [40, 40] }] };
    const { config, ink } = made({ data }, { colors: { White: '#0B5137' }, textures: { 'Not reported': 'hatch' } });
    const [white, not] = config.data.datasets;
    assert.deepEqual([white, not].map((d) => [d.categoryPercentage, d.barPercentage]), [[0.8, 1], [0.8, 1]]);
    assert.deepEqual([white.backgroundColor, white.borderWidth], ['#0B5137', 0]);
    assert.deepEqual([not.backgroundColor, not.borderColor, not.borderWidth, not.swatchEdge], ['a pattern of hatch', ink.absent, 1, ink.absent]);
});

test('a chart draws the textures of the rows, sharp on any screen', () => {
    const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
    // The spacing written in the stylesheet, which the chart's tiles repeat.
    const spacing = Number(css.match(/--texture-hatch: repeating-linear-gradient\(135deg, var\(--mark-absent\) 0 1\.5px, var\(--background\) 1\.5px (\d+)px\);/)[1]);
    for (const name of ['dots', 'grid']) assert.match(css, new RegExp(`--texture-${name}: [^;]* / ${spacing}px ${spacing}px;`));
    const draw = (kind, devicePixelRatio) => {
        const calls = [], state = {};
        const pen = new Proxy(state, { get: (t, k) => (k in t ? t[k] : (...a) => calls.push([k, ...a])), set: (t, k, v) => { t[k] = v; return true; } });
        const tile = { getContext: () => pen };
        const context = vm.createContext({
            window: { devicePixelRatio }, document: { createElement: () => tile },
            DOMMatrix: class { constructor(values) { this.values = values; } },
        });
        vm.runInContext(chartColorSource(app) + fnAt('function demoPattern(canvas, kind, color)'), context);
        context.canvas = { getContext: () => ({ createPattern: (from, how) => ({ from, how, setTransform(m) { this.matrix = [...m.values]; } }) }) };
        context.kind = kind;
        const pattern = vm.runInContext("demoPattern(canvas, kind, '#123456')", context);
        return { pattern, tile, calls, state };
    };
    // Lines that lean 45 degrees and stand 5px apart meet a level edge every 7px.
    const across = { hatch: Math.round(spacing * Math.SQRT2), diagonal: Math.round(spacing * Math.SQRT2), dots: spacing, grid: spacing, horizontal: spacing };
    for (const [kind, size] of Object.entries(across)) {
        const plain = draw(kind, 1);
        assert.deepEqual([plain.pattern.from, plain.pattern.how], [plain.tile, 'repeat'], kind);
        assert.deepEqual([plain.tile.width, plain.tile.height, plain.pattern.matrix], [size, size, undefined], kind);
        assert.equal(plain.state.fillStyle, '#123456', `${kind} lost its color`);
        // Twice the points for the same size: drawn twice as large, shown at half.
        const dense = draw(kind, 1.5);
        assert.deepEqual([dense.tile.width, dense.tile.height], [2 * size, 2 * size], kind);
        assert.deepEqual(dense.pattern.matrix, [0.5, 0, 0, 0.5, 0, 0], kind);
        assert.deepEqual(dense.calls.filter(([name]) => name === 'scale'), [['scale', 2, 2]], kind);
        assert.deepEqual(dense.calls.filter(([name]) => name !== 'scale'), plain.calls.filter(([name]) => name !== 'scale'), `${kind} looks different on a sharper screen`);
    }
    // Every texture has marks of its own on the paper.
    const marks = ['hatch', 'dots', 'grid', 'horizontal'].map((kind) => draw(kind, 1).calls.slice(2));
    assert.ok(marks.every((calls) => calls.some(([name]) => ['stroke', 'fill', 'fillRect'].includes(name))), 'a texture has no marks');
    assert.equal(new Set(marks.map((calls) => JSON.stringify(calls))).size, 4);
    assert.deepEqual(draw('diagonal', 1).calls, draw('hatch', 1).calls);
});

// Safari, 2026-11-18: in a table of middling width the bar was ~80px and the
// scale read "0 6040%" — "40" and "60%" ran together. The ticks now drop out
// by the width of the bar they label, keeping both ends at every width.
test('the scale above the bars keeps its ends and drops inner ticks by the bar width', () => {
    const run = harness();
    const html = run(`demoRowsHtml([{ label: 'White', value: 58 }, { label: 'Asian', value: 42 }])`);
    const ticks = [...html.matchAll(/<span class="([^"]*)" style="left:[\d.]+%">([^<]+)<\/span>/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(ticks.map((t) => t[1]), ['0', '20', '40', '60%']);
    assert.equal(ticks[0][0], 'demo-tick-start');
    assert.equal(ticks[3][0], 'demo-tick-end');
    assert.ok(ticks.slice(1, 3).every(([cls]) => cls.split(' ').includes('demo-tick-inner')), 'an inner tick cannot drop out');
    // The odd ticks go first (the 230px rule), and only where that leaves even
    // steps: without its 20 this scale read "0 40 60%" at a desktop's width.
    const early = (top) => [...run(`demoRowsHtml([{ label: 'A', value: ${top} }, { label: 'B', value: ${100 - top} }], { total: 100 })`)
        .matchAll(/<span class="([^"]*)" style="left:[\d.]+%">([^<]+)<\/span>/g)].filter((m) => m[1].split(' ').includes('demo-tick-odd')).map((m) => m[2]);
    assert.deepEqual(early(58), [], 'a scale of three steps loses one label before the other');
    assert.deepEqual(early(90), ['25', '75']);
    const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
    assert.match(css, /\.demo-ticks \{[^}]*container: demo-ticks \/ inline-size;/, 'the tick row is no longer its own size container');
    assert.match(css, /@container demo-ticks \(max-width: 230px\) \{\s*\.demo-ticks > span\.demo-tick-odd \{ display: none; \}/,
        'a middling bar keeps every second tick');
    assert.match(css, /@container demo-ticks \(max-width: 150px\) \{\s*\.demo-ticks > span\.demo-tick-inner \{ display: none; \}/,
        'a narrow bar keeps its inner ticks');
});
