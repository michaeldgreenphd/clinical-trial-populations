/**
 * industry_comparison.js: the Industry tab's "With other sponsors" view, drawn
 * from the sponsor_comparison block of data/industry_sponsors.json. The engine
 * computes every figure; these tests hold the page to printing them as they
 * are, wording the finding from the engine's own tally, and naming what is
 * absent. Fictional sponsors and figures throughout (industry_page.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { comparisonBlock, comparisonGlobal } from './industry_page.mjs';
import { pageStub } from './page_stub.mjs';

const C = comparisonGlobal();
const COMPANIES = ['Alpha and Company', 'Beta & Sons', 'Gamma <Labs>', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa', 'Lambda', 'Names not shown (may be people)'];
const file = (change = () => {}) => {
    const d = { companies: [...COMPANIES], primaries: ['Oncology', 'Pain', 'Dermatology'] };
    d.sponsor_comparison = comparisonBlock(d);
    change(d.sponsor_comparison.measures, d);
    return d;
};
const BLACK = 'black_african_american';
const table = (markup) => {
    const page = pageStub(markup).document;
    return page.querySelectorAll('tbody tr').map((r) => r.children.map((c) => c.textContent));
};
const text = (markup) => pageStub(markup).document.documentElement.textContent;
const plain = (v) => JSON.parse(JSON.stringify(v));

// One measure's sponsors given these statuses, with a tally to match. A null in
// `adjusted` is a sponsor the engine could not adjust.
function statuses(m, list, adjusted = list) {
    m.tally = { lower: 0, higher: 0, unclear: 0, too_few: 0, lower_adjusted_too: 0, higher_adjusted_too: 0 };
    m.sponsors = m.sponsors.filter((s) => s.status !== 'too_few').slice(0, list.length);
    while (m.sponsors.length < list.length) m.sponsors.push({ ...m.sponsors[0], sponsor: COMPANIES[m.sponsors.length] });
    m.sponsors = m.sponsors.map((s, i) => ({ ...s, status: list[i],
        adjusted: adjusted[i] === null ? null : { ...(s.adjusted || m.sponsors[0].adjusted), status: adjusted[i] } }));
    list.forEach((s) => { m.tally[s]++; });
}

test('the headline counts the sponsors the engine calls lower or higher', () => {
    const say = (list, measure = BLACK) => {
        const d = file((m) => { if (list) statuses(m[measure].any, list); });
        return C.headline(d, measure, 'any');
    };
    const than = 'than other sponsors do in the same therapeutic areas';
    assert.equal(say(null), `Four of the ten largest sponsors enroll a smaller share of Black participants ${than}.`);
    assert.equal(say(null, 'female'), `Four of the ten largest sponsors enroll a smaller share of female participants ${than}.`);
    assert.equal(say(null, 'hispanic_latino'), `Four of the ten largest sponsors enroll a smaller share of Hispanic or Latino participants ${than}.`);
    assert.equal(say(['higher', 'higher', 'lower', 'unclear']), `Two of the four largest sponsors enroll a larger share of Black participants ${than}.`);
    assert.equal(say(['lower', 'unclear', 'unclear']), `One of the three largest sponsors enrolls a smaller share of Black participants ${than}.`);
    assert.equal(say(['lower', 'higher', 'unclear']), `One of the three largest sponsors enrolls a smaller share of Black participants ${than}, and one a larger one.`);
    assert.equal(say(['lower', 'lower', 'lower']), `All three of the largest sponsors enroll a smaller share of Black participants ${than}.`);
    assert.equal(say(['unclear', 'unclear', 'unclear']), `None of the three largest sponsors enrolls a clearly different share of Black participants ${than}.`);
    // A sponsor with too few trials was not compared, so "none" is not said of it.
    assert.equal(say(['unclear', 'unclear', 'too_few']), `Of the three largest sponsors, none with enough trials to compare enrolls a clearly different share of Black participants ${than}.`);
    assert.equal(say(['too_few', 'too_few', 'too_few']), 'The three largest sponsors have too few trials to compare their shares of Black participants.');
});

test('the line under it names the sponsors that keep the difference once adjusted', () => {
    const say = (list, adjusted) => C.lead(file((m) => { if (list) statuses(m[BLACK].any, list, adjusted); }), BLACK, 'any');
    const also = 'After also adjusting for location, trial phase, size, year and number of countries';
    assert.equal(say(), `${also}, two still do: Alpha and Beta & Sons. Delta has too few trials to adjust.`);
    assert.equal(say(['lower', 'lower', 'unclear'], ['unclear', 'lower', 'unclear']), `${also}, one still does: Beta & Sons.`);
    assert.equal(say(['lower', 'lower', 'unclear'], ['higher', 'unclear', 'unclear']), `${also}, none of them still enrolls a clearly smaller share.`,
        'a difference that changes direction does not still hold');
    assert.equal(say(['lower', 'lower', 'lower'], ['lower', 'lower', 'lower']), `${also}, all three still do.`);
    assert.equal(say(['lower', 'lower', 'unclear'], ['lower', 'lower', 'unclear']), `${also}, both still do.`);
    assert.equal(say(['lower', 'unclear'], ['unclear', 'unclear']), `${also}, it no longer enrolls a clearly smaller share.`);
    assert.equal(say(['lower', 'higher'], ['lower', 'unclear']), `${also}, Alpha still enrolls a smaller share, and none a larger one.`);
    assert.equal(say(['lower', 'higher'], ['higher', 'lower']), `${also}, none of them still enrolls a clearly different share in the same direction.`);
    assert.equal(say(['unclear', 'unclear']), 'Every 95% interval includes zero.');
    assert.equal(say(['too_few', 'too_few']), '', 'no interval, so nothing to say of one');
});

test('a sponsor the engine could not adjust is never counted as one whose difference went away', () => {
    const say = (list, adjusted) => C.lead(file((m) => statuses(m[BLACK].any, list, adjusted)), BLACK, 'any');
    const held = 'location, trial phase, size, year and number of countries', also = `After also adjusting for ${held}`;
    assert.equal(say(['lower', 'lower', 'unclear'], [null, null, 'unclear']), `These sponsors have too few trials to also adjust for ${held}.`);
    assert.equal(say(['lower', 'unclear'], [null, 'unclear']), `That sponsor has too few trials to also adjust for ${held}.`);
    assert.equal(say(['lower', 'higher'], [null, null]), `These sponsors have too few trials to also adjust for ${held}.`);
    assert.equal(say(['lower', 'lower', 'lower'], ['unclear', null, 'unclear']),
        `${also}, none of those that could be adjusted still enrolls a clearly smaller share. Beta & Sons has too few trials to adjust.`);
    assert.equal(say(['lower', 'lower', 'lower'], ['lower', null, null]),
        `${also}, one still does: Alpha. Beta & Sons and Gamma <Labs> have too few trials to adjust.`);
    assert.equal(say(['lower', 'higher'], ['lower', null]), `${also}, Alpha still enrolls a smaller share. Beta & Sons has too few trials to adjust.`);
    assert.equal(say(['lower', 'higher'], [null, 'higher']), `${also}, Beta & Sons still enrolls a larger share. Alpha has too few trials to adjust.`);
    // One the headline does not name is left to the table.
    assert.equal(say(['lower', 'unclear'], ['lower', null]), `${also}, it still does.`);
});

test('the table prints the file’s own figures, lowest difference first, under the direction of each', () => {
    const d = file();
    const rows = table(C.sponsorTable(d, { first: BLACK, second: 'female', role: 'any' }));
    assert.deepEqual(rows.map((r) => r[0]), ['Black share lower', 'Alpha', 'Beta & Sons', 'Gamma <Labs>', 'Delta',
        'Black share, no clear difference', 'Epsilon', 'Zeta', 'Black share higher', 'Eta', 'Theta', 'Iota', 'Too few trials to compare', 'Kappa']);
    assert.deepEqual(rows[1], ['Alpha', '1,200', 'this sponsor 6.0% other sponsors 10.0%', '−4.0−5.0 to −3.0', '−3.5−4.6 to −2.4',
        '1,200', 'this sponsor 40.0% other sponsors 44.0%', '−4.0−5.0 to −3.0', '−3.5−4.6 to −2.4']);
    assert.deepEqual(rows[6], ['Epsilon', '800', 'this sponsor 11.7% other sponsors 12.0%', 'unclear −0.3−1.0 to +0.4', 'unclear −0.1−0.9 to +0.7',
        '800', 'this sponsor 45.7% other sponsors 46.0%', 'unclear −0.3−1.0 to +0.4', 'unclear −0.1−0.9 to +0.7']);
    // A clear difference that is no longer clear once adjusted says so in the second column alone.
    assert.deepEqual(rows[3].slice(3, 5), ['−2.0−3.1 to −0.9', 'unclear −0.6−1.8 to +0.6']);
    assert.deepEqual(rows.at(-1), ['Kappa', '7', 'too few trials to compare', '7', 'too few trials to compare']);
    // One measure alone, as a window under 75em draws it.
    const one = table(C.sponsorTable(d, { first: 'female', role: 'lead' }));
    assert.equal(one[0][0], 'Lower than other sponsors');
    assert.deepEqual(one[1], ['Alpha', '900', 'this sponsor 40.0% other sponsors 44.0%', '−4.0−5.0 to −3.0', '−3.5−4.6 to −2.4']);
});

test('each group of columns names its denominator and the industry average', () => {
    const d = file();
    assert.match(text(C.sponsorTable(d, { first: BLACK, second: 'hispanic_latino', role: 'lead' })),
        /4,700 trials report race\. Industry average 10\.4%\.4,700 trials report ethnicity\. Industry average 16\.4%\. Four lower, three higher\./);
    assert.match(text(C.sponsorTablePhone(d, { first: 'female', role: 'any' })), /5,000 trials with both sexes\. Industry average 44\.4%\./);
    assert.match(C.sponsorNote(d, { first: BLACK, second: 'female', role: 'any' }), /^Average share across trials, of participants whose race or sex was reported\. Other sponsors are weighted to the same mix of therapeutic areas\./);
});

test('the note says how many trials had nothing to be compared with, per measure', () => {
    const d = file();
    assert.match(C.sponsorNote(d, { first: BLACK, second: 'female', role: 'any' }), /Left out, because too few other trials share the therapeutic area: 1 trial for race and 1 trial for sex\./);
    Object.values(d.sponsor_comparison.measures).forEach((m) => m.any.sponsors.forEach((s) => { s.n_unmatched = 0; }));
    assert.doesNotMatch(C.sponsorNote(d, { first: BLACK, second: 'female', role: 'any' }), /Left out/);
});

test('a clear difference never prints an interval that ends at zero', () => {
    // Delta's interval ends at -0.04: "−2.0 to 0.0" would read as one that includes zero.
    const rows = table(C.sponsorTable(file(), { first: BLACK, role: 'any' }));
    assert.equal(rows.find((r) => r[0] === 'Delta')[3], '−1.0−2.0 to −0.04');
    assert.equal(C.interval({ lo: -1.2, hi: -0.004, status: 'lower' }), '−1.2 to just below 0');
    assert.equal(C.interval({ lo: 0.02, hi: 1.2, status: 'higher' }), '+0.02 to +1.2');
    assert.equal(C.interval({ lo: 0, hi: 1.2, status: 'higher' }), 'just above 0 to +1.2', 'the engine reads the status before rounding');
    assert.equal(C.interval({ lo: -0.04, hi: 1.2, status: 'unclear' }), '0.0 to +1.2');
    assert.deepEqual([C.signed(0), C.signed(-0.04), C.signed(2.25), C.signed(-2.25)], ['0.0', '0.0', '+2.3', '−2.3']);
});

test('an estimate the file leaves out is named, not drawn', () => {
    const d = file();
    const delta = table(C.sponsorTable(d, { first: BLACK, role: 'any' })).find((r) => r[0] === 'Delta');
    assert.equal(delta[4], 'too few trials to adjust');
    assert.match(text(C.sponsorTablePhone(d, { first: BLACK, role: 'any' })), /900 trials\. Too few to adjust/);
    // A sponsor the second measure's list lacks: missing figures, never a count of zero trials.
    const gone = file((m) => { m.female.any.sponsors.shift(); });
    assert.deepEqual(table(C.sponsorTable(gone, { first: BLACK, second: 'female', role: 'any' }))[1].slice(5), ['not in this file']);
});

test('the phone table carries the same figures as the wide one', () => {
    const d = file();
    for (const role of ['any', 'lead']) {
        for (const first of [BLACK, 'female', 'hispanic_latino']) {
            const figures = (markup) => table(markup).flat().join(' ').match(/[+−]?\d[\d,]*(?:\.\d+)?%?/g).sort();
            assert.deepEqual(figures(C.sponsorTablePhone(d, { first, role })), figures(C.sponsorTable(d, { first, role })), `${first}, ${role}`);
        }
    }
});

test('the dots sit between the lowest and the highest average of their group', () => {
    const markup = C.sponsorTable(file(), { first: BLACK, role: 'any' });
    const at = [...markup.matchAll(/--own:([\d.]+);--other:([\d.]+)/g)].map((m) => [+m[1], +m[2]]);
    assert.equal(at.length, 9);
    assert.ok(at.flat().every((v) => v >= 0 && v <= 1));
    assert.equal(Math.min(...at.flat()), 0);
    assert.equal(Math.max(...at.flat()), 1);
    // Alpha, 6.0 against 10.0, on a scale from 6.0 to 17.0.
    assert.deepEqual(at[0], [0, 0.3636]);
    // All alike: the middle, not a division by zero.
    const flat = file((m) => m[BLACK].any.sponsors.forEach((s) => { if (s.mean !== null) s.mean = s.others = 5; }));
    assert.match(C.sponsorTable(flat, { first: BLACK, role: 'any' }), /--own:0\.5000;--other:0\.5000/);
});

test('area by area: averages, counts alone under the floor, and an empty cell named', () => {
    const d = file();
    const picked = ['Alpha and Company', 'Delta', 'Lambda'];
    const rows = table(C.areaTable(d, { measure: BLACK, role: 'any', picked }));
    assert.deepEqual(rows, [
        ['Oncology', '11.0%', '2,000', '8.0%', '', '210', 'too few to show', '6', 'no trials', '0'],
        ['Pain', '9.0%', '1,500', '13.0%', '', '95', 'no trials', '0', '15.0%', '', '14'],
        ['Dermatology', 'too few', '40', 'no trials', '0', 'no trials', '0', 'no trials', '0']
    ]);
    // The tracks run from zero to the highest average on show, rounded up: 15.0% ends one at 15.
    const key = text(C.areaKey(d, { measure: BLACK, role: 'any', picked }));
    assert.match(key, /Each line runs from 0 to 15%\./);
    assert.match(key, /Fewer than 10 trials: count only\./);
    assert.match(C.areaTable(d, { measure: BLACK, role: 'any', picked }), /--dot:1\.0000"><i style="--tick:0\.6000">/);
    assert.match(text(C.areaKey(d, { measure: 'female', role: 'any', picked })), /Each line runs from 0 to 50%\./);
    const phone = table(C.areaTable(d, { measure: BLACK, role: 'any', picked: ['Delta'], phone: true }));
    assert.deepEqual(phone[0], ['Oncologyindustry 11.0%', 'too few', '6']);
});

test('names are escaped, and shortened only where they are printed', () => {
    const d = file();
    for (const markup of [C.sponsorTable(d, { first: BLACK, second: 'female', role: 'any' }), C.sponsorTablePhone(d, { first: BLACK, role: 'any' }),
        C.areaTable(d, { measure: BLACK, role: 'any', picked: ['Gamma <Labs>', 'Beta & Sons'] })]) {
        assert.match(markup, /Gamma &lt;Labs&gt;/);
        assert.match(markup, /Beta &amp; Sons/);
        assert.doesNotMatch(markup, /<Labs>/);
    }
    assert.equal(C.shortName('Alpha and Company'), 'Alpha');
    assert.equal(C.shortName('Company and Company B'), 'Company and Company B');
});

test('the phone list offers the largest sponsors, then the others with an average to show', () => {
    const d = file();
    const pick = plain(C.sponsorsToPick(d, { measure: BLACK, role: 'any', largest: COMPANIES.slice(0, 3) }));
    assert.deepEqual(pick, { largest: COMPANIES.slice(0, 3), others: ['Lambda'] }, 'Delta has six trials, too few for an average');
});

test('a typed name finds one sponsor or none', () => {
    const find = (q) => C.findSponsor(COMPANIES, q);
    assert.equal(find('  alpha '), 'Alpha and Company');
    assert.equal(find('ALPHA AND COMPANY'), 'Alpha and Company');
    assert.equal(find('lamb'), 'Lambda');
    assert.equal(find('eta'), 'Eta', 'the whole name wins over Beta, Zeta and Theta, which contain it');
    assert.equal(find('ta'), null, 'several match');
    assert.equal(find('omega'), null);
    assert.equal(find(' '), null);
});

test('a block the view could not read is a problem that says where', () => {
    assert.equal(C.problem(file()), null);
    assert.equal(C.problem({ companies: [], primaries: [] }), null, 'a file from before the engine compared sponsors');
    assert.equal(C.has(file()), true);
    assert.equal(C.has({}), false);
    const broken = (change) => C.problem(file(change));
    const cases = {
        'no measure': (m) => { delete m.female; },
        'no role': (m) => { delete m.hispanic_latino.lead; },
        'no average': (m) => { m.female.any.mean = null; },
        'no tally': (m) => { delete m.female.any.tally.higher; },
        'no sponsors': (m) => { m.female.any.sponsors = []; },
        'a sponsor the list of companies lacks': (m) => { m.female.any.sponsors[0].sponsor = 'Omega'; },
        'a difference without its interval': (m) => { delete m.female.any.sponsors[0].lo; },
        'no count of the trials left out': (m) => { delete m.female.any.sponsors[0].n_unmatched; },
        'a status the page has no words for': (m) => { m.female.any.sponsors[0].status = 'similar'; },
        'an adjusted difference without its interval': (m) => { m.female.any.sponsors[0].adjusted = { diff: 1, status: 'higher' }; },
        'an area that is not in primaries': (m) => { m.female.any.areas[0][0] = 9; },
        'an area on show without its average': (m) => { m.female.any.areas_shown = [2, 5]; },
        'an average that is text': (m) => { m.female.any.by_area[0][3] = '8.0'; },
        'no averages by location': (m) => { delete m.female.any.scopes; }
    };
    for (const [what, change] of Object.entries(cases)) {
        assert.match(broken(change) || 'passed', /^sponsor_comparison (female|hispanic_latino) \((any|lead)\) is incomplete$/, what);
    }
    assert.match(broken((_, d) => { delete d.sponsor_comparison.measures; }), /no measures/);
});

test('Methods gives the average by where the trials ran, as the file has it', () => {
    const d = file();
    assert.equal(C.locationNote(d, BLACK, 'any'), 'The average share of Black participants is 15.0% in trials run only in the United States, ' +
        '9.0% in trials run there and in other countries and 4.0% in trials run outside it.');
    assert.match(C.locationNote(d, 'female', 'lead'), /^The average share of female participants is 49\.0% in trials run only in the United States/);
    // A group with too few trials has no average, and is left out; one group alone says nothing.
    const { scopes } = d.sponsor_comparison.measures[BLACK].any;
    scopes[1][2] = null;
    assert.equal(C.locationNote(d, BLACK, 'any'), 'The average share of Black participants is 15.0% in trials run only in the United States and 4.0% in trials run outside it.');
    scopes[2][2] = null;
    assert.equal(C.locationNote(d, BLACK, 'any'), '');
});

test('a block of another version is left unread, because the words under the headline may not fit it', () => {
    // Version 1 did not hold the location fixed, and the page would say that it did.
    for (const version of [1, 3, undefined, '2']) {
        const d = file((_, whole) => { whole.sponsor_comparison.version = version; });
        assert.equal(C.has(d), false, String(version));
        assert.equal(C.problem(d), null, String(version));
    }
});

// A color keeps one meaning on every tab, so each measure's class names a token.
test('each measure takes its color from the shared tokens', () => {
    const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
    const token = { black_african_american: '--series-race', hispanic_latino: '--series-ethnicity', female: '--series-female' };
    for (const [measure, { tone }] of Object.entries(plain(C.MEASURES))) {
        assert.match(css, new RegExp(`^\\.${tone} \\{ --c: var\\(${token[measure]}\\);`, 'm'), `${measure} (${tone})`);
    }
});
