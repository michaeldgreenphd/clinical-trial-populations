/**
 * industry_comparison.js: the Industry tab's "With other sponsors" view.
 *
 * Draws the `sponsor_comparison` block of data/industry_sponsors.json as HTML
 * strings. The engine computes every figure in it (civicsample-engine
 * scripts/generate_industry_sponsors.py, sponsor_comparison): this file formats
 * them, and words the headline from the engine's own tally. It derives no
 * statistic, and a figure the file leaves out is named as absent, never drawn.
 *
 * app.js owns the state, the controls and the redraws. These functions take
 * all they need as arguments, so tests/industry_comparison.test.mjs runs them
 * in Node.
 */
(function (root, factory) {
    if (typeof module !== 'undefined' && module.exports) module.exports = factory();
    else root.IndustryComparison = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // The measures the engine compares, in the order the switches offer them.
    // `known` is what a trial has to report to count. `counted` says which
    // trials the number of trials is of: a female share needs both sexes in the
    // trial, so that number is not of every trial that reports sex. `tone` is a
    // class in styles.css that names the measure's color.
    const MEASURES = {
        black_african_american: { name: 'Black', people: 'Black participants', known: 'race', counted: 'report race', tone: 'ind-race' },
        female: { name: 'Female', people: 'female participants', known: 'sex', counted: 'with both sexes', tone: 'ind-female' },
        hispanic_latino: { name: 'Hispanic or Latino', people: 'Hispanic or Latino participants', known: 'ethnicity', counted: 'report ethnicity', tone: 'ind-ethnicity' }
    };
    const ROLES = ['any', 'lead'];
    // The block's version this file has words for. Version 2 holds the trial's
    // location fixed in the adjusted difference, and gives the average by
    // location. A block of another version is left unread, as if absent.
    const VERSION = 2;
    // Where a trial ran, in the engine's groups. A trial that lists no country
    // is a group of its own there ('none'), and has no words here.
    const SCOPES = {
        us_only: 'in trials run only in the United States',
        us_and_other: 'in trials run there and in other countries',
        outside_us: 'in trials run outside it'
    };
    const STATES = ['lower', 'unclear', 'higher', 'too_few'];
    const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
    const MINUS = '\u2212';

    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const word = (n) => WORDS[n] || String(n);
    const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const count = (n) => n.toLocaleString('en-US');
    const percent = (v) => v.toFixed(1) + '%';
    const list = (names) => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]);

    /** A sponsor's name as the tables print it; links and look-ups keep the full one. */
    const shortName = (name) => name.replace(/ and Company$/, '');

    /** A difference in points with its sign, or "0.0" when it rounds to none. */
    function signed(v, digits = 1) {
        const text = Math.abs(v).toFixed(digits);
        return (Number(text) === 0 ? '' : v < 0 ? MINUS : '+') + text;
    }

    /** One end of an interval. A clear difference's interval excludes zero, so an
     *  end that would print as 0.0 takes a second decimal, or words. */
    function bound(v, status) {
        if (status === 'unclear' || Number(Math.abs(v).toFixed(1)) !== 0) return signed(v);
        if (Number(Math.abs(v).toFixed(2)) !== 0) return signed(v, 2);
        return status === 'lower' ? 'just below 0' : 'just above 0';
    }
    const interval = (x) => `${bound(x.lo, x.status)} to ${bound(x.hi, x.status)}`;

    /** Whether the file carries a block this file can read: one published before it does not. */
    const has = (d) => !!(d && d.sponsor_comparison && d.sponsor_comparison.version === VERSION);
    const block = (d, measure, role) => d.sponsor_comparison.measures[measure][role];

    /** What is wrong with the block as this file reads it, or null. No block, or
     *  one of another version, is not a problem: the view says it is not there. */
    function problem(d) {
        if (!has(d)) return null;
        const c = d.sponsor_comparison;
        const num = (v) => typeof v === 'number' && Number.isFinite(v);
        const place = (i, names) => Number.isInteger(i) && i >= 0 && i < names.length;
        const difference = (x) => num(x.diff) && num(x.lo) && num(x.hi) && STATES.indexOf(x.status) >= 0;
        const sponsor = (s) => s && d.companies.includes(s.sponsor) && num(s.n) && num(s.n_unmatched) && (s.status === 'too_few' ||
            (num(s.mean) && num(s.others) && difference(s) && (s.adjusted === null || (!!s.adjusted && difference(s.adjusted)))));
        const complete = (m) => m && num(m.n) && num(m.mean) && m.tally && STATES.every((k) => num(m.tally[k])) &&
            Array.isArray(m.sponsors) && m.sponsors.length > 0 && m.sponsors.every(sponsor) &&
            Array.isArray(m.areas) && m.areas.every((a) => Array.isArray(a) && place(a[0], d.primaries) && num(a[1]) && (a[2] === null || num(a[2]))) &&
            Array.isArray(m.areas_shown) && m.areas_shown.every((i) => m.areas.some((a) => a[0] === i)) &&
            Array.isArray(m.scopes) && m.scopes.every((r) => Array.isArray(r) && num(r[1]) && (r[2] === null || num(r[2]))) &&
            Array.isArray(m.by_area) && m.by_area.every((r) => Array.isArray(r) && place(r[0], d.companies) && place(r[1], d.primaries) && num(r[2]) && (r[3] === null || num(r[3])));
        if (!num(c.min_cell) || !c.measures) return 'sponsor_comparison has no measures';
        for (const measure of Object.keys(MEASURES)) {
            for (const role of ROLES) {
                if (!complete((c.measures[measure] || {})[role])) return `sponsor_comparison ${measure} (${role}) is incomplete`;
            }
        }
        return null;
    }

    // ── The finding, in words ─────────────────────────────────────────────
    const HELD = 'location, trial phase, size, year and number of countries';

    /** The direction the headline names: the more common one. A tie names both. */
    function direction(m) {
        const { lower, higher } = m.tally;
        return !lower && !higher ? 'neither' : lower === higher ? 'both' : lower > higher ? 'lower' : 'higher';
    }

    /** Sponsors in order of their difference, those without one last. */
    const ordered = (m) => m.sponsors.slice().sort((a, b) => (a.status === 'too_few') - (b.status === 'too_few') || a.diff - b.diff);

    /** The sponsors whose difference keeps its direction once adjusted, the largest first. */
    function still(m, state) {
        const names = ordered(m).filter((s) => s.status === state && s.adjusted && s.adjusted.status === state).map((s) => shortName(s.sponsor));
        return state === 'higher' ? names.reverse() : names;
    }

    function headline(d, measure, role) {
        const m = block(d, measure, role), people = MEASURES[measure].people, way = direction(m);
        const total = word(m.sponsors.length), than = 'than other sponsors do in the same therapeutic areas';
        const few = m.tally.too_few;
        if (few === m.sponsors.length) return `The ${total} largest sponsors have too few trials to compare their shares of ${people}.`;
        // A sponsor with too few trials was not compared: "none" is not said of it.
        if (way === 'neither') return `${few ? `Of the ${total} largest sponsors, none with enough trials to compare` : `None of the ${total} largest sponsors`} enrolls a clearly different share of ${people} ${than}.`;
        const n = m.tally[way === 'both' ? 'lower' : way];
        const who = n === m.sponsors.length ? `All ${total} of the largest sponsors enroll`
            : `${capital(word(n))} of the ${total} largest sponsors ${n === 1 ? 'enrolls' : 'enroll'}`;
        return `${who} a ${way === 'higher' ? 'larger' : 'smaller'} share of ${people} ${than}` +
            (way === 'both' ? `, and ${word(n)} a larger one.` : '.');
    }

    /** What is left of the headline's differences once adjusted. A sponsor the
     *  engine could not adjust is named as that: whether its difference would
     *  hold is not known, so no sentence counts it as one that did not. */
    function lead(d, measure, role) {
        const m = block(d, measure, role), way = direction(m);
        if (way === 'neither') return m.tally.too_few === m.sponsors.length ? '' : 'Every 95% interval includes zero.';
        const states = way === 'both' ? ['lower', 'higher'] : [way];
        const all = states.reduce((n, state) => n + m.tally[state], 0);
        const without = ordered(m).filter((s) => states.includes(s.status) && !s.adjusted).map((s) => shortName(s.sponsor));
        if (without.length === all) return `${all === 1 ? 'That sponsor has' : 'These sponsors have'} too few trials to also adjust for ${HELD}.`;
        const them = without.length ? 'those that could be adjusted' : 'them';
        return `After also adjusting for ${HELD}, ${way === 'both' ? stillBoth(m, them) : stillOne(m, way, all, them)}.` +
            (without.length ? ` ${list(without)} ${without.length === 1 ? 'has' : 'have'} too few trials to adjust.` : '');
    }
    function stillOne(m, way, all, them) {
        const names = still(m, way), share = `a clearly ${way === 'higher' ? 'larger' : 'smaller'} share`;
        if (!names.length) return all === 1 ? `it no longer enrolls ${share}` : `none of ${them} still enrolls ${share}`;
        if (names.length === all) return all === 1 ? 'it still does' : `${all === 2 ? 'both' : 'all ' + word(all)} still do`;
        return `${word(names.length)} still ${names.length === 1 ? 'does' : 'do'}: ${list(names)}`;
    }
    function stillBoth(m, them) {
        // A direction whose sponsors could not be adjusted gets no clause.
        const sides = [['lower', 'smaller'], ['higher', 'larger']].filter(([state]) => m.sponsors.some((s) => s.status === state && s.adjusted))
            .map(([state, size]) => ({ names: still(m, state), size }));
        if (sides.every(({ names }) => !names.length)) return `none of ${them} still enrolls a clearly different share in the same direction`;
        return sides.map(({ names, size }, i) => `${list(names) || 'none'} ` +
            (i ? `a ${size} one` : `still ${names.length > 1 ? 'enroll' : 'enrolls'} a ${size} share`)).join(', and ');
    }

    // ── The ten largest sponsors ──────────────────────────────────────────

    /** This sponsor's average trial (filled dot) and the others' (open dot),
     *  placed between the group's lowest and highest. Both values are printed.
     *  On the first row the words that name the dots are on show; on the others
     *  only a screen reader gets them. */
    function bell(x, [lo, hi], named) {
        const at = (v) => (hi > lo ? (v - lo) / (hi - lo) : 0.5).toFixed(4);
        return `<span class="ind-bell${x.mean > x.others ? ' ind-bell-above' : ''}${named ? ' ind-bell-named' : ''}" style="--own:${at(x.mean)};--other:${at(x.others)}">` +
            '<i></i><i class="ind-dot-other"></i><i class="ind-dot-own"></i>' +
            `<span class="ind-word-own">this sponsor</span> <span class="ind-value-own">${percent(x.mean)}</span> ` +
            `<span class="ind-word-other">other sponsors</span> <span class="ind-value-other">${percent(x.others)}</span></span>`;
    }

    const difference = (x) => (x.status === 'unclear' ? `<span class="ind-unclear">unclear</span> ${signed(x.diff)}` : `<b>${signed(x.diff)}</b>`) +
        `<small>${interval(x)}</small>`;

    /** The span the group's dots are placed on: its lowest to its highest average. */
    function span(m) {
        const values = m.sponsors.filter((s) => s.status !== 'too_few').flatMap((s) => [s.mean, s.others]);
        return [Math.min(...values), Math.max(...values)];
    }

    /** The two lines over a group of columns: how many trials, and their average. */
    function basis(d, measure, role, tally) {
        const m = block(d, measure, role), { lower, higher } = m.tally;
        return `${count(m.n)} trials ${MEASURES[measure].counted}. Industry average ${percent(m.mean)}.` +
            (tally ? ` ${capital(word(lower))} lower, ${word(higher)} higher.` : '');
    }

    /** Rows under a heading for each direction of the first measure. */
    function grouped(m, title, columns, row) {
        const rows = ordered(m);
        let named = true;
        return STATES.map((state) => {
            const mine = rows.filter((s) => s.status === state);
            if (!mine.length) return '';
            return `<tbody><tr class="ind-group"><th scope="rowgroup" colspan="${columns}">${esc(title(state))}</th></tr>` +
                mine.map((s) => { const html = row(s, named); named = false; return html; }).join('') + '</tbody>';
        }).join('');
    }
    const GROUPS = {
        lower: 'Lower than other sponsors', unclear: 'No clear difference',
        higher: 'Higher than other sponsors', too_few: 'Too few trials to compare'
    };
    const SAME_AREAS = 'Difference, <span class="ind-nowrap">same areas</span>';
    const CAPTION = 'The largest industry sponsors: each one\u2019s average share per trial, the average of other sponsors over the same mix of ' +
        'therapeutic areas, and the difference in points with its 95% interval.';

    /** The table with one row per sponsor: one group of columns for `first`,
     *  and one for `second` when it is given. */
    function sponsorTable(d, { first, second = null, role }) {
        const measures = second ? [first, second] : [first];
        const spans = {};
        measures.forEach((k) => { spans[k] = span(block(d, k, role)); });
        // The engine lists the same sponsors for every measure. If a file has
        // left one out, its figures are missing: that is no count of trials.
        const cells = (k, s, named) => (!s ? '<td class="ind-absent" colspan="4">not in this file</td>' : `<td class="ind-n">${count(s.n)}</td>` + (s.status === 'too_few'
            ? '<td class="ind-absent" colspan="3">too few trials to compare</td>'
            : `<td class="${MEASURES[k].tone}">${bell(s, spans[k], named)}</td><td class="ind-num">${difference(s)}</td>` +
              `<td class="ind-num">${s.adjusted ? difference(s.adjusted) : '<span class="ind-absent">too few trials to adjust</span>'}</td>`));
        const row = (s, named) => `<tr><th scope="row">${esc(shortName(s.sponsor))}</th>` + measures.map((k) =>
            cells(k, block(d, k, role).sponsors.find((x) => x.sponsor === s.sponsor), named)).join('') + '</tr>';
        const title = (state) => (!second ? GROUPS[state]
            : { lower: `${MEASURES[first].name} share lower`, unclear: `${MEASURES[first].name} share, no clear difference`,
                higher: `${MEASURES[first].name} share higher`, too_few: GROUPS.too_few }[state]);
        const heads = '<th scope="col" class="ind-n">Trials</th><th scope="col" class="ind-bell-head">Average share per trial</th>' +
            `<th scope="col" class="ind-num">${SAME_AREAS}</th><th scope="col" class="ind-num">Adjusted difference</th>`;
        return `<table class="ind-table ind-sponsors${second ? ' ind-sponsors-two' : ''}"><caption class="sr-only">${CAPTION}</caption>` +
            `<colgroup><col class="ind-col-name"></colgroup>` +
            measures.map((k, i) => `<colgroup><col class="ind-col-n${i ? ' ind-col-second' : ''}"><col><col class="ind-col-diff"><col class="ind-col-diff"></colgroup>`).join('') +
            '<thead><tr class="ind-over"><td></td>' + measures.map((k) => `<th scope="colgroup" colspan="4">${capital(MEASURES[k].people)}</th>`).join('') + '</tr>' +
            '<tr class="ind-basis"><td></td>' + measures.map((k, i) => `<td colspan="4">${basis(d, k, role, i > 0)}</td>`).join('') + '</tr>' +
            `<tr><th scope="col">Sponsor</th>${measures.map(() => heads).join('')}</tr></thead>` +
            grouped(block(d, first, role), title, 1 + 4 * measures.length, row) + '</table>';
    }

    /** The same figures for a phone: three short lines per sponsor. */
    function sponsorTablePhone(d, { first, role }) {
        const m = block(d, first, role), tone = MEASURES[first].tone, range = span(m);
        const row = (s, named) => {
            const name = `<th scope="row">${esc(shortName(s.sponsor))}</th>`, trials = `${count(s.n)} ${s.n === 1 ? 'trial' : 'trials'}`;
            if (s.status === 'too_few') return `<tr class="ind-last"><td colspan="2">${esc(shortName(s.sponsor))}<small>${trials}, too few to compare</small></td></tr>`;
            const a = s.adjusted;
            return `<tr>${name}<td class="ind-num" rowspan="2">${difference(s)}</td></tr><tr><td>${bell(s, range, named)}</td></tr>` +
                `<tr class="ind-last"><td colspan="2">${trials}. ` + (a ? `Adjusted ${signed(a.diff)}${a.status === 'unclear' ? ', unclear' : ''} (${interval(a)})`
                    : 'Too few to adjust') + '</td></tr>';
        };
        return `<p class="ind-basis">${basis(d, first, role, false)}</p>` +
            `<table class="ind-table ind-sponsors ind-sponsors-phone ${tone}"><caption class="sr-only">${CAPTION}</caption>` +
            `<thead><tr><th scope="col">Average share of ${MEASURES[first].people}, per trial</th><th scope="col" class="ind-num">${SAME_AREAS}</th></tr></thead>` +
            grouped(m, (state) => GROUPS[state], 2, row) + '</table>';
    }

    /** What the figures are, once, under the table. */
    function sponsorNote(d, { first, second = null, role }) {
        const measures = [first, second].filter(Boolean);
        const known = measures.map((k) => MEASURES[k].known).sort((a, b) => (a === 'sex') - (b === 'sex'));
        const alone = measures.map((k) => [block(d, k, role).sponsors.reduce((n, s) => n + s.n_unmatched, 0), MEASURES[k].known])
            .filter(([n]) => n > 0).map(([n, what]) => `${count(n)} ${n === 1 ? 'trial' : 'trials'} for ${what}`);
        return `Average share across trials, of participants whose ${known.join(' or ')} was reported. Other sponsors are weighted to the same mix of therapeutic areas. ` +
            'Differences are in points with 95% intervals, and unclear when the interval includes zero. ' +
            (alone.length ? `Left out, because too few other trials share the therapeutic area: ${list(alone)}. ` : '') +
            'The dashboard filters do not change this view.';
    }

    /** The average share by where the trials ran, for Methods: why the adjusted
     *  difference can be smaller. '' when fewer than two groups have an average. */
    function locationNote(d, measure, role) {
        const means = block(d, measure, role).scopes.filter(([scope, , mean]) => SCOPES[scope] && mean !== null)
            .map(([scope, , mean]) => `${percent(mean)} ${SCOPES[scope]}`);
        return means.length < 2 ? '' : `The average share of ${MEASURES[measure].people} is ${list(means)}.`;
    }

    // ── Area by area ──────────────────────────────────────────────────────

    /** The areas on show, the picked sponsors' figures in each, and where the
     *  tracks end: the highest average on show, rounded up. */
    function areaModel(d, { measure, role, picked }) {
        const m = block(d, measure, role), floor = d.sponsor_comparison.min_cell;
        // The engine lists every pair of a sponsor and an area that has a trial,
        // so a pair that is not listed has none.
        const own = picked.map((name) => {
            const i = d.companies.indexOf(name);
            return new Map(m.by_area.filter((r) => r[0] === i).map((r) => [r[1], { n: r[2], mean: r[3] }]));
        });
        const rows = m.areas_shown.map((i) => {
            const [, n, mean] = m.areas.find((a) => a[0] === i);
            return { area: d.primaries[i], n, mean, sponsors: own.map((areas) => areas.get(i) || { n: 0, mean: null }) };
        });
        const top = Math.max(0, ...rows.flatMap((r) => [r.mean, ...r.sponsors.map((s) => s.mean)]).filter((v) => v !== null));
        const step = top > 50 ? 10 : 5;
        return { rows, floor, end: Math.min(100, Math.max(step, Math.ceil(top / step) * step)) };
    }

    const track = (mean, industry, end) => '<span class="ind-track" aria-hidden="true" style="' +
        `--dot:${(mean / end).toFixed(4)}">` + (industry === null ? '' : `<i style="--tick:${(industry / end).toFixed(4)}"></i>`) + '<b></b></span>';

    function areaTable(d, { measure, role, picked, phone = false }) {
        const { rows, end } = areaModel(d, { measure, role, picked }), { name, tone } = MEASURES[measure];
        const absent = (n) => (n === 0 ? 'no trials' : phone ? 'too few' : 'too few to show');
        const cells = (s, r) => (s.mean === null ? `<td class="ind-absent" colspan="2">${absent(s.n)}</td>`
            : `<td class="ind-num">${percent(s.mean)}</td><td>${track(s.mean, r.mean, end)}</td>`) + `<td class="ind-n">${count(s.n)}</td>`;
        const industry = (r) => (r.mean === null ? 'too few' : percent(r.mean));
        const caption = `<caption class="sr-only">${capital(MEASURES[measure].people)} by therapeutic area: the industry\u2019s average share per trial, and ` +
            `${picked.length ? 'that of ' + esc(list(picked.map(shortName))) : 'no sponsor chosen'}.</caption>`;
        if (phone) {
            return `<table class="ind-table ind-areas ind-areas-phone ${tone}">${caption}<thead><tr><th scope="col">Therapeutic area</th>` +
                `<th scope="col" class="ind-num">${name}</th><td></td><th scope="col" class="ind-n">Trials</th></tr></thead><tbody>` +
                rows.map((r) => `<tr><th scope="row">${esc(r.area)}<small>industry ${industry(r)}</small></th>${cells(r.sponsors[0], r)}</tr>`).join('') + '</tbody></table>';
        }
        return `<table class="ind-table ind-areas ${tone}" style="--sponsors:${picked.length}">${caption}<colgroup><col class="ind-col-area"><col class="ind-col-share"><col class="ind-col-n"></colgroup>` +
            picked.map(() => '<colgroup><col class="ind-col-value"><col><col class="ind-col-n"></colgroup>').join('') +
            `<thead><tr><th scope="col">Therapeutic area<small>${rows.length} largest</small></th><th scope="col" class="ind-num">Industry average</th><th scope="col" class="ind-n">Trials</th>` +
            picked.map((p) => `<th scope="col" colspan="2" class="ind-sponsor">${esc(shortName(p))}</th><th scope="col" class="ind-n"><span class="sr-only">${esc(shortName(p))} </span>Trials</th>`).join('') +
            '</tr></thead><tbody>' + rows.map((r) => `<tr><th scope="row">${esc(r.area)}</th><td class="ind-num">${industry(r)}</td><td class="ind-n">${count(r.n)}</td>` +
                r.sponsors.map((s) => cells(s, r)).join('') + '</tr>').join('') + '</tbody></table>';
    }

    /** The key under the area table, with the tracks' scale. */
    function areaKey(d, { measure, role, picked, phone = false }) {
        const { floor, end } = areaModel(d, { measure, role, picked });
        return `<span class="${MEASURES[measure].tone}"><i class="ind-key-dot" aria-hidden="true"></i>this sponsor${phone ? '' : '\u2019s average trial'}</span>` +
            `<span><i class="ind-key-tick" aria-hidden="true"></i>industry average${phone ? '' : ' in the area'}</span>` +
            `<span>Each line runs from 0 to ${end}%.</span><span>Fewer than ${floor} trials: count only.</span>`;
    }

    /** The phone's list: the largest sponsors, then the others with an average in an area on show. */
    function sponsorsToPick(d, { measure, role, largest }) {
        const m = block(d, measure, role), shown = new Set(m.areas_shown);
        const others = new Set(m.by_area.filter((r) => r[3] !== null && shown.has(r[1])).map((r) => r[0]));
        return { largest, others: d.companies.filter((name, i) => others.has(i) && !largest.includes(name)) };
    }

    /** The sponsor a reader typed: its full or printed name, or the only one that contains the text. */
    function findSponsor(names, text) {
        const q = text.trim().toLowerCase();
        if (!q) return null;
        const exact = names.find((n) => n.toLowerCase() === q) || names.find((n) => shortName(n).toLowerCase() === q);
        if (exact) return exact;
        const near = names.filter((n) => n.toLowerCase().includes(q));
        return near.length === 1 ? near[0] : null;
    }

    return {
        MEASURES, has, problem, shortName, word, signed, interval, headline, lead,
        sponsorTable, sponsorTablePhone, sponsorNote, locationNote, areaTable, areaKey, sponsorsToPick, findSponsor
    };
}));
