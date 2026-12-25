/**
 * The FAQ tab: its links, how a link opens an answer, and the answers that
 * restate a list the site keeps elsewhere.
 *
 * openFaqEntry is app.js's own, run in a vm with a stub page that notes what it
 * does, in order. Where the page scrolls to and how the focus ring looks need a
 * browser and are not tested here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const app = read('app.js');
const html = read('index.html');
const at = html.indexOf('<section id="faq"');
const faq = html.slice(at, html.indexOf('\n        </section>', at));

// One answer's markup, by its question.
function answer(question) {
    const from = faq.indexOf(`<summary>${question}</summary>`);
    assert.ok(from >= 0, `the FAQ no longer asks "${question}"`);
    return faq.slice(from, faq.indexOf('</details>', from));
}
// The labeled rows of an answer, as [label, text].
const rows = (markup) => [...markup.matchAll(/<div><dt>([^<]+)<\/dt><dd>([^<]+)<\/dd><\/div>/g)].map(m => [m[1], m[2]]);

test('every link to a FAQ entry names a question or a group that is there', () => {
    const ids = new Set([...(html + app).matchAll(/openFaqEntry\('([^']+)'\)/g)].map(m => m[1]));
    for (const id of ['faq-fdaaa', 'methods-sex-gender', 'faq-about']) assert.ok(ids.has(id), `nothing links to #${id}`);
    for (const id of ids) {
        assert.match(faq, new RegExp(`<details class="fold" id="${id}">\\s*<summary>|<section id="${id}">\\s*<h3 tabindex="-1">`),
            `a link opens #${id}, which is no question or group in the FAQ`);
    }
});

test('the list of groups names every group, in order', () => {
    const listed = [...faq.matchAll(/<li><a href="#faq" onclick="return openFaqEntry\('([^']+)'\)">([^<]+)<\/a><\/li>/g)].map(m => [m[1], m[2]]);
    const groups = [...faq.matchAll(/<section id="([^"]+)">\s*<h3 tabindex="-1">([^<]+)/g)].map(m => [m[1], m[2].trim()]);
    assert.ok(groups.length > 1);
    assert.deepEqual(listed, groups);
});

test('links to other sites open in a new tab', () => {
    const out = [...faq.matchAll(/<a href="https?:[^>]*>/g)].map(m => m[0]);
    assert.ok(out.length > 0);
    for (const tag of out) assert.match(tag, /target="_blank" rel="noopener"/, `${tag} leaves the dashboard`);
});

// openFaqEntry on a stub page. `did` lists what it did, in order.
function open(id, { active = false, calm = false } = {}) {
    const did = [], timers = [];
    const focusable = (name) => ({ focus: (how) => did.push(`focus ${name}${how && how.preventScroll ? ', no scroll' : ''}`) });
    const entry = (tagName, name) => ({
        tagName, open: false,
        querySelector: (q) => (q === 'summary, h3' ? focusable(name) : null),
        scrollIntoView: (how) => did.push(`scroll ${how.behavior} ${how.block}`)
    });
    const page = { question: entry('DETAILS', 'the question'), group: entry('SECTION', 'the heading') };
    const context = vm.createContext({
        document: {
            querySelector: (q) => (q === '.tab[data-tab="faq"]' ? { classList: { contains: () => active }, click: () => did.push('open the tab') } : null),
            getElementById: (x) => page[x] || null
        },
        window: { matchMedia: (q) => ({ matches: calm && q === '(prefers-reduced-motion: reduce)' }) },
        closeBreakdown: () => did.push('close the pop-up'),
        setTimeout: (fn) => timers.push(fn)
    });
    const from = app.indexOf('function openFaqEntry(id)');
    assert.ok(from >= 0, 'app.js lost openFaqEntry');
    vm.runInContext(app.slice(from, app.indexOf('\n}\n', from) + 3), context);
    const result = vm.runInContext(`openFaqEntry(${JSON.stringify(id)})`, context);
    timers.forEach(fn => fn());
    return { did, result, page };
}

test('a link opens the tab and the answer, closes a pop-up in front of it, and moves focus to the question', () => {
    const q = open('question');
    assert.deepEqual(q.did, ['open the tab', 'close the pop-up', 'focus the question, no scroll', 'scroll smooth start']);
    assert.equal(q.page.question.open, true, 'the answer stayed closed');
    assert.equal(q.result, false, 'the click also follows the link');
    // From inside the FAQ the tab is not pressed again: that would scroll the page to its top.
    assert.ok(!open('question', { active: true }).did.includes('open the tab'));
    // A group has nothing to open: its heading takes focus.
    const g = open('group', { active: true });
    assert.equal(g.page.group.open, false, 'a group was given an open state');
    assert.ok(g.did.includes('focus the heading, no scroll'));
    // An id that is gone still shows the FAQ.
    const gone = open('gone');
    assert.deepEqual(gone.did, ['open the tab', 'close the pop-up']);
    assert.equal(gone.result, false);
});

test('a reader who asked for less motion is taken there without the glide', () => {
    assert.ok(open('question', { calm: true }).did.includes('scroll auto start'));
});

test('the AI terms in the FAQ are the ones the filter uses', () => {
    const terms = vm.runInNewContext(app.match(/const AI_KEYWORDS = (\[[\s\S]*?\]);/)[1]);
    const listed = answer('How are AI studies identified?').match(/<p>(Artificial intelligence, [^<]+)<\/p>/);
    assert.ok(listed, 'the answer no longer lists the terms');
    assert.deepEqual(listed[1].toLowerCase().split(', '), [...terms]);
});

test('the condition categories in the FAQ are the ones studies are placed in', () => {
    const { categories } = JSON.parse(read('condition_ontology.json'));
    const listed = rows(answer('How are conditions categorized?'));
    assert.deepEqual(listed.map(([label]) => label), [...Object.keys(categories), 'Other']);
    for (const [label, examples] of listed.slice(0, -1)) {
        const narrower = new Set(Object.keys(categories[label]));
        for (const e of examples.replaceAll('’', "'").split(', ')) assert.ok(narrower.has(e), `${label} has no narrower category "${e}"`);
    }
});

test('the sponsor classes in the FAQ are the choices of the Sponsor filter', () => {
    const select = html.match(/<select id="sponsor-class"[\s\S]*?<\/select>/)?.[0] ?? '';
    const choices = [...select.matchAll(/<option value="(?!all")[^"]+">([^<]+)<\/option>/g)].map(m => m[1]);
    assert.ok(choices.length > 3, 'the Sponsor filter was not found');
    const said = answer('How are sponsors and funding sources classified?').match(/class as registered: ([^.]+)\./)[1];
    assert.deepEqual(said.split(/, | or /).sort(), choices.sort());
});

test('the earlier sex and gender method is given only for the older snapshots', () => {
    // It differs from the current rule, so an answer that states it must say when it applied.
    const earlier = answer('How did older snapshots count sex and gender?');
    assert.match(earlier, /<p>Snapshots from before October 2026 use an earlier method, and a note on their Sex and Gender tabs says so\./);
    assert.equal(faq.split('never mapped one to the other').length - 1, 1);
    assert.ok(earlier.includes('never mapped one to the other'));
    // "Not reported" is a share of enrollment on two tabs and a share of trials on the other two.
    const missing = answer('What do “Not reported” and “Explicit unknown” mean?');
    assert.match(missing, /<p>On the Race and Ethnicity tabs, /);
    assert.match(missing, /The Sex and Gender tabs count trials instead: see <a href="#faq" onclick="return openFaqEntry\('methods-sex-gender'\)">/);
});
