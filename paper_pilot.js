/*
 * Paper data extraction tab (beta): the pilot in which three models each read the same published
 * papers, to find what a paper adds to its trial's ClinicalTrials.gov record.
 *
 * app.js calls PaperPilot.open(el, site) when the tab is opened. The files come from the engine:
 *   data/trials_lit_extracted.json      the papers, the trial each was matched to, each model's answer
 *   data/trials_lit_token_metrics.json  the tokens each model read and wrote
 * site.study(nct) is the registry record this site has loaded, or null: a phone loads none.
 *
 * A comparison means something only when the paper is about the trial. So a paper is compared with the
 * record only when a model found the trial's own number in it (associated_nct_ids); the others are listed
 * with what they are about. Nothing is computed here but how many papers something holds for.
 */
(function (root) {
    'use strict';

    const FILES = { papers: 'data/trials_lit_extracted.json', tokens: 'data/trials_lit_token_metrics.json' };

    // Each answer that is compared: where it stands, its label, and the same thing in the registry record, under
    // the names that the weekly export gives it. A group the record does not report holds zeros there, so
    // `reported` is asked first. The last fields have nothing beside them: this site does not load those.
    const total = (group, key, totals) => r => (r[group] && r[group].reported ? (r[group][totals] || {})[key] : null);
    const FIELDS = [
        ['total_participants', 'People', r => r.enrollment],
        ['sex.female', 'Female', total('sex', 'female', 'totals')],
        ['sex.male', 'Male', total('sex', 'male', 'totals')],
        ['sex.unknown', 'Sex unknown', total('sex', 'unknown', 'totals')],
        ['race_nih_omb.american_indian_or_alaska_native', 'American Indian or Alaska Native', total('race', 'american_indian_alaska_native', 'omb_totals')],
        ['race_nih_omb.asian', 'Asian', total('race', 'asian', 'omb_totals')],
        ['race_nih_omb.black_or_african_american', 'Black or African American', total('race', 'black_african_american', 'omb_totals')],
        ['race_nih_omb.native_hawaiian_or_other_pacific_islander', 'Native Hawaiian or Other Pacific Islander', total('race', 'native_hawaiian_pacific_islander', 'omb_totals')],
        ['race_nih_omb.white', 'White', total('race', 'white', 'omb_totals')],
        ['race_nih_omb.more_than_one_race', 'More than one race', total('race', 'more_than_one_race', 'omb_totals')],
        ['race_nih_omb.unknown', 'Race unknown', total('race', 'unknown_not_reported', 'omb_totals')],
        ['ethnicity.hispanic_or_latino', 'Hispanic or Latino', total('ethnicity', 'hispanic_latino', 'omb_totals')],
        ['ethnicity.not_hispanic_or_latino', 'Not Hispanic or Latino', total('ethnicity', 'not_hispanic_latino', 'omb_totals')],
        ['ethnicity.unknown', 'Ethnicity unknown', total('ethnicity', 'unknown_not_reported', 'omb_totals')],
        ['geography.countries', 'Countries', r => (r.countries || []).map(c => (c && c.country) || c)],
        ['geography.total_sites', 'Sites', r => (r.study_sites || []).length || null],
        ['gender.woman', 'Women'], ['gender.man', 'Men'], ['gender.non_binary', 'Non-binary'], ['gender.transgender', 'Transgender'],
        ['gender.other', 'Another gender'], ['gender.unknown', 'Gender unknown'],
        ['age', 'Age'], ['socioeconomic_status.education', 'Education'], ['socioeconomic_status.income', 'Income'],
        ['socioeconomic_status.wealth', 'Wealth'], ['socioeconomic_status.adi_area_deprivation_index', 'Area deprivation'],
        ['socioeconomic_status.family_size', 'Household size'],
        ['disability_and_functional_limitations', 'Disability'], ['religion', 'Religion'],
    ];
    const GROUPS = { sex: 'sex', race_nih_omb: 'race', ethnicity: 'ethnicity', gender: 'gender', geography: 'places', socioeconomic_status: 'income and education' };

    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const num = n => Number(n).toLocaleString('en-US');
    const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
    const list = words => (words.length < 3 ? words.join(' and ') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
    const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
    const word = n => WORDS[n] || num(n);
    const capital = words => words.charAt(0).toUpperCase() + words.slice(1);

    // ---------------------------------------------------------------- reading an answer

    // "Not Reported; the authors note …" is no answer either.
    const empty = value => value == null || value === '' || value === -1 || (Array.isArray(value) && !value.length)
        || (typeof value === 'string' && /^\s*not reported\b/i.test(value));

    /** One model's answer. Some came back broken: written out as text, which may not read, or one level too deep (one field, or all of them). */
    function answer(model) {
        let given = ((model && model.data) || {}).extracted_data || {};
        if (given.data && Object.keys(given).length === 1) given = given.data;
        const data = {}, broken = [];
        for (const [key, value] of Object.entries(given)) {
            const deeper = value && value.value;
            data[key] = deeper && typeof deeper === 'object' && !Array.isArray(deeper) ? deeper : value;
            if (typeof value !== 'string' || key.endsWith('_evidence') || empty(value)) continue;
            try { data[key] = JSON.parse(value); } catch (err) { data[key] = null; broken.push(key); }
        }
        return { name: (model && model.label) || '', data, broken };
    }

    /** What one answer says at a path: its value (null when it says nothing), with the words and the page it came from. */
    function said(data, path) {
        const [group, part] = path.split('.');
        const holder = part ? data[group] : data, key = part || group;
        const leaf = holder && typeof holder === 'object' ? holder[key] : null;
        const { value, exact_quote: quote, page_number: page } = leaf && typeof leaf === 'object' && !Array.isArray(leaf) ? leaf : { value: leaf };
        return { value: empty(value) ? null : value, quote: quote || '', note: (holder && holder[`${key}_evidence`]) || '', page: page || 0 };
    }

    /** Two values are the same when only capitals, the kind of dash or apostrophe, spaces or the order of a list differ. */
    const plain = value => [].concat(value).map(v => String(v).toLowerCase().replace(/[‐-―−]/g, '-').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim()).sort().join('|');
    const shown = value => (typeof value === 'number' ? num(value) : [].concat(value).join(', '));

    const fuller = (a, b) => a && (!b || a.split(' ').length > b.split(' ').length);

    /**
     * One field over all models: each value once, with the models that gave it and one of their quotes and
     * notes (some lost the spaces between the words, so the ones with the most words are kept). A model could
     * answer a count only with a whole number, so a percentage stands in its note or quote and nowhere else.
     */
    function field([path, label, inRecord], answers, record) {
        const values = new Map();
        let percent = null;
        for (const { name, data } of answers) {
            const s = said(data, path);
            if (s.value !== null) {
                const key = plain(s.value);
                if (!values.has(key)) values.set(key, { key, value: s.value, models: [], quote: '', note: '', page: s.page });
                const same = values.get(key);
                same.models.push(name);
                if (fuller(s.quote, same.quote)) Object.assign(same, { quote: s.quote, page: s.page });
                if (fuller(s.note, same.note)) same.note = s.note;
            } else {
                const words = [s.note, s.quote].find(w => /\d\s*%|%.*\d/.test(w));
                if (words && (!percent || (s.page && !percent.page))) percent = { [words === s.quote ? 'quote' : 'note']: words, page: s.page, models: [name] };
            }
        }
        const held = record && inRecord ? inRecord(record) : null;
        return { path, label, values: [...values.values()], percent: values.size ? null : percent, record: empty(held) ? null : held, compared: Boolean(inRecord) };
    }

    const NCT = /^NCT\d{8}$/;

    /** One paper: whether it names its trial, what each field says, and the registry's record when it is loaded. */
    function paper(record, study) {
        const answers = Object.values(record.models || {}).map(answer);
        const numbers = [...new Set(answers.flatMap(a => [].concat(said(a.data, 'associated_nct_ids').value || [])).map(n => String(n).trim().toUpperCase()))].filter(n => NCT.test(n));
        const held = (study && study(record.nct_id)) || null;
        const known = held || { enrollment: (record.metadata || {}).ctgov_total_participants };
        return {
            record, answers, held,
            names: numbers.includes(record.nct_id),
            others: numbers.filter(n => n !== record.nct_id),
            fields: FIELDS.map(f => field(f, answers, known)),
            design: answers.map(a => said(a.data, 'study_design').value).filter(d => typeof d === 'string').sort((a, b) => a.length - b.length)[0] || '',
        };
    }

    const groupOf = path => path.split('.')[0];

    /** What a paper gives for one group of fields: counts, percentages only, or nothing. */
    function state(p, group) {
        const fields = p.fields.filter(f => groupOf(f.path) === group);
        if (fields.some(f => f.values.length > 1)) return 'Models disagree';
        if (fields.some(f => f.values.length)) return 'Counts';
        return fields.some(f => f.percent) ? 'Percentages only' : 'Nothing found';
    }

    // ---------------------------------------------------------------- drawing

    /** A long text up to the last clause before `most` letters, or the last word when no clause ends there. */
    function cut(text, most) {
        if (text.length <= most) return text;
        const start = text.slice(0, most);
        const clause = Math.max(...[', ', '; ', '. '].map(stop => start.lastIndexOf(stop)));
        const kept = start.slice(0, clause > most / 2 ? clause : start.lastIndexOf(' '));
        return `${kept.lastIndexOf('(') > kept.lastIndexOf(')') ? kept.slice(0, kept.lastIndexOf('(')).trim() : kept}…`;
    }
    const registry = nct => (NCT.test(nct) ? `<a href="https://clinicaltrials.gov/study/${nct}" target="_blank" rel="noopener">${nct}</a>` : esc(nct || 'No number'));
    const area = p => (p.record.metadata || {}).condition || '';
    const heldTitle = p => (p.held && (p.held.brief_title || p.held.official_title)) || '';
    const title = p => heldTitle(p) || p.record.nct_id || '';

    function pdf(p) {
        const path = String(p.record.local_pdf_path || '');
        const words = `Paper (PDF${p.record.page_count ? `, ${plural(p.record.page_count, 'page', 'pages')}` : ''})`;
        if (!/^data\/[\w/-]+\.pdf$/.test(path)) return 'The paper is not on this site';
        return `<a href="${path}" target="_blank" rel="noopener" aria-label="${esc(`${words}, matched to ${title(p)}`)}">${words}</a>`;
    }

    /** The trial: its title from the record when that is loaded, else its number and therapeutic area. */
    const trial = p => (heldTitle(p) ? esc(heldTitle(p)) : `${registry(p.record.nct_id)}${area(p) ? `<small>${esc(area(p))}</small>` : ''}`);
    const number = p => (heldTitle(p) ? registry(p.record.nct_id) : '');

    const who = (models, n) => (models.length === n && n > 1 ? `All ${word(n)} models` : list(models));

    /** Confirm and Deny for one value, or the decision a curator has made. */
    function decision(slug, path, what) {
        const made = site.decision && site.decision(slug, path);
        if (made) return `<span tabindex="-1">${made.status === 'confirmed' ? 'Confirmed' : 'Denied'} by ${esc(made.curator)}</span>`;
        return ['Confirm', 'Deny'].map(act => `<button type="button" class="text-link" data-decide="${act.toLowerCase()}" aria-label="${act}: ${esc(what)}">${act}</button>`).join('');
    }
    let site = {};

    /** The values for one field, each with its source. A note is shown where it explains something: a percentage, or models that disagree. */
    function valueCell(f, p) {
        const differ = state(p, groupOf(f.path)) === 'Models disagree';
        const source = ({ models, page, quote, note }) => {
            const noted = note && (f.percent || (differ && plain(note) !== plain(quote)));
            return `<small>${esc(who(models, p.answers.length))}${page ? `, page ${num(page)}` : ''}${quote ? `: &ldquo;${esc(quote)}&rdquo;` : ''}</small>${noted ? `<small>Note: ${esc(note)}</small>` : ''}`;
        };
        if (f.percent) return `<div>Percentages only${source(f.percent)}</div>`;
        if (!f.values.length) return '<div>Nothing found</div>';
        return f.values.map(v => {
            const same = f.record !== null && plain(f.record) === v.key;
            const path = `${f.path}=${v.key}`;
            const right = same ? '<span class="paper-decision">Same as the record</span>'
                : site.confirm ? `<span class="paper-decision" data-path="${esc(path)}" data-what="${esc(`${f.label}, ${shown(v.value)}`)}">${decision(slug(p), path, `${f.label}, ${shown(v.value)}`)}</span>` : '';
            return `<div>${esc(shown(v.value))}${source(v)}${right}</div>`;
        }).join('');
    }

    const slug = p => String(p.record.local_pdf_path || p.record.identifier || '').split('/').pop();

    /** Every field that the paper or the record says something about, side by side. */
    function comparison(p) {
        const fields = p.fields.filter(f => f.values.length || f.percent || (p.held && f.record));
        const recordCell = f => (f.record !== null ? esc(shown(f.record)) : f.compared ? 'Not in the record' : 'Not loaded on this site');
        const heads = ['Field', ...(p.held ? ['Registry record'] : []), 'Paper'];
        const broken = p.answers.map(a => [a.name, a.broken.filter(key => GROUPS[key]).map(key => GROUPS[key])]).filter(([, groups]) => groups.length);
        return `<p>${esc(cut(p.design, 250))}${p.others.length ? ` It also names ${list(p.others.map(registry))}.` : ''}</p>
            ${p.held ? '' : '<p class="tab-note">The trial&rsquo;s registry record is not loaded here, so only the paper&rsquo;s side is shown.</p>'}
            ${broken.map(([name, groups]) => `<p class="tab-note">${esc(name)}&rsquo;s answer on ${list(groups)} came back broken.</p>`).join('')}
            <table class="plain-table paper-fields" role="table" aria-label="Field by field: ${esc(title(p))}" data-paper="${esc(slug(p))}">
            <thead role="rowgroup"><tr role="row">${heads.map(h => `<th role="columnheader" scope="col">${h}</th>`).join('')}</tr></thead>
            <tbody role="rowgroup">${fields.map(f => `<tr role="row"><th role="rowheader" scope="row">${esc(f.label)}</th>
                ${p.held ? `<td role="cell" data-label="Registry record">${recordCell(f)}</td>` : ''}<td role="cell" data-label="Paper">${valueCell(f, p)}</td></tr>`).join('')}</tbody>
            </table>`;
    }

    function peopleCell(p) {
        const f = p.fields[0];
        const known = f.record !== null ? `<small>${num(f.record)} in the registry</small>` : '';
        return `${f.values.length ? esc(f.values.map(v => shown(v.value)).join(' or ')) : 'Nothing found'}${known}`;
    }

    function groupCell(p, group, inRecord) {
        const what = state(p, group);
        const missing = what !== 'Nothing found' && p.held && !(p.held[inRecord] && p.held[inRecord].reported);
        return `${what}${missing ? '<small>Not in the registry</small>' : ''}`;
    }

    function namedTable(papers) {
        const heads = ['Trial and paper', 'People in the paper', 'Sex', 'Race', 'Ethnicity'];
        const cells = p => [peopleCell(p), groupCell(p, 'sex', 'sex'), groupCell(p, 'race_nih_omb', 'race'), groupCell(p, 'ethnicity', 'ethnicity')];
        return `<table class="plain-table paper-pilot" role="table" aria-label="The papers that name their trial, and what they say about who took part">
            <thead role="rowgroup"><tr role="row">${heads.map(h => `<th role="columnheader" scope="col">${h}</th>`).join('')}</tr></thead>
            <tbody role="rowgroup">${papers.map(p => `<tr role="row">
                <th role="rowheader" scope="row">${trial(p)}<small>${esc(cut(p.design, 130))}</small><small class="paper-links">${number(p)} ${pdf(p)}</small></th>
                ${cells(p).map((cell, i) => `<td role="cell" data-label="${heads[i + 1]}">${cell}</td>`).join('')}
            </tr><tr role="row"><td role="cell" colspan="5"><details class="fold"><summary>Compare field by field</summary><div>${comparison(p)}</div></details></td></tr>`).join('')}</tbody>
        </table>`;
    }

    /** The papers that do not name their trial, under the trial each was matched to. */
    function otherTable(papers) {
        const trials = new Map();
        for (const p of papers) trials.set(p.record.nct_id, [...(trials.get(p.record.nct_id) || []), p]);
        const about = p => `<div>${p.design ? esc(cut(p.design, 250)) : 'No model described it.'} <span>${pdf(p)}${p.others.length ? `, names ${list(p.others.map(registry))} instead` : ''}</span></div>`;
        return `<table class="plain-table paper-others" role="table" aria-label="The papers that do not name their trial">
            <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Trial</th><th role="columnheader" scope="col">Papers matched to it, as a model described them</th></tr></thead>
            <tbody role="rowgroup">${[...trials.values()].map(own => `<tr role="row"><th role="rowheader" scope="row">${trial(own[0])}${number(own[0]) && `<small>${number(own[0])}</small>`}</th><td role="cell">${own.map(about).join('')}</td></tr>`).join('')}</tbody>
        </table>`;
    }

    const tier = p => (/^tier (\d)/i.exec(p.record.tier || '') || [])[1];

    function headline(papers, named) {
        const all = num(papers.length);
        if (named.length === papers.length) return papers.length === 1 ? 'The one paper names the trial it was matched to' : `All ${all} papers name the trial they were matched to`;
        if (!named.length) return `None of the ${all} papers names the trial it was matched to`;
        const words = named.length === 1 ? 'names the trial it was matched to' : 'name the trial they were matched to';
        return `${named.length * 2 < papers.length ? 'Only ' : ''}${num(named.length)} of the ${all} papers ${words}`;
    }

    function lead(papers, named, others) {
        const models = new Set(papers.flatMap(p => p.answers.map(a => a.name))).size;
        const start = `${capital(word(models))} AI ${models === 1 ? 'model' : 'models'} read published papers, to find what they add to a trial&rsquo;s ClinicalTrials.gov record.`;
        if (!others.length) return start;
        // Tier 1 is the engine's name for a paper that the trial's own record lists; tiers 2 and 3 come from its fuzzy search.
        const listed = named.length && named.every(p => tier(p) === '1') && others.every(p => tier(p) > 1);
        const rest = `${others.length === 1 ? 'its' : 'their'} numbers cannot be compared with the trial&rsquo;s.`;
        return `${start} ${listed ? `${capital(word(named.length))} of these papers ${named.length === 1 ? 'is' : 'are'} listed on that record. The other ${word(others.length)} came from an approximate search, and ${rest}`
            : `Where a paper does not name the trial, its numbers cannot be compared with the trial&rsquo;s.`}`;
    }

    /** "One gives race and ethnicity as counts, two only as percentages and two not at all." */
    function raceLine(papers) {
        const kinds = p => state(p, 'race_nih_omb').replace('Models disagree', 'Counts');
        const both = papers.every(p => kinds(p) === state(p, 'ethnicity').replace('Models disagree', 'Counts'));
        const what = `race${both ? ' and ethnicity' : ''}`;
        const parts = [['Counts', 'as counts'], ['Percentages only', 'only as percentages'], ['Nothing found', 'not at all']]
            .map(([kind, words]) => [papers.filter(p => kinds(p) === kind).length, words]).filter(([n]) => n);
        if (parts.length === 1 && parts[0][1] === 'not at all') return `None of them gives ${what}.`;
        return `${list(parts.map(([n, words], i) => (i ? `${word(n)} ${words}` : `${capital(word(n))} ${n === 1 ? 'gives' : 'give'} ${what} ${words}`)))}.`;
    }

    function notes(papers, tokens) {
        const used = Object.values((tokens && tokens.per_model) || {}).filter(m => m.total_input_tokens);
        const tiers = ['1', '2', '3'].map(t => papers.filter(p => tier(p) === t).length);
        const rows = [
            ['The question', 'How many people took part, where, and their sex, gender, race, ethnicity, age, disability, religion, education, income, wealth and household size. Each answer had to come with a quote and a page number.'],
            ['Percentages', 'A model could answer only with whole numbers, so a percentage was saved as &ldquo;Not Reported&rdquo;. The percentages here come from the quotes and notes beside the answers.'],
            ['How papers were matched', `Tier 1: the trial&rsquo;s own record lists the paper (${num(tiers[0])}). Tiers 2 and 3: an approximate search found it (${num(tiers[1])} and ${num(tiers[2])}).`],
            ['Broken answers', 'An answer marked broken came back in a form that cannot be read. It counts as neither a value nor an empty answer.'],
        ];
        if (used.length) rows.push(['Tokens', used.map(m => `${esc(m.label)} read ${num(m.total_input_tokens)} and wrote ${num(m.total_output_tokens)}.`).join(' ')]);
        rows.push(['Where the answers go', 'To the Approval Queue. Nothing else on this site uses them. A curator&rsquo;s Confirm or Deny on this tab is kept only until the browser tab is closed.']);
        return `<dl class="labeled-notes">${rows.map(([term, words]) => `<div><dt>${term}</dt><dd>${words}</dd></div>`).join('')}</dl>`;
    }

    /** The whole tab. `given` is what app.js passes to open: study, decision, confirm and deny. */
    function view(files, given) {
        site = given || {};
        const papers = files.papers.map(record => paper(record, site.study));
        const named = papers.filter(p => p.names), others = papers.filter(p => !p.names);
        const count = n => (n === 1 ? 'one paper says' : `${word(n)} papers say`);
        return `
            <div class="tab-title"><h2>Paper data extraction</h2><p>Beta: a pilot on ${plural(papers.length, 'paper', 'papers')}</p></div>
            <h3 class="tab-headline">${headline(papers, named)}</h3>
            <p class="tab-lead">${lead(papers, named, others)}</p>
            ${named.length ? `<section class="tab-section"><h3>What the ${count(named.length)} about who took part</h3><p class="tab-lead">${raceLine(named)}</p>${namedTable(named)}</section>` : ''}
            ${others.length ? `<section class="tab-section"><h3>The ${others.length === 1 ? 'paper that does not name its trial' : `${word(others.length)} that do not name their trial`}</h3>${otherTable(others)}</section>` : ''}
            <section class="tab-section"><h3>About the pilot</h3>${notes(papers, files.tokens)}</section>`;
    }

    // ---------------------------------------------------------------- the page

    async function read(url) {
        const response = await fetch(url, { cache: 'no-cache' });
        if (!response.ok) throw new Error(`${url}: ${response.status}`);
        return response.json();
    }

    let files = null, records = null, loading = false;

    /** Draws the tab, and again only when the site has loaded other records. After a failure, the next visit tries again. */
    async function open(el, given = {}) {
        if (!el || loading || (files && records === given.records)) return;
        loading = true;
        try {
            files = files || { papers: await read(FILES.papers), tokens: await read(FILES.tokens).catch(() => null) };
            records = given.records;
            el.innerHTML = view(files, given);
            el.onclick = decide;
        } catch (err) {
            files = null;
            el.innerHTML = '<div class="tab-title"><h2>Paper data extraction</h2><p>Beta</p></div><p class="tab-lead" role="alert">The pilot&rsquo;s answers did not load. Open this tab again to retry.</p>';
        } finally {
            loading = false;
        }
    }

    async function decide(event) {
        const button = event.target.closest('button[data-decide]');
        if (!button) return;
        const cell = button.closest('[data-path]');
        await site[button.dataset.decide](button.closest('[data-paper]').dataset.paper, cell.dataset.path);
        const made = cell.querySelector('span');
        if (made) made.focus();
    }

    /** Shows the decisions as they now stand. app.js calls it after each one; everything else on the page stays as it is. */
    function decided(el) {
        for (const cell of el.querySelectorAll('[data-path]')) {
            cell.innerHTML = decision(cell.closest('[data-paper]').dataset.paper, cell.dataset.path, cell.dataset.what);
        }
    }

    root.PaperPilot = { open, view, paper, state, answer, decided };
})(typeof window !== 'undefined' ? window : globalThis);
