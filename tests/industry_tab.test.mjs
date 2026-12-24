/**
 * Industry Sponsors tab: its wiring, and what each view shows and offers. The
 * tab has a button in the Tools nav group and the /#industry route, and both
 * must stay behind the shared Beta password gate; those tests read the markup
 * and script, because the served-page behaviour (prompt appears, wrong
 * password refused, right password renders) is checked by hand on a served
 * page, as AGENTS.md requires. The rest run the tab's own code on
 * index.html's markup (industry_page.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { app, html, industryPage, published, withComparison, withoutComparison } from './industry_page.mjs';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

test('the first Industry load restores shared parameters before rewriting the URL', () => {
  const loader = app.match(/async function loadIndustryView\(\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(loader, 'loadIndustryView() is missing');
  const apply = loader.indexOf('applyIndustryShareParams()');
  const update = loader.indexOf('updateIndustryShareUrl()');
  assert.ok(apply >= 0 && update > apply, 'shared parameters must be read before the hash is rewritten');
  // The sponsor menu lists the top 10 or every sponsor depending on scope, so
  // it has to be built after a shared scope=all is restored, not before.
  const menu = loader.indexOf('renderIndustrySponsorMenu()');
  assert.ok(menu > apply, 'the sponsor menu is built before shared parameters are applied, so a scope=all link lists only the top 10');
  assert.match(loader, /catch \(e\) \{\s*updateIndustryShareUrl\(\)/);
});

// The <details id="nav-tools"> block, from its opening tag to its closing tag.
function toolsGroup() {
  const m = html.match(/<details class="nav-group" id="nav-tools">[\s\S]*?<\/details>/);
  assert.ok(m, 'index.html has no <details class="nav-group" id="nav-tools"> group');
  return m[0];
}

test('the Industry Sponsors button sits inside the Tools nav group', () => {
  const group = toolsGroup();
  assert.match(group, /<button class="tab" data-tab="industry"[^>]*>Industry Sponsors<\/button>/,
    'the Tools group has no Industry Sponsors tab button — the view is only reachable by URL again');
  const all = [...html.matchAll(/data-tab="industry"/g)];
  assert.equal(all.length, 1, `expected exactly one data-tab="industry" button in the nav, found ${all.length}`);
  assert.match(html, /<section id="industry" class="tab-content ind-waiting">/,
    'the button points at #industry but there is no <section id="industry" class="tab-content …">');
});

test('the Industry tab is in the Beta-gated set, so the tab button prompts for the password', () => {
  const m = app.match(/const BETA_GATED_TABS = new Set\(\[([^\]]*)\]\);/);
  assert.ok(m, 'initTabs() no longer declares BETA_GATED_TABS as a Set literal');
  const gated = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.ok(gated.includes('industry'),
    `BETA_GATED_TABS is [${gated.join(', ')}] — 'industry' is missing, so the Tools button opens the view without the password`);
  for (const still of ['fda-extraction', 'lit-extraction', 'approval-queue']) {
    assert.ok(gated.includes(still), `BETA_GATED_TABS lost '${still}'`);
  }
});

test('both entries reach the same gate and the same loader', () => {
  // Tab click: initTabs() dispatches industry to loadIndustryView().
  assert.match(app, /if \(tab\.dataset\.tab === 'industry'\) \{\s*loadIndustryView\(\);/,
    'the tab click handler no longer dispatches industry to loadIndustryView(), so the tab shows an empty section');
  // Hash route: openIndustryView() still gates, then calls the same loader.
  const route = app.match(/async function openIndustryView\(\) \{[\s\S]*?\n\}/);
  assert.ok(route, 'openIndustryView() is gone; the /#industry route and the industry/ stub have nothing to land on');
  assert.match(route[0], /^\s*const granted = await promptForBetaAccess\(\);\s*\n\s*if \(!granted\)/m,
    'openIndustryView() no longer gates on promptForBetaAccess() — the /#industry deep link opens without the password');
  assert.match(route[0], /await loadIndustryView\(\)/, 'openIndustryView() no longer calls loadIndustryView()');
  assert.match(route[0], /querySelector\('\.tab\[data-tab="industry"\]'\)/,
    'openIndustryView() no longer marks the nav button active, so the Tools group does not light up on a deep link');
  // The gate itself still validates against the shared Beta password constant.
  assert.match(app, /const BETA_PASSWORD = '[^']+';/, 'BETA_PASSWORD constant is gone');
  assert.match(app, /validator: \(pw\) => pw === BETA_PASSWORD/,
    'promptForBetaAccess() no longer validates against BETA_PASSWORD');
});


test('Industry trend uses point shapes and keeps deviation hues out of its line palette', () => {
  const trend = app.match(/function renderIndustryTrend\(rows\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(trend);
  assert.match(trend, /pointStyle:/);
  assert.match(trend, /plugins: \[industryTrendEndLabels\]/,
    'the trend chart no longer registers the end-label plugin, so its lines lose their names');
  const palette = app.match(/const INDUSTRY_LINE_COLORS = \[[\s\S]*?\];/)?.[0];
  assert.ok(palette);
  // The By condition table's two directions on the Sex tier (styles.css .ind-female).
  assert.match(css, /^\.ind-female \{ --c: var\(--series-female\); --below: var\(--series-male\); \}/m);
  for (const name of ['--series-female', '--series-male']) {
    const hex = css.match(new RegExp(name + ': (#[0-9a-fA-F]{6});'))[1];
    assert.ok(!palette.toLowerCase().includes(hex.toLowerCase()), name + ' belongs to deviations');
  }
});

// The end labels replaced a right-hand legend, so they have to stay readable
// where sponsor medians converge. The plugin's job is that separation; these
// check the two guards that keep it honest, since neither is visible from a
// screenshot of the default ten-sponsor page.
test('Industry trend end labels are pushed apart and give up rather than overlap', () => {
  const plugin = app.match(/const industryTrendEndLabels = \{[\s\S]*?\n\};/)?.[0];
  assert.ok(plugin, 'the trend end-label plugin is gone');
  assert.match(plugin, /INDUSTRY_ENDLABEL_GAP/,
    'labels are drawn without enforcing a minimum spacing, so converging lines overstrike');
  assert.match(plugin, /items\.length \* INDUSTRY_ENDLABEL_GAP > room/,
    'the plugin no longer bails when the labels cannot fit, so a long sponsor page smears them together');
  // Bailing must not leave the lines unnamed: when the labels cannot fit, the
  // legend has to come back, decided from the room the chart actually has.
  assert.match(plugin, /beforeLayout\(chart, _args, opts\) \{[\s\S]*?legend\.display = !fits/,
    'the plugin no longer restores the legend when the labels do not fit, so a narrowed desktop window loses the series names');
  // Names in the page text colour, series colour on the marker only: several
  // line hues are under 4.5:1 against white at this size.
  assert.match(plugin, /ctx\.fillStyle = opts\.textColor/,
    'end labels are drawn in the series colour again, which fails contrast for the lighter hues');
  // A median outside the fixed Sex axis (above 80%) sits outside the plot;
  // its label has to start inside or it is drawn off the canvas, unnamed.
  assert.match(plugin, /Math\.min\(Math\.max\(it\.y, chartArea\.top\), chartArea\.bottom\)/,
    'end labels are no longer clamped into the plot, so an out-of-range median loses its name');
  // Reference lines are named in the footnote; labelling them too is what put
  // "All industry (pooled)" on top of "50% parity".
  assert.match(plugin, /if \(!ds\.industryEndLabel\) return;/,
    'every dataset gets an end label again, including the pooled and parity reference lines');
  const trend = app.match(/function renderIndustryTrend\(rows\) \{[\s\S]*?\n\}/)?.[0];
  const sponsorBlock = trend.match(/const datasets = sponsors\.map\([\s\S]*?\n    \}\);/)?.[0];
  assert.ok(sponsorBlock, 'the sponsor dataset block moved; check it still opts into end labels');
  assert.match(sponsorBlock, /industryEndLabel: true/, 'sponsor lines no longer opt into end labels');
  for (const ref of ['All industry (pooled)', 'Census share', '50% parity']) {
    const idx = trend.indexOf(ref);
    assert.ok(idx > 0, `the ${ref} dataset is gone`);
    const block = trend.slice(idx, idx + 400);
    assert.ok(!/industryEndLabel/.test(block), `${ref} opted into an end label; it belongs in the footnote`);
  }
});

// AGENTS.md: every rendered percentage names its denominator, on the page and
// not only inside a closed answer under Methods.
test('every view names the denominator of its shares outside the methods answers', async () => {
  const p = await industryPage();
  assert.match(p.text('industry-view-sponsors'), /of participants whose race or sex was reported/);
  const expected = {
    sex: /Female share is female \/ \(female \+ male\), in trials that enrolled both sexes\./,
    race: /Shares are of the participants whose race the trial reports by category\./,
    ethnicity: /Shares are of the participants whose ethnicity the trial reports by category\./
  };
  for (const [demo, says] of Object.entries(expected)) {
    p.press('industry-view-toggle', 'iview', 'heatmap');
    p.press('industry-demo-toggle', 'idemo', demo);
    assert.match(p.text('industry-view-heatmap'), says, `By condition, ${demo}`);
    p.press('industry-view-toggle', 'iview', 'trend');
    assert.match(p.text('industry-trend-footnote'), says, `Over time, ${demo}`);
  }
});

// An uncolored (n) cell can sit above a user-set maximum as well as below the
// minimum, so the key has to describe the window, not just "too few".
test('the key says what an uncolored cell is, at both ends of the trials-per-cell window', async () => {
  const p = await industryPage({ hash: '#industry?view=heatmap' });
  const key = () => p.document.querySelector('.ind-key').textContent;
  assert.match(key(), /\(9\) fewer than 10 trials, count only\./);
  p.choose('industry-cellmin', '20');
  p.choose('industry-cellmax', '60');
  assert.match(key(), /fewer than 20 or more than 60 trials, count only\./);
  p.choose('industry-cellmin', '1');
  p.choose('industry-cellmax', '');
  assert.doesNotMatch(key(), /count only/, 'every cell with a trial is colored, so there is nothing to explain');
  assert.match(p.text('industry-view-heatmap'), /Medians of fewer than 10 trials move with each trial\./);
  assert.equal(p.el('industry-cellmax').value, '');
});

// The tab opens on a finding or a question in words, before the first control
// that changes a view. The finding's numbers come from the file: none may be
// typed into the page or into app.js.
test('each view opens on its headline, before its first control, and no figure of it is typed in', async () => {
  const section = html.slice(html.indexOf('<section id="industry"'));
  assert.match(section, /<h2[^>]*>Industry sponsors<\/h2>/);
  assert.match(section, /<h3 class="ind-headline" id="industry-view-question"><\/h3>/, 'the headline is drawn, never typed into index.html');
  assert.ok(section.indexOf('id="industry-view-question"') < section.indexOf('class="ind-controls"'), 'the controls come before the headline');
  const p = await industryPage();
  assert.match(p.text('industry-view-question'), /^Four of the ten largest sponsors enroll a smaller share of Black participants/);
  // Methods carries the average by location, the reason the adjusted column can differ.
  assert.match(p.text('industry-location-note'), /^The average share of Black participants is 15\.0% in trials run only in the United States, 9\.0% /);
  p.press('industry-role-toggle', 'irole', 'lead');
  assert.match(p.text('industry-view-question'), /^Four of the ten/);
  const changed = withComparison();
  const lead = changed.sponsor_comparison.measures.black_african_american.lead;
  lead.tally = { ...lead.tally, lower: 1, higher: 6 };
  assert.match((await industryPage({ data: changed, hash: '#industry?role=lead' })).text('industry-view-question'), /^Six of the ten largest sponsors enroll a larger share/);
  p.press('industry-view-toggle', 'iview', 'heatmap');
  assert.equal(p.text('industry-view-question'), 'Is each sponsor’s typical female share above or below the industry’s?');
  p.press('industry-view-toggle', 'iview', 'trend');
  assert.equal(p.text('industry-view-question'), 'Has each sponsor’s typical female share moved over time?');
});

// #237 removed the permanently disabled "Disease Prevalence" button: the
// dataset ships prevalence_benchmarks as pending with null tables, so the
// control could never do anything. Each tier offers exactly two live options.
test('each tier offers two live benchmarks and no disabled placeholder', async () => {
  const p = await industryPage({ hash: '#industry?view=heatmap' });
  const offered = () => p.el('industry-benchmark-toggle').querySelectorAll('button').filter((b) => !b.hidden).map((b) => b.textContent);
  assert.deepEqual(offered(), ['Industry median', '50%']);
  p.press('industry-benchmark-toggle', 'ibench', 'parity');
  assert.match(p.text('industry-view-question'), /above or below 50%\?$/);
  for (const demo of ['race', 'ethnicity']) {
    p.press('industry-demo-toggle', 'idemo', demo);
    assert.deepEqual(offered(), ['Industry median', 'U.S. Census share'], demo);
    assert.deepEqual(p.pressed('industry-benchmark-toggle', 'ibench'), ['cohort'], '50% does not follow the reader off the Sex tier');
  }
  p.press('industry-benchmark-toggle', 'ibench', 'census');
  assert.match(p.text('industry-view-question'), new RegExp(`above or below their share of the U\\.S\\. population, ${published.census.ethnicity.hispanic_latino}%\\?$`));
  assert.equal(p.el('industry-demographics-pane').querySelectorAll('button').filter((b) => b.disabled).length, 0,
    'a control that can never act is filler');
});

// On the full cohort the table has about 127 condition columns and a wide
// screen shows ten, so the page has to say how many there are and, only when
// the table is wider than its box, that it scrolls.
test('the condition table says how many conditions it shows, and that it scrolls when it does', async () => {
  const p = await industryPage({ hash: '#industry?view=heatmap' });
  const status = p.text('industry-condition-status');
  const [, shown, all] = status.match(/^(\d+) of (\d+) conditions, most reporting trials first\.$/);
  assert.equal(+shown, p.table().heads.length);
  assert.ok(+all > 100, status);
  assert.equal(p.text('industry-condition-all'), `All ${all}`);
  const box = () => p.document.querySelector('#industry-view-heatmap .ind-scroll');
  assert.equal(p.el('industry-scroll-note').hidden, true, 'a table that fits is said to scroll');
  box().scrollWidth = 900; box().clientWidth = 600;
  p.run('industrySyncScroll()');
  assert.equal(p.el('industry-scroll-note').hidden, false);
  assert.deepEqual([box().getAttribute('tabindex'), box().getAttribute('role'), box().getAttribute('aria-label')], ['0', 'region', 'Sponsors by condition'],
    'the arrow keys cannot scroll the table');
  box().scrollWidth = 600;
  p.run('industrySyncScroll()');
  assert.equal(p.el('industry-scroll-note').hidden, true);
  assert.equal(box().hasAttribute('tabindex'), false);
  assert.match(app, /addEventListener\('resize'[\s\S]{0,200}industrySyncScroll/, 'the overflow check is not re-run on resize');
});

// The title row counts the trials the view draws on, and says which they are.
test('the title row counts the trials, and calls only race and ethnicity rows reporting', async () => {
  const count = (n) => n.toLocaleString('en-US'), n = count(published.cohort_n);
  const race = count(published.trials.filter((t) => t[8]).length), p = await industryPage();
  const rest = ', primary completion 2009 or later · data of ' + new Date(published.source_extracted_at.slice(0, 10) + 'T00:00:00Z')
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  assert.equal(p.text('industry-meta'), `${n} industry-sponsored trials${rest}`);
  // Regression (Codex, PR 285): the Sex tier counts trials with no sex value too
  // (2,648 of 30,403 in the dataset of 2026-11-08), so nothing calls them sex-reporting.
  p.press('industry-view-toggle', 'iview', 'heatmap');
  assert.equal(p.text('industry-meta'), `${n} industry-sponsored trials${rest}`);
  assert.ok(published.trials.some((t) => t[1] === null), 'every trial reports sex now; the line may say so');
  p.press('industry-demo-toggle', 'idemo', 'race');
  assert.equal(p.text('industry-meta'), `${race} of ${n} industry-sponsored trials report race${rest}`);
  p.choose('condition-primary', 'Oncology');
  const narrowed = p.run('industryFilteredRows().length');
  assert.equal(p.text('industry-meta'), `${count(narrowed)} of ${n} industry-sponsored trials match the current choices and report race${rest}`);
  // The sponsor comparison uses every trial, whatever the dashboard filters say.
  p.press('industry-view-toggle', 'iview', 'sponsors');
  assert.equal(p.text('industry-meta'), `${n} industry-sponsored trials${rest}`);
});

// A control that would change nothing in a view is not on it. index.html names
// the views each piece belongs to (data-for), and styles.css hides the rest.
test('each view shows the controls it reads, and no other', async () => {
  const p = await industryPage();
  const views = (id) => (p.el(id).closest('[data-for]')?.getAttribute('data-for') || '').split(' ').sort().join(' ');
  const by = { sponsors: ['industry-measure-toggle', 'industry-second-toggle', 'industry-areas', 'industry-view-sponsors'],
    heatmap: ['industry-condition-controls', 'industry-sexspec', 'industry-cellmin', 'industry-cellmax', 'industry-scroll-note', 'industry-view-heatmap'],
    trend: ['industry-view-trend'],
    'heatmap trend': ['industry-demo-toggle', 'industry-cat-row', 'industry-benchmark-toggle', 'industry-sponsor-menu', 'industry-scope-toggle', 'industry-pager'],
    'heatmap sponsors trend': ['industry-role-toggle'] };
  for (const [want, ids] of Object.entries(by)) for (const id of ids) assert.equal(views(id), want, `#${id}`);
  const hides = css.match(/#industry-demographics-pane\[data-view="sponsors"\] \[data-for\][^{]*\{ display: none[^}]*\}/)?.[0] || '';
  for (const view of ['sponsors', 'heatmap', 'trend']) {
    assert.ok(hides.includes(`[data-view="${view}"] [data-for]:not([data-for~="${view}"])`), `styles.css does not hide the pieces that are not for ${view}`);
  }
  assert.ok(hides.includes('[data-view="none"] :is([data-for], .ind-controls)'), 'styles.css does not hide the settings of a view without its table');
  for (const view of ['heatmap', 'trend', 'sponsors']) {
    p.press('industry-view-toggle', 'iview', view);
    assert.equal(p.el('industry-demographics-pane').getAttribute('data-view'), view);
    // The filter bar follows the view: the sponsor comparison ignores it and says so.
    assert.deepEqual([...p.calls.chrome.at(-1)], ['industry', view !== 'sponsors']);
  }
  assert.match(p.text('industry-view-sponsors'), /The dashboard filters do not change this view\./);
  // The Sex tier's chart always marks 50%, so its benchmark switch would do nothing there.
  p.press('industry-view-toggle', 'iview', 'trend');
  assert.equal(p.el('industry-benchmark-toggle').hidden, true);
  p.press('industry-demo-toggle', 'idemo', 'race');
  assert.equal(p.el('industry-benchmark-toggle').hidden, false);
  assert.equal(p.el('industry-sexspec').hidden, true, 'race and ethnicity always include the sex-specific conditions');
});

// The condition controls shape the table's columns, and stand above it.
test('the condition controls come before the table, and an empty table points to them', async () => {
  assert.ok(html.indexOf('id="industry-condition-controls"') < html.indexOf('id="industry-view-heatmap"'));
  const p = await industryPage({ hash: '#industry?view=heatmap' });
  p.el('industry-condition-clear').click();
  assert.equal(p.text('industry-view-heatmap'), 'No conditions are chosen. Open Choose, above, or go back to the largest.');
  assert.equal(p.text('industry-condition-summary'), 'Chosen: 0');
  p.el('industry-condition-top').click();
  assert.equal(p.table().heads.length, 10);
});

test('Reset shows once a view differs from how it opens, and puts that view back', async () => {
  const p = await industryPage();
  const resets = ['industry-reset', 'industry-reset-phone'];
  const offered = () => resets.map((id) => !p.el(id).hidden);
  const steps = {
    sponsors: [['a role', () => p.press('industry-role-toggle', 'irole', 'lead')], ['the second measure', () => p.press('industry-second-toggle', 'isecond', 'hispanic_latino')],
      ['the area table’s measure', () => p.press('industry-area-measure-toggle', 'imeasure', 'female')], ['a sponsor removed', () => p.el('industry-picked').querySelector('button').click()]],
    heatmap: [['a role', () => p.press('industry-role-toggle', 'irole', 'lead')], ['a tier', () => p.press('industry-demo-toggle', 'idemo', 'race')],
      ['a benchmark', () => p.press('industry-benchmark-toggle', 'ibench', 'parity')], ['every sponsor', () => p.press('industry-scope-toggle', 'iscope', 'all')],
      ['the sex-specific conditions', () => p.el('industry-sexspec').click()], ['every condition', () => p.el('industry-condition-all').click()],
      ['a cell floor', () => p.choose('industry-cellmin', '20')], ['a cell cap', () => p.choose('industry-cellmax', '20')],
      ['one sponsor fewer', () => p.el('industry-sponsor-options').querySelector('input').click()],
      // Regression (Codex, PR 285): a category chosen before Reset came back on that tier, and Reset hid itself while it stayed chosen.
      ['a category on another tier', () => { p.press('industry-demo-toggle', 'idemo', 'race'); p.press('industry-cat-row', 'icat', 'asian'); p.press('industry-demo-toggle', 'idemo', 'sex'); }],
      // Regression (Codex, PR 285): with 50 sponsors a page and the set back on the ten largest, Reset hid itself while the page size stayed.
      ['a page size', () => { p.press('industry-scope-toggle', 'iscope', 'all'); p.el('industry-sp-all').click(); p.press('industry-pager', 'rows', '50'); p.press('industry-scope-toggle', 'iscope', 'top10'); }]]
  };
  const settings = ['industryDemo', 'industryCat', 'industryBenchmark', 'industryRole', 'industryScope', 'industrySexSpecific', 'industryCellMin', 'industryCellMax',
    'industryConditionMode', '[...industrySelected]', 'industryRowsPerPage', 'industryMeasure', 'industrySecond', 'industryPicked'];
  const now = () => settings.map((name) => [name, p.state(name)]);
  for (const [view, changes] of Object.entries(steps)) {
    p.press('industry-view-toggle', 'iview', view);
    assert.deepEqual(offered(), [false, false], `${view} opens with Reset`);
    // The spoken "… removed." line is about the last press, not part of the view.
    const drawing = () => p.el('industry-demographics-pane').textContent.replace(p.text('industry-add-status') || '\0', '');
    const opened = now(), drawn = drawing(), address = p.address();
    for (const [what, change] of changes) {
      change();
      assert.deepEqual(offered(), [true, true], `${view}: ${what} does not bring Reset`);
      p.el(resets[0]).click();
      assert.deepEqual(now(), opened, `${view}: Reset leaves ${what}`);
      assert.deepEqual(offered(), [false, false], `${view}: Reset stays after ${what}`);
      assert.equal(p.address(), address, `${view}: the link keeps ${what}`);
      assert.equal(p.document.activeElement.dataset.iview, view, 'the focus went with the button');
    }
    assert.equal(drawing(), drawn, `${view} is not drawn as it opened`);
  }
});

// The menu lists the sponsors under the set chosen, and its label says what is on show.
test('the sponsor menu follows the set, and its label counts what is chosen', async () => {
  const p = await industryPage({ hash: '#industry?view=heatmap' });
  const names = () => p.el('industry-sponsor-options').querySelectorAll('label span').map((s) => s.textContent);
  const label = () => p.text('industry-sponsor-summary');
  assert.deepEqual(names(), published.companies.slice(0, 10));
  assert.equal(label(), 'Sponsors: all ten');
  p.press('industry-scope-toggle', 'iscope', 'all');
  assert.equal(names().length, published.companies.length);
  assert.equal(label(), `Sponsors: 10 of ${published.companies.length.toLocaleString('en-US')}`);
  assert.ok('Other Industry' in p.table().rows, 'the pooled row comes with the whole set');
  p.el('industry-sp-none').click();
  assert.equal(label(), 'Sponsors: none');
  p.el('industry-sponsor-options').querySelectorAll('input')[11].click();
  assert.equal(label(), `Sponsor: ${published.companies[11]}`);
  // Back on the ten largest, a sponsor outside them is no longer chosen.
  p.press('industry-scope-toggle', 'iscope', 'top10');
  assert.equal(label(), 'Sponsors: none');
  assert.deepEqual(Object.keys(p.table().rows), []);
});

// ── With other sponsors ──────────────────────────────────────────────────

test('a file from before the engine compared sponsors opens on By condition, and the other view says so', async () => {
  // Regression: drawing By condition first reached for a note that only the
  // sponsor view draws, and the page stopped behind its loading screen.
  const p = await industryPage({ data: withoutComparison() });
  assert.equal(p.text('industry-state'), '');
  assert.equal(p.state('industryView'), 'heatmap');
  assert.equal(p.table().heads.length, 10);
  p.press('industry-view-toggle', 'iview', 'sponsors');
  assert.match(p.text('industry-subtitle'), /^These figures are not in the sponsor file yet\./);
  assert.equal(p.text('industry-view-sponsors'), '');
  assert.equal(p.el('industry-demographics-pane').getAttribute('data-view'), 'none', 'the view offers settings for a table it does not have');
  assert.equal(p.el('industry-reset').hidden, true);
  // An old adjusted-differences link lands there too.
  const old = await industryPage({ data: withoutComparison(), hash: '#industry?view=forest' });
  assert.equal(old.state('industryView'), 'sponsors');
  // A block of a version the page has no words for counts as none.
  const other = withComparison();
  other.sponsor_comparison.version = 1;
  assert.equal((await industryPage({ data: other })).state('industryView'), 'heatmap');
});

test('a wide screen sets Black participants beside a second measure; a narrower one shows one at a time', async () => {
  const p = await industryPage();
  const heads = () => p.el('industry-view-sponsors').querySelectorAll('.ind-over th').map((h) => h.textContent);
  assert.deepEqual(heads(), ['Black participants', 'Female participants']);
  p.press('industry-second-toggle', 'isecond', 'hispanic_latino');
  assert.deepEqual(heads(), ['Black participants', 'Hispanic or Latino participants']);
  assert.match(p.text('industry-view-question'), /Black participants/);
  // On a wide screen the lower switch moves the area table alone.
  p.press('industry-area-measure-toggle', 'imeasure', 'female');
  assert.deepEqual(heads(), ['Black participants', 'Hispanic or Latino participants']);
  assert.match(p.document.querySelector('#industry-area-table caption').textContent, /^Female participants by therapeutic area/);
  p.resize('narrow');
  assert.deepEqual(heads(), ['Female participants'], 'one measure heads both tables');
  assert.match(p.text('industry-view-question'), /share of female participants/);
  p.press('industry-measure-toggle', 'imeasure', 'black_african_american');
  assert.deepEqual(heads(), ['Black participants']);
  p.resize('phone');
  assert.equal(heads().length, 0);
  assert.match(p.text('industry-view-sponsors'), /Average share of Black participants, per trial/);
});

test('the area table opens on the three largest sponsors, and sponsors can be removed and added', async () => {
  const p = await industryPage();
  const shown = () => p.el('industry-picked').querySelectorAll('li').map((li) => li.querySelector('button').dataset.indRemove);
  const [first, second, third] = published.companies, add = p.el('industry-add');
  assert.deepEqual(shown(), [first, second, third]);
  assert.equal(p.address(), '#industry', 'the link names nothing the tab opens with');
  p.el('industry-picked').querySelector('button').click();
  assert.deepEqual(shown(), [second, third]);
  assert.equal(p.document.activeElement.dataset.indRemove, second, 'the focus moves to the next sponsor');
  assert.match(p.text('industry-add-status'), / removed\.$/);
  p.el('industry-picked').querySelector('button').click();
  p.el('industry-picked').querySelector('button').click();
  assert.deepEqual(shown(), []);
  assert.equal(p.address(), '#industry?sponsor=', 'an empty table is a choice the link keeps');
  assert.equal(p.document.activeElement.id, 'industry-add-summary');
  // The names wait until the menu opens; Enter, a pick from the list and leaving the box all add.
  assert.equal(p.el('industry-add-list').children.length, 0);
  p.el('industry-add-summary').click();
  assert.equal(p.el('industry-add-list').children.length, published.companies.length);
  assert.equal(p.document.activeElement, add);
  add.value = first.toLowerCase();
  add.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.deepEqual(shown(), [first]);
  assert.equal(add.value, '');
  add.value = second;
  add.dispatchEvent({ type: 'input', inputType: 'insertReplacementText' });
  assert.deepEqual(shown(), [first, second]);
  add.value = second;
  p.choose('industry-add', second);
  assert.deepEqual(shown(), [first, second]);
  assert.match(p.text('industry-add-status'), /is already in the table\.$/);
  p.choose('industry-add', 'no sponsor has this name');
  assert.match(p.text('industry-add-status'), /^No single sponsor matches\./);
  assert.equal(add.value, 'no sponsor has this name', 'the reader can correct it');
  p.choose('industry-add', third);
  assert.equal(p.address(), '#industry', 'the three largest again');
});

test('on a phone the area table shows one sponsor, chosen from those with something to show', async () => {
  const p = await industryPage({ width: 'phone' });
  const select = p.el('industry-area-sponsor');
  assert.equal(select.value, published.companies[0]);
  assert.deepEqual(select.options.map((o) => o.value), [...published.companies.slice(0, 10), published.companies[10]]);
  p.choose('industry-area-sponsor', published.companies[10]);
  assert.equal(p.state('industryPicked')[0], published.companies[10]);
  assert.match(p.text('industry-area-table'), /too few|no trials|%/);
  // A link's sponsor that the list lacks stays chosen instead of showing another's name.
  const rare = published.companies[40], linked = await industryPage({ width: 'phone', hash: '#industry?sponsor=' + encodeURIComponent(rare) });
  assert.equal(linked.el('industry-area-sponsor').value, rare);
});

// ── Links ────────────────────────────────────────────────────────────────

test('a link opens the view it was copied from, and links from before still open theirs', async () => {
  const open = async (hash) => { const p = await industryPage({ hash }); return [p.state('industryView'), p.address()]; };
  const same = ['#industry', '#industry?view=heatmap', '#industry?view=trend', '#industry?role=lead', '#industry?demo=race&cat=asian', '#industry?demo=ethnicity&cat=hispanic_latino&bench=census&view=trend',
    '#industry?bench=parity&scope=all&ss=1&columns=all', '#industry?measure=female&second=hispanic_latino&sponsor=' + encodeURIComponent(published.companies[4]).replace(/%20/g, '+'),
    '#industry?demo=race&cat=white&view=sponsors'];
  const views = ['sponsors', 'heatmap', 'trend', 'sponsors', 'heatmap', 'trend', 'heatmap', 'sponsors', 'sponsors'];
  for (const [i, hash] of same.entries()) assert.deepEqual(await open(hash), [views[i], hash]);
  // The adjusted differences now sit in the sponsor comparison.
  assert.deepEqual(await open('#industry?view=forest'), ['sponsors', '#industry']);
  assert.deepEqual(await open('#industry?role=lead&view=forest'), ['sponsors', '#industry?role=lead']);
  // A value the page does not know is dropped, and a sponsor the file lacks leaves the three largest.
  assert.deepEqual(await open('#industry?view=pie&measure=age&second=male&sponsor=Nobody'), ['sponsors', '#industry']);
});

// ── Menus ────────────────────────────────────────────────────────────────

test('a menu closes on Escape, giving the focus back, and on a click or focus outside it', async () => {
  for (const width of ['wide', 'phone']) {
    const p = await industryPage({ hash: '#industry?view=heatmap', width });
    const menu = p.el('industry-condition-picker'), summary = p.el('industry-condition-summary');
    summary.click();
    assert.equal(menu.open, true);
    p.el('industry-condition-search').focus();
    assert.equal(menu.open, true, 'focus inside keeps it open');
    p.el('industry-condition-search').dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(menu.open, false);
    assert.equal(p.document.activeElement, summary);
    summary.click();
    p.el('industry-view-heatmap').click();
    // On a phone the menu lies in the page's flow and covers nothing.
    assert.equal(menu.open, width === 'phone');
  }
});

test('a menu’s search narrows its list and says when nothing matches', async () => {
  const p = await industryPage({ hash: '#industry?view=heatmap' });
  for (const [menu, query] of [['condition', 'asthma'], ['sponsor', published.companies[3].slice(0, 5).toUpperCase()]]) {
    const box = p.el(`industry-${menu}-search`), left = () => p.el(`industry-${menu}-options`).querySelectorAll('label').filter((l) => !l.hidden);
    const all = left().length;
    box.value = query;
    box.dispatchEvent({ type: 'input' });
    assert.ok(left().length >= 1 && left().length < all, menu);
    assert.ok(left().every((l) => l.querySelector('span').textContent.toLowerCase().includes(query.toLowerCase())));
    assert.equal(p.el(`industry-${menu}-no-matches`).hidden, true);
    box.value = 'zzzz';
    box.dispatchEvent({ type: 'input' });
    assert.equal(left().length, 0);
    assert.equal(p.el(`industry-${menu}-no-matches`).hidden, false);
  }
});

test('turning a page of sponsors keeps the focus on the button pressed', async () => {
  const p = await industryPage({ hash: '#industry?view=heatmap&scope=all' });
  assert.equal(p.text('industry-pager'), '', 'ten sponsors need no pages');
  p.el('industry-sp-all').click();
  const total = published.companies.length.toLocaleString('en-US'), range = () => p.text('industry-pager').match(/Sponsors (.*?) of/)[1];
  assert.match(p.text('industry-pager'), new RegExp(`Sponsors 1 to 15 of ${total}`));
  p.press('industry-pager', 'istep', '1');
  assert.equal(range(), '16 to 30');
  assert.equal(p.document.activeElement.dataset.istep, '1');
  p.press('industry-pager', 'istep', '-1');
  assert.equal(range(), '1 to 15');
  assert.equal(p.document.activeElement.dataset.istep, '1', 'Previous is off on the first page, so the focus goes to Next');
  p.press('industry-pager', 'rows', '50');
  assert.equal(range(), '1 to 50');
  assert.equal(p.document.activeElement.dataset.rows, '50');
  assert.equal(Object.keys(p.table().rows).length, 51, 'fifty sponsors and Other Industry');
});
