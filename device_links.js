/*
 * AI Devices tab, "Study links" pane: which FDA submissions share an ID number with a
 * registered study, and what the search found for all the others.
 *
 * Reads the device-linkage family the engine writes by hand into data/devices/
 * (civicsample-engine devices/README.md and scripts/export_device_links_site.py, site schema 1):
 * run.json, summary.json, submissions.json and families.json when the pane opens, then
 * evidence.json, for the studies it names; documents.json when a row is first opened;
 * evidence_set_aside.json only when a reader asks for it. It presents; it computes no
 * aggregate. Every count shown comes from summary.json, or is a tally the engine wrote on the
 * row being shown.
 *
 * What a row is. FDA's list has rows; rows share submission numbers; submissions are grouped
 * into candidate families by rule. A link between a submission (or a family) and a registered
 * study is an evidence record: a quote, where it stands, and what an automated check found. It
 * is not a finding. A device name in a study record reaches the family only, never one
 * submission. Human review is a separate field, set only by the engine from devices/reviews.csv.
 *
 * Review controls here make DRAFTS: held in memory, mirrored to localStorage when the browser
 * allows it, and exported as rows for devices/reviews.csv. A draft never changes the published
 * human_review value or any count; it takes effect only when a person adds the row to that
 * file and the engine build is rerun.
 *
 * Loaded by index.html after device_list.js, whose way of writing a device's name and the
 * address of its FDA record this pane shares, and before app.js, which calls
 * DeviceLinks.open(el, deps) when the AI Devices tab's switch selects this pane, and
 * DeviceLinks.loadHead for the numbers of submissions and product families that the Device
 * list pane names.
 */
(function (root) {
    'use strict';

    const SCHEMA_VERSION = 1;
    const BASE = 'data/devices/';
    const PAGE = 25;
    const FEW = 4;          // linked submissions a phone shows before "Show all"
    const STORAGE_KEY = 'civicsample.deviceReviewDrafts';
    const REVIEW_FILE = 'devices/reviews.csv';
    // The column order of devices/reviews.csv in the engine (devices/links.py REVIEW_COLUMNS).
    const REVIEW_COLUMNS = ['link_id', 'human_review', 'reviewed_relationship', 'reviewed_on', 'note'];
    const EXPORT_SENTENCE = 'Decisions made here take effect only when these rows are added to devices/reviews.csv in the engine repository and the build is rerun.';
    const FAMILY_MARK = 'Possible match for the product family, not for this submission alone';

    // The seven coverage states: one name for each, wherever a state is shown, and what it means.
    // The meanings follow the engine's definitions (civicsample-engine devices/coverage.py). A
    // state this view has no name for is refused by dataProblem rather than shown under a
    // guessed one.
    const COVERAGE_LABELS = {
        verified_link: 'Shares an ID number',
        no_candidate_in_completed_scope: 'Nothing found',
        search_incomplete_or_blocked: 'Search not finished',
        candidate_awaiting_review: 'Possible match, not checked',
        not_searched: 'Not searched',
        available_document_insufficient: 'Source can’t answer',
        document_unavailable: 'No document found',
    };
    const COVERAGE_MEANING = {
        verified_link: 'FDA’s document cites the study, or the study’s record cites the submission.',
        no_candidate_in_completed_scope: 'Every search that can find a link finished. This covers only the sources searched.',
        search_incomplete_or_blocked: 'Some pages of FDA’s document could not be read, or a registry search was cut short.',
        candidate_awaiting_review: 'A registered study may be about the device, usually because it names it. No person has decided.',
        not_searched: 'One of the searches could not be run, for example because the device’s name is too general.',
        available_document_insufficient: 'FDA’s document is of a kind that describes no study, such as a clearance letter.',
        document_unavailable: 'FDA’s site had no document at the addresses we tried, so there was no text to search.',
    };
    const LINKED = 'verified_link';
    const NEGATIVE_FINDING = 'no_candidate_in_completed_scope';
    // The states that are no answer: different ways of not knowing, never counted as "no study".
    const NO_ANSWER = Object.keys(COVERAGE_LABELS).filter(s => s !== LINKED && s !== NEGATIVE_FINDING);
    const PATHWAY_LABELS = { '510k': '510(k)', de_novo: 'De Novo', pma: 'PMA', pma_supplement: 'PMA supplement', unknown: 'Not known' };
    // The kinds of evidence record, as they follow a number.
    const KIND_WORDS = {
        submission_identifier: 'by ID number', family_name_and_organisation: 'by name and organization', family_name_only: 'by name only',
        parent_submission: 'in the original approval', set_aside_by_rule: 'set aside by rule', other: 'of another kind',
    };
    const METHOD_LABELS = {
        nct_id_in_submission_document: 'The study’s number is in a document of this submission',
        submission_number_in_registry_record: 'The submission’s number is in the study’s record',
        documentary_statement: 'A person entered a statement from a document',
        nct_id_in_parent_submission_document: 'The study’s number is in a document of the original submission, not of this supplement',
        device_name_and_organisation_match: 'The device’s name is in the study’s title or intervention, and the sponsor agrees with the manufacturer',
        device_name_match: 'The device’s name is in the study’s title or intervention, and no sponsor agrees',
    };
    const RELATIONSHIP_LABELS = {
        study_cited_in_submission_document: 'A document of the submission cites the study',
        submission_cited_in_registry_record: 'The study’s record cites the submission',
        study_cited_in_parent_submission_document: 'A document of the original submission cites the study',
        name_and_organisation_candidate: 'Possible match: device name and organization',
        name_only_candidate: 'Possible match: device name only',
        explicitly_cited_supporting_study: 'Explicitly cited supporting study',
        related_validation_study: 'Related validation study',
        documented_postmarket_study: 'Documented post-market study',
        same_family_other_version: 'Same family, another version',
        citation_not_about_this_device: 'Citation is not about this device',
        not_related: 'Not related',
    };
    // The automated status, with what the check covers.
    const VALIDATION_LABELS = {
        identifier_confirmed: 'ID number confirmed: the citation exists, and the number belongs to a real record',
        quote_confirmed_in_source: 'Quote confirmed: it stands at the stated place',
        identifier_not_resolved: 'ID number not found: the registry holds no study with it',
        rejected_by_rule: 'Rejected by rule',
        not_validated: 'Not confirmed',
    };
    const REVIEW_LABELS = { unreviewed: 'Not reviewed', accepted: 'Accepted', rejected: 'Rejected', unresolved: 'Unresolved' };
    const CONFIDENCE_LABELS = { identifier: 'ID number', documentary: 'Statement in a document', moderate: 'Moderate', low: 'Low' };
    const TIMING_LABELS = {
        primary_completion_on_or_before_decision: 'primary completion on or before the FDA decision date',
        started_on_or_before_decision_not_complete: 'started on or before the FDA decision date; primary completion later or not recorded',
        started_within_365_days_after_decision: 'started within 365 days after the FDA decision date',
        started_more_than_365_days_after_decision: 'started more than 365 days after the FDA decision date',
        indeterminate_at_recorded_precision: 'cannot be placed, because a date is recorded to the month only',
        start_date_absent: 'study start date not recorded',
        decision_date_absent: 'FDA decision date not available',
    };
    const DOCUMENT_LABELS = {
        '510k_summary': '510(k) summary', '510k_decision_summary': '510(k) decision summary',
        de_novo_decision_summary: 'De Novo decision summary', pma_ssed: 'Summary of safety and effectiveness (PMA)',
        '510k_statement': '510(k) statement', '510k_clearance_letter': '510(k) clearance letter',
        de_novo_granting_letter: 'De Novo granting letter', pma_approval_order: 'PMA approval order',
        pma_labeling: 'PMA labeling', other: 'Other document', unclassified_no_text: 'Document of unknown type (no text layer)',
    };
    const TEXT_LABELS = { text: 'Text read', partial: 'Partly read', image_only: 'Scan with no text layer, not read',
                          failed: 'Could not be read', not_extracted: 'Not read' };
    // The part of a study's record that holds the submission's number, by the end of the field's path.
    const FIELD_WORDS = {
        'interventions[].name': 'intervention name', 'interventions[].description': 'intervention description',
        'armGroups[].interventionNames[]': 'study arm', 'seeAlsoLinks[].url': 'web link',
        'descriptionModule.detailedDescription': 'detailed description', 'descriptionModule.briefSummary': 'brief summary',
        'identificationModule.briefTitle': 'title', 'identificationModule.officialTitle': 'title',
    };
    const DUPLICATE_LABELS = {
        identical: 'the rows are identical in every column',
        alias_only: 'the rows differ only in a spelling of the company or device',
        substantive_conflict: 'the rows disagree on something other than a spelling',
    };
    const GROUPING_LABELS = {
        organisation_and_whole_core_name_equal: 'same organization and same core name',
        generic_name_not_grouped: 'not grouped with any other submission, because the listed name is only a type of device',
        curated: 'listed in the engine’s curated families file',
    };
    // The metrics of summary.json this view reads by id. dataProblem requires each.
    const METRICS = ['families_curated', 'evidence_records_human_reviewed', 'evidence_records_identifier_confirmed',
        'evidence_records_identifier_not_resolved', 'evidence_records_name_and_organisation', 'evidence_records_name_only', 'evidence_records_rejected_by_rule',
        'demographic_extractions_with_any_value', 'demographic_extractions_malformed'];
    const DENOMINATORS = ['source_rows', 'submissions', 'families', 'evidence_records', 'demographic_extractions'];

    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const num = n => (typeof n === 'number' ? n.toLocaleString('en-US') : 'not recorded');
    // Ends a sentence that may already end in the full stop of an abbreviation ("Abbott, Inc.").
    const stop = text => (/[.!?]$/.test(text) ? text : text + '.');
    const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
    const label = (map, v) => (v == null ? 'not recorded' : map[v] || String(v).replace(/_/g, ' '));
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    // A date as recorded: a day, a month (the registry records some dates to the month) or the
    // day of a timestamp. Anything else is shown as written; an absent date is said to be absent.
    function fmtDate(iso) {
        if (iso == null || iso === '') return 'not recorded';
        const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(String(iso));
        if (!m || !MONTHS[+m[2] - 1]) return String(iso);
        return (m[3] ? +m[3] + ' ' : '') + MONTHS[+m[2] - 1].slice(0, 3) + ' ' + m[1];
    }
    const attr = v => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const metric = (summary, id) => {
        const m = summary && Array.isArray(summary.metrics) ? summary.metrics.find(x => x.id === id) : null;
        return m && typeof m.numerator === 'number' ? m : null;
    };
    const denominator = (summary, key) => ((summary && summary.denominators && summary.denominators[key]) || {}).n;

    // ---------------------------------------------------------------- the consumer contract

    const isList = (v, of) => Array.isArray(v) && v.every(of || (x => typeof x === 'string'));

    function recordProblem(rec, v, reasons, setAside) {
        const id = (rec && rec.link_id) || 'a record';
        if (!rec || typeof rec.link_id !== 'string' || !rec.source || !rec.target || !rec.evidence || !rec.timing) return 'an evidence record lacks its id, entities, evidence or timing';
        if (!v.link_levels.includes(rec.level)) return `${id} has a level this view does not know`;
        if (!v.link_methods.includes(rec.method)) return `${id} has a method this view does not know`;
        if (!v.automated_validation.includes(rec.automated_validation)) return `${id} has an automated validation status this view does not know`;
        if (!v.human_review.includes(rec.human_review)) return `${id} has a human review status this view does not know`;
        if (!v.proposed_relationships.includes(rec.proposed_relationship)) return `${id} has a proposed relationship this view does not know`;
        // The two rules a reader of this pane relies on. The engine enforces both; a file that
        // breaks either is not shown.
        const validated = rec.automated_validation === 'identifier_confirmed' || rec.automated_validation === 'quote_confirmed_in_source';
        if (rec.level === 'family' && validated) return `${id} is a family-level record marked ${rec.automated_validation}; a family-level record is never validated`;
        if (v.heuristic_methods.includes(rec.method)) {
            if (rec.level !== 'family' || rec.source.entity_type !== 'family') return `${id} is a name match at submission level; a name match reaches a family only`;
            if (rec.automated_validation !== 'not_validated' && rec.automated_validation !== 'rejected_by_rule') return `${id} is a name match marked ${rec.automated_validation}`;
        }
        if ((rec.automated_validation === 'rejected_by_rule') !== setAside) return setAside ? `${id} is in the set-aside file and was not rejected by rule` : `${id} was rejected by rule and is not in the set-aside file`;
        if (!/^NCT\d{8}$/.test(String(rec.target.id))) return `${id} does not name a registered study`;
        const loc = rec.evidence.location || {};
        if (!String(rec.evidence.quote || '').trim() || !((Number.isInteger(loc.page) && loc.page >= 1) || String(loc.registry_field || '').trim())) return `${id} has no quote, or no page or registry field for it`;
        if (!rec.source_version || typeof rec.source_version !== 'object') return `${id} has no source version`;
        for (const key of ['confidence_reasons', 'validation_reasons']) {
            if (!Array.isArray(rec[key]) || !rec[key].length || !rec[key].every(i => Number.isInteger(i) && i >= 0 && i < reasons.length)) return `${id} has no ${key.replace('_', ' ')}, or one outside the file's table`;
        }
        if (!v.confidence.includes(rec.confidence)) return `${id} has a confidence tier this view does not know`;
        if ((rec.human_review !== 'unreviewed') !== Boolean(rec.review && rec.review.reviewed_on && rec.review.note)) return `${id} has a human review status without its recorded review, or a review without a status`;
        if (rec.reviewed_relationship != null && !v.reviewed_relationships.includes(rec.reviewed_relationship)) return `${id} has a reviewed relationship this view does not know`;
        if (!Array.isArray(rec.timing.by_submission) || !rec.timing.by_submission.every(t => v.timing_relations.includes(t.relation))) return `${id} has a timing relation this view does not know`;
        if (!rec.study || typeof rec.study !== 'object') return `${id} lacks its study facts`;
        return null;
    }

    // What is wrong with the fetched family as this pane reads it, or null. `parts` holds the
    // files fetched so far: { submissions, families, evidence, setAside, documents }. A file from
    // another build, a schema or a status this pane does not know, or a record that breaks one
    // of the rules the pane states, is refused rather than half-rendered.
    function dataProblem(run, summary, parts) {
        if (!run || run.schema_version !== SCHEMA_VERSION) return 'run.json is missing or has a schema this view does not read';
        if (!run.run_id || !run.generated_at) return 'run.json lacks its run id or build time';
        const units = run.counting_units || {};
        if (![units.source_row, units.submission, units.family].every(d => typeof d === 'string' && d)) return 'run.json lacks the definitions of its counting units';
        const v = run.vocabularies || {};
        for (const key of ['coverage_states', 'coverage_routes', 'pathways', 'link_levels', 'link_methods', 'heuristic_methods',
            'proposed_relationships', 'reviewed_relationships', 'automated_validation', 'human_review', 'confidence',
            'timing_relations', 'evidence_kinds']) {
            if (!isList(v[key]) || !v[key].length) return `run.json lacks the ${key} vocabulary`;
        }
        const unknown = v.coverage_states.find(s => !(s in COVERAGE_LABELS));
        if (unknown) return `run.json lists a coverage state this view does not know (${unknown})`;
        if (v.human_review[0] !== 'unreviewed') return 'run.json does not list "unreviewed" as the first human review status';
        if (!run.evidence_kinds || !v.evidence_kinds.every(k => typeof run.evidence_kinds[k] === 'string')) return 'run.json lacks the definition of an evidence kind';
        if (!run.coverage_routes || !v.coverage_routes.every(r => typeof run.coverage_routes[r] === 'string')) return 'run.json lacks the description of a coverage route';
        if (!run.sources || !run.files) return 'run.json lacks its sources or its file list';

        if (!summary || summary.run_id !== run.run_id) return 'summary.json belongs to a different build';
        if (!DENOMINATORS.every(k => typeof denominator(summary, k) === 'number')) return 'summary.json lacks one of the counts this view shows';
        if (!METRICS.every(id => metric(summary, id))) return 'summary.json lacks one of the metrics this view shows';
        const overall = summary.tables && summary.tables.coverage_overall;
        if (!overall || typeof overall !== 'object') return 'summary.json lacks the coverage table';
        const stray = Object.keys(overall).find(s => !v.coverage_states.includes(s) || typeof overall[s] !== 'number');
        if (stray) return `summary.json counts a coverage state this view does not know (${stray})`;
        const byMethod = summary.tables.evidence_records_by_method_and_validation;
        if (!byMethod || typeof byMethod !== 'object') return 'summary.json lacks the table of evidence records by method';

        const p = parts || {};
        const sameBuild = (file, name) => (!file || file.schema_version !== SCHEMA_VERSION || file.run_id !== run.run_id ? `${name} belongs to a different build` : null);
        const sameList = (a, b) => isList(a) && a.length === b.length && a.every((x, i) => x === b[i]);
        const counts = c => isList(c, n => Number.isInteger(n) && n >= 0) && c.length === v.evidence_kinds.length;
        if (p.submissions) {
            const f = p.submissions;
            const bad = sameBuild(f, 'submissions.json');
            if (bad) return bad;
            if (!sameList(f.evidence_kinds, v.evidence_kinds) || !sameList(f.coverage_routes, v.coverage_routes)) return 'submissions.json orders its evidence kinds or coverage routes differently from run.json';
            if (!isList(f.coverage_reasons) || !Array.isArray(f.submissions)) return 'submissions.json is not a submissions file';
            for (const s of f.submissions) {
                const sn = s && s.submission_number;
                if (typeof sn !== 'string' || !sn) return 'a submission row has no submission number';
                if (!(s.coverage_overall in COVERAGE_LABELS) || !v.coverage_states.includes(s.coverage_overall)) return `${sn} has a coverage state this view does not know (${s.coverage_overall})`;
                if (!Array.isArray(s.coverage) || s.coverage.length !== v.coverage_routes.length) return `${sn} does not carry one coverage cell per route`;
                for (const cell of s.coverage) {
                    if (!Array.isArray(cell) || !v.coverage_states.includes(cell[0]) || !(cell[0] in COVERAGE_LABELS)) return `${sn} has a coverage state this view does not know (${cell && cell[0]})`;
                    if (!Number.isInteger(cell[1]) || cell[1] < 0 || cell[1] >= f.coverage_reasons.length) return `${sn} has a coverage cell without its reason`;
                }
                if (!counts(s.evidence_counts)) return `${sn} does not carry one evidence count per kind`;
                if (!v.pathways.includes(s.pathway)) return `${sn} has a pathway this view does not know`;
                if (typeof s.family_id !== 'string' || !isList(s.companies_as_listed) || !s.documents || typeof s.documents.n_held !== 'number') return `${sn} lacks its family, its listed company or its document counts`;
            }
        }
        if (p.families) {
            const f = p.families;
            const bad = sameBuild(f, 'families.json');
            if (bad) return bad;
            if (!sameList(f.evidence_kinds, v.evidence_kinds) || !f.families || typeof f.families !== 'object') return 'families.json is not a families file, or orders its evidence kinds differently from run.json';
            for (const [fid, fam] of Object.entries(f.families)) {
                if (fam.status !== 'candidate' && fam.status !== 'curated') return `${fid} is neither a candidate nor a curated family`;
                if (!isList(fam.submission_numbers) || !fam.submission_numbers.length || !counts(fam.evidence_counts)) return `${fid} lacks its members or its evidence counts`;
            }
            if (p.submissions) {
                const missing = p.submissions.submissions.find(s => !f.families[s.family_id] || !f.families[s.family_id].submission_numbers.includes(s.submission_number));
                if (missing) return `${missing.submission_number} is not a member of the family it names`;
            }
        }
        for (const [key, name, setAside] of [['evidence', 'evidence.json', false], ['setAside', 'evidence_set_aside.json', true]]) {
            const f = p[key];
            if (!f) continue;
            const bad = sameBuild(f, name);
            if (bad) return bad;
            if (!isList(f.reasons) || !Array.isArray(f.records)) return `${name} is not an evidence file`;
            for (const rec of f.records) {
                const problem = recordProblem(rec, v, f.reasons, setAside);
                if (problem) return problem;
            }
        }
        if (p.documents) {
            const bad = sameBuild(p.documents, 'documents.json');
            if (bad) return bad;
            if (!p.documents.documents || typeof p.documents.documents !== 'object') return 'documents.json is not a documents file';
        }
        return null;
    }

    // ---------------------------------------------------------------- reading rows

    // A row's coverage cells with the route and the reason written out.
    function coverageOf(row, file) {
        return file.coverage_routes.map((route, i) => ({ route, state: row.coverage[i][0], reason: file.coverage_reasons[row.coverage[i][1]] }));
    }
    // A row's (or a family's) evidence tallies, keyed by kind. Written by the engine.
    function countsOf(item, file) {
        return Object.fromEntries(file.evidence_kinds.map((k, i) => [k, item.evidence_counts[i]]));
    }
    // A record with its reasons and the file's shared registry version written back in.
    function expandRecord(rec, file) {
        return { ...rec, confidence_reasons: rec.confidence_reasons.map(i => file.reasons[i]),
                 validation_reasons: rec.validation_reasons.map(i => file.reasons[i]),
                 source_version: { ...(file.registry_version || {}), ...rec.source_version } };
    }

    // The submissions a reader's filters select. Filters only choose rows.
    function filterSubmissions(rows, f) {
        const q = ((f && f.query) || '').trim().toLowerCase();
        return rows.filter(s => (!f.coverage || s.coverage_overall === f.coverage) && (!f.pathway || s.pathway === f.pathway) &&
            (!q || [s.submission_number, s.device_name, s.organization_name].concat(s.device_names_as_listed || [], s.companies_as_listed || [])
                .some(t => String(t || '').toLowerCase().includes(q))));
    }
    // Families, in the order their first member stands in the list. A family is listed when at
    // least one member has the chosen coverage state and pathway, or when the search text
    // matches the family's name, its organisation or a member's number.
    function filterFamilies(families, rows, f) {
        const q = ((f && f.query) || '').trim().toLowerCase();
        const seen = new Set(); const out = [];
        const byNumber = new Map(rows.map(s => [s.submission_number, s]));
        for (const s of rows) {
            if (seen.has(s.family_id)) continue;
            seen.add(s.family_id);
            const fam = families[s.family_id];
            if (!fam) continue;
            const members = fam.submission_numbers.map(n => byNumber.get(n)).filter(Boolean);
            if ((f.coverage || f.pathway) && !members.some(m => (!f.coverage || m.coverage_overall === f.coverage) && (!f.pathway || m.pathway === f.pathway))) continue;
            if (q && ![fam.family_name].concat(fam.organization_names || [], fam.submission_numbers).some(t => String(t || '').toLowerCase().includes(q))) continue;
            out.push({ family_id: s.family_id, ...fam });
        }
        return out;
    }

    // ---------------------------------------------------------------- draft reviews

    // The decisions a reviewer may record: the human review vocabulary without "unreviewed".
    const decisionsOf = run => run.vocabularies.human_review.filter(s => s !== 'unreviewed');

    // What stops a draft from being a row of devices/reviews.csv, or null. The rules are the
    // engine loader's (devices/links.py read_reviews): a known decision, a known relationship
    // or none, a relationship when the link is accepted, a YYYY-MM-DD date and a note.
    function draftProblem(d, run) {
        if (!d || !decisionsOf(run).includes(d.human_review)) return 'Choose a decision: ' + decisionsOf(run).join(', ') + '.';
        if (d.reviewed_relationship && !run.vocabularies.reviewed_relationships.includes(d.reviewed_relationship)) return 'The reviewed relationship is not one the engine accepts.';
        if (d.human_review === 'accepted' && !d.reviewed_relationship) return 'An accepted link must say which relationship was accepted.';
        if (!String(d.note || '').trim()) return 'A note giving the reason is required.';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.reviewed_on || ''))) return 'The review date must be written YYYY-MM-DD.';
        return null;
    }

    const csvField = v => {
        const s = String(v == null ? '' : v);
        return /[",\r\n]|^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    // CSV text for devices/reviews.csv: the file's header, then one row per complete draft in
    // link-id order. Incomplete drafts are left out and named in `skipped`. A draft saved while an
    // earlier build was shown is left out too and named in `earlier_build`: the evidence it was a
    // decision on may have changed, so it is exported only after it is opened and saved again
    // against the build on show.
    function reviewRowsCSV(drafts, run) {
        const ids = Object.keys(drafts || {}).sort();
        const earlier = ids.filter(id => drafts[id] && drafts[id].run_id !== run.run_id);
        const ready = ids.filter(id => !earlier.includes(id) && !draftProblem(drafts[id], run));
        const lines = [REVIEW_COLUMNS.join(',')].concat(ready.map(id => {
            const d = drafts[id];
            return [id, d.human_review, d.reviewed_relationship || '', d.reviewed_on, String(d.note).trim()].map(csvField).join(',');
        }));
        return { text: lines.join('\n') + '\n', n_rows: ready.length,
                 skipped: ids.filter(id => !ready.includes(id) && !earlier.includes(id)), earlier_build: earlier };
    }

    // Drafts live in memory; storage is a mirror that may be missing, full or refused. Every
    // storage call is inside try/catch, and the pane works the same without it.
    function draftStore(storage) {
        let mem = {};
        let persisted = false;
        try {
            const raw = storage ? storage.getItem(STORAGE_KEY) : null;
            const parsed = raw ? JSON.parse(raw) : null;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                for (const [id, d] of Object.entries(parsed)) {
                    if (d && typeof d === 'object' && typeof d.human_review === 'string' && typeof d.note === 'string') mem[id] = d;
                }
            }
            persisted = Boolean(storage);
        } catch (e) { persisted = false; }
        const mirror = () => {
            try { if (!storage) { persisted = false; return; } storage.setItem(STORAGE_KEY, JSON.stringify(mem)); persisted = true; } catch (e) { persisted = false; }
        };
        return {
            all: () => ({ ...mem }),
            get: id => mem[id] || null,
            set(id, draft) { mem[id] = draft; mirror(); },
            remove(id) { delete mem[id]; mirror(); },
            clear() { mem = {}; try { if (storage) storage.removeItem(STORAGE_KEY); } catch (e) { persisted = false; } },
            persisted: () => persisted,
        };
    }

    function localDate(now) {
        const d = now || new Date();
        const p = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    }

    // ---------------------------------------------------------------- the pane, part by part

    // The days on which a build's sources were read, as one span: "13 to 14 November 2026".
    function searchedText(run) {
        const days = Object.values(run.sources || {}).flatMap(s => [s && s.first_fetched_at, s && s.last_fetched_at])
            .map(t => /^\d{4}-\d{2}-\d{2}/.exec(String(t || ''))).filter(Boolean).map(m => m[0]).sort();
        if (!days.length) return '';
        const [from, to] = [days[0], days[days.length - 1]].map(d => { const [y, m, day] = d.split('-'); return [+day, MONTHS[m - 1], y]; });
        // Only what differs from the last day is written before it.
        const start = from[2] !== to[2] ? from : from[1] !== to[1] ? from.slice(0, 2) : from[0] !== to[0] ? from.slice(0, 1) : [];
        return `searched ${start.length ? start.join(' ') + ' to ' : ''}${to.join(' ')}`;
    }

    // The title line. FDA's date for the list is named only when the build read the very list
    // that the Device list pane drew (the same checksum), since the build does not record it.
    function metaText(run, listSha256) {
        const built = String((run.sources.inventory || {}).sha256 || '').toLowerCase();
        const same = Boolean(built) && String(listSha256 || '').toLowerCase() === built;
        const text = [same ? `FDA’s list of ${root.DeviceList.listDate()}` : '', searchedText(run)].filter(Boolean).join(' · ');
        return text.charAt(0).toUpperCase() + text.slice(1);
    }

    // The submissions in a state. One that no submission is in has no entry in the engine's table;
    // every submission is in exactly one state, so that absence is a counted zero.
    const inState = (summary, state) => summary.tables.coverage_overall[state] || 0;

    function headHTML(summary) {
        const n = inState(summary, LINKED), total = num(denominator(summary, 'submissions'));
        const who = n > 1 ? `${num(n)} of ${total} FDA submissions for AI devices share` : `${n ? '1 of' : 'None of the'} ${total} FDA submissions for AI devices shares`;
        return `
            <h3 class="tab-headline">${who} an ID number with a registered study.</h3>
            <p class="tab-lead">A shared number shows that one record cites the other. It does not show that the study tested the device.</p>`;
    }

    // Each state with the engine's count, drawn to scale, and what the state means. The five
    // states that are no answer stand under their own line. It carries no number, because the
    // build counts each of them and not the five together.
    function outcomesHTML(run, summary) {
        const states = Object.keys(COVERAGE_LABELS).filter(s => run.vocabularies.coverage_states.includes(s));
        const top = Math.max(1, ...states.map(s => inState(summary, s)));
        const row = s => {
            const n = inState(summary, s);
            return `<tr><th scope="row">${esc(COVERAGE_LABELS[s])}</th><td class="num">${num(n)}</td><td class="tab-bar">${n ? `<i style="--w:${(n / top).toFixed(4)}"></i>` : ''}</td><td>${esc(COVERAGE_MEANING[s])}</td></tr>`;
        };
        const rows = of => states.filter(s => of.includes(s)).map(row).join('');
        return `
            <table class="plain-table dl-outcomes">
                <thead><tr><th scope="col">What the search found</th><th scope="col" class="num">Submissions</th><td></td><th scope="col">What it means</th></tr></thead>
                <tbody>${rows([LINKED, NEGATIVE_FINDING])}</tbody>
                <tbody class="dl-no-answer"><tr><th scope="rowgroup" colspan="4"><b>No answer yet</b> <span>None of these means that no study exists.</span></th></tr>${rows(NO_ANSWER)}</tbody>
            </table>`;
    }

    const studyURL = nct => 'https://clinicaltrials.gov/study/' + encodeURIComponent(nct);
    const studyLink = nct => `<a href="${esc(studyURL(nct))}" target="_blank" rel="noopener">${esc(nct)}</a>`;
    // A submission's number, linked to FDA's own record of it.
    function numberHTML(number) {
        const url = root.DeviceList.recordUrl(number);
        return url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(number)}</a>` : esc(number);
    }
    const listWords = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

    // Where the ID numbers of these records stand: each document with its pages, then the parts of
    // the study's own record.
    function placesOf(records) {
        const inDocument = r => r.evidence.source_kind === 'fda_document';
        const documents = records.filter(inDocument).map(({ evidence: e }) => {
            const pages = [e.location.page].concat(e.other_pages || []);
            return `${label(DOCUMENT_LABELS, e.document_type)}, ${pages.length > 1 ? 'pages' : 'page'} ${listWords(pages)}`;
        });
        const fields = records.filter(r => !inDocument(r)).map(r =>
            FIELD_WORDS[String(r.evidence.location.registry_field).split('.').slice(-2).join('.')] || 'another field');
        return documents.concat(fields.length ? [`Study’s record: ${[...new Set(fields)].join(', ')}`] : []);
    }

    // The studies a submission shares a number with: its confirmed records, one group for a study.
    // A record that a person rejected is no shared number, as in the engine's coverage states.
    function studiesOf(records) {
        const by = new Map();
        for (const r of records || []) {
            if (r.automated_validation !== 'identifier_confirmed' || r.human_review === 'rejected') continue;
            by.set(r.target.id, (by.get(r.target.id) || []).concat(r));
        }
        return [...by].map(([id, found]) => ({ id, facts: found[0].study, places: placesOf(found) }));
    }

    // The submissions that share a number, newest first as FDA lists them, with their studies. The
    // studies are in evidence.json, which is read after the pane is first drawn.
    function linkedHTML(data, state) {
        const all = data.submissions.submissions.filter(s => s.coverage_overall === LINKED);
        const shown = state.narrow && !state.allLinked ? all.slice(0, FEW) : all;
        const wait = `<td>${state.evidenceError ? 'Not loaded' : 'Loading…'}</td><td></td>`;
        const cells = (s, x) => `<td data-label="Registered study">${x.facts.brief_title ? esc(x.facts.brief_title) : 'No title held for this study'}<small>${x.facts.lead_sponsor ? esc(x.facts.lead_sponsor) + ', ' : ''}${studyLink(x.id)}</small></td>
                    <td data-label="Where the number is">${x.places.map(esc).join('<br>')}<br><button type="button" class="text-link" data-dl-goto="${esc(`submissions|${s.submission_number}|${x.id}`)}">See the quote<span class="sr-only"> for ${esc(x.id)}</span></button></td>`;
        const group = s => {
            const studies = state.evidence ? studiesOf(state.evidence.bySource[s.submission_number]) : [];
            const rows = studies.length ? studies.map(x => cells(s, x)) : [state.evidence ? '<td>No study is held for this submission</td><td></td>' : wait];
            const span = rows.length > 1 ? ` rowspan="${rows.length}"` : '';
            return `<tbody>${rows.map((row, i) => `<tr>${i ? '' : `<td class="dl-date" data-label="Decision"${span}>${esc(fmtDate(s.decision_date))}</td>
                    <th scope="${span ? 'rowgroup' : 'row'}"${span}>${root.DeviceList.nameHTML(s.device_name)}<small>${esc(s.organization_name)}, ${esc(label(PATHWAY_LABELS, s.pathway))} ${numberHTML(s.submission_number)}</small></th>`}
                    ${row}</tr>`).join('')}</tbody>`;
        };
        return `
            <table class="plain-table dl-linked" aria-labelledby="dl-linked-h">
                <thead><tr><th scope="col">Decision</th><th scope="col">Device</th><th scope="col">Registered study</th><th scope="col">Where the number is</th></tr></thead>
                ${shown.map(group).join('')}
            </table>
            ${state.evidenceError ? `<p class="tab-note" role="alert">The studies could not be loaded (${esc(state.evidenceError)}). <button type="button" class="text-link" data-dl-evidence="1">Try again</button></p>` : ''}
            ${shown.length < all.length ? `<button type="button" class="outline-btn dl-all" data-dl-all="1">Show all ${num(all.length)}</button>` : ''}`;
    }

    // Evidence records by kind, as the build counts them. The rows add up to all its records: a
    // kind that few builds hold has its row when there is a record of it. Two kinds have no
    // metric of their own and are read from the table of records by method.
    function evidenceSummaryHTML(summary) {
        const n = id => metric(summary, id).numerator;
        const cell = (method, status) => (summary.tables.evidence_records_by_method_and_validation[method] || {})[status] || 0;
        const rows = [['ID number found', n('evidence_records_identifier_confirmed')],
            ['Same device name and organization', n('evidence_records_name_and_organisation')],
            ['Same device name only', n('evidence_records_name_only')]].concat([
            ['ID number in the original approval of a supplement', cell('nct_id_in_parent_submission_document', 'not_validated')],
            ['ID number that the registry does not hold', n('evidence_records_identifier_not_resolved')],
            ['Statement entered by a person', cell('documentary_statement', 'quote_confirmed_in_source')],
        ].filter(([, k]) => k), [['Set aside by rule', n('evidence_records_rejected_by_rule')]]);
        return `
            <h3>Evidence behind these counts</h3>
            <table class="plain-table dl-kinds">
                <thead><tr><th scope="col">Kind of match</th><th scope="col" class="num">Records</th></tr></thead>
                <tbody>${rows.map(([kind, k]) => `<tr><th scope="row">${kind}</th><td class="num">${num(k)}</td></tr>`).join('')}</tbody>
            </table>`;
    }

    function notesHTML(run, summary) {
        const reviewed = metric(summary, 'evidence_records_human_reviewed').numerator;
        const extractions = denominator(summary, 'demographic_extractions');
        const withValue = metric(summary, 'demographic_extractions_with_any_value').numerator;
        const notes = [
            ['Checked by a person', `${reviewed ? num(reviewed) : 'None'} of the ${num(denominator(summary, 'evidence_records'))} evidence records. A match by name is a lead, not a link.`],
            (run.sources.text_extraction || {}).ocr === false ? ['Scanned pages are not read', 'A study number printed on a scan would be missed.'] : null,
            ['Who was studied', extractions
                ? `${plural(extractions, 'demographic extraction', 'demographic extractions')} from FDA documents ${extractions === 1 ? 'exists' : 'exist'} so far. ${withValue ? plural(withValue, 'holds', 'hold') : 'None holds'} a value.`
                : 'No demographic data has been extracted from FDA documents so far.'],
        ].filter(Boolean);
        return `
            <h3>Before you use these links</h3>
            <dl class="labeled-notes">${notes.map(([term, text]) => `<div><dt>${term}</dt><dd>${text}</dd></div>`).join('')}</dl>`;
    }

    function controlsHTML(state, run) {
        const option = (value, text, current) => `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(text)}</option>`;
        const unit = (key, text) => `<button type="button" data-dl-unit="${key}" aria-pressed="${key === state.unit}">${text}</button>`;
        return `
            <div class="dl-controls">
                <div class="text-switch" role="group" aria-label="List by"><span aria-hidden="true">List by</span>${unit('submissions', 'Submissions')}${unit('families', 'Product families')}</div>
                <label for="dl-coverage">Result <select id="dl-coverage" class="text-field">${option('', 'All results', state.coverage)}${Object.keys(COVERAGE_LABELS).filter(s => run.vocabularies.coverage_states.includes(s)).map(s => option(s, COVERAGE_LABELS[s], state.coverage)).join('')}</select></label>
                <label for="dl-pathway">Route <select id="dl-pathway" class="text-field">${option('', 'All routes', state.pathway)}${run.vocabularies.pathways.map(p => option(p, label(PATHWAY_LABELS, p), state.pathway)).join('')}</select></label>
                <label for="dl-search" class="dl-find">Device, company or number <input type="search" id="dl-search" class="text-field" value="${esc(state.query)}" autocomplete="off"></label>
            </div>`;
    }

    // A row's evidence tallies in words, as the engine wrote them on the row. Records set aside by
    // rule are no match and are named only in the opened entry.
    function tallyText(item, file) {
        return file.evidence_kinds.map((kind, i) => [kind, item.evidence_counts[i]])
            .filter(([kind, n]) => n && kind !== 'set_aside_by_rule').map(([kind, n]) => `${num(n)} ${KIND_WORDS[kind] || label(KIND_WORDS, kind)}`).join(', ');
    }

    function pagerHTML(total, page) {
        const from = page * PAGE, to = Math.min(total, from + PAGE);
        const go = (to_, text) => `<button type="button" class="outline-btn" data-dl-page="${to_}">${text}</button>`;
        return `
            <div class="tab-pager">
                <p role="status">${to > from + 1 ? `${num(from + 1)} to ` : ''}${num(to)} of ${num(total)}</p>
                <div>${page ? go(page - 1, `Previous ${PAGE}`) : ''}${to < total ? go(page + 1, `Next ${Math.min(PAGE, total - to)}`) : ''}</div>
            </div>`;
    }

    // The entries a reader's filters leave, a page at a time. An open entry's details take the
    // whole width under its row.
    function listHTML(data, state, drafts) {
        const file = data.submissions, families = data.families;
        const bySubmission = state.unit !== 'families';
        const items = bySubmission ? filterSubmissions(file.submissions, state) : filterFamilies(families.families, file.submissions, state);
        if (!items.length) return `<p class="dl-empty" role="status">No ${bySubmission ? 'submission' : 'product family'} matches. Try fewer words, or choose All results and All routes.</p>`;
        const page = Math.min(Math.max(0, state.page), Math.ceil(items.length / PAGE) - 1);
        const row = (id, name, cells, detail) => {
            const open = Boolean(state.open && state.open.unit === state.unit && state.open.id === id);
            return `<tr class="dl-row${open ? ' dl-open' : ''}">${cells}
                    <td><button type="button" class="text-link" data-dl-open="${esc(id)}" aria-expanded="${open}"${open ? ' aria-controls="dl-detail"' : ''}>${open ? 'Close' : 'Details'}<span class="sr-only"> ${esc(name)}</span></button></td></tr>
                ${open ? `<tr class="dl-detail-row"><td colspan="${bySubmission ? 6 : 5}"><div class="dl-detail" id="dl-detail" role="region" tabindex="-1" aria-label="Evidence for ${esc(name)}">${detail()}</div></td></tr>` : ''}`;
        };
        const submission = s => {
            const records = tallyText(s, file);
            return row(s.submission_number, s.submission_number, `
                    <td>${esc(fmtDate(s.decision_date))}</td>
                    <th scope="row">${esc(root.DeviceList.shortName(s.device_name))}<small>${esc(s.organization_name)}</small></th>
                    <td>${esc(label(PATHWAY_LABELS, s.pathway))}</td>
                    <td>${numberHTML(s.submission_number)}</td>
                    <td>${esc(COVERAGE_LABELS[s.coverage_overall])}${records ? `<small>Records: ${records}</small>` : ''}</td>`, () => submissionDetailHTML(s, data, state, drafts));
        };
        const family = f => {
            const members = f.submission_numbers, dates = f.decision_dates || {};
            return row(f.family_id, f.family_name, `
                    <td>${esc(dates.first === dates.last ? fmtDate(dates.first) : `${fmtDate(dates.first)} to ${fmtDate(dates.last)}`)}</td>
                    <th scope="row">${esc(root.DeviceList.shortName(f.family_name))}<small>${esc((f.organization_names || []).join('; '))}</small>${f.status === 'curated' ? '<small>Curated by a person</small>' : ''}</th>
                    <td data-label="Submissions">${num(members.length)}<small>${esc(members.slice(0, 6).join(', '))}${members.length > 6 ? ` and ${num(members.length - 6)} more` : ''}</small></td>
                    <td data-label="Evidence records">${tallyText(f, families) || 'None'}</td>`, () => familyDetailHTML(f, data, state, drafts));
        };
        const heads = bySubmission ? ['Decision', 'Device and company', 'Route', 'Submission', 'Result'] : ['Decisions', 'Product family and company', 'Submissions', 'Evidence records'];
        const curated = metric(data.summary, 'families_curated').numerator;
        const note = bySubmission
            ? 'A match by name belongs to the whole product family, so it is listed on each of the family’s submissions.'
            : `A rule puts submissions in one family when the organization and the core name of the device are the same. ${curated ? 'Families curated by a person are marked.' : 'No person has checked the families.'}`;
        return `
            <table class="plain-table dl-list ${bySubmission ? 'dl-by-submission' : 'dl-by-family'}" aria-labelledby="dl-browse-h">
                <thead><tr>${heads.map(h => `<th scope="col">${h}</th>`).join('')}<th scope="col"><span class="sr-only">Details</span></th></tr></thead>
                <tbody>${items.slice(page * PAGE, (page + 1) * PAGE).map(bySubmission ? submission : family).join('')}</tbody>
            </table>
            ${pagerHTML(items.length, page)}
            <p class="tab-note">${note}</p>`;
    }

    // ---------------------------------------------------------------- one record

    // Only FDA's own document addresses become links; anything else is shown as text.
    const fdaLink = (url, text) => (/^https:\/\/www\.accessdata\.fda\.gov\/[^?#\s"]*$/.test(String(url || ''))
        ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));

    function reviewHTML(rec, ctx) {
        const id = rec.link_id;
        const n = ctx.index;
        const draft = ctx.drafts.get(id);
        const working = ctx.state.working[id] || draft || {};
        const message = ctx.state.messages[id];
        const decisions = decisionsOf(ctx.run);
        const decided = (status, relationship) => esc(label(REVIEW_LABELS, status)) + (relationship ? `, ${esc(label(RELATIONSHIP_LABELS, relationship))}` : '');
        const published = rec.human_review === 'unreviewed' ? decided(rec.human_review)
            : `${decided(rec.human_review, rec.reviewed_relationship)}, reviewed ${esc(fmtDate(rec.review.reviewed_on))}. Reason: ${esc(rec.review.note)}`;
        const draftLine = draft ? `<p class="dl-draft"><b>Draft review, not yet recorded:</b> ${decided(draft.human_review, draft.reviewed_relationship)}, dated ${esc(fmtDate(draft.reviewed_on))}. Reason: ${esc(draft.note)}</p>` : '';
        const open = ctx.state.toggles['review:' + id] || Boolean(ctx.state.working[id]) || Boolean(message);
        return `
            <div class="dl-review">
                <p class="dl-published"><b>Checked by a person:</b> ${published}</p>
                ${draftLine}
                <details class="dl-review-form"${open ? ' open' : ''}>
                    <summary data-dl-toggle="review:${esc(id)}">${draft ? 'Change the draft review' : 'Draft a review of this record'}</summary>
                    <fieldset>
                        <legend>Decision</legend>
                        ${decisions.map(d => `<label class="dl-radio"><input type="radio" name="dl-decision-${n}" value="${esc(d)}" data-dl-decision="${esc(id)}"${working.human_review === d ? ' checked' : ''}> ${esc(label(REVIEW_LABELS, d))}</label>`).join('')}
                    </fieldset>
                    <label for="dl-rel-${n}">Relationship (required when accepted)</label>
                    <select id="dl-rel-${n}" class="text-field" data-dl-relationship="${esc(id)}">
                        <option value="">No relationship stated</option>
                        ${ctx.run.vocabularies.reviewed_relationships.map(r => `<option value="${esc(r)}"${working.reviewed_relationship === r ? ' selected' : ''}>${esc(label(RELATIONSHIP_LABELS, r))}</option>`).join('')}
                    </select>
                    <label for="dl-note-${n}">Reason for the decision (required)</label>
                    <textarea id="dl-note-${n}" class="text-field" rows="2" data-dl-note="${esc(id)}">${esc(working.note || '')}</textarea>
                    <div class="dl-actions">
                        <button type="button" class="outline-btn" data-dl-save="${esc(id)}">Save draft</button>
                        ${draft ? `<button type="button" class="outline-btn" data-dl-remove="${esc(id)}">Remove draft</button>` : ''}
                        <span role="status">${esc(message || '')}</span>
                    </div>
                    <p class="tab-note">A draft stays in this browser. It does not change the published review or any count.${rec.human_review !== 'unreviewed' ? ' This record already has a row in ' + REVIEW_FILE + '; the file holds one row per record, so a new row replaces the old one.' : ''}</p>
                </details>
            </div>`;
    }

    // One evidence record, every field. ctx: { run, state, drafts, docs (by document id),
    // index (unique within the open detail), viewing: { unit, id } }.
    function recordHTML(rec, file, ctx) {
        const x = expandRecord(rec, file);
        const ev = x.evidence, loc = ev.location || {}, sv = x.source_version, t = x.timing, study = x.study || {};
        const familyLevel = x.level === 'family';
        const doc = ev.source_kind === 'fda_document' ? (ctx.docs || {})[ev.source_id] : null;
        const others = ev.other_pages || [];
        const where = ev.source_kind === 'fda_document'
            ? `${esc(label(DOCUMENT_LABELS, ev.document_type))}, page ${num(loc.page)}${doc ? ' (' + fdaLink(doc.url, 'open the document at FDA') + ')' : ''}${others.length ? `. The same number is also on ${others.length > 1 ? 'pages' : 'page'} ${esc(listWords(others))}` : ''}`
            : `Field <code>${esc(loc.registry_field)}</code> of ${esc(ev.source_id)}`;
        const words = v => esc(String(v || '').replace(/_/g, ' '));
        const org = ev.organisation
            ? `<dt>Organization</dt><dd>Listed manufacturer “${esc(ev.organisation.listed_name)}” and the study’s ${words(ev.organisation.role)} “${esc(ev.organisation.registry_name)}” (${words(ev.organisation.tier)}). Agreement supports a match and is not required for one.</dd>` : '';
        const version = [
            sv.document_sha256 ? `document checksum <code title="${esc(sv.document_sha256)}">${esc(String(sv.document_sha256).slice(0, 12))}</code>` : '',
            sv.retrieved_at ? `retrieved ${esc(fmtDate(sv.retrieved_at))}` : '',
            sv.source_last_modified ? `last changed at FDA ${esc(sv.source_last_modified)}` : '',
            sv.extraction_version ? `text extraction ${esc(sv.extraction_version)}` : '',
            sv.registry_data_timestamp ? `registry data of ${esc(fmtDate(sv.registry_data_timestamp))}${sv.registry_api_version ? ' (API ' + esc(sv.registry_api_version) + ')' : ''}` : '',
            sv.registry_retrieved_at ? `study record retrieved ${esc(fmtDate(sv.registry_retrieved_at))}` : '',
            sv.unavailable ? esc(sv.unavailable) : '',
        ].filter(Boolean).join('; ');
        const reasons = list => `<ul>${list.map(r => `<li>${esc(r)}</li>`).join('')}</ul>`;
        const timing = t.by_submission.map(row => `<li>${esc(row.submission_number)}, decided ${esc(fmtDate(row.fda_decision_date))}: ${esc(label(TIMING_LABELS, row.relation))}</li>`).join('');
        const viewingSubmission = ctx.viewing && ctx.viewing.unit === 'submissions';
        const mark = !familyLevel ? `Submission ${esc(x.source.id)}`
            : (viewingSubmission ? esc(FAMILY_MARK) : 'Possible match for the product family, not for one of its submissions')
                + (x.source.entity_type === 'submission' ? '. The evidence belongs to the original submission, not to this supplement' : '');
        return `
            <article class="dl-record" data-dl-study="${esc(x.target.id)}" tabindex="-1" aria-label="Evidence record, ${esc(x.target.id)}">
                <h6>${study.brief_title ? esc(study.brief_title) : 'No title held for this study'}<small>${studyLink(x.target.id)}</small></h6>
                <blockquote>${esc(ev.quote)}</blockquote>
                <dl class="dl-fields">
                    <dt>Where it is</dt><dd>${where}${ev.matched_text ? `. Matched text: “${esc(ev.matched_text)}”` : ''}</dd>
                    <dt>What it belongs to</dt><dd>${mark}</dd>
                    <dt>What it shows</dt><dd>${esc(label(RELATIONSHIP_LABELS, x.proposed_relationship))}</dd>
                    <dt>How it was found</dt><dd>${esc(label(METHOD_LABELS, x.method))}</dd>
                    ${org}
                    <dt>Automatic check</dt><dd>${esc(label(VALIDATION_LABELS, x.automated_validation))}${reasons(x.validation_reasons)}</dd>
                    <dt>Confidence</dt><dd>${esc(label(CONFIDENCE_LABELS, x.confidence))}${reasons(x.confidence_reasons)}</dd>
                    <dt>Study</dt><dd>Lead sponsor ${study.lead_sponsor ? esc(study.lead_sponsor) : 'not held'}; status ${study.overall_status ? words(study.overall_status).toLowerCase() : 'not held'}${study.registry_state && study.registry_state !== 'resolves' ? `; registry lookup: ${words(study.registry_state)}` : ''}</dd>
                    <dt>Dates, for reference only</dt><dd>Study start ${esc(fmtDate(t.study_start_date))}; primary completion ${esc(fmtDate(t.study_primary_completion_date))}; completion ${esc(fmtDate(t.study_completion_date))}; first posted ${esc(fmtDate(t.study_first_posted_date))}<ul>${timing}</ul></dd>
                    <dt>Version of the source</dt><dd>${version || 'not recorded'}</dd>
                </dl>
                ${reviewHTML(rec, ctx)}
            </article>`;
    }

    // ---------------------------------------------------------------- the detail views

    const detailHead = (title, facts) => `
            <h4>${title}</h4>
            <p>${facts}</p>`;
    // Under a long entry, so that closing it needs no way back up to its row.
    const detailEnd = '<button type="button" class="outline-btn dl-close" data-dl-close="1">Close</button>';

    // A small table whose rows become labeled lines on a phone. rows: lists of cell markup.
    const innerTable = (heads, rows) => `
            <table class="plain-table dl-inner">
                <thead><tr>${heads.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead>
                <tbody>${rows.map(cells => `<tr>${cells.map((c, i) => (i ? `<td data-label="${heads[i]}">${c}</td>` : `<th scope="row">${c}</th>`)).join('')}</tr>`).join('')}</tbody></table>`;

    function documentsHTML(docs) {
        if (!docs || !docs.length) return '<p>No document address was tried for this submission.</p>';
        return innerTable(['Document', 'File at FDA', 'Text', 'Retrieved', 'Checksum', 'Notes'], docs.map(d => {
            const held = d.availability === 'retrieved';
            const name = String(d.url || '').split('/').pop() || d.document_id;
            const notes = [
                d.category === 'granting_letter' ? 'Kept as regulatory evidence; not treated as a decision summary or a demographic summary.' : '',
                d.scope === 'parent_submission' ? 'A document of the original submission, not of this supplement.' : '',
                held ? (d.demographic_summary_candidate ? 'May describe who was studied: ' : 'Not expected to describe who was studied: ') + (d.demographic_summary_reason || 'no reason recorded') : '',
            ].filter(Boolean).map(esc).join(' ');
            return [
                `${held ? esc(label(DOCUMENT_LABELS, d.document_type)) : 'Not retrieved'}${d.official_label ? `<small>FDA’s label: ${esc(d.official_label)}</small>` : ''}`,
                fdaLink(d.url, name),
                held ? `${esc(label(TEXT_LABELS, d.text_status))}${typeof d.n_pages === 'number' ? `<small>${num(d.n_pages_with_text)} of ${num(d.n_pages)} pages with text</small>` : ''}` : 'Not read',
                held ? esc(fmtDate(d.retrieved_at)) : `No: ${esc(String(d.availability).replace(/_/g, ' '))}`,
                held ? `<code title="${esc(d.sha256)}">${esc(String(d.sha256).slice(0, 12))}</code>` : 'None',
                notes || 'None',
            ];
        }));
    }

    function recordsBlock(records, file, ctx, emptyText) {
        if (!records.length) return `<p>${esc(emptyText)}</p>`;
        return records.map(rec => recordHTML(rec, file, { ...ctx, index: ctx.counter.n++ })).join('');
    }

    // The evidence part of a detail view: the records of the given sources, then the set-aside
    // records on request. `sources` is [{ id, heading, empty }].
    function evidenceHTML(sources, nSetAside, data, state, drafts, viewing) {
        const d = state.detail;
        if (state.detailError) return `<p role="alert">Could not load the evidence records (${esc(state.detailError)}). Close this entry and open it again to retry.</p>`;
        if (!d) return '<p role="status">Loading the evidence records and documents…</p>';
        const ctx = { run: data.run, state, drafts, docs: d.docsById, counter: { n: 0 }, viewing };
        const blocks = sources.map(s => `
            <h5>${esc(s.heading)}</h5>
            ${recordsBlock(d.bySource[s.id] || [], d.evidence, ctx, s.empty)}`).join('');
        const button = text => `<button type="button" class="outline-btn" data-dl-setaside="1"${state.setAsideLoading ? ' disabled' : ''}>${state.setAsideLoading ? 'Loading…' : text}</button>`;
        let aside;
        if (!nSetAside) aside = '<p>No record was set aside here.</p>';
        // A failed load keeps a button: the file is asked for again on the next press.
        else if (state.setAsideError) aside = `<p role="alert">Could not load the records set aside (${esc(state.setAsideError)}).</p>${button('Try again')}`;
        else if (state.setAside && state.showSetAside) {
            const records = sources.flatMap(s => state.setAside.bySource[s.id] || []);
            aside = `<div id="dl-setaside" tabindex="-1">
                <p>These search hits failed a rule: the device’s name returns 50 or more studies and no sponsor agrees, or the submission’s number is in no field of the study’s record. None is a possible match. They are kept so that the search can be checked, and a reviewer can still record a decision on one.</p>
                ${recordsBlock(records, state.setAside.file, ctx, 'The file of records set aside holds none for this entry.')}</div>`;
        } else aside = button(`Show the ${plural(nSetAside, 'record', 'records')}`);
        return `${blocks}
            <h5>Set aside by rule</h5>
            ${aside}`;
    }

    function membersHTML(fam, data) {
        const byNumber = new Map(data.submissions.submissions.map(s => [s.submission_number, s]));
        return `<ul>${fam.submission_numbers.map(n => {
            const m = byNumber.get(n);
            return `<li>${numberHTML(n)}${m ? `, ${esc(m.device_name)}, decided ${esc(fmtDate(m.decision_date))}: ${esc(COVERAGE_LABELS[m.coverage_overall])}` : ''}</li>`;
        }).join('')}</ul>`;
    }
    // What a match by name can and cannot say about the submissions of a family.
    const aboutNames = n => (n > 1
        ? `A match by name cannot tell these ${num(n)} submissions apart: a study that names the device may be about any of them.`
        : 'This is the only submission in the family. A match by name still rests on the listed name, not on an ID number in one of its documents.');
    const familyStatus = fam => `${fam.status === 'curated' ? 'Curated by a person' : 'Grouped by rule'}: ${label(GROUPING_LABELS, fam.grouping_reason)}`;

    function submissionDetailHTML(s, data, state, drafts) {
        const file = data.submissions;
        const fam = data.families.families[s.family_id];
        const members = fam.submission_numbers.length;
        const counts = countsOf(s, file);
        const list = a => (a || []).map(v => `“${esc(v)}”`).join(', ');
        const conflicts = Object.entries(s.conflicts || {}).map(([field, values]) => `<li>${esc(field)}: ${list(values)}</li>`).join('');
        const differs = Object.entries(s.official_differs_from_list || {});
        const official = !s.official_record_available
            ? '<p>No FDA record was retrieved for this number, so the list was not compared with one.</p>'
            : differs.length
                ? `<p>The list and FDA’s own record differ. Both values are kept, and neither is chosen over the other.</p><ul>${differs.map(([field, d]) => `<li>${esc(field.replace(/_/g, ' '))}: the list has ${Array.isArray(d.listed) ? list(d.listed) : `“${esc(d.listed)}”`}; FDA’s record has “${esc(d.official)}”</li>`).join('')}</ul>`
                : '<p>The list and FDA’s own record do not differ in the four fields compared: decision date, product code, applicant and device name.</p>';
        const from = (s.coverage_overall_routes || []).map(r => data.run.coverage_routes[r] || r);
        const docs = state.detail ? state.detail.documents.documents[s.submission_number] : null;
        const sources = [{ id: s.submission_number, heading: 'Evidence records for this submission', empty: 'No evidence record names this submission.' },
            { id: s.family_id, heading: 'Evidence records for its product family', empty: 'No evidence record names this family.' }];
        return `
            ${detailHead(`${esc(s.device_name)} <span>${numberHTML(s.submission_number)}</span>`,
                `${esc(label(PATHWAY_LABELS, s.pathway))}, decided ${esc(fmtDate(s.decision_date))}. ${stop(esc(s.organization_name))} Review panel: ${esc(s.panel || 'not listed')}. Product code: ${esc(s.product_code || 'not listed')}.`)}
            ${evidenceHTML(sources, counts.set_aside_by_rule, data, state, drafts, { unit: 'submissions', id: s.submission_number })}

            <h5>What each search found</h5>
            <p>The result is <b>${esc(COVERAGE_LABELS[s.coverage_overall])}</b>${from.length ? `, from: ${esc(from.join('; '))}` : ''}.</p>
            ${innerTable(['Search', 'Result', 'Reason'], coverageOf(s, file).map(c => [esc(data.run.coverage_routes[c.route]), esc(COVERAGE_LABELS[c.state]), esc(c.reason)]))}

            <h5>FDA’s documents</h5>
            ${state.detail ? documentsHTML(docs) : state.detailError ? '<p>The documents could not be loaded.</p>' : '<p role="status">Loading…</p>'}

            <h5>Product family: ${plural(members, 'submission', 'submissions')}</h5>
            <p>“${esc(fam.family_name)}”. ${esc(familyStatus(fam))}. ${esc(aboutNames(members))}</p>
            ${members > 1 ? membersHTML(fam, data) : ''}

            <h5>FDA’s list</h5>
            <p>${plural(s.n_source_rows, 'row', 'rows')} (${s.n_source_rows === 1 ? 'number' : 'numbers'} ${esc((s.source_row_numbers || []).join(', '))})${s.duplicate_class ? ': ' + esc(label(DUPLICATE_LABELS, s.duplicate_class)) : ''}. Company as listed: ${list(s.companies_as_listed)}. Device as listed: ${list(s.device_names_as_listed)}. Decision date as listed: ${list(s.decision_date_as_listed)}.</p>
            ${conflicts ? `<p>Values that differ between the rows:</p><ul>${conflicts}</ul>` : ''}
            ${official}
            ${detailEnd}`;
    }

    function familyDetailHTML(fam, data, state, drafts) {
        const counts = countsOf(fam, data.families);
        const n = fam.submission_numbers.length;
        const sources = [{ id: fam.family_id, heading: 'Evidence records for the family', empty: 'No evidence record names this family.' }]
            .concat(fam.submission_numbers.map(sn => ({ id: sn, heading: `Evidence records for ${sn}`, empty: `No evidence record names ${sn}.` })));
        return `
            ${detailHead(esc(fam.family_name), `${stop(esc((fam.organization_names || []).join('; ')))} ${esc(familyStatus(fam))}. ${esc(aboutNames(n))}`)}
            ${evidenceHTML(sources, counts.set_aside_by_rule, data, state, drafts, { unit: 'families', id: fam.family_id })}
            <h5>${plural(n, 'submission', 'submissions')}</h5>
            ${membersHTML(fam, data)}
            <p>The documents and the result of each search are listed on each submission.</p>
            ${detailEnd}`;
    }

    // ---------------------------------------------------------------- drafts, methods

    // The entry a draft was saved on, if this build still lists it: { unit, id, query } for the
    // "show this entry" button (the query is what the list's search matches: a family is found
    // by its first member's number), or null.
    function entryOf(about, data) {
        if (!about || !data || !about.entry) return null;
        if (about.level === 'family') {
            const fam = ((data.families || {}).families || {})[about.entry];
            return fam && fam.submission_numbers.length ? { unit: 'families', id: about.entry, query: fam.submission_numbers[0], name: fam.family_name } : null;
        }
        const listed = ((data.submissions || {}).submissions || []).some(s => s.submission_number === about.entry);
        return listed ? { unit: 'submissions', id: about.entry, query: about.entry, name: about.entry } : null;
    }

    // Drafts saved while an earlier build was shown. They are never exported (the evidence may
    // have changed), so each is listed with everything it records: its link id, decision and
    // note, and, for a draft saved since drafts carry it, the evidence it was a decision on. A
    // record whose evidence changed has a new link id in a later build, so its draft cannot be
    // reached from the record; this list is where it stays visible until the reader removes it.
    function earlierDraftsHTML(ids, all, data) {
        if (!ids.length) return '';
        const items = ids.map(id => {
            const d = all[id], a = d.about || null, entry = entryOf(a, data);
            const decision = `${esc(label(REVIEW_LABELS, d.human_review))}${d.reviewed_relationship ? ', ' + esc(label(RELATIONSHIP_LABELS, d.reviewed_relationship)) : ''}, dated ${esc(fmtDate(d.reviewed_on))}. Reason: ${esc(d.note)}`;
            const on = a
                ? `On ${a.level === 'family' ? 'family' : 'submission'} ${esc(entry ? entry.name : a.entry)} and study ${esc(a.study)}. ${esc(METHOD_LABELS[a.method] || a.method)}. Quoted: “${esc(a.quote)}”.${entry ? '' : ' That entry is not in this build.'}`
                : 'Saved before drafts recorded the evidence they were on; the link id is all that names it.';
            return `<li><p><code>${esc(id)}</code>${d.run_id ? `, saved against build <code>${esc(d.run_id)}</code>` : ''}: ${decision}</p>
                    <p>${on}</p>
                    <div class="dl-actions">${entry ? `<button type="button" class="outline-btn" data-dl-goto="${esc(entry.unit + '|' + entry.id)}">Show this entry</button>` : ''}
                        <button type="button" class="outline-btn" data-dl-remove-earlier="${esc(id)}">Remove this draft</button></div></li>`;
        }).join('');
        return `
                <h5>${plural(ids.length, 'draft was', 'drafts were')} saved against an earlier build</h5>
                <p>These are not exported, because the evidence each decided on may have changed. Where the record is in this build under the same link id, opening its entry shows the draft, and saving it again exports it. Where the evidence changed, the record has a new link id and needs a new review. The decision and reason stay here until you remove them.</p>
                <ul class="dl-earlier">${items}</ul>`;
    }

    // A section that opens. The browser opens and closes it; state.toggles remembers it for the next draw.
    const foldHTML = (key, title, body, open) => `
            <details class="fold"${open ? ' open' : ''}><summary id="dl-${key}-h" data-dl-toggle="${key}">${title}</summary>
                <div>${body}</div></details>`;

    function draftsHTML(state, run, drafts) {
        const all = drafts.all();
        const ids = Object.keys(all);
        const csv = reviewRowsCSV(all, run);
        const earlier = csv.earlier_build.length;
        const storage = drafts.persisted()
            ? 'Drafts are kept in this browser until they are cleared.'
            : 'This browser does not allow storage here, so drafts last only until the page is closed or reloaded.';
        const exported = state.exportOpen ? `
                <div class="dl-export">
                    <p><b>${esc(EXPORT_SENTENCE)}</b></p>
                    <p>${plural(csv.n_rows, 'row', 'rows')}, in the column order of ${REVIEW_FILE}. The first line is that file’s header; leave it out when adding to a file that already has it.${csv.skipped.length ? ` ${plural(csv.skipped.length, 'incomplete draft is', 'incomplete drafts are')} left out.` : ''}${earlier ? ` ${plural(earlier, 'draft', 'drafts')} saved against an earlier build ${earlier === 1 ? 'is' : 'are'} left out and listed above.` : ''}</p>
                    <label for="dl-export-text">Review rows (CSV)</label>
                    <textarea id="dl-export-text" class="text-field" rows="${Math.min(12, csv.n_rows + 2)}" readonly>${esc(csv.text)}</textarea>
                    <div class="dl-actions">
                        <button type="button" class="outline-btn" data-dl-copy="1">Copy</button>
                        <button type="button" class="outline-btn" data-dl-download="1">Download as a file</button>
                        <span role="status">${esc(state.exportMessage || '')}</span>
                    </div>
                </div>` : '';
        const clear = !ids.length ? '' : state.confirmClear
            ? `<span role="group" aria-label="Clear drafts">Clear ${plural(ids.length, 'draft', 'drafts')} from this browser${earlier ? `, including ${num(earlier)} saved against an earlier build` : ''}?
                    <button type="button" class="outline-btn" data-dl-clear-yes="1">Clear them</button>
                    <button type="button" class="outline-btn" data-dl-clear-no="1">Keep them</button></span>`
            : '<button type="button" class="outline-btn" data-dl-clear="1">Clear drafts</button>';
        return foldHTML('drafts', `Draft reviews saved in this browser${ids.length ? ` (${num(ids.length)})` : ''}`, `
                <p>To draft a review, open an entry above and use “Draft a review of this record” on an evidence record. ${esc(storage)} <span role="status">${ids.length ? `${plural(ids.length, 'draft review', 'draft reviews')}, not yet recorded.` : 'No draft review in this browser.'}</span> Drafts are never added to a published review or to any count on this page.</p>
                ${ids.length ? `<div class="dl-actions">
                    <button type="button" class="outline-btn" data-dl-export="1" aria-expanded="${Boolean(state.exportOpen)}">Export review rows</button>
                    ${clear}
                </div>` : ''}
                ${earlierDraftsHTML(csv.earlier_build, all, state.data)}
                ${exported}`, state.toggles.drafts);
    }

    function methodsHTML(run, summary, open) {
        const s = run.sources || {};
        const part = key => s[key] || {};
        const window_ = x => {
            const [from, to] = [fmtDate(x.first_fetched_at), fmtDate(x.last_fetched_at)];
            return !x.first_fetched_at ? 'dates not recorded' : from === to ? from : `${from} to ${to}`;
        };
        const curatedCount = metric(summary, 'families_curated').numerator;
        const curated = Object.entries(run.curated || {}).map(([file, n]) => `${esc(file)} ${plural(n, 'row', 'rows')}`).join(', ');
        const defs = (title, map) => `<dl class="dl-fields">${Object.entries(map).map(([k, d]) => `<dt>${esc(title(k))}</dt><dd>${esc(d)}</dd>`).join('')}</dl>`;
        const list = items => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
        const sum = part('inventory').sha256;
        const malformed = metric(summary, 'demographic_extractions_malformed').numerator;
        const read = part('demographic_extractions').n_documents;
        return foldHTML('methods', 'How links are made, with sources and limits', `
                <h5>What a link is</h5>
                ${list(['A link is one piece of text found in one source, shown with the place where it stands. It does not say that a study supported, tested or followed a device.',
                    'A submission is linked only where an ID number was found: a study’s number in a document that FDA published for the submission, or the submission’s number in the study’s record.',
                    'A device’s name in a study’s title or intervention points to a product family, never to one submission, because every submission of the family carries that name.',
                    'When the sponsor agrees with the manufacturer, that supports a match. A match is not dropped when they differ, and agreement alone makes none.',
                    'Study dates are shown beside FDA’s decision dates. They decide nothing.'])}
                <h5>Sources of this build</h5>
                ${list([`FDA’s list: ${esc(part('inventory').file || 'file not recorded')}, ${num(part('inventory').n_rows)} rows${sum ? `, checksum <code title="${esc(sum)}">${esc(String(sum).slice(0, 12))}</code>` : ''}.`,
                    `FDA documents: ${num(part('fda_documents').n_lines)} addresses tried, ${esc(window_(part('fda_documents')))}. FDA database pages: ${num(part('fda_database_pages').n_records)} answers, ${esc(window_(part('fda_database_pages')))}. openFDA: ${num(part('openfda').n_records)} answers, ${esc(window_(part('openfda')))}.`,
                    `Registry: ${esc(part('registry').registry || 'not recorded')}, API ${esc(part('registry').registry_api_version || 'not recorded')}, data of ${esc(fmtDate(part('registry').registry_data_timestamp))}; ${num(part('registry').n_records)} answers, ${esc(window_(part('registry')))}.`,
                    `Text extraction: ${esc(part('text_extraction').extraction_version || 'not recorded')}; ${part('text_extraction').ocr === false ? 'text layer only, no reading of scans' : 'whether scans are read is not recorded'}.`,
                    `Curated files applied: ${curated || 'not recorded'}. Reviews by a person applied: ${num((run.reviews || {}).n_applied)} of ${num((run.reviews || {}).n_rows)} rows.`])}
                <h5>What is counted</h5>
                ${defs(k => k.replace(/_/g, ' '), run.counting_units)}
                <h5>Kinds of evidence record</h5>
                ${defs(k => KIND_WORDS[k] || k.replace(/_/g, ' '), Object.fromEntries(run.vocabularies.evidence_kinds.map(k => [k, run.evidence_kinds[k]])))}
                <h5>Limits</h5>
                ${list(['Text is read from the text layer of each PDF. A scanned page is not read, and a study number on it is not found.',
                    'A search by name finds only studies whose title or intervention carries the listed name. A study that never names the device is not found, and a name shared with other products brings up studies of those products.',
                    curatedCount === 0 ? 'Product families are grouped by rule and none is curated, so their number is not a number of products.' : 'Families not marked as curated are grouped by rule and are not a count of products.',
                    `The demographic extractions${typeof read === 'number' ? ` were made on ${plural(read, 'document', 'documents')}` : ' are a pilot'}, and ${malformed === 1 ? '1 is' : `${malformed ? num(malformed) : 'none'} are`} malformed. Which population each describes is not settled. Counts from FDA filings are never added to registry counts.`,
                    'This is one retrieval, frozen. FDA and the registry can change what they serve; a later build is a different build with its own id.',
                    'A family’s records are listed on each of its submissions. The tallies on a row describe that row and are not totals.',
                    `Tests, checksums and a reproducible build show that the rules were applied as written. They do not show that a link is right. That is a person’s review, recorded in ${REVIEW_FILE}.`])}
                <p class="dl-build">Build ${esc(run.run_id)}${run.build_run_id ? ` (engine build ${esc(run.build_run_id)})` : ''}, made ${esc(fmtDate(run.generated_at))}, method ${esc(run.method_version || 'not recorded')}, engine commit ${esc((run.producer || {}).commit ? String(run.producer.commit).slice(0, 10) : 'not recorded')}. Built by hand, not every week.</p>`, open);
    }

    // ---------------------------------------------------------------- the live view

    const state = { data: null, unit: 'submissions', coverage: '', pathway: '', query: '', page: 0, open: null,
                    evidence: null, evidenceError: null, evidenceLoading: null, allLinked: false, narrow: false,
                    detail: null, detailError: null, setAside: null, setAsideError: null, setAsideLoading: false, showSetAside: false,
                    working: {}, messages: {}, toggles: {}, exportOpen: false, exportMessage: '', confirmClear: false, request: 0,
                    dataLoading: null };
    let head = null;        // the promise of { run, summary, current }, shared with the Device list's counts
    let store = null;

    // run.json and summary.json, checked. This family is published by hand, so the page's
    // weekly cache key says nothing about it: the manifest is always read past the browser
    // cache, and any other file that names a different build is a cached copy of an earlier
    // one and is read once more past the cache. Rejects when the files are absent or fail the
    // contract; the caller decides what to show instead.
    function loadHead(fetchJSON) {
        if (!head) {
            head = (async () => {
                const run = await fetchJSON(BASE + 'run.json', true);
                const current = async name => {
                    const file = await fetchJSON(BASE + name);
                    return file && run && file.run_id !== run.run_id ? fetchJSON(BASE + name, true) : file;
                };
                const summary = await current('summary.json');
                const problem = dataProblem(run, summary, null);
                if (problem) throw new Error(problem);
                return { run, summary, current };
            })();
            head.catch(() => { head = null; });     // a failed load may be tried again
        }
        return head;
    }

    function indexBySource(file) {
        const by = {};
        for (const rec of file.records) (by[rec.source.id] = by[rec.source.id] || []).push(rec);
        return by;
    }

    // On a phone the browser of every submission is a section that opens, like those below it.
    function paneHTML(drafts) {
        const { run, summary } = state.data;
        const n = inState(summary, LINKED);
        const browse = `${controlsHTML(state, run)}${listHTML(state.data, state, drafts)}`;
        return `
            ${headHTML(summary)}
            ${outcomesHTML(run, summary)}
            ${n ? `<section class="tab-section"><h3 id="dl-linked-h" tabindex="-1">${n === 1 ? 'The submission and its studies' : `The ${num(n)} submissions and their studies`}</h3>
                <div id="dl-linked">${linkedHTML(state.data, state)}</div></section>` : ''}
            <div class="tab-section tab-columns">
                <section>${evidenceSummaryHTML(summary)}</section>
                <section>${notesHTML(run, summary)}</section>
            </div>
            ${state.narrow ? '' : `<section class="tab-section"><h3 id="dl-browse-h">Browse every submission</h3>${browse}</section>`}
            <div class="tab-section">
                ${state.narrow ? foldHTML('browse', 'Browse every submission', browse, state.toggles.browse) : ''}
                ${draftsHTML(state, run, drafts)}
                ${methodsHTML(run, summary, state.toggles.methods)}
            </div>`;
    }

    // The pane's first load (head, submissions and families), shared: an open made while it is in
    // flight (the reader switching panes and back) waits for the same load instead of starting a
    // second one. It is cleared once it settles, so a failed load is asked again on the next open.
    function loadData(fetchJSON) {
        if (!state.dataLoading) {
            const load = (async () => {
                const h = await loadHead(fetchJSON);
                const [submissions, families] = await Promise.all([h.current('submissions.json'), h.current('families.json')]);
                const loaded = { run: h.run, summary: h.summary, current: h.current, submissions, families };
                const problem = dataProblem(loaded.run, loaded.summary, { submissions, families });
                if (problem) throw new Error(problem);
                state.data = loaded;
            })();
            state.dataLoading = load;
            const settle = () => { if (state.dataLoading === load) state.dataLoading = null; };
            load.then(settle, settle);
        }
        return state.dataLoading;
    }

    const phone = root.matchMedia ? root.matchMedia('(max-width: 45em)') : null;

    // deps.fetchJSON(path, reload) -> parsed JSON, throwing 'HTTP <status>' on an HTTP error.
    // deps.meta (optional) is the element for the title line's text, and deps.listSha256 the
    // checksum of the list that the Device list pane drew. deps.storage (optional) stands in for
    // localStorage; deps.today (optional) for the date.
    async function open(el, deps) {
        const fetchJSON = deps.fetchJSON;
        if (!store) {
            let storage = deps.storage;
            if (storage === undefined) { try { storage = root.localStorage; } catch (e) { storage = null; } }
            store = draftStore(storage || null);
        }
        const today = () => (deps.today ? deps.today() : localDate());
        if (!state.data) {
            el.innerHTML = '<p class="tab-note" role="status">Loading the study links…</p>';
            try { await loadData(fetchJSON); } catch (err) {
                // An open that shares a load which failed draws the failure only while no data is
                // held; the pane is never replaced by an error once it has been drawn from good data.
                if (state.data) return;
                const message = String((err && err.message) || err);
                el.innerHTML = /HTTP 404/.test(message)
                    ? '<p class="tab-note">The study-link data is not available on this site.</p>'
                    : `<p class="tab-note" role="alert">The study-link data could not be read: ${esc(message)}.</p>`;
                return;
            }
        }
        const data = state.data;
        if (deps.meta) deps.meta.textContent = metaText(data.run, deps.listSha256);

        // A draw replaces the pane's markup, and with it whichever control had focus. The
        // caller names the element that should hold focus afterwards, by selector.
        function draw(focus) {
            el.innerHTML = paneHTML(store);
            const target = focus && el.querySelector ? el.querySelector(focus) : null;
            if (target && target.focus) target.focus({ preventScroll: true });
            return target;
        }
        const openerSelector = () => (state.open ? `[data-dl-open="${attr(state.open.id)}"]` : null);
        // Redraw while keeping focus on the control that had it. A control is found again by its id
        // or data-dl-* attribute; one with neither (a study or document link) by its place among
        // the pane's focusable controls, which a redraw that changes only text or state keeps.
        const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]';
        function redrawKeepingFocus() {
            const a = typeof document !== 'undefined' ? document.activeElement : null;
            const inside = a && a !== el && el.contains && el.contains(a);
            let selector = null, index = -1;
            if (inside && a.id) selector = `#${a.id}`;
            for (const name of (inside && !selector && a.getAttributeNames ? a.getAttributeNames() : [])) {
                if (name.startsWith('data-dl-')) { selector = `[${name}="${attr(a.getAttribute(name))}"]`; break; }
            }
            if (inside && !selector && el.querySelectorAll) index = Array.from(el.querySelectorAll(FOCUSABLE)).indexOf(a);
            draw(selector);
            if (index >= 0) {
                const again = Array.from(el.querySelectorAll(FOCUSABLE))[index];
                if (again && again.focus) again.focus({ preventScroll: true });
            }
        }

        // One load of a file's worth of state, shared by whoever waits for it, and cleared once it
        // lands, so that a load that failed is asked again the next time.
        function shared(key, work) {
            if (!state[key]) {
                const load = work();
                state[key] = load;
                load.then(() => { if (state[key] === load) state[key] = null; });
            }
            return state[key];
        }
        const reason = err => String((err && err.message) || err);
        function ensureEvidence() {
            if (state.evidence) return Promise.resolve();
            return shared('evidenceLoading', async () => {
                state.evidenceError = null;
                try {
                    const file = await data.current('evidence.json');
                    const problem = dataProblem(data.run, data.summary, { evidence: file });
                    if (problem) throw new Error(problem);
                    state.evidence = { file, bySource: indexBySource(file) };
                } catch (err) { state.evidenceError = reason(err); }
            });
        }
        // What an opened row needs: the evidence records and the documents they stand in. A row
        // opened while they load waits for the same load.
        function ensureDetail() {
            if (state.detail) return Promise.resolve();
            return shared('detailLoading', async () => {
                state.detailError = null;
                try {
                    const [documents] = await Promise.all([data.current('documents.json'), ensureEvidence()]);
                    const problem = state.evidence ? dataProblem(data.run, data.summary, { documents }) : state.evidenceError;
                    if (problem) throw new Error(problem);
                    const docsById = {};
                    for (const list of Object.values(documents.documents)) for (const d of list) docsById[d.document_id] = d;
                    state.detail = { evidence: state.evidence.file, bySource: state.evidence.bySource, documents, docsById };
                } catch (err) { state.detailError = reason(err); }
            });
        }
        // Reads the studies that the linked submissions name, then fills their list alone: a draw of
        // the whole pane would take the caret from a reader who has begun to type.
        async function fillLinked() {
            if (state.evidence || !inState(data.summary, LINKED)) return;
            await ensureEvidence();
            const part = el.querySelector('#dl-linked');
            if (part) part.innerHTML = linkedHTML(data, state);
        }

        // Opens an entry under its row. `from` is set when a control elsewhere on the pane asked
        // for it: { study } then names the record to show, and the page scrolls to it.
        async function openRow(id, from) {
            const request = ++state.request;
            state.open = { unit: state.unit, id };
            state.showSetAside = false;
            const show = () => {
                const record = from && from.study && state.detail ? `[data-dl-study="${attr(from.study)}"]` : null;
                const target = (record && draw(record)) || draw('#dl-detail');
                if (from && target && target.scrollIntoView) target.scrollIntoView({ block: 'start' });
            };
            show();
            if (!state.detail) {
                await ensureDetail();
                // The latest choice wins: a file that arrives after the row was closed, or
                // another opened, redraws nothing.
                if (request !== state.request || !state.open || state.open.id !== id) return;
                show();
            }
        }
        function closeRow() {
            const back = openerSelector();
            state.request++;
            state.open = null; state.showSetAside = false;
            draw(back);
        }

        async function showSetAside() {
            const request = state.request;
            if (!state.setAside) {
                state.setAsideLoading = true;
                draw('[data-dl-setaside]');
                try {
                    const file = await data.current('evidence_set_aside.json');
                    const problem = dataProblem(data.run, data.summary, { setAside: file });
                    if (problem) throw new Error(problem);
                    state.setAside = { file, bySource: indexBySource(file) };
                    state.setAsideError = null;
                } catch (err) { state.setAsideError = String((err && err.message) || err); }
                state.setAsideLoading = false;
                if (request !== state.request) {
                    // Another row, or this one again, was opened while the file loaded: redraw it so its
                    // button is no longer "Loading…", without opening the records it did not ask for,
                    // and with focus where the reader left it.
                    if (state.open) redrawKeepingFocus();
                    return;
                }
            }
            state.showSetAside = true;
            // After a failed load the records are not drawn, so focus goes to the retry button that
            // replaced the one pressed; otherwise a keyboard user is left outside the pane.
            draw(state.setAsideError ? '[data-dl-setaside]' : '#dl-setaside');
        }

        function saveDraft(id) {
            const w = state.working[id] || store.get(id) || {};
            const draft = { human_review: w.human_review || '', reviewed_relationship: w.reviewed_relationship || '',
                            note: String(w.note || '').trim(), reviewed_on: today(), run_id: data.run.run_id };
            // What the decision was on, kept with the draft so that it stays readable if a later
            // build gives the record a new link id (any change in its evidence does).
            const rec = [state.detail && state.detail.evidence, state.setAside && state.setAside.file]
                .flatMap(f => (f && f.records) || []).find(r => r.link_id === id);
            if (rec) draft.about = { level: rec.source.entity_type, entry: rec.source.id, study: (rec.target || {}).id || '',
                                     method: rec.method, quote: (rec.evidence || {}).quote || '' };
            const problem = draftProblem(draft, data.run);
            if (problem) { state.messages[id] = problem; state.working[id] = w; draw(`[data-dl-save="${attr(id)}"]`); return; }
            store.set(id, draft);
            delete state.working[id];
            state.messages[id] = 'Draft saved in this browser. Not yet recorded.';
            state.toggles['review:' + id] = true;
            draw(`[data-dl-save="${attr(id)}"]`);
        }

        function download(text) {
            try {
                const url = root.URL.createObjectURL(new root.Blob([text], { type: 'text/csv' }));
                const a = root.document.createElement('a');
                a.href = url; a.download = `device-review-rows-${today()}.csv`;
                root.document.body.appendChild(a); a.click(); a.remove();
                root.URL.revokeObjectURL(url);
                return 'File saved by the browser.';
            } catch (e) { return 'This browser could not save a file. Copy the text instead.'; }
        }

        el.onclick = ev => {
            const b = ev.target && ev.target.closest ? ev.target.closest('button, summary') : null;
            if (!b || (el.contains && !el.contains(b))) return;
            const d = b.dataset || {};
            if (d.dvName !== undefined) { root.DeviceList.toggleName(b); return; }
            if (d.dlAll) { state.allLinked = true; draw('#dl-linked-h'); return; }
            if (d.dlEvidence) { state.evidenceError = null; draw('#dl-linked-h'); fillLinked(); return; }
            if (d.dlToggle) { state.toggles[d.dlToggle] = !(b.parentElement && b.parentElement.open); return; }   // the browser opens it; remember for the next draw
            if (d.dlUnit) { state.unit = d.dlUnit; state.page = 0; state.open = null; state.request++; draw(`[data-dl-unit="${attr(d.dlUnit)}"]`); return; }
            if (d.dlPage !== undefined) {
                // Focus stays on the direction pressed; at the first or last page, which has no
                // such button, it moves to the other one.
                const p = Math.max(0, parseInt(d.dlPage, 10) || 0);
                const dir = p >= state.page ? 1 : -1;
                state.page = p; state.open = null; state.request++;
                if (!draw(`[data-dl-page="${p + dir}"]`)) {
                    const other = el.querySelector ? el.querySelector(`[data-dl-page="${p - dir}"]`) : null;
                    if (other && other.focus) other.focus({ preventScroll: true });
                }
                return;
            }
            if (d.dlOpen) { if (state.open && state.open.id === d.dlOpen && state.open.unit === state.unit) closeRow(); else openRow(d.dlOpen); return; }
            if (d.dlClose) { closeRow(); return; }
            if (d.dlSetaside) { showSetAside(); return; }
            if (d.dlSave) { saveDraft(d.dlSave); return; }
            if (d.dlRemoveEarlier) { store.remove(d.dlRemoveEarlier); delete state.working[d.dlRemoveEarlier]; draw(store.all()[d.dlRemoveEarlier] ? null : '#dl-drafts-h'); return; }
            if (d.dlGoto) {
                // Clear the filters and search for the entry, so its row is on the first page.
                const [unit, id, study] = String(d.dlGoto).split('|');
                const entry = entryOf({ level: unit === 'families' ? 'family' : 'submission', entry: id }, data);
                if (!entry) return;
                state.unit = unit; state.coverage = ''; state.pathway = ''; state.query = entry.query; state.page = 0;
                state.toggles.browse = true;
                openRow(id, { study }); return;
            }
            if (d.dlRemove) { store.remove(d.dlRemove); delete state.working[d.dlRemove]; state.messages[d.dlRemove] = 'Draft removed.'; draw(`[data-dl-save="${attr(d.dlRemove)}"]`); return; }
            if (d.dlExport) { state.exportOpen = !state.exportOpen; state.exportMessage = ''; draw(state.exportOpen ? '#dl-export-text' : '[data-dl-export]'); return; }
            if (d.dlCopy) {
                const text = reviewRowsCSV(store.all(), data.run).text;
                const done = message => { state.exportMessage = message; draw('[data-dl-copy]'); };
                try { root.navigator.clipboard.writeText(text).then(() => done('Copied.'), () => done('This browser did not allow copying. Select the text and copy it.')); }
                catch (e) { done('This browser did not allow copying. Select the text and copy it.'); }
                return;
            }
            if (d.dlDownload) { state.exportMessage = download(reviewRowsCSV(store.all(), data.run).text); draw('[data-dl-download]'); return; }
            if (d.dlClear) { state.confirmClear = true; draw('[data-dl-clear-no]'); return; }
            if (d.dlClearNo) { state.confirmClear = false; draw('[data-dl-clear]'); return; }
            if (d.dlClearYes) { store.clear(); state.confirmClear = false; state.exportOpen = false; state.working = {}; state.messages = {}; draw('#dl-drafts-h'); }
        };
        el.onchange = ev => {
            const t = ev.target || {}; const d = t.dataset || {};
            if (t.id === 'dl-coverage' || t.id === 'dl-pathway') {
                state[t.id === 'dl-coverage' ? 'coverage' : 'pathway'] = t.value; state.page = 0; state.open = null; state.request++;
                draw('#' + t.id); return;
            }
            // Form values are kept as the reader sets them, so a redraw does not lose them.
            const base = id => state.working[id] || { ...(store.get(id) || {}) };
            if (d.dlDecision && t.checked !== false) { state.working[d.dlDecision] = { ...base(d.dlDecision), human_review: t.value }; return; }
            if (d.dlRelationship) { state.working[d.dlRelationship] = { ...base(d.dlRelationship), reviewed_relationship: t.value }; }
        };
        el.oninput = ev => {
            const t = ev.target || {}; const d = t.dataset || {};
            if (d.dlNote) { state.working[d.dlNote] = { ...(state.working[d.dlNote] || store.get(d.dlNote) || {}), note: t.value }; return; }
            if (t.id !== 'dl-search') return;
            state.query = t.value; state.page = 0; state.open = null; state.request++;
            const s = draw('#dl-search');
            if (s && s.setSelectionRange) s.setSelectionRange(s.value.length, s.value.length);
        };
        el.onkeydown = ev => { if (ev.key === 'Escape' && state.open) { if (ev.preventDefault) ev.preventDefault(); closeRow(); } };
        state.narrow = Boolean(phone && phone.matches);
        if (phone) phone.onchange = () => { state.narrow = phone.matches; redrawKeepingFocus(); };
        draw();
        fillLinked();
    }

    root.DeviceLinks = {
        open, loadHead,
        // for the tests
        dataProblem, coverageOf, countsOf, expandRecord, filterSubmissions, filterFamilies, draftProblem, reviewRowsCSV,
        draftStore, localDate, fmtDate, metaText, headHTML, outcomesHTML, studiesOf, linkedHTML, evidenceSummaryHTML, notesHTML,
        controlsHTML, tallyText, listHTML, recordHTML, submissionDetailHTML, familyDetailHTML, documentsHTML, draftsHTML, methodsHTML,
        COVERAGE_LABELS, COVERAGE_MEANING, NEGATIVE_FINDING, REVIEW_COLUMNS, EXPORT_SENTENCE, FAMILY_MARK, STORAGE_KEY,
    };
})(typeof globalThis !== 'undefined' ? globalThis : this);
