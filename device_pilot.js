/*
 * AI demographic extraction tab (beta): the pilot in which three models each read one FDA document
 * per device and were asked who took part in its study.
 *
 * app.js calls DevicePilot.open(el) when the tab is opened. The files come from the engine:
 *   data/fda_demographics_extracted.json  the document's address, and what each model answered
 *   data/fda_token_metrics.json           the tokens each model read and wrote
 *   data/lit_ses_extracted.json           the papers read in the same pilot
 *   data/devices/documents.json           what kind of document stands at each address, and whether
 *                                         that kind describes a study (the device-linkage build)
 *
 * An empty answer is only as good as the document behind it, so the tab first says what was read.
 * It says "nothing" of the document, never of the device. Nothing is computed here but how many of
 * the pilot's devices, papers and models something holds for.
 */
(function (root) {
    'use strict';

    const FILES = {
        answers: 'data/fda_demographics_extracted.json',
        documents: 'data/devices/documents.json',
        tokens: 'data/fda_token_metrics.json',
        papers: 'data/lit_ses_extracted.json',
    };
    // The kinds of document in the device-linkage build, one and several. A kind that is missing here keeps FDA's own label.
    const KINDS = {
        granting_letter: ['Granting letter', 'granting letters'], decision_summary: ['Decision summary', 'decision summaries'],
        '510k_summary': ['510(k) summary', '510(k) summaries'], '510k_statement': ['510(k) statement', '510(k) statements'],
        summary_of_safety_and_effectiveness: ['Safety and effectiveness summary', 'safety and effectiveness summaries'], labeling: ['Labeling', 'labeling'],
    };
    // What an answer can say about people. This pilot asked for all of them but the participants' ages and
    // disability, so those two are absent from its file. The company, the device's name and its panel, which
    // the models also copied out, stand in FDA's own list.
    const PEOPLE = [
        ['total_participants', 'People'], ['age', 'Their ages'], ['target_patient_age_range', 'Ages the device is for'],
        ['sex', 'Sex'], ['gender', 'Gender'], ['race_nih_omb', 'Race'], ['ethnicity', 'Ethnicity'], ['geography', 'Places'],
        ['socioeconomic_status', 'Income and education'], ['disability_and_functional_limitations', 'Disability'],
    ];

    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const num = n => Number(n).toLocaleString('en-US');
    const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
    const list = words => (words.length < 3 ? words.join(' and ') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
    const small = words => words.charAt(0).toLowerCase() + words.slice(1);

    // FDA's list writes 11/17/14; the build writes 2026-04-16. Anything else is no date.
    function dateText(raw, long) {
        const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(String(raw || '').trim());
        const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(raw || ''));
        const [y, m, d] = us ? [us[3].length === 4 ? us[3] : (us[3] >= 90 ? '19' : '20') + us[3], us[1], us[2]] : iso ? iso.slice(1) : [];
        return MONTHS[m - 1] ? `${+d} ${long ? MONTHS[m - 1] : MONTHS[m - 1].slice(0, 3)} ${y}` : null;
    }
    const link = (url, text, name) => (/^https:\/\/www\.accessdata\.fda\.gov\/[^#\s"]*$/.test(String(url || ''))
        ? `<a href="${esc(url)}" target="_blank" rel="noopener"${name ? ` aria-label="${esc(name)}"` : ''}>${esc(text)}</a>` : esc(text));

    // ---------------------------------------------------------------- reading an answer

    const EMPTY = value => value == null || value === '' || value === -1 || (Array.isArray(value) && !value.length)
        || (typeof value === 'string' && value.trim().toLowerCase() === 'not reported');

    /** What one field says, as { text, page }, or null when it says nothing. Groups are joined: "female 12, male 9". */
    function said(field) {
        if (field === null || typeof field !== 'object' || Array.isArray(field)) return EMPTY(field) ? null : { text: [].concat(field).join(', '), page: 0 };
        if ('value' in field) return EMPTY(field.value) ? null : { text: [].concat(field.value).join(', '), page: field.page_number || 0 };
        const parts = Object.entries(field).filter(([key]) => !key.endsWith('_evidence')).map(([key, group]) => [key.replace(/_/g, ' '), said(group)]).filter(([, group]) => group);
        return parts.length ? { text: parts.map(([key, group]) => `${key} ${group.text}`).join(', '), page: parts[0][1].page } : null;
    }

    /**
     * One model's answer: what it found, and whether the answer can be read at all. Some came back
     * broken: a field written out as text, or everything one level too deep (which still reads).
     */
    function answer(model) {
        let data = (model && model.data) || {};
        if (data.data && Object.keys(data).length === 1) data = data.data;
        const fields = PEOPLE.filter(([key]) => key in data);
        const broken = fields.filter(([key]) => typeof data[key] === 'string');
        return {
            name: (model && model.label) || '',
            state: !fields.length ? 'broken' : broken.length ? 'partly broken' : 'read',
            found: fields.filter(field => !broken.includes(field)).map(([key, label]) => ({ label, ...said(data[key]) })).filter(f => f.text),
        };
    }

    /** The models' findings, with those that gave the same value under one line. Dashes and capitals do not make a difference. */
    function findings(answers) {
        const lines = new Map();
        for (const { name, found } of answers) {
            for (const f of found) {
                const key = f.label + '|' + f.text.toLowerCase().replace(/[‐-―-]/g, '-').replace(/\s+/g, ' ');
                if (!lines.has(key)) lines.set(key, { ...f, models: [] });
                lines.get(key).models.push(name);
            }
        }
        return [...lines.values()];
    }

    /** One device of the pilot: the document that was read, and the one that describes its study. */
    function device(record, documents) {
        const held = (documents && documents[record.submission_number]) || [];
        const read = held.find(d => d.url && d.url === record.source_url) || null;
        const study = held.find(d => d !== read && d.demographic_summary_candidate && d.availability === 'retrieved') || null;
        const answers = Object.values(record.models || {}).map(answer);
        return { record, read, study, answers, found: findings(answers), wrong: Boolean(read) && !read.demographic_summary_candidate };
    }

    // ---------------------------------------------------------------- drawing

    const kind = doc => (doc && ((KINDS[doc.category] || [])[0] || doc.official_label)) || 'FDA document';
    const kinds = docs => list([...new Set(docs.map(doc => (KINDS[doc.category] || [])[1] || 'other documents'))]);
    const pages = n => (n ? plural(n, 'page', 'pages') : 'length not recorded');

    /** A column of documents. When all are of one kind its heading names the kind, and a row gives only the length. */
    function column(devices, pick, state, mixed) {
        const all = new Set(devices.map(d => kind(pick(d))));
        const one = devices.every(pick) && all.size === 1 ? [...all][0] : null;
        return {
            head: one ? `${one}, ${state}` : mixed,
            cell: (d, doc, url, n) => link(url, one ? pages(n) : `${kind(doc)}, ${pages(n)}`, `${d.record.device_name}: ${small(kind(doc))}, ${pages(n)}, PDF at FDA`),
        };
    }

    function studyCell(d, study) {
        if (d.study) return study.cell(d, d.study, d.study.url, d.study.n_pages);
        if (d.read && !d.wrong) return 'The document they read';
        return d.read ? 'None found' : 'Not known';
    }

    function foundCell(d) {
        if (!d.answers.length) return 'No model answered';
        const lines = d.found.map(f => {
            const by = f.models.length === d.answers.length && f.models.length > 1 ? `All ${WORDS[f.models.length] || num(f.models.length)} models` : list(f.models);
            return `<div>${esc(f.label)}: ${esc(f.text)}<small>${esc(by)}${f.page ? `, page ${num(f.page)}` : ''}</small></div>`;
        });
        if (!lines.length) lines.push('<div>Nothing</div>');
        for (const a of d.answers) {
            if (a.state !== 'read') lines.push(`<small>${a.state === 'broken' ? '' : 'Part of '}${esc(a.name)}&rsquo;s answer was broken</small>`);
        }
        return lines.join('');
    }

    function table(devices) {
        const read = column(devices, d => d.read, 'read', 'The models read');
        const study = column(devices, d => d.wrong && d.study, 'not read', 'Describes the study');
        const heads = ['Device', 'FDA decision', read.head, study.head, 'Found about people'].map(esc);
        const unbroken = head => head.replace(/, (.+)$/, ', <span>$1</span>');
        const cells = d => [
            esc(dateText(d.record.decision_date) || 'Not recorded'),
            read.cell(d, d.read, d.record.source_url, d.record.page_count),
            studyCell(d, study),
            foundCell(d),
        ];
        return `<table class="plain-table device-pilot" role="table" aria-label="The devices in the pilot: what the models read, and what they found">
            <thead role="rowgroup"><tr role="row">${heads.map(h => `<th role="columnheader" scope="col">${unbroken(h)}</th>`).join('')}</tr></thead>
            <tbody role="rowgroup">${devices.map(d => `<tr role="row">
                <th role="rowheader" scope="row">${esc(d.record.device_name)}<small>${esc(d.record.panel)}, ${esc(d.record.submission_number)}</small></th>
                ${cells(d).map((cell, i) => `<td role="cell" data-label="${heads[i + 1]}">${cell}</td>`).join('')}
            </tr>`).join('')}</tbody>
        </table>`;
    }

    const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
    const counted = (n, one, many) => `${WORDS[n] || num(n)} ${n === 1 ? one : many}`;
    const capital = words => words.charAt(0).toUpperCase() + words.slice(1);

    function headline(devices, models) {
        const wrong = devices.filter(d => d.wrong);
        const asked = `${capital(counted(models, 'AI model was', 'AI models were'))} asked who took part in the studies behind these devices.`;
        if (!wrong.length) return [`${capital(counted(models, 'AI model', 'AI models'))} read an FDA document for ${devices.length === 1 ? 'one device' : `each of ${num(devices.length)} devices`}`,
            `${asked} An empty answer is a fact about the document, not about the device.`];
        const whose = devices.length === 1 ? 'its one device' : `${wrong.length === devices.length ? 'all' : `${num(wrong.length)} of`} ${num(devices.length)} devices`;
        const unread = wrong.filter(d => d.study).map(d => d.study);
        return [`The pilot read the wrong FDA document for ${whose}`,
            `${asked} They were given FDA&rsquo;s ${esc(kinds(wrong.map(d => d.read)))}, which do not describe a study, so an empty answer says nothing about the device.`
            + (unread.length ? ` FDA&rsquo;s ${esc(kinds(unread))} do describe the studies. No model has read them.` : '')];
    }

    function notes({ tokens, papers }) {
        const used = Object.values((tokens && tokens.per_model) || {}).filter(m => m.total_input_tokens);
        const numbered = (papers || []).filter(p => Object.values(p.models || {}).some(m => !EMPTY(((m.data || {}).metadata || {}).fda_submission_number)));
        const rows = [
            ['The question', 'How many people took part, and their sex, gender, race, ethnicity, location, education, income, wealth and household size. Each answer had to come with a quote and a page number. The models were not asked for the participants&rsquo; ages or for disability.'],
            ['Broken answers', 'An answer marked broken came back in a form that cannot be read. It counts as neither a value nor an empty answer.'],
        ];
        if (used.length) rows.push(['Tokens', used.map(m => `${esc(m.label)} read ${num(m.total_input_tokens)} and wrote ${num(m.total_output_tokens)}.`).join(' ')]);
        if (papers && papers.length) {
            rows.push(['Papers', `The pilot also read ${plural(papers.length, 'paper', 'papers')}. ${numbered.length ? capital(counted(numbered.length, 'gives', 'give')) : 'None gives'} an FDA submission number${numbered.length ? '.' : ', so none can be set beside a device.'}`]);
        }
        rows.push(['Where the answers go', 'To the Approval Queue. Nothing else on this site uses them.']);
        return `<dl class="labeled-notes">${rows.map(([term, words]) => `<div><dt>${term}</dt><dd>${words}</dd></div>`).join('')}</dl>`;
    }

    function view(files) {
        const devices = files.answers.map(record => device(record, files.documents));
        const models = new Set(devices.flatMap(d => d.answers.map(a => a.name)));
        const [title, lead] = headline(devices, models.size);
        const fetched = devices.map(d => d.read && d.read.retrieved_at).filter(Boolean).sort()[0];
        return `
            <div class="tab-title"><h2>AI demographic extraction</h2><p>Beta: a pilot on ${plural(devices.length, 'device', 'devices')}${dateText(fetched) ? `, documents fetched ${dateText(fetched, true)}` : ''}</p></div>
            <h3 class="tab-headline">${title}</h3>
            <p class="tab-lead">${lead}</p>
            ${files.documents ? '' : '<p class="tab-note" role="status">The list that says what kind of document each one is did not load, so this page cannot say which were the right ones.</p>'}
            ${table(devices)}
            <section class="tab-section"><h3>About the pilot</h3>${notes(files)}</section>`;
    }

    async function read(url) {
        const response = await fetch(url, { cache: 'no-cache' });
        if (!response.ok) throw new Error(`${url}: ${response.status}`);
        return response.json();
    }

    /** Draws the tab once. After a failure, the next visit tries again. */
    async function open(el) {
        if (!el || el.dataset.pilot) return;
        el.dataset.pilot = 'loading';
        try {
            const spare = url => read(url).catch(() => null);
            const [answers, documents, tokens, papers] = await Promise.all([read(FILES.answers), spare(FILES.documents), spare(FILES.tokens), spare(FILES.papers)]);
            el.innerHTML = view({ answers, documents: documents && documents.documents, tokens, papers });
            el.dataset.pilot = 'drawn';
        } catch (err) {
            delete el.dataset.pilot;
            el.innerHTML = '<div class="tab-title"><h2>AI demographic extraction</h2><p>Beta</p></div><p class="tab-lead" role="alert">The pilot&rsquo;s answers did not load. Open this tab again to retry.</p>';
        }
    }

    root.DevicePilot = { open, view, device, answer };
})(typeof window !== 'undefined' ? window : globalThis);
