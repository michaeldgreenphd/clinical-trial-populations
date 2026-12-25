/**
 * The pop-ups fit a phone (styles.css; app.js popupHtml).
 *
 * The breakdown was a table of up to five columns with a floor under two of
 * them. On a phone it was wider than its box, and the whole pop-up scrolled
 * sideways, Close included (issue #291). Every pop-up is labeled rows now.
 *
 * What is pinned: no pop-up draws a table; nothing in one has a width it will
 * not go below; two columns become one in a narrow window; long words break;
 * and the bar with Close stays in view while the rest scrolls. The widths were
 * measured in a browser at 1280, 390 and 320px (PR notes); this checks that
 * the stylesheet keeps the rules that made them fit.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sourceBetween } from './popup_source.mjs';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');

// Each rule with the @media condition it sits in ('' at the top level).
function rules(text) {
    const out = [];
    const walk = (src, media) => {
        let i = 0;
        while (i < src.length) {
            const open = src.indexOf('{', i);
            if (open < 0) break;
            const head = src.slice(i, open).replace(/\/\*[\s\S]*?\*\//g, '').trim();
            let depth = 1, j = open + 1;
            while (j < src.length && depth) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; }
            const body = src.slice(open + 1, j - 1);
            if (head.startsWith('@media')) walk(body, head);
            else out.push({ media, selectors: head.split(',').map((s) => s.trim()), body });
            i = j;
        }
    };
    walk(text, '');
    return out;
}
const all = rules(css);
const inPopup = all.filter((r) => r.selectors.some((s) => /^\.(popup|fact-rows)\b/.test(s)));
const at = (selector, media = '') => {
    const found = all.filter((r) => r.media === media && r.selectors.includes(selector));
    assert.ok(found.length, `styles.css lost ${selector}${media && ` in ${media}`}`);
    return found.map((r) => r.body).join('\n');
};

test('no pop-up draws a table', () => {
    for (const sig of ['function breakdownHtml(', 'function leftOutRowsHtml(', 'function sgBreakdownHtml(', 'function sgAnalysisDetailHtml(', 'function publicationsHtml(',
        'function publicationsListHtml(', 'function showGeographyBreakdown(', 'function studyDetailsHtml(', 'function studySitesHtml(', 'function reviewedEvidenceHtml(', 'function factRows(']) {
        assert.doesNotMatch(sourceBetween(app, sig, '\n}\n'), /<\/?t(?:able|head|body|r|d|h)\b/, `${sig} draws a table`);
    }
});

test('nothing in a pop-up has a width it will not go below', () => {
    assert.ok(inPopup.length > 20, `only ${inPopup.length} rules of the pop-ups were read`);
    for (const r of inPopup) {
        const where = `${r.selectors.join(', ')} ${r.media}`;
        assert.doesNotMatch(r.body, /min-width:\s*(?!0(?:px)?\s*;)/, `${where} has a floor`);
        assert.doesNotMatch(r.body, /white-space:\s*nowrap/, `${where} keeps its text on one line`);
        const columns = /grid-template-columns:([^;]+)/.exec(r.body);
        // A bare 1fr is as wide as its longest word; minmax(0, 1fr) lets it break.
        if (columns) assert.match(columns[1], /minmax\(0, 1fr\)/, `${where}: no column gives way`);
    }
    assert.match(at('.popup-body'), /overflow-wrap:\s*anywhere/);
    assert.match(at('.popup'), /width:\s*min\([\d.]+rem, 90%\)/);
    assert.match(at('.popup-wide'), /width:\s*min\([\d.]+rem, 90%\)/);
});

test('two columns become one in a narrow window', () => {
    assert.match(at('.popup-columns'), /repeat\(2, minmax\(0, 1fr\)\)/);
    assert.match(at('.popup-columns', '@media (max-width: 56.25em)'), /grid-template-columns:\s*minmax\(0, 1fr\)/);
});

test('the bar with Close stays in view while the rest scrolls', () => {
    const box = at('.popup'), bar = at('.popup-bar');
    assert.match(box, /max-height:\s*90vh/);
    assert.match(box, /overflow-y:\s*auto/);
    assert.match(bar, /position:\s*sticky/);
    assert.match(bar, /top:\s*0/);
    assert.match(bar, /background:\s*var\(--background\)/, 'the text that scrolls would show through the bar');
    assert.match(at('.popup-bar .close-btn'), /flex:\s*none/);
});
