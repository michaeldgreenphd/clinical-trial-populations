/**
 * What the small notes on the Race, Ethnicity, Sex and Gender tabs say about
 * the numbers beside them.
 *
 * "(excludes missing and unknown)" stood under two charts whose averages
 * count participants of unknown race or ethnicity in each study's total. So
 * each note here is read from index.html and held against the chart that
 * app.js draws: two made-up studies, one of which has unknown participants,
 * give one number with them in the total and another without.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const app = read('app.js');
const html = read('index.html');

const fnSource = (name) => {
    const at = app.indexOf(`function ${name}(`);
    assert.ok(at > 0, `app.js lost ${name}`);
    return app.slice(at, app.indexOf('\n}\n', at) + 2);
};

/** The note between a chart's heading and its canvas. */
function noteOf(id) {
    const at = html.indexOf(`<canvas id="${id}"`);
    assert.ok(at > 0, `index.html lost #${id}`);
    const panel = html.slice(html.lastIndexOf('<h3', at), at);
    return /<p class="note">([^<]+)<\/p>/.exec(panel)?.[1] ?? '';
}

/** The chart that a function draws from two studies: { series name: value in 2020 }. */
function drawn(name, field, key, counts) {
    const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '#000000' : any), apply: () => any });
    let config;
    const context = vm.createContext({
        dashboardSummary: null, charts: {}, COLORS: any, DEMO_COLORS: any, CHART_COLORS: any, CHART_INK: any, CHART_ASPECT_RATIO: 2,
        RACE_RAMP: any, ETHNICITY_RAMP: any, SEX_RAMP: any, GENDER_RAMP: any,
        demoConfig: (c) => c, Chart: function (ctx, c) { config = c; this.destroy = () => {}; },
        document: { getElementById: () => ({}) },
        studies: counts.map((c) => ({ results_date: '2020-06-01', [field]: { reported: true, [key]: c } }))
    });
    vm.runInContext(`${fnSource(name)}\n${name}(studies);`, context);
    assert.equal(JSON.stringify(config.data.labels), '["2020"]');
    return Object.fromEntries(config.data.datasets.map((d) => [d.label, d.data[0]]));
}

// One study of 100 people, half of them unknown, and one of 1,000 with none unknown.
const RACE = [{ white: 40, black_african_american: 10, unknown_not_reported: 50 }, { white: 800, asian: 200, unknown_not_reported: 0 }];
const ETHNICITY = [{ hispanic_latino: 10, not_hispanic_latino: 40, unknown_not_reported: 50 }, { hispanic_latino: 300, not_hispanic_latino: 700, unknown_not_reported: 0 }];
const SEX = [{ female: 30, male: 20, unknown: 50 }, { female: 200, male: 800, unknown: 0 }];
const GENDER = [{ woman: 30, man: 20, nonbinary: 0, transgender: 0, other: 0, unknown: 50 }, { woman: 200, man: 800, nonbinary: 0, transgender: 0, other: 0, unknown: 0 }];

test('the charts over time say whether unknown participants are in the average', () => {
    const cases = [
        ['race', 'race-trends-chart', drawn('renderRaceTrends', 'race', 'omb_totals', RACE).White, { inTotal: 60, leftOut: 80 }],
        ['ethnicity', 'ethnicity-trends-chart', drawn('renderEthnicityTrends', 'ethnicity', 'omb_totals', ETHNICITY)['Hispanic/Latino'], { inTotal: 20, leftOut: 25 }],
        ['sex', 'sex-trends-chart', drawn('renderSexTrends', 'sex', 'totals', SEX).Female, { inTotal: 25, leftOut: 40 }],
        ['gender', 'gender-trends-chart', drawn('renderGenderTrends', 'gender', 'totals', GENDER).Woman, { inTotal: 25, leftOut: 40 }]
    ];
    for (const [what, id, value, expected] of cases) {
        const said = { [`Each study counts the same. Its total includes participants of unknown ${what}.`]: expected.inTotal,
            [`Each study counts the same. Participants of unknown ${what} are left out.`]: expected.leftOut }[noteOf(id)];
        assert.ok(said, `${id}: the note does not say how unknown participants count: "${noteOf(id)}"`);
        assert.ok(Math.abs(value - said) < 1e-9, `${id}: the note means ${said}%, the chart draws ${value}%`);
    }
});

test('the totals by year leave unknown participants out, as their notes say', () => {
    const cases = [
        ['race', drawn('renderRaceReportedParticipants', 'race', 'omb_totals', RACE)],
        ['ethnicity', drawn('renderEthnicityReportedParticipants', 'ethnicity', 'omb_totals', ETHNICITY)],
        ['sex', drawn('renderSexReportedParticipants', 'sex', 'totals', SEX)],
        ['gender', drawn('renderGenderReportedParticipants', 'gender', 'totals', GENDER)]
    ];
    for (const [what, series] of cases) {
        assert.deepEqual(Object.values(series), [1050], `${what}: 1,100 participants, 50 of them unknown`);
        assert.equal(noteOf(`${what}-reported-participants-chart`), `Participants of unknown ${what} are left out.`);
    }
});

test('no note repeats: a chart whose heading, axis and names say it all has none', () => {
    const notes = [...html.slice(html.indexOf('<section id="race"'), html.indexOf('<!-- Geography Tab -->')).matchAll(/<p class="note">([^<]+)<\/p>/g)].map((m) => m[1]);
    assert.ok(notes.length >= 10, `found only ${notes.length} notes`);
    assert.equal(new Set(notes).size, notes.length, notes.filter((n, i) => notes.indexOf(n) !== i).join(' | '));
    for (const stale of ['excludes missing', 'Dashed 2017 marker', 'Disclaimer']) assert.ok(!html.includes(stale), `the page says "${stale}" again`);
});
