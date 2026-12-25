/**
 * What a study's pop-ups say (app.js studyDetailsHtml, breakdownHtml,
 * publicationsListHtml, studySitesHtml). How their fields are fetched, and
 * what stands in their place until then, is tests/study_sidecars.test.mjs's.
 *
 * What is pinned first is what the older pop-ups got wrong in the published
 * files of December 2026: a gender-titled table of women and men read "Gender:
 * Unknown" (about 1,350 trials), the race pop-up left out the participants
 * that no row of the trial's table counts (about 3,360 trials), and an
 * observational study read "Model: N/A" (about 4,600 studies). Then the words
 * for registry codes, ages, dates, sites, left-out rows and publications.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { breakdownSource, popupRows, sourceBetween } from './popup_source.mjs';

const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const fn = (sig) => sourceBetween(app, sig, '\n}\n');
const context = vm.createContext({
    window: {},
    escapeHtml: (t) => String(t ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;'),
    // The Sex and Gender tabs' parser row (app.js sgRow, with parser v2 on).
    sgActive: () => true, sgRow: (study) => study.sex_gender || null
});
vm.runInContext([
    sourceBetween(app, '// ── Study details on demand', '// ── end study details on demand'),
    breakdownSource(app),
    // The Studies table's words for a phase, an enrollment and a date.
    sourceBetween(app, '// ── The Studies table: one row for each study', '// ── end Studies table'),
    ...['pubLabel(ref, index)', 'studyHasGeography(study)', 'summaryListsLocations(study)',
        'studyReportsDimension(study, field)', 'sgDimensionReported(study, field)', 'deriveFundingSource(study)', 'getStudyPediatricStatus(study)',
        'populationFromAgeRange(study)', 'studyAges(study)', 'demographicsReported(study)', 'studyDetailsHtml(study, states)', 'reviewedEvidenceHtml(enrichment)',
        "studySitesHtml(study, detail = READY, retry = '')"].map((sig) => fn(`function ${sig}`)),
    sourceBetween(app, 'const POPULATION_WORDS = {', ';\n'),
    ...['const SPONSOR_KINDS = {', 'const SITE_PRECISION = {'].map((start) => sourceBetween(app, start, '\n};\n')),
    sourceBetween(app, 'const MASKED_PEOPLE = [', '\n];\n')
].join('\n'), context);
const call = (name, ...args) => vm.runInContext(`${name}(${args.map((a) => JSON.stringify(a)).join(', ')})`, context);

const STUDY = {
    nct_id: 'NCT00000001', brief_title: 'A study', study_type: 'INTERVENTIONAL', phase: 'PHASE3', allocation: 'NON_RANDOMIZED', intervention_model: 'SINGLE_GROUP',
    observational_model: null, intervention_model_description: null, masking: 'DOUBLE', subject_masked: true, caregiver_masked: false, investigator_masked: true,
    outcomes_assessor_masked: false, primary_purpose: 'BASIC_SCIENCE', enrollment: 1200, min_age: '18 Years', max_age: '50 Years', healthy_volunteers: false,
    pediatric_status: 'Adult Only', std_ages: ['ADULT'], race: { reported: false }, ethnicity: { reported: false }, gender: { reported: false }, sex: { reported: false },
    sex_gender: { reported_sex: false, reported_gender: false }, status: 'ACTIVE_NOT_RECRUITING', why_stopped: null, start_date: '2010-05', completion_date: '2011-11-30',
    primary_completion_date: '2011-10-01', results_date: '2013-05-08', last_update: '2013-07-02', lead_sponsor_name: 'A university', sponsor_class: 'OTHER', collaborators: [],
    primary_endpoint: 'Weight', primary_outcome_time_frame: '12 weeks', primary_outcome_description: null, secondary_outcomes: [], references: [], study_sites: [], countries: [],
    enrichment: null
};
const details = (over = {}) => {
    const states = '{ core: READY, studies_tab: READY, detail: READY }';
    return vm.runInContext(`studyDetailsHtml(${JSON.stringify({ ...STUDY, ...over })}, ${states})`, context);
};
// The value of a labeled row, tags out; undefined without the row.
const fact = (html, name) => {
    const found = new RegExp(`<dt>${name}</dt><dd>(.*?)</dd></div>`, 's').exec(html);
    return found ? found[1].replace(/<small>/g, ' | ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : undefined;
};
const race = (over) => ({ nct_id: 'NCT00000001', race: { reported: true, omb_totals: {}, raw_categories: [], ...over } });
const breakdown = (study, name = 'race') => vm.runInContext(`breakdownHtml(${JSON.stringify(study)}, '${name}', READY)`, context);

test('the details name the demographics a trial reports, not a gender count of the older parser', () => {
    // A table titled gender that lists men: sex is reported. The older parser
    // files its three men under gender "unknown".
    const men = details({ gender: { reported: true, omb_totals: { unknown_not_reported: 3 } }, sex_gender: { reported_sex: true, reported_gender: false } });
    assert.equal(fact(men, 'Demographics reported'), 'Sex');
    assert.equal(fact(men, 'Gender'), undefined);
    assert.doesNotMatch(men, /unknown/i);
    assert.equal(fact(details({ race: { reported: true }, sex_gender: { reported_sex: true, reported_gender: false } }), 'Demographics reported'), 'Race and sex');
    assert.equal(fact(details({ race: { reported: true }, ethnicity: { reported: true }, sex_gender: { reported_sex: true, reported_gender: true } }), 'Demographics reported'),
        'Race, ethnicity, sex and gender');
    assert.equal(fact(details(), 'Demographics reported'), 'None of race, ethnicity, sex or gender');
});

test('an observational study shows the model on its record, and no row for what the registry does not ask of it', () => {
    // The engine fills in "N/A" and "NONE" for these on an observational record.
    const cohort = details({ study_type: 'OBSERVATIONAL', observational_model: 'COHORT', phase: null, allocation: 'N/A', intervention_model: 'N/A', masking: 'NONE', primary_purpose: 'N/A' });
    const rows = (html) => Object.fromEntries(['Type', 'Phase', 'Allocation', 'Model', 'Masking', 'Purpose'].map((name) => [name, fact(html, name)]));
    assert.deepEqual(rows(cohort), { Type: 'Observational', Phase: undefined, Allocation: undefined, Model: 'Cohort', Masking: undefined, Purpose: undefined });
    assert.equal(fact(details({ study_type: 'OBSERVATIONAL', observational_model: null }), 'Model'), 'Not given');
    // A trial shows them all, and who is masked.
    assert.deepEqual(rows(details()), { Type: 'Interventional', Phase: '3', Allocation: 'Not randomized', Model: 'Single group',
        Masking: 'Double | Masked: participants, investigators', Purpose: 'Basic science' });
    // The registry's NA is an answer; the engine's N/A is an empty field.
    assert.equal(fact(details({ allocation: 'NA' }), 'Allocation'), 'Not applicable');
    assert.equal(fact(details({ allocation: 'N/A' }), 'Allocation'), 'Not given');
});

test('participants that no row of the trial\'s table counts have a row of their own, hatched and last', () => {
    const labels = [{ original: 'Caucasian', omb_category: 'white', confidence: 'high', count: 135 }, { original: 'Asian', omb_category: 'asian', confidence: 'high', count: 27 }];
    const html = breakdown(race({ omb_totals: { white: 135, asian: 27, unknown_not_reported: 40 }, raw_categories: labels,
        quarantined_labels: [{ original: 'Not applicable', count: 37, reason: 'unmapped_non_race_label' }, { original: 'Visit 2', count: null, reason: 'a_new_reason' }] }));
    assert.deepEqual(popupRows(html), [['White', '135', '66.8%', '“Caucasian”'], ['Asian', '27', '13.4%', ''],
        ['Unknown or Not Reported', '40', '19.8%', "In the trial's total but in none of its counted rows"]]);
    assert.match(html, /<div class="demo-row demo-absent demo-first-absent"[^>]*><span class="demo-label">Unknown or Not Reported</);
    assert.match(html, /demo-tex-hatch/);
    assert.match(html, /Shares are of the 202 participants counted in these rows\./);
    assert.match(html, /Not in the trial's table: American Indian or Alaska Native, [^.]*More than one race\./);
    // The rows left out stand below with the reason in words; a reason the page
    // does not know yet is shown in the words of its code.
    const left = html.slice(html.indexOf('Rows left out of these counts'));
    assert.match(left, /Not race categories<\/p><dl class="fact-rows"><div><dt>“Not applicable”<\/dt><dd>37<\/dd>/);
    assert.match(left, /A new reason<\/p><dl class="fact-rows"><div><dt>“Visit 2”<\/dt><dd>Not given<\/dd>/);
});

test('the older gender counts name a sex label as one, and do not call women and men missing', () => {
    const html = breakdown({ nct_id: 'NCT00000001', gender: { reported: true, omb_totals: { unknown_not_reported: 3 },
        raw_categories: [{ original: 'Male', omb_category: 'unknown_not_reported', confidence: 'high', flags: ['sex_label_in_gender_table'], count: 3 }] } }, 'gender');
    assert.match(popupRows(html)[0][3], /^“Male” \(a sex label, in a table titled gender\)$/);
    assert.doesNotMatch(html, /Not in the trial's table/);
});

test('ages, population and dates are written out', () => {
    const ages = (min_age, max_age) => call('studyAges', { min_age, max_age });
    assert.deepEqual([ages('18 Years', '50 Years'), ages('6 Months', '17 Years'), ages('18 Years', 'N/A'), ages('N/A', '1 Year'), ages(null, null), ages('18 Years', '18 Years')],
        ['18 to 50 years', '6 months to 17 years', '18 years and older', 'Up to 1 year', 'No limits stated', '18 years']);
    assert.equal(fact(details(), 'Ages'), '18 to 50 years | Adults only');
    assert.equal(fact(details(), 'Enrolled'), '1,200');
    assert.equal(fact(details(), 'Start'), 'May 2010');
    assert.equal(fact(details(), 'Completion'), '30 Nov 2011');
    // Only the primary completion date is on the record: the row says which it is.
    assert.equal(fact(details({ completion_date: null }), 'Completion'), '1 Oct 2011 | Primary completion');
    assert.equal(fact(details(), 'Status'), 'Active, not recruiting');
});

test('the publications say where they were found', () => {
    const list = (refs, few) => call('publicationsListHtml', refs, few);
    const ref = (n, source = 'clinicaltrials.gov') => ({ pmid: String(n), citation: `Paper ${n}`, source });
    assert.match(list([ref(11)]), /From the trial's ClinicalTrials\.gov record\.[\s\S]*Paper 11<small><a href="https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/11\/"[^>]*>PMID 11 on PubMed<\/a>/);
    // The engine can search PubMed for a trial whose record lists none.
    assert.match(list([ref(11, 'pubmed')]), /Found by searching PubMed for the trial's number\./);
    assert.match(list([]), /No publications linked to this study\./);
    // A paper without a number has no link.
    assert.doesNotMatch(list([{ citation: 'A paper', source: 'clinicaltrials.gov' }]), /<a /);
    // Five are shown and the rest fold; a sixth alone is not worth a fold.
    const six = list([1, 2, 3, 4, 5, 6].map((n) => ref(n)), 5), seven = list([1, 2, 3, 4, 5, 6, 7].map((n) => ref(n)), 5);
    assert.doesNotMatch(six, /<details/);
    assert.match(seven, /<summary>2 more publications<\/summary>/);
    assert.equal(seven.slice(0, seven.indexOf('<details')).match(/PMID/g).length, 5);
});

test('the sites are grouped by country, and say how closely they are placed', () => {
    const sites = (list, method, countries = []) => call('studySitesHtml', { study_sites: list, geo_identification_method: method, countries });
    const site = (country, city, zip) => ({ facility: `Clinic in ${city}`, city, state: null, zip, country });
    const two = sites([site('France', 'Paris', '75001'), site('Spain', 'Madrid', '28001'), site('France', 'Lyon', '69001')], 'High Precision (Zip)');
    assert.match(two, /3 sites in 2 countries\. Every site lists a postal code\./);
    assert.match(two, /<details class="fold" open><summary>France<span>2 sites<\/span><\/summary>[\s\S]*Clinic in Lyon<small>Lyon, 69001<\/small>[\s\S]*<summary>Spain<span>1 site<\/span>/);
    assert.match(sites([site('France', 'Paris', null)], 'Medium Precision (City)'), /1 site in 1 country\. At least one site lists its city but no postal code\./);
    // More than ten sites in several countries: the countries first, folded.
    const many = sites(Array.from({ length: 11 }, (_, i) => site(i % 2 ? 'France' : 'Spain', `City ${i}`, '1')), 'High Precision (Zip)');
    assert.doesNotMatch(many, /<details class="fold" open>/);
    assert.match(sites([], 'Low Precision (Country)', [{ country: 'France' }, { country: 'France' }, { country: 'Spain' }]), /^<p>France, Spain\. Only countries are listed\.<\/p>$/);
    assert.match(sites([], null), /No site or country is listed for this study\./);
});
