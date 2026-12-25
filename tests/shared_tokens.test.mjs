/**
 * One name for each color, corner, shadow and texture: `:root` in styles.css.
 *
 * What is pinned: a rule outside `:root` takes its color, corner and shadow
 * from a token; a gradient is only a texture or the lines behind a bar, never
 * a fade; the chart colors in app.js, which a canvas cannot read from a
 * stylesheet, are the same values; no other script, nor the page, holds a color;
 * and every token that is named exists, and every one that exists is used.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { constSource } from './chart_colors.mjs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const css = read('styles.css');
const app = read('app.js');
const html = read('index.html');

// A color written out: hex, a color function, or one of the CSS names a
// stylesheet is likely to hold. color-mix() of two tokens is not one.
const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|(?:ok)?(?:lab|lch))\(|(?<![-\w])(?:white|black|gr[ae]y|silver|red|maroon|green|lime|olive|blue|navy|teal|aqua|cyan|purple|violet|magenta|fuchsia|pink|orange|gold|yellow|brown|beige|ivory|(?:dark|light|medium|pale|deep|dim)[a-z]+)(?![-\w])/i;

// Every declaration of the stylesheet, with the selector it stands in.
function declarations(text) {
    const plain = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
    const found = [], open = [];
    let from = 0, line = 1, at = 1;
    for (let i = 0; i < plain.length; i++) {
        const c = plain[i];
        if (c === '{' || c === '}' || c === ';') {
            const piece = plain.slice(from, i).trim();
            if (c === '{') open.push(piece.replace(/\s+/g, ' '));
            else if (piece.includes(':')) {
                const colon = piece.indexOf(':');
                found.push({ selector: open.at(-1) || '', name: piece.slice(0, colon).trim(), value: piece.slice(colon + 1).replace(/\s+/g, ' ').trim(), line: at });
            }
            if (c === '}') open.pop();
            from = i + 1;
        }
        if (c === '\n') line++;
        if (!plain.slice(from, i + 1).trim()) at = line;
    }
    return found;
}
const all = declarations(css);
const tokens = Object.fromEntries(all.filter((d) => d.selector === ':root').map((d) => [d.name, d.value]));
const token = (name) => {
    const alias = /^var\((--[\w-]+)\)$/.exec(tokens[name] || '');
    return alias ? token(alias[1]) : (tokens[name] || '').toLowerCase();
};

// The beta gate's own pop-up keeps its look.
const GATE = /\.password-gate-/;
// The study pop-ups, the messages and their labels still have colors and
// corners of their own. They are the next change, which empties this list.
const LATER = /\.(publications-list|methodology-disclaimer|breakdown-(modal|table)|quarantine-|detail-(section|row)|description|collaborators-list|outcomes-list|badge|alert|match-|original-label|modal-|study-details-modal|country-sites|explicit-unknown-badge|toast|sg-banner|sg-badge)/;
const rules = all.filter((d) => d.selector !== ':root' && !GATE.test(d.selector));
const kept = rules.filter((d) => !LATER.test(d.selector));
const CORNER = /^(?:(?:0|50%|inherit|var\(--radius-[\w-]+\))(?: |$))+$/;
const ownCorner = (d) => /radius$/.test(d.name) && !CORNER.test(d.value);
const say = (list) => list.map((d) => `line ${d.line}: ${d.selector} { ${d.name}: ${d.value} }`).join('\n');

test('the stylesheet is read as it is written', () => {
    assert.ok(all.length > 1500, `only ${all.length} declarations were read`);
    assert.equal(token('--background'), '#ffffff');
    assert.equal(token('--card-background'), '#ffffff', 'an older name no longer leads to its token');
    const [one] = declarations('/* .x { color: red } */\n@media (max-width: 1px) {\n  .a .b { color: #123 }\n}');
    assert.deepEqual(one, { selector: '.a .b', name: 'color', value: '#123', line: 3 });
    for (const c of ['#fff', '#12345678', 'rgba(0, 0, 0, 0.5)', '1px solid white', 'hsl(1 2% 3%)', 'darkgreen']) assert.match(c, COLOR);
    for (const c of ['var(--ink)', 'transparent', 'currentColor', 'color-mix(in srgb, var(--on-primary) 12%, transparent)', 'white-space']) assert.doesNotMatch(c, COLOR);
});

test('no rule has a color of its own', () => {
    assert.equal(say(kept.filter((d) => COLOR.test(d.value))), '', 'name the color in :root, or use a token that is there');
});

test('corners and shadows are the shared ones', () => {
    assert.equal(say(kept.filter(ownCorner)), '');
    // An inset line without blur outlines a swatch or marks a tab; it is not a shadow.
    const shadow = /^(?:none|var\(--elev-overlay\)|inset 0 -?[\d.]+(?:px)? 0(?: [\d.]+(?:px)?)? var\(--[\w-]+\)(?:, inset 0 0 0 [\d.]+px var\(--[\w-]+\))?)$/;
    assert.equal(say(kept.filter((d) => d.name === 'box-shadow' && !shadow.test(d.value))), '');
    assert.equal(say(kept.filter((d) => /^(?:-webkit-)?(?:text-shadow|filter|backdrop-filter)$/.test(d.name) && d.value !== 'none')), '');
});

test('a gradient is a texture or the lines behind a bar', () => {
    const drawn = /^(?:#overview \.rate-bar|\.demo-bar|\.rs-[\w-]+|\.st-[\w-]+)$/;
    assert.equal(say(kept.filter((d) => /gradient\(/.test(d.value) && !drawn.test(d.selector))), '');
});

test('the rules left for later still need it', () => {
    const own = rules.filter((d) => LATER.test(d.selector) && (COLOR.test(d.value) || ownCorner(d)));
    const names = LATER.source.match(/[a-z][\w-]*(?:\([^)]*\))?(?=\||\)$)/g);
    assert.deepEqual(names.filter((n) => !own.some((d) => new RegExp(`\\.${n}`).test(d.selector))), [],
        'these have no color or corner of their own any more: take them out of LATER');
});

// ── The scripts ──────────────────────────────────────────────────────────
const constants = ['CHART_COLORS', 'CHART_INK', 'RACE_RAMP', 'COLORS', 'DEMO_COLORS', 'INDUSTRY_LINE_COLORS'];
const colors = vm.runInNewContext(constants.map((name) => constSource(app, name)).join('\n')
    + '\n({ CHART_COLORS, CHART_INK, COLORS, DEMO_COLORS })');

test('the chart colors in app.js are the tokens', () => {
    const { CHART_COLORS: c, CHART_INK: ink, COLORS: { reporting } } = colors;
    const pairs = {
        '--series-race': c.c1, '--series-ethnicity': c.c4, '--series-sex': c.c2, '--series-female': c.c2,
        '--series-male': c.c3, '--series-gender': c.c5, '--mark-absent': c.notReported,
        '--series-race-ethnicity': reporting.both, '--series-sex-gender': reporting.sexGender, '--series-all-four': reporting.allFour,
        '--ink': ink.ink, '--ink-2': ink.ink2, '--ink-muted': ink.muted, '--rule-row': ink.rule,
        '--rule-strong': ink.ruleStrong, '--background': ink.paper, '--failure': ink.failure,
    };
    for (const [name, value] of Object.entries(pairs)) assert.equal(value.toLowerCase(), token(name), name);
    for (const name of Object.keys(tokens).filter((n) => n.startsWith('--series-'))) assert.ok(name in pairs, `${name} has no chart color`);
    // The engine's weekly check runs this one function without the constants.
    const own = /const INK = (\{[^}]*\});/.exec(app.slice(app.indexOf('function renderReportingTrends(')));
    for (const [name, value] of Object.entries(vm.runInNewContext(`(${own[1]})`))) assert.equal(value, ink[name], `renderReportingTrends' ${name}`);
});

test('no script and no page markup has a color of its own', () => {
    const literal = /#[0-9a-f]{6}\b|#[0-9a-f]{3}(?=['";\s])|\b(?:rgba?|hsla?)\(/i;
    // Comments may name a color; the constants above hold them.
    const lines = (text) => text.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/\s\/\/ .*$/, ''));
    let rest = app;
    for (const name of constants) rest = rest.replace(constSource(app, name), '');
    rest = rest.replace(/const INK = \{[^}]*\};/, '');
    const scripts = [...html.matchAll(/<script[^>]* src="(?!https?:)([^"?]+)/g)].map((m) => m[1]).filter((p) => p !== 'app.js');
    assert.ok(scripts.length > 8, 'index.html no longer names its scripts as this test reads them');
    for (const [name, text] of [['app.js', rest], ...scripts.map((p) => [p, read(p)])]) {
        assert.deepEqual(lines(text).filter((l) => literal.test(l)).map((l) => l.trim().slice(0, 120)), [], `${name} has a color of its own`);
    }
    assert.deepEqual([...html.matchAll(/(?:style|fill|stroke)="[^"]*"/g)].map((m) => m[0]).filter((a) => COLOR.test(a)), []);
});

test('every token that is named exists, and every one that exists is used', () => {
    const scripts = [app, ...[...html.matchAll(/<script[^>]* src="(?!https?:)([^"?]+)/g)].map((m) => read(m[1]))].join('\n');
    const text = [all.map((d) => `${d.name}: ${d.value};`).join('\n'), scripts, html].join('\n');
    const named = new Set([...text.matchAll(/var\((--[\w-]+)/g), ...scripts.matchAll(/['"`](--[\w-]+)['"`]/g)].map((m) => m[1]));
    // Declared in the stylesheet, or set on an element by a script.
    const declared = new Set([...all.map((d) => d.name).filter((n) => n.startsWith('--')),
        ...[...scripts.matchAll(/(--[\w-]+):/g), ...scripts.matchAll(/setProperty\(\s*['"`](--[\w-]+)/g)].map((m) => m[1])]);
    assert.deepEqual([...named].filter((n) => !declared.has(n)), [], 'named, but never declared');
    assert.deepEqual(Object.keys(tokens).filter((n) => !named.has(n)), [], 'declared, but nothing uses it');
});
