/*
 * Approval queue tab (beta): what AI models found about people in documents, for a person to approve or reject.
 *
 * app.js calls ApprovalQueue.open(el) when the tab is opened. The files come from the engine, which keeps
 * one record per document: the answers of the model that filled in the most fields.
 *   data/fda_extracted_latest.csv   FDA documents on devices
 *   data/lit_extracted_latest.csv   papers
 *   data/trials_lit_extracted.json  the pilot behind the papers on trials. The CSV does not say which file a
 *                                   record came from or which trial that paper was matched to, so both are
 *                                   looked up here. Without this file the page has no link to those papers.
 *
 * A decision is held in this page's memory and nothing reads it, which the page says. Nothing is computed
 * here but how many records something holds for.
 */
(function (root) {
    'use strict';

    const FILES = { fda: 'data/fda_extracted_latest.csv', papers: 'data/lit_extracted_latest.csv', pilot: 'data/trials_lit_extracted.json' };
    const SEXES = { female: 'Female', male: 'Male' };
    const RACES = { white: 'White', black: 'Black', asian: 'Asian', hispanic: 'Hispanic or Latino', native_american: 'American Indian or Alaska Native', other: 'Other', unknown: 'Unknown' };
    // The names that the engine gives the parts of a paper's note on income and education. The last two hold a broken answer.
    const NOTES = { income: 'Income', education: 'Education', wealth: 'Wealth', adi_area_deprivation_index: 'Area deprivation', family_size: 'Household size', value: '', page_number: '' };
    const STATES = { waiting: 'Waiting', approved: 'Approved', rejected: 'Rejected' };
    const NCT = /^NCT\d{8}$/;

    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const num = n => Number(n).toLocaleString('en-US');

    // ---------------------------------------------------------------- reading the files

    /** The rows of a CSV file by column name. Quoted cells may hold commas, line breaks and doubled quotes. */
    function rows(csv) {
        const table = [[]];
        let cell = '', quoted = false;
        const text = `${String(csv || '').replace(/^\ufeff/, '').replace(/\r?\n?$/, '')}\n`;
        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (c === '"' && quoted && text[i + 1] === '"') { cell += c; i++; }
            else if (c === '"') quoted = !quoted;
            else if (quoted || !/[,\r\n]/.test(c)) cell += c;
            else if (c !== '\r') {
                table[table.length - 1].push(cell);
                cell = '';
                if (c === '\n') table.push([]);
            }
        }
        const [head, ...body] = table.filter(row => row.length > 1);
        return body.map(row => Object.fromEntries(head.map((name, i) => [name, row[i] || ''])));
    }

    // -1 is how the engine writes a missing count. "Not Reported - though the authors note …" is no answer either.
    const empty = value => !value || /^\s*(-1|none|not reported\b.*)?\s*$/is.test(value);

    /** The counts in one cell, {"female": 12, "male": -1} in one file and "white: 52; black: 22" in the other. */
    function counts(cell, names) {
        return [...String(cell || '').matchAll(/(\w+)["']?\s*:\s*(-?\d+)/g)].filter(([, , n]) => n >= 0)
            .map(([, key, n]) => `${names[key] || key.replace(/_/g, ' ')} ${num(n)}`).join('; ');
    }

    /** What a record says about people, as { label, text, quote }. The parts of a note share one quote, so it stands under the last. */
    function answers(row) {
        const found = [];
        const add = (label, text, quote) => { if (!empty(text)) found.push({ label, text, quote: empty(quote) ? '' : quote }); };
        add('People', /^\d+$/.test(row.total_participants) && num(row.total_participants), row.total_participants_evidence);
        add('Sex', counts(row.sex, SEXES), row.sex_evidence);
        add('Race', counts(row.race || row.detailed_race_breakdown, RACES)
            // The models could answer only with whole numbers, so a percentage stands in the quote and nowhere else.
            || (/\d\s*%|%.*\d/.test(row.detailed_race_breakdown_evidence) && 'Percentages only'), row.race_evidence || row.detailed_race_breakdown_evidence);
        add('Ages the device is for', row.age_range, row.age_range_evidence);
        const noted = String(row.ses_notes || '').split(new RegExp(`(?:^|; )(${Object.keys(NOTES).join('|')}): `)).slice(1);
        const parts = noted.map((key, i) => (i % 2 ? [] : [NOTES[key], noted[i + 1]])).filter(([label, text]) => label && !empty(text));
        parts.forEach(([label, text], i) => add(label, text, i === parts.length - 1 && row.ses_indicators_evidence));
        return found;
    }

    /** The pilot's papers by the model that read them and its description of the study, which the CSV keeps. */
    function described(pilot) {
        const papers = new Map();
        for (const paper of pilot || []) {
            for (const model of Object.values(paper.models || {})) {
                const given = (model.data || {}).extracted_data || {};
                let design = (given.data || given).study_design;
                try { design = JSON.parse(design); } catch (err) { /* most are no JSON text */ }
                papers.set(`${model.model_id}|${(design && design.value) || design}`, paper);
            }
        }
        return papers;
    }

    /** The queue: one record per document, with where the document comes from and what was found in it. */
    function records(files) {
        const papers = described(files.pilot);
        const fda = rows(files.fda).map(row => ({ row, group: 'fda', title: row.device_name, tier: '' }));
        const read = rows(files.papers).map(row => {
            const paper = papers.get(`${row.model}|${row.study_title}`) || null;
            const tier = (/\d/.exec(row.tier) || [''])[0];
            // nct_id is the first number the model found in the paper, else the matched trial's. Only the first comes with a quote.
            const names = empty(row.nct_id_evidence) || !NCT.test(row.nct_id) ? '' : row.nct_id;
            const matched = paper ? paper.nct_id : names || !NCT.test(row.nct_id) ? '' : row.nct_id;
            return { row, group: !tier ? 'device' : tier === '1' ? 'listed' : 'search', title: empty(row.study_title) ? 'No description' : row.study_title, tier, paper, names, matched };
        });
        return [...fda, ...read].map((r, key) => ({ ...r, key, model: r.row.model_label || r.row.model, found: answers(r.row) }));
    }

    // ---------------------------------------------------------------- decisions and filters

    const decisions = new Map();
    let filters = {};
    let queue = null, onScreen = 0;

    const state = r => (!r.found.length ? '' : (decisions.get(r.key) || { state: 'waiting' }).state);
    const own = (all, key, name) => Object.fromEntries([...new Set(all.map(r => r[key]).filter(Boolean))].sort().map(value => [value, name(value)]));
    const FILTERS = {
        documents: { label: 'Documents', all: 'All', options: () => ({ fda: 'FDA documents', papers: 'Papers' }), of: r => (r.group === 'fda' ? 'fda' : 'papers') },
        match: { label: 'Match', all: 'Any', options: all => own(all, 'tier', tier => `Tier ${tier}`), of: r => r.tier },
        model: { label: 'Model', all: 'Any', options: all => own(all, 'model', name => name), of: r => r.model },
        decision: { label: 'Decision', all: 'Any', options: () => STATES, of: state },
    };
    const chosen = r => Object.entries(filters).every(([name, value]) => !value || FILTERS[name].of(r) === value);

    // ---------------------------------------------------------------- drawing

    /** A long description up to the last clause before `most` letters, or the last word when no clause ends there. */
    function cut(text, most) {
        if (text.length <= most) return text;
        const start = text.slice(0, most);
        const clause = Math.max(...[', ', '; ', '. '].map(stop => start.lastIndexOf(stop)));
        const kept = start.slice(0, clause > most / 2 ? clause : start.lastIndexOf(' '));
        return `${kept.lastIndexOf('(') > kept.lastIndexOf(')') ? kept.slice(0, kept.lastIndexOf('(')).trim() : kept}…`;
    }
    const title = r => cut(r.title, 130);
    const link = (url, words, name) => `<a href="${esc(url)}" target="_blank" rel="noopener"${name ? ` aria-label="${esc(`${words}: ${name}`)}"` : ''}>${esc(words)}</a>`;
    const registry = nct => link(`https://clinicaltrials.gov/study/${nct}`, nct);

    /** Where the document can be read, and the trial that a paper was matched to. */
    function source(r) {
        const { row, paper } = r;
        if (r.group === 'fda') {
            const known = /^https:\/\/www\.accessdata\.fda\.gov\/[^#\s"]*$/.test(row.source_url);
            return `<small>${esc([row.submission_number, row.panel].filter(part => !empty(part)).join(', '))}</small><small>${known ? link(row.source_url, 'FDA document (PDF)', r.title) : 'No link to the document'}</small>`;
        }
        if (r.group === 'device') return `<small>${/^10\.\d{4,9}\/[^\s"<>]+$/.test(row.doi) ? link(`https://doi.org/${row.doi}`, row.doi) : 'No link to the paper'}</small>`;
        const trial = [r.matched && `Matched to ${registry(r.matched)}`, r.names && r.names !== r.matched && `names ${registry(r.names)}`].filter(Boolean).join(', ');
        const path = String((paper && paper.local_pdf_path) || '');
        const words = `Paper (PDF${paper && paper.page_count ? `, ${num(paper.page_count)} ${paper.page_count === 1 ? 'page' : 'pages'}` : ''})`;
        return `<small>${trial}</small><small>${/^data\/[\w/-]+\.pdf$/.test(path) ? link(path, words, title(r)) : 'No link to the paper'}</small>`;
    }

    const answerLine = r => ({ label, text, quote }) => `<div>${label}: ${esc(text)}${quote ? `<small>${esc(r.model)}: &ldquo;${esc(quote)}&rdquo;</small>` : ''}</div>`;

    /** Approve and Reject, or the decision with a way back. */
    function decision(r) {
        const made = decisions.get(r.key);
        const button = (act, words, look) => `<button type="button" class="${look}" data-decide="${act}" aria-label="${esc(`${words}: ${title(r)}`)}">${words}</button>`;
        if (!made) return button('approved', 'Approve', 'outline-btn') + button('rejected', 'Reject', 'outline-btn');
        return `<span>${STATES[made.state]}${made.by ? ` by ${esc(made.by)}` : ''}, ${esc(made.at)}</span>${button('waiting', 'Undo', 'text-link')}`;
    }

    function table(name, list) {
        const heads = ['Document', 'What the model found', 'Decision'];
        return `<table class="plain-table queue-records" role="table" aria-label="${esc(name)}">
            <thead role="rowgroup"><tr role="row">${heads.map(h => `<th role="columnheader" scope="col">${h}</th>`).join('')}</tr></thead>
            <tbody role="rowgroup">${list.map(r => `<tr role="row">
                <th role="rowheader" scope="row">${esc(title(r))}${source(r)}</th>
                <td role="cell">${r.found.map(answerLine(r)).join('')}</td>
                <td role="cell"><div class="queue-decision" data-record="${r.key}">${decision(r)}</div></td>
            </tr>`).join('')}</tbody>
        </table>`;
    }

    /** The records without an answer, folded: there is nothing in them to approve. */
    function nothing(list) {
        const one = list.length === 1;
        return `<details class="fold queue-empty"><summary>${num(list.length)} ${one ? 'record holds' : 'records hold'} no answer about people</summary><div>
            <table class="plain-table queue-records" role="table" aria-label="Records without an answer">
            <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Document</th><th role="columnheader" scope="col">Read by</th></tr></thead>
            <tbody role="rowgroup">${list.map(r => `<tr role="row"><th role="rowheader" scope="row">${esc(title(r))}${source(r)}</th><td role="cell" data-label="Read by">${esc(r.model)}</td></tr>`).join('')}</tbody>
            </table></div></details>`;
    }

    const GROUPS = {
        listed: ['Papers that the trial&rsquo;s own record lists', () => ''],
        fda: ['FDA documents', list => (list.some(r => r.found.some(a => a.label.startsWith('Ages'))) ? 'An age range here is the one the device is for. It does not say who took part in a study.' : '')],
        search: ['Papers from an approximate search', list => (list.every(r => !r.matched || r.names !== r.matched) ? 'These papers do not name the trial they were matched to. Check first whether the paper is about that trial.' : '')],
        device: ['Papers on AI devices', () => ''],
    };

    /** The records that the filters leave, under where their documents come from. */
    function list(all) {
        const left = all.filter(chosen);
        onScreen = left.filter(r => r.found.length).length;
        const parts = Object.entries(GROUPS).map(([group, [name, limit]]) => {
            const mine = left.filter(r => r.group === group && r.found.length);
            return mine.length ? `<section class="tab-section"><h3>${name}</h3>${limit(mine) && `<p class="tab-lead">${limit(mine)}</p>`}${table(name.replace('&rsquo;', '’'), mine)}</section>` : '';
        });
        const rest = left.filter(r => !r.found.length);
        if (rest.length) parts.push(nothing(rest));
        return parts.join('') || '<p class="tab-section">No record matches these filters.</p>';
    }

    /** "9 waiting, 1 approved, 1 rejected", and how many of them are on the page when a filter is set. */
    function tally(all) {
        const open = all.filter(r => r.found.length);
        const of = Object.keys(STATES).map(key => `${num(open.filter(r => state(r) === key).length)} ${key}`).join(', ');
        return `${of}${Object.values(filters).some(Boolean) ? `. Showing ${num(onScreen)} of the ${num(open.length)}` : ''}`;
    }

    function headline(all) {
        const n = all.filter(r => r.found.length).length;
        if (!all.length) return 'The queue is empty';
        if (!n) return `None of the ${num(all.length)} records holds an answer to check`;
        if (n === all.length) return n === 1 ? 'The one record holds an answer to check' : `All ${num(n)} records hold an answer to check`;
        return `${num(n)} of the ${num(all.length)} records ${n === 1 ? 'holds' : 'hold'} an answer to check`;
    }

    const controls = all => `<div class="queue-controls">${Object.entries(FILTERS).map(([name, f]) =>
        `<label>${f.label} <select class="text-field" data-filter="${name}"><option value="">${f.all}</option>${Object.entries(f.options(all)).map(([value, words]) => `<option value="${esc(value)}">${esc(words)}</option>`).join('')}</select></label>`).join('')}
        <label>Reviewer <input type="text" class="text-field" data-reviewer autocomplete="off" maxlength="40"></label></div>`;

    function notes(all) {
        const tiers = ['1', '2', '3'].map(tier => num(all.filter(r => r.tier === tier).length));
        const rows = [
            ['One model per document', 'Several models read each document. The queue holds the answers of the one that filled in the most fields. The others&rsquo; answers are on the two extraction tabs, except for the papers on AI devices.'],
            ['Race counts', 'The files list Hispanic or Latino people beside the races, so the counts can add up to more than the people in the study. Other holds Pacific Islander and more than one race.'],
            ['Match', `Tier 1: the trial&rsquo;s own record lists the paper (${tiers[0]}). Tiers 2 and 3: an approximate search found it (${tiers[1]} and ${tiers[2]}).`],
            ['Income and education', 'The files also mark these as reported or not, going by words in the quotes. A mark can be wrong, so this page shows only what the model wrote.'],
        ];
        return `<dl class="labeled-notes">${rows.map(([term, words]) => `<div><dt>${term}</dt><dd>${words}</dd></div>`).join('')}</dl>`;
    }

    /** The whole tab, for the files as they were read: two CSV texts and the pilot's papers. */
    function view(files) {
        const all = queue = records(files);
        decisions.clear();
        filters = {};
        return `
            <div class="tab-title"><h2>Approval queue</h2><p>Beta: ${num(all.length)} ${all.length === 1 ? 'document' : 'documents'} read by AI models</p></div>
            <h3 class="tab-headline">${headline(all)}</h3>
            <p class="tab-lead">A record is what one AI model found about people in one document. Compare each answer with its document, then approve or reject the record. Decisions are lost when the page is reloaded, and nothing else on this site uses them.</p>
            ${all.length ? `${controls(all)}<p class="tab-note" role="status" data-tally>${tally(all)}</p><div data-list>${list(all)}</div>
            <section class="tab-section"><h3>About the queue</h3>${notes(all)}</section>` : ''}`;
    }

    // ---------------------------------------------------------------- the page

    async function read(url) {
        const response = await fetch(url, { cache: 'no-cache' });
        if (!response.ok) throw new Error(`${url}: ${response.status}`);
        return response;
    }

    /** Draws the tab once, so that decisions outlast a visit to another tab. After a failure, the next visit tries again. */
    async function open(el) {
        if (!el || el.dataset.queue) return;
        el.dataset.queue = 'loading';
        try {
            const text = url => read(url).then(r => r.text());
            const [fda, papers, pilot] = await Promise.all([text(FILES.fda), text(FILES.papers), read(FILES.pilot).then(r => r.json()).catch(() => null)]);
            el.innerHTML = view({ fda, papers, pilot });
            el.onclick = event => decide(el, event);
            el.onchange = event => filter(el, event);
            el.dataset.queue = 'drawn';
        } catch (err) {
            delete el.dataset.queue;
            el.innerHTML = '<div class="tab-title"><h2>Approval queue</h2><p>Beta</p></div><p class="tab-lead" role="alert">The queue&rsquo;s files did not load. Open this tab again to retry.</p>';
        }
    }

    const count = el => { el.querySelector('[data-tally]').textContent = tally(queue); };

    /** A decided record stays where it is until a filter changes, so that nothing moves under the reader's hand. */
    function decide(el, event) {
        const button = event.target.closest('[data-decide]');
        if (!button) return;
        const cell = button.closest('[data-record]'), r = queue[cell.dataset.record];
        if (button.dataset.decide === 'waiting') decisions.delete(r.key);
        else decisions.set(r.key, { state: button.dataset.decide, by: el.querySelector('[data-reviewer]').value.trim(), at: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) });
        cell.innerHTML = decision(r);
        cell.querySelector('button').focus();
        count(el);
    }

    function filter(el, event) {
        const { filter: name } = event.target.dataset;
        if (!name) return;
        filters[name] = event.target.value;
        el.querySelector('[data-list]').innerHTML = list(queue);
        count(el);
    }

    root.ApprovalQueue = { open, view, rows, records };
})(typeof window !== 'undefined' ? window : globalThis);
