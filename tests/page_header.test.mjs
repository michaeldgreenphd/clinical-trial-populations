/**
 * The header, the row of tabs and the footer, on every page of the site.
 *
 * What is pinned: the current tab, and the menu that holds it, are named to a
 * screen reader however the tab was opened; both rows, and the footer, keep to
 * the width of the content; the tagline never makes the header taller; nothing
 * in it passes the edge of a narrow page; on a phone every target is 44px high;
 * and the footer's date stays in one piece.
 *
 * The script runs over index.html's own markup (page_stub.mjs). There is no
 * layout here: the style tests read the values that decide it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { pageStub } from './page_stub.mjs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const app = read('app.js');
const html = read('index.html');
const css = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
const nav = /<nav class="tabs"[\s\S]*?<\/nav>/.exec(html)[0];

const fnSource = (sig) => {
    const at = app.indexOf(sig);
    assert.ok(at >= 0, `app.js lost ${sig}`);
    return app.slice(at, app.indexOf('\n}\n', at) + 3);
};

// ── The script ───────────────────────────────────────────────────────────

test('the current tab and its menu are named to a screen reader, however the tab was opened', () => {
    const page = pageStub(nav), observers = [];
    class MutationObserver {
        constructor(changed) { this.changed = changed; observers.push(this); }
        observe(node, options) { Object.assign(this, { node, options }); }
    }
    vm.runInNewContext(['function closeNavGroups(except)', 'function markCurrentTab()', 'function initNavGroups()'].map(fnSource).join('\n') + '\ninitNavGroups();',
        { document: page.document, MutationObserver });

    const tabs = page.document.querySelectorAll('.tabs .tab');
    const marked = () => page.document.querySelectorAll('[aria-current]').map((el) => `${el.dataset.tab || el.parentElement.id}: ${el.getAttribute('aria-current')}`);
    assert.ok(tabs.length >= 14, `only ${tabs.length} tabs were read`);
    assert.deepEqual(marked(), ['overview: page'], 'the tab the page starts on');

    // Several functions open a tab. Each sets the class, so the class is watched.
    assert.equal(observers.length, 1);
    const [{ node, options, changed }] = observers;
    assert.ok(node.classList.contains('tabs'));
    assert.equal(options.subtree, true);
    assert.deepEqual([...options.attributeFilter], ['class'], 'marking a tab must not set the watcher off again');
    for (const tab of [...tabs, tabs[0]]) {
        tabs.forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        changed();
        const group = tab.closest('.nav-group');
        assert.deepEqual(marked(), [...(group ? [`${group.id}: true`] : []), `${tab.dataset.tab}: page`]);
    }
});

test('the footer says when the data was pulled, and a narrow page does not break the date', () => {
    const { document } = pageStub(/<footer>[\s\S]*?<\/footer>/.exec(html)[0]);
    const escapeHtml = (s) => String(s).replace(/</g, '&lt;');
    vm.runInNewContext(fnSource('function setDataPulledDate(') + "setDataPulledDate('2026-12-20T13:05:00.123456+00:00');", { window: {}, document, escapeHtml });
    const source = document.querySelector('footer p');
    assert.equal(source.textContent, 'Data source: ClinicalTrials.gov · Data last pulled 2026-12-20');
    assert.equal(source.querySelector('time').textContent, '2026-12-20');
    assert.equal(style('footer time')['white-space'], 'nowrap');
});

test('the row of tabs has a name', () => {
    assert.match(nav, /^<nav class="tabs" aria-label="[^"]+">/);
});

test('the picture for shared links is as large as the page says', () => {
    const tag = (name) => new RegExp(`<meta (?:property|name)="${name}" content="([^"]+)"`).exec(html)[1];
    const png = readFileSync(new URL('../og-preview.png', import.meta.url));
    assert.deepEqual([tag('og:image:width'), tag('og:image:height')].map(Number), [png.readUInt32BE(16), png.readUInt32BE(20)]);
    assert.match(tag('og:image'), /^https:\/\/civicsample\.com\/og-preview\.png\?v=\S+$/);
    assert.equal(tag('twitter:image'), tag('og:image'));
});

// ── The styles ───────────────────────────────────────────────────────────

// Every rule outside :root, with the @media it stands in.
const rules = [];
for (let i = 0, from = 0, media = ''; i < css.length; i++) {
    if (css[i] === '{') {
        const head = css.slice(from, i).trim().replace(/\s+/g, ' ');
        if (head.startsWith('@media')) media = head.slice(7);
        else if (!head.startsWith('@')) {
            const end = css.indexOf('}', i);
            const values = Object.fromEntries(css.slice(i + 1, end).split(';').filter((d) => d.includes(':'))
                .map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim().replace(/\s+/g, ' ')]));
            rules.push({ media, selectors: head.split(/,\s*(?![^(]*\))/), values });
            i = end;
        }
        from = i + 1;
    } else if (css[i] === '}') { media = ''; from = i + 1; }
}
const TOKENS = rules.find((r) => r.selectors[0] === ':root').values;
/** What the rules for one selector set, the later ones over the earlier. */
const style = (selector, media = '') => Object.assign({}, ...rules.filter((r) => r.media === media && r.selectors.includes(selector)).map((r) => r.values));
/** A length in pixels, at the browser's usual 16px. */
const px = (value) => {
    const named = /^var\((--[\w-]+)\)$/.exec(value);
    if (named) return px(TOKENS[named[1]]);
    const [, n, unit] = /^([\d.]+)(px|rem)?$/.exec(value) || assert.fail(`${value} is not a length`);
    return unit === 'rem' ? n * 16 : +n;
};
const PHONE = '(max-width: 45em)', NARROW = '(max-width: 768px)';

test('both rows of the header, and the footer, line up with the content between them', () => {
    const main = style('main');
    for (const row of ['header', '.tabs', 'footer']) {
        const [, least, half, inset] = /^max\((\S+), calc\(50% - (\S+) \+ (\S+)\)\)$/.exec(style(row)['padding-inline']);
        assert.equal(px(half) * 2, px(main['max-width']), `${row}: half of main's width`);
        assert.deepEqual([least, inset], [main.padding, main.padding], `${row}: main's padding`);
        assert.equal(style(row, NARROW)['padding-inline'], style('main', NARROW).padding, `${row}: main's padding on a narrow page`);
        assert.equal(style(row).background, 'var(--background)');
    }
});

test('where the tagline does not fit it goes, and the header stays one line high', () => {
    const name = style('header h1'), box = style('.masthead-identity');
    assert.equal(box.height, `calc(${name['line-height']} * ${name['font-size']})`);
    assert.deepEqual([box['flex-wrap'], box.overflow], ['wrap', 'hidden']);
    // On the menu's baseline, the page moved half a pixel when the records came in.
    assert.equal(style('.history-selector')['align-items'], 'center');
});

test('the group of the current tab is marked as the tab is, by a rule of its own', () => {
    const own = rules.filter((r) => r.selectors.some((s) => /^\.nav-group:has\(/.test(s)));
    assert.equal(own.length, 1);
    assert.equal(own[0].selectors.length, 1, 'a browser without :has() drops every selector of the rule');
    assert.deepEqual(own[0].values, style('.tab.active'));
});

test('on a phone every target is 44px high and a menu keeps inside the page', () => {
    const line = px(style('.tab')['line-height']) * px(style('.tab')['font-size']);
    const height = (padding) => padding.split(' ').map(px).reduce((sum, p, i, all) => sum + (all.length === 1 ? 2 * p : p), line);
    for (const target of ['.tab', '.nav-group > summary', '.nav-menu .tab']) {
        assert.ok(height(style(target, PHONE)['padding-block']) >= 44, target);
    }
    const select = style('.history-selector select', PHONE);
    assert.ok(px(select['min-height']) >= 44);
    assert.ok(px(select['font-size']) >= 16, 'Safari on an iPhone zooms in on a control with smaller type');
    // The menu hangs from the row, not from its name, between the page's margins.
    assert.equal(style('.tabs', PHONE).position, 'relative');
    assert.equal(style('.nav-group', PHONE).position, 'static');
    const menu = style('.nav-menu', PHONE), margin = style('.tabs', NARROW)['padding-inline'];
    assert.deepEqual([menu.top, menu.left, menu.right], ['auto', margin, margin]);
    assert.equal(menu['min-width'], '0', 'with large type the usual least width is wider than a phone');
});

test('a long date, a long name and large type wrap or shrink rather than pass the edge', () => {
    // An older snapshot's date reads "8/2/2026 (2026-08-02 archive · aggregate view)".
    assert.notEqual(style('header .last-updated')['white-space'], 'nowrap');
    assert.equal(style('.nav-menu .tab')['white-space'], 'normal');
    assert.equal(style('.history-selector')['max-width'], '100%');
    assert.equal(style('.history-selector select')['min-width'], '0');
});
