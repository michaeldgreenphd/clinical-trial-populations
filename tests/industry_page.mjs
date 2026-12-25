/**
 * The Industry Sponsors tab without a browser: the tab's block of app.js and
 * industry_comparison.js, run on index.html's own markup (page_stub.mjs) over
 * the shipped data/industry_sponsors.json, or a file a test gives. What the
 * rest of the dashboard provides (the year window, the gate, the filter line)
 * is reduced to what the block calls. Styles, layout and Chart.js are left out:
 * the chart's settings are kept in `charts` for a test to read.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { pageStub } from './page_stub.mjs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
export const app = read('app.js');
export const html = read('index.html');
const comparisonModule = read('industry_comparison.js');
export const published = JSON.parse(read('data/industry_sponsors.json'));

/** From one marker of app.js to another, the second left out. */
export function between(from, to) {
    const a = app.indexOf(from), b = to === undefined ? app.length : app.indexOf(to, a);
    if (a < 0 || b <= a) throw new Error(`app.js lost ${from} … ${to}`);
    return app.slice(a, b);
}
/** A top-level function of app.js, whole. */
export const fnSource = (signature) => between(signature, '\n}\n') + '\n}\n';
/** The tab's own block, its DOMContentLoaded wiring included. */
export const INDUSTRY_BLOCK = 'const INDUSTRY_TREND_MIN_N =';

// ── A fictional sponsor_comparison block ─────────────────────────────────
// The engine's shape (civicsample-engine scripts/generate_industry_sponsors.py,
// sponsor_comparison) with made-up figures for the file's ten largest
// sponsors: four lower, two unclear, three higher, one with too few trials.
// The fourth lower one's interval ends at -0.04, which prints as 0.0 at one
// decimal, and it has no adjusted difference.
const DIFFS = [[-4, -5, -3], [-3, -4.5, -1.5], [-2, -3.1, -0.9], [-1, -1.96, -0.04], [-0.3, -1, 0.4], [0.2, -0.6, 1], [1, 0.2, 1.8], [2, 1.1, 2.9], [3, 1.6, 4.4]];
const ADJUSTED = [[-3.5, -4.6, -2.4], [-2, -3.6, -0.4], [-0.6, -1.8, 0.6], null, [-0.1, -0.9, 0.7], [0.4, -0.5, 1.3], [0.7, -0.2, 1.6], [1.6, 0.5, 2.7], [2.2, 0.6, 3.8]];
const state = (lo, hi) => (hi < 0 ? 'lower' : lo > 0 ? 'higher' : 'unclear');
const difference = ([diff, lo, hi]) => ({ diff, lo, hi, status: state(lo, hi) });

export function comparisonBlock(d) {
    const BASE = { black_african_american: 10, hispanic_latino: 16, female: 44 };
    const role = (base, cut) => {
        const sponsors = d.companies.slice(0, 10).map((sponsor, i) => {
            if (i === 9) return { sponsor, n: 7, n_unmatched: 1, mean: null, others: null, diff: null, lo: null, hi: null, status: 'too_few', adjusted: null };
            const n = 1200 - 100 * i - cut, others = base + i / 2;
            return { sponsor, n, n_unmatched: 0, mean: others + DIFFS[i][0], others, ...difference(DIFFS[i]),
                adjusted: ADJUSTED[i] && { n, n_model: 5000, ...difference(ADJUSTED[i]) } };
        });
        const tally = { lower: 0, higher: 0, unclear: 0, too_few: 0, lower_adjusted_too: 0, higher_adjusted_too: 0 };
        sponsors.forEach((s) => { tally[s.status]++; if (s.adjusted && s.adjusted.status === s.status && s.status !== 'unclear') tally[s.status + '_adjusted_too']++; });
        return {
            n: 5000 - cut, mean: base + 0.4, tally, sponsors,
            areas: [[0, 2000 - cut, base + 1], [1, 1500 - cut, base - 1], [2, 40, null]], areas_shown: [0, 1, 2],
            scopes: [['us_only', 2600 - cut, base + 5], ['us_and_other', 1400, base - 1], ['outside_us', 900, base - 6], ['none', 100, base]],
            // The first and third largest report in the first two areas, the second in one, and the fourth with too few trials.
            by_area: [[0, 0, 210, base - 2], [0, 1, 95, base + 3], [1, 0, 60, base + 2], [2, 0, 33, base], [2, 1, 21, base - 4], [3, 0, 6, null], [10, 1, 14, base + 5]]
        };
    };
    return { version: 2, min_cell: 10, measures: Object.fromEntries(Object.entries(BASE).map(([m, base]) => [m, { any: role(base, 0), lead: role(base, 300) }])) };
}
/** A file as the engine writes it from now on, and as it wrote it before. */
export const withComparison = (d = published) => ({ ...d, sponsor_comparison: comparisonBlock(d) });
export const withoutComparison = (d = published) => { const { sponsor_comparison: _, ...rest } = d; return rest; };

/** The browser global industry_comparison.js sets. */
export function comparisonGlobal() {
    const context = vm.createContext({});
    vm.runInContext(comparisonModule, context);
    return context.IndustryComparison;
}

// ── The tab ──────────────────────────────────────────────────────────────
const WIDTHS = { wide: 1440, narrow: 1000, phone: 390 };
const EM = 16;

export async function industryPage({ data = withComparison(), hash = '#industry', width = 'wide', active = true } = {}) {
    const page = pageStub(html.slice(html.indexOf('<body')));
    const { document } = page;
    const el = (id) => document.getElementById(id);
    document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
    el(active ? 'industry' : 'overview').classList.add('active');
    el('industry-trend-canvas').getContext = () => ({});
    const charts = [], calls = { chrome: [], fetches: 0 }, queries = [];
    let wide = WIDTHS[width];
    const fits = (query) => {
        const [, side, value, unit] = query.match(/\((min|max)-width: ([\d.]+)(em|px)\)/);
        const px = value * (unit === 'em' ? EM : 1);
        return side === 'min' ? wide >= px : wide <= px;
    };
    const window = {
        addEventListener() {},
        matchMedia(query) {
            const q = { matches: fits(query), listeners: [], addEventListener: (_, fn) => q.listeners.push(fn), query };
            queries.push(q);
            return q;
        }
    };
    const context = vm.createContext({
        page: data, document, window, charts, calls, URLSearchParams, console, setTimeout, clearTimeout,
        location: { hash, pathname: '/', search: '' },
        history: { replaceState(_state, _title, address) { context.location.hash = address.slice(Math.max(0, address.indexOf('#'))); } },
        getComputedStyle: () => ({ fontSize: '16px', getPropertyValue: (name) => (name === '--fs-label' ? '0.875rem' : name) }),
        Chart: class { constructor(_canvas, config) { charts.push(config); } destroy() {} },
        CHART_LEGEND_POSITION: 'right', isMobileDevice: false,
        COLORS: { race: {}, ethnicity: {} },
        escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
    });
    vm.runInContext(comparisonModule, context);
    vm.runInContext(`let data = null; let dashboardSummary = null;
        let shareUrlReady = true;            // start-up is done (updateIndustryShareUrl)
        function keepAddressOnDataset() {}   // the snapshot in the address (address_dataset.test.mjs)
        function showFilterChrome(tab) { calls.chrome.push([tab, industryUsesFilters()]); }
        function syncFilterToggle() {}
        async function promptForBetaAccess() { return true; }
        function renderPhoneScope() {}
        async function fetchChecked() { calls.fetches++; if (page instanceof Error) throw page; return { ok: true, json: async () => page }; }
        ${between('const YEAR_WINDOW_MIN', 'function initFilters()')}
        ${fnSource('function industryActive()')}
        ${between(INDUSTRY_BLOCK)}`, context);
    const run = (code) => vm.runInContext(code, context);
    // The records' own menus fill these; the file's names are enough here.
    [['condition-primary', data.primaries], ['condition-secondary', data.secondaries]].forEach(([id, names]) => {
        el(id).innerHTML = '<option value="all">All</option>' + (names || []).map((n) => `<option value="${n.replace(/&/g, '&amp;')}"></option>`).join('');
    });
    const p = {
        document, el, run, charts, calls, context,
        address: () => context.location.hash,
        text: (id) => el(id).textContent.replace(/\s+/g, ' ').trim(),
        state: (name) => JSON.parse(run(`JSON.stringify(${name} ?? null)`)),
        /** The pressed button's value in a switch. */
        pressed: (id, key) => el(id).querySelectorAll('[aria-pressed="true"]').map((b) => b.dataset[key]),
        press: (id, key, value) => el(id).querySelector(`[data-${key}="${value}"]`).click(),
        /** A control's new value, with the event a browser fires. */
        choose(id, value) { el(id).value = value; el(id).dispatchEvent({ type: 'change' }); },
        /** The By condition table: { heads, rows: { sponsor: { condition: cell } } }. */
        table() {
            const heads = el('industry-view-heatmap').querySelectorAll('thead .ind-condition').map((c) => c.textContent);
            const rows = Object.fromEntries(el('industry-view-heatmap').querySelectorAll('tbody tr').map((r) => [r.children[0].textContent,
                Object.fromEntries(r.children.slice(1).map((c, i) => [heads[i], c.textContent]))]));
            return { heads, rows };
        },
        resize(to) {
            wide = WIDTHS[to];
            queries.forEach((q) => { const now = fits(q.query); if (now !== q.matches) { q.matches = now; q.listeners.forEach((fn) => fn(q)); } });
        }
    };
    page.fire('DOMContentLoaded');
    // The route's own load, or a tab that is not on screen.
    if (active) await run('loadIndustryView()');
    return p;
}
