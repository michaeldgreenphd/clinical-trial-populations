/*
 * AI Devices tab, "Device list" pane: FDA's list of AI-enabled devices, from the copy in data/.
 *
 * app.js reads the list (a CSV), takes the checksum of its bytes and calls
 * DeviceList.open(el, { rows, sha256, meta }). Every number drawn here is a count of the list's
 * own lines, or that count as a share of all of them. A line is called an entry and never a
 * device: some submission numbers stand on more than one line, and one product can have several
 * submissions.
 *
 * The numbers of submissions and product families come from the device-linkage build
 * (data/devices/, read by device_links.js) through DeviceList.setUnits. They are shown only when
 * that build was made from this very file: its recorded checksum must equal the one taken here.
 * An equal number of lines is not enough, because the fallback CSV has as many as the enriched one.
 */
(function (root) {
    'use strict';

    // FDA's date for this copy. No line of the list carries it; the raw file's name does
    // (data/ai-ml-enabled-devices-csv_20260305.csv), and a test holds the two together.
    const LIST_DATE = '2026-03-05';
    const FDA_LIST = 'https://www.fda.gov/medical-devices/software-medical-device-samd/artificial-intelligence-enabled-medical-devices';
    const FDA_RECORD = 'https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/';
    // The start of a submission number names its route to market.
    const ROUTES = [
        { name: '510(k)', prefix: 'K', record: 'cfPMN/pmn.cfm?ID=', means: 'Cleared as equivalent to a device already on the market' },
        { name: 'De Novo', prefix: 'DEN', record: 'cfpmn/denovo.cfm?id=', means: 'New kind of device, low to moderate risk' },
        { name: 'PMA', prefix: 'P', record: 'cfpma/pma.cfm?id=', means: 'Full approval on clinical evidence, the strictest review' },
    ];
    const OTHER = { name: 'Other', record: null, means: 'A submission number of a kind this page does not know' };
    const FIRST_YEAR = 2010;    // the years before it share one column
    const SMALL_PANEL = 10;     // panels with fewer entries share one row, which opens
    const STACK = 5;            // dots in one stack
    const SIZES = [15, 25, 50];

    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const num = n => n.toLocaleString('en-US');
    const share = (n, of) => (of ? (100 * n / of).toFixed(1) + '%' : '');
    const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;

    // ---------------------------------------------------------------- reading a line

    const routeOf = number => {
        const sn = String(number || '').trim().toUpperCase();
        return ROUTES.find(r => sn.startsWith(r.prefix)) || OTHER;
    };
    const recordUrl = number => {
        const { record } = routeOf(number);
        return record ? FDA_RECORD + record + encodeURIComponent(String(number).trim()) : null;
    };
    // FDA writes 12/30/25 or 12/30/2025. Anything else is no date.
    function dateOf(row) {
        const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(String(row['Date of Final Decision'] || '').trim());
        if (!m || !MONTHS[m[1] - 1]) return null;
        const year = m[3].length === 4 ? +m[3] : +m[3] + (+m[3] >= 90 ? 1900 : 2000);
        return { year, month: +m[1], day: +m[2], order: year * 10000 + m[1] * 100 + +m[2] };
    }
    const dateText = d => (d ? `${d.day} ${MONTHS[d.month - 1].slice(0, 3)} ${d.year}` : 'Not recorded');
    const listDate = () => { const [y, m, d] = LIST_DATE.split('-'); return `${+d} ${MONTHS[m - 1]} ${y}`; };
    const productCode = row => row['Primary Product Code'] || row['Product Code'] || '';

    // ---------------------------------------------------------------- counting lines

    function count(rows) {
        const panels = new Map();
        const byRoute = new Map(ROUTES.concat(OTHER).map(r => [r.name, { ...r, n: 0, years: new Map() }]));
        let first = Infinity, last = -Infinity, undated = 0;
        for (const row of rows) {
            const route = byRoute.get(routeOf(row['Submission Number']).name);
            const panel = row['Panel (Lead)'] || 'Not recorded';
            const date = dateOf(row);
            route.n += 1;
            panels.set(panel, (panels.get(panel) || 0) + 1);
            if (!date) { undated += 1; continue; }
            route.years.set(date.year, (route.years.get(date.year) || 0) + 1);
            first = Math.min(first, date.year);
            last = Math.max(last, date.year);
        }
        // One column per year from FIRST_YEAR on, empty years included, after one for all before it.
        const columns = [];
        if (first < FIRST_YEAR) columns.push({ label: `to ${FIRST_YEAR - 1}`, holds: y => y < FIRST_YEAR });
        for (let y = Math.max(FIRST_YEAR, first); y <= last; y++) columns.push({ label: String(y), holds: v => v === y });
        const inColumn = (years, c) => [...years].reduce((n, [y, k]) => n + (c.holds(y) ? k : 0), 0);
        return {
            total: rows.length, first, last, undated, columns: columns.map(c => c.label),
            routes: [...byRoute.values()].filter(r => r.n || r.name !== OTHER.name)
                .map(({ name, means, n, years }) => ({ name, means, n, years: columns.map(c => inColumn(years, c)) })),
            panels: [...panels].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
        };
    }
    const entriesIn = (c, year) => {
        const at = c.columns.indexOf(String(year));
        return at < 0 ? null : c.routes.reduce((n, r) => n + r.years[at], 0);
    };

    // ---------------------------------------------------------------- the pane, part by part

    function metaText(c) {
        const years = Number.isFinite(c.first) ? ` · decisions from ${c.first} to ${c.last}` : '';
        return `${plural(c.total, 'entry', 'entries')} on FDA’s list of ${listDate()}${years}`;
    }

    function findingHTML(c) {
        const cleared = c.routes.find(r => r.name === '510(k)');
        // The list's last year is complete only if the list is from a later one.
        const to = Number(LIST_DATE.slice(0, 4)) > c.last ? c.last : c.last - 1;
        const then = entriesIn(c, to - 9), now = entriesIn(c, to);
        const growth = then === null || now === null ? '' : ` The list has ${plural(then, 'entry', 'entries')} decided in ${to - 9} and ${num(now)} decided in ${to}.`;
        return `
            <h3 class="tab-headline">${Math.round(100 * cleared.n / c.total)}% of the entries on FDA’s AI device list were cleared as equivalent to a device already on the market.</h3>
            <p class="tab-lead">That route is called 510(k).${growth}</p>`;
    }

    // The columns that keep their label where there is no room for all: the ends, the first year
    // the finding names, and one between it and the end.
    function keptColumns(c) {
        const end = c.columns.length - 1, from = Math.max(0, end - 9);
        return new Set([0, from, Math.floor((from + end) / 2), end]);
    }

    const columnClass = (c, kept, i) => {
        const names = [c.columns[i].startsWith('to ') ? 'dv-early' : '', kept.has(i) ? 'dv-kept' : ''].filter(Boolean).join(' ');
        return names ? ` class="${names}"` : '';
    };

    function yearsHTML(c) {
        const kept = keptColumns(c);
        return `<span class="dv-years" aria-hidden="true">${c.columns.map((label, i) => `<span${columnClass(c, kept, i)}>${label}</span>`).join('')}</span>`;
    }

    // A route's entries by year: bars where there are many, one dot for each entry where there are few.
    function plotHTML(route, c, top) {
        const kept = keptColumns(c);
        const spoken = `${route.name} entries by year of decision: ` + c.columns.map((label, i) => (route.years[i] ? `${label}, ${route.years[i]}` : '')).filter(Boolean).join('; ');
        const few = Math.max(...route.years) <= 4 * STACK;
        const cell = few
            ? n => Array.from({ length: Math.ceil(n / STACK) }, (_, s) => `<span>${'<i></i>'.repeat(Math.min(STACK, n - s * STACK))}</span>`).join('')
            : n => (n ? `<b>${num(n)}</b><i style="--h:${(n / top).toFixed(4)}"></i>` : '');
        return `<div class="${few ? 'dv-dots' : 'dv-bars'}" role="img" aria-label="${esc(spoken)}">${route.years.map((n, i) => `<span${columnClass(c, kept, i)}>${cell(n)}</span>`).join('')}</div>`;
    }

    // A native table whose rows become two lines on a phone. Changing a table's display drops its
    // roles in some browsers, so each part names its own.
    function routesHTML(c) {
        const top = Math.max(...c.routes.flatMap(r => r.years));
        const many = c.routes.filter(r => Math.max(...r.years) > 4 * STACK).map(r => r.name);
        const few = c.routes.filter(r => !many.includes(r.name)).map(r => r.name);
        const key = [many.length ? `${many.join(' and ')} bars are entries per year.` : '', few.length ? `Each ${few.join(' or ')} dot is one entry.` : '',
            c.undated ? `${plural(c.undated, 'entry has', 'entries have')} no decision date and ${c.undated === 1 ? 'is' : 'are'} not drawn.` : ''].filter(Boolean).join(' ');
        return `
            <table class="plain-table dv-routes" role="table">
                <thead role="rowgroup"><tr role="row">
                    <th scope="col" role="columnheader">Route to market</th>
                    <th scope="col" role="columnheader" class="num">Entries</th>
                    <th scope="col" role="columnheader" class="num">Share<span class="sr-only"> of all entries</span></th>
                    <th scope="col" role="columnheader" class="dv-plot">Entries by year of FDA’s decision${yearsHTML(c)}</th>
                </tr></thead>
                <tbody role="rowgroup">${c.routes.map(r => `<tr role="row">
                    <th scope="row" role="rowheader"><b>${esc(r.name)}</b><small>${esc(r.means)}</small></th>
                    <td role="cell" class="num">${num(r.n)}</td>
                    <td role="cell" class="num">${share(r.n, c.total)}</td>
                    <td role="cell" class="dv-plot">${plotHTML(r, c, top)}</td></tr>`).join('')}</tbody>
            </table>
            <div class="dv-years-foot" aria-hidden="true">${yearsHTML(c)}Year of FDA’s decision</div>
            <p class="tab-note">${esc(key)}</p>`;
    }

    function panelsHTML(c, open) {
        const large = c.panels.filter(([, n]) => n >= SMALL_PANEL), small = c.panels.filter(([, n]) => n < SMALL_PANEL);
        const top = c.panels[0][1];
        const cells = n => `<td class="num">${num(n)}</td><td class="tab-bar"><i style="--w:${(n / top).toFixed(4)}"></i></td><td class="num">${share(n, c.total)}</td>`;
        const row = ([name, n], cls) => `<tr${cls || ''}><th scope="row">${esc(name)}</th>${cells(n)}</tr>`;
        const rest = small.length < 2 ? small.map(p => row(p)).join('')
            : `<tr><th scope="row"><button type="button" class="text-link" data-dv-panels aria-expanded="${Boolean(open)}">${small.length} other panels</button></th>${cells(small.reduce((a, [, n]) => a + n, 0))}</tr>`
                + small.map(p => row(p, ` class="dv-small-panel"${open ? '' : ' hidden'}`)).join('');
        return `
            <h3>${Math.round(100 * top / c.total)}% of the entries are for ${esc(c.panels[0][0].toLowerCase())}</h3>
            <table class="plain-table dv-panels">
                <thead><tr><th scope="col">Review panel</th><th scope="col" class="num">Entries</th><td></td><th scope="col" class="num">Share<span class="sr-only"> of all entries</span></th></tr></thead>
                <tbody>${large.map(p => row(p)).join('')}${rest}</tbody>
            </table>`;
    }

    // What an entry is. units: { run, summary } of the device-linkage build, or null while it is
    // read or when it cannot be used. The build's counts describe this list only if it was made
    // from the same bytes; otherwise the text says why they are not shown.
    function unitText(c, sha256, units) {
        const what = 'One entry is one line of FDA’s list, not one device. Some submission numbers stand on more than one line, and one product can have several submissions.';
        const n = key => { const d = units && units.summary && units.summary.denominators && units.summary.denominators[key]; return d && typeof d.n === 'number' ? d.n : null; };
        const listed = n('source_rows');
        if (listed === null || n('submissions') === null || n('families') === null) return what;
        const recorded = ((units.run && units.run.sources && units.run.sources.inventory) || {}).sha256;
        const built = typeof recorded === 'string' ? recorded.toLowerCase() : null;
        const drawn = typeof sha256 === 'string' ? sha256.toLowerCase() : null;
        if (listed === c.total && built && built === drawn) {
            return `${what} The ${num(c.total)} entries are ${num(n('submissions'))} submissions. A rule that compares maker and device name sorts those into ${num(n('families'))} product families.`;
        }
        const why = listed !== c.total ? `they were counted on a list of ${num(listed)} entries, not this one`
            : built && drawn ? 'they were counted on a different copy of FDA’s list'
                : 'this page could not confirm that they were counted on this list';
        return `${what} The numbers of submissions and product families are not shown: ${why}.`;
    }

    function notesHTML(c, sha256, units) {
        const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
        return `
            <h3>Before you use this list</h3>
            <dl class="labeled-notes">
                <div><dt>What is counted</dt><dd id="dv-units">${esc(unitText(c, sha256, units))}</dd></div>
                <div><dt>Products, not trials</dt><dd>Every entry has FDA marketing authorization. Study links shows the few that share an ID number with a registered study.</dd></div>
                <div><dt>Who was studied</dt><dd>FDA does not systematically publish demographics for the studies behind these devices.</dd></div>
                <div><dt>Date of this copy</dt><dd>This is FDA’s list of ${listDate()}. FDA adds to its list from time to time, and says that it does not cover every AI device. ${link(FDA_LIST, 'See FDA’s current list')}</dd></div>
            </dl>`;
    }

    // ---------------------------------------------------------------- finding a device

    // The lines a reader's choices leave, in their order. Search reads what the table shows.
    function find(rows, { query, route, oldest }) {
        const q = String(query || '').trim().toLowerCase();
        const shown = row => [row['Device'], row['Company'], row['Panel (Lead)'], row['Submission Number'], routeOf(row['Submission Number']).name,
            productCode(row), row['Date of Final Decision'], dateText(dateOf(row))];
        const kept = rows.filter(row => (route === 'all' || routeOf(row['Submission Number']).name === route)
            && (!q || shown(row).some(v => String(v || '').toLowerCase().includes(q))));
        // An entry without a date goes last in either order.
        const at = new Map(kept.map(row => [row, (dateOf(row) || {}).order]));
        return kept.sort((a, b) => {
            const x = at.get(a), y = at.get(b);
            if (x === undefined || y === undefined) return (x === undefined) - (y === undefined);
            return oldest ? x - y : y - x;
        });
    }

    // A name that lists every model takes many lines. Its first words stand for it.
    function shortName(listed) {
        const name = String(listed || 'Not recorded'), words = name.split(/\s+/);
        if (words.length <= 6 && name.length <= 60) return name;
        let short = words.slice(0, 6).join(' ');
        if (short.length > 60) short = short.slice(0, 57).replace(/\s+\S*$/, '');
        return short.replace(/[;,]$/, '') + '…';
    }
    // The short name with a button that opens the full one, and the button's work.
    function nameHTML(listed) {
        const name = String(listed || 'Not recorded'), short = shortName(listed);
        return short === name ? esc(name)
            : `<span>${esc(short)}</span><span hidden>${esc(name)}</span> <button type="button" class="text-link" data-dv-name aria-expanded="false">more</button>`;
    }
    function toggleName(button) {
        const open = button.getAttribute('aria-expanded') !== 'true';
        const [short, full] = button.parentElement.querySelectorAll('span');
        short.hidden = open;
        full.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
        button.textContent = open ? 'less' : 'more';
    }

    // FDA's summary of the decision, where the engine's fetch got a file at the address it expects.
    // Where it did not, FDA may hold the summary under another name, on the submission's own page.
    function summaryHTML(row, text) {
        const got = v => v && v !== 'Not Found';
        if (!got(row['pdf_url']) || !got(row['local_pdf_path'])) return 'No direct link';
        return `<a href="${esc(row['pdf_url'])}" target="_blank" rel="noopener">${text}<span class="sr-only"> of ${esc(row['Submission Number'])}</span></a>`;
    }

    function rowHTML(row) {
        const number = row['Submission Number'] || '', url = recordUrl(number), date = dateText(dateOf(row)), route = routeOf(number).name;
        const record = url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(number)}</a>` : esc(number || 'Not recorded');
        const panel = esc(row['Panel (Lead)'] || 'Not recorded');
        return `<tr>
                <td>${esc(date)}</td>
                <th scope="row">${nameHTML(row['Device'])}<small>${esc(row['Company'])}</small><small class="dv-narrow">${esc(date)}, ${esc(route)}, ${panel}</small><small class="dv-narrow dv-links">${record}${summaryHTML(row, 'Summary PDF')}</small></th>
                <td>${panel}</td><td>${esc(route)}</td><td>${record}</td><td>${esc(productCode(row))}</td><td>${summaryHTML(row, 'PDF')}</td></tr>`;
    }

    function findShellHTML(c, state) {
        const press = (attr, value, text, on) => `<button type="button" data-dv-${attr}="${esc(value)}" aria-pressed="${on}">${esc(text)}</button>`;
        return `
            <h3 id="dv-find-h">Find a device</h3>
            <div class="dv-controls">
                <div class="text-switch" role="group" aria-label="Route to market"><span aria-hidden="true">Route</span>${press('route', 'all', 'All', state.route === 'all')}${c.routes.map(r => press('route', r.name, r.name, state.route === r.name)).join('')}</div>
                <div class="text-switch" role="group" aria-label="Order by decision date"><span aria-hidden="true">Order</span>${press('oldest', 'false', 'Newest first', !state.oldest)}${press('oldest', 'true', 'Oldest first', state.oldest)}</div>
                <div class="dv-search"><label for="dv-search">Device, company or panel</label><input type="search" id="dv-search" class="text-field" autocomplete="off" value="${esc(state.query)}"></div>
            </div>
            <table class="plain-table dv-list" aria-labelledby="dv-find-h">
                <thead><tr><th scope="col">Decision</th><th scope="col">Device and company</th><th scope="col">Review panel</th><th scope="col">Route</th><th scope="col">Submission</th><th scope="col">Product code</th><th scope="col">Summary</th></tr></thead>
                <tbody id="dv-rows"></tbody>
            </table>
            <div class="tab-pager">
                <p id="dv-shown" role="status"></p>
                <div class="text-switch" role="group" aria-label="Rows per page"><span aria-hidden="true">Rows</span>${SIZES.map(n => press('size', n, String(n), state.size === n)).join('')}</div>
                <div><button type="button" class="outline-btn" data-dv-page="-1"></button><button type="button" class="outline-btn" data-dv-page="1"></button></div>
            </div>`;
    }

    // ---------------------------------------------------------------- the live view

    const fresh = () => ({ query: '', route: 'all', oldest: false, page: 0, size: SIZES[0], panels: false });
    let state = fresh();
    let view = null;        // { el, rows, sha256, counts } of the list drawn
    let units = null;

    function drawRows() {
        const { el, rows } = view;
        const found = find(rows, state);
        const pages = Math.max(1, Math.ceil(found.length / state.size));
        state.page = Math.min(Math.max(0, state.page), pages - 1);
        const from = state.page * state.size, shown = found.slice(from, from + state.size);
        el.querySelector('#dv-rows').innerHTML = shown.map(rowHTML).join('')
            || '<tr class="dv-empty"><td colspan="7">No entry matches. Try fewer words, or choose All routes.</td></tr>';
        el.querySelector('.dv-list thead th').setAttribute('aria-sort', state.oldest ? 'ascending' : 'descending');
        el.querySelector('#dv-shown').textContent = found.length
            ? `${num(from + 1)} to ${num(from + shown.length)} of ${num(found.length)}, ${state.oldest ? 'oldest' : 'newest'} first` : 'No entries';
        const [back, on] = el.querySelectorAll('[data-dv-page]');
        const left = found.length - from - shown.length;
        back.hidden = from === 0;
        back.textContent = `Previous ${state.size}`;
        on.hidden = left <= 0;
        on.textContent = `Next ${Math.min(state.size, left)}`;
    }
    function press(attr) {
        view.el.querySelectorAll(`[data-dv-${attr}]`).forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute(`data-dv-${attr}`) === String(state[attr]))));
    }

    function onClick(e) {
        const b = e.target.closest('button');
        if (!b) return;
        const d = b.dataset;
        if (d.dvRoute !== undefined || d.dvOldest !== undefined || d.dvSize !== undefined) {
            if (d.dvRoute !== undefined) state.route = d.dvRoute;
            if (d.dvOldest !== undefined) state.oldest = d.dvOldest === 'true';
            if (d.dvSize !== undefined) state.size = Number(d.dvSize);
            state.page = 0;
            ['route', 'oldest', 'size'].forEach(press);
            drawRows();
        } else if (d.dvPage !== undefined) {
            state.page += Number(d.dvPage);
            drawRows();
            // The first or last page has one button. Focus goes to it rather than nowhere.
            if (b.hidden) view.el.querySelector('[data-dv-page]:not([hidden])').focus();
        } else if (d.dvPanels !== undefined) {
            state.panels = !state.panels;
            b.setAttribute('aria-expanded', String(state.panels));
            view.el.querySelectorAll('.dv-small-panel').forEach(r => { r.hidden = !state.panels; });
        } else if (d.dvName !== undefined) toggleName(b);
    }
    function onInput(e) {
        if (e.target.id !== 'dv-search') return;
        state.query = e.target.value;
        state.page = 0;
        drawRows();
    }

    // Draws the pane into el. list: { rows: the CSV's lines as objects, sha256: of its bytes, or
    // null when the browser cannot take it, meta: the element for the title line's text }.
    function open(el, list) {
        state = fresh();
        view = { el, rows: list.rows, sha256: list.sha256, counts: count(list.rows) };
        const c = view.counts;
        if (list.meta) list.meta.textContent = metaText(c);
        el.innerHTML = `
            ${findingHTML(c)}
            ${routesHTML(c)}
            <div class="tab-section tab-columns">
                <section>${panelsHTML(c, state.panels)}</section>
                <section>${notesHTML(c, list.sha256, units)}</section>
            </div>
            <section class="tab-section">${findShellHTML(c, state)}</section>`;
        el.onclick = onClick;
        el.oninput = onInput;
        drawRows();
    }

    // The device-linkage build's counts, once device_links.js has read and checked them.
    function setUnits(value) {
        units = value;
        const note = view && view.el.querySelector('#dv-units');
        if (note) note.textContent = unitText(view.counts, view.sha256, units);
    }

    root.DeviceList = {
        open, setUnits,
        // shared with the Study links pane (device_links.js)
        listDate, recordUrl, shortName, nameHTML, toggleName,
        // for the tests
        LIST_DATE, count, find, metaText, findingHTML, routesHTML, panelsHTML, unitText, notesHTML, rowHTML, routeOf, dateOf, dateText,
    };
})(typeof globalThis !== 'undefined' ? globalThis : this);
