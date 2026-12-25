/**
 * geo_ui.js — DOM rendering for the Geography tab.
 *
 * Everything shown here comes from a GeoRender model; this file holds no
 * figure and computes none. The tab shows one level at a time, US states or
 * countries, because the contract never lets the two share a screen. Within a
 * level the map, the table and the place card follow one selection.
 *
 * The standing text (what the figures cannot show, what the marks mean, what a
 * trial has to be to count) lives in index.html, once, and is on screen before
 * any script runs.
 */
(function (root) {
    'use strict';

    const LEVELS = {
        us_state: {
            one: 'state', One: 'State',
            atlas: 'https://cdn.jsdelivr.net/npm/us-atlas@3/states-albers-10m.json',
            object: 'states',
            projected: true,                    // this atlas is already in Albers pixels
            keyOf: function (name) { return name.toLowerCase(); },
            title: 'US map',
        },
        country: {
            one: 'country', One: 'Country',
            atlas: 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json',
            object: 'countries',
            projected: false,
            keyOf: function (name) { return ATLAS_TO_KEY[name] || name; },
            title: 'World map',
        },
    };

    // geo_dictionary polygon_keys use R maps-package world names; translate
    // the atlas's Natural Earth names into that vocabulary before joining.
    // Never the other way: shipped keys are the contract, the atlas adapts.
    const ATLAS_TO_KEY = {
        'United States of America': 'USA',
        'United Kingdom': 'UK',
        'Czechia': 'Czech Republic',
        'Côte d\'Ivoire': 'Ivory Coast',
        'Dem. Rep. Congo': 'Democratic Republic of the Congo',
        'Dominican Rep.': 'Dominican Republic',
        'Bosnia and Herz.': 'Bosnia and Herzegovina',
        'Macedonia': 'North Macedonia',
        'Central African Rep.': 'Central African Republic',
        'S. Sudan': 'South Sudan',
        'Eq. Guinea': 'Equatorial Guinea',
        'Solomon Is.': 'Solomon Islands',
        'eSwatini': 'Eswatini',
    };

    // US units with figures that are not states, so "Show all 39" can say why
    // the count is not a count of states.
    const NOT_STATES = ['District of Columbia', 'Puerto Rico', 'Guam', 'American Samoa',
        'U.S. Virgin Islands', 'Virgin Islands', 'Northern Mariana Islands'];

    const MAP_WIDTH = 975;                      // map units; both maps scale to their column

    // One column, with the card opening beside the row that was tapped; and
    // the phone layout, which shows fewer rows before "Show all".
    const narrow = root.matchMedia('(max-width: 56.25em)');
    const phone = root.matchMedia('(max-width: 45em)');

    const state = {
        ctx: null,
        level: 'us_state',
        measure: 'share',                       // what the map colors: 'share' | 'trials'
        estimand: 'pw_raw',                     // the female share in the table, map and headline
        picked: { us_state: null, country: null },  // { code, from: 'row' | 'map' | 'search' | null }
        full: { us_state: {}, country: {} },    // which lists are shown in full
        atlas: {},                              // a level's map shapes, once fetched
        map: null,                              // the drawn map: { svg, path, features, codeOf }
    };

    const byId = function (id) { return document.getElementById(id); };
    const all = function (selector) { return Array.from(document.querySelectorAll('#geography ' + selector)); };

    function esc(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    const MARK = '<span class="geo-mark" role="img" aria-label="flagged: one trial supplies more than half">◆</span>';

    function trialLink(id) {
        return '<a href="https://clinicaltrials.gov/study/' + encodeURIComponent(id) +
            '" target="_blank" rel="noopener noreferrer">' + esc(id) + '</a>';
    }

    /** A withheld reason in the list of them, word for word. Each country's
     *  reason repeats one long clause after its numbers. The section says it
     *  once in plain words, so in the list the clause stays for screen readers
     *  and in the tooltip; the place's own card prints the whole reason. */
    function reasonHtml(reason) {
        const cut = reason.indexOf(': ');
        if (cut === -1) return esc(reason);
        return '<span title="' + esc(reason) + '">' + esc(reason.slice(0, cut)) +
            '<span class="sr-only">' + esc(reason.slice(cut)) + '</span></span>';
    }

    // ── A share on its axis: track, 50% line, dot ─────────────────────────
    function at(value, domain) {
        return (100 * (value - domain.min) / (domain.max - domain.min)).toFixed(2) + '%';
    }
    function dotSvg(value, domain) {
        const half = at(50, domain);
        return '<svg class="geo-dot" aria-hidden="true" focusable="false">' +
            '<line class="geo-dot-track" x1="0" x2="100%" y1="50%" y2="50%"/>' +
            '<line class="geo-dot-half" x1="' + half + '" x2="' + half + '" y1="0" y2="100%"/>' +
            '<circle cx="' + at(value, domain) + '" cy="50%" r="5"/></svg>';
    }
    /** The head of a share column: its name over the axis, or on a phone a
     *  shorter name over the values and only the 50% mark over the dots. */
    function shareHead(name, short, domain) {
        return '<span class="geo-share"><span><span class="geo-wide">' + name + '</span>' +
            '<span class="geo-axis" aria-hidden="true"><i>' + domain.min + '</i>' +
            '<i style="left:' + at(50, domain) + '">50<span class="geo-phone">%</span></i>' +
            '<i>' + domain.max + '%</i></span></span><span class="geo-phone">' + short + '</span></span>';
    }

    // ── The table ─────────────────────────────────────────────────────────
    function renderTable() {
        const words = LEVELS[state.level];
        const model = state.ctx.render.placeTableModel(state.level, state.estimand);
        const most = model.items[0].nTrials;
        const median = state.estimand === 'tw_median';
        byId('geo-slot-map').appendChild(card());         // the card may be inside the table that is replaced
        byId('geo-table').innerHTML =
            '<table class="geo-table geo-places"><caption class="sr-only">Trials run in one ' + words.one + ', by ' + words.one +
            ': number of trials, female share of ' + (median ? 'the median trial' : 'all participants') +
            ', and the share of participants from the largest trial</caption><thead><tr>' +
            '<th scope="col">' + words.One + '</th>' +
            '<th scope="col"><span class="geo-trials"><span>Trials</span></span></th>' +
            '<th scope="col">' + shareHead(median ? 'Female share, median trial' : 'Female share', 'Female share', model.domain) + '</th>' +
            '<th scope="col" class="geo-largest">Participants from the largest trial</th></tr></thead><tbody>' +
            model.items.map(function (it) {
                const largest = it.largestTrial;
                return '<tr data-code="' + esc(it.geo_code) + '"><th scope="row"><button type="button" class="geo-place">' +
                    esc(it.geo_name) + '</button>' +
                    (it.badge ? '<span class="geo-phone geo-flag-line">' + MARK + ' one trial ' + esc(largest.text) + '</span>' : '') + '</th>' +
                    '<td><span class="geo-trials"><span>' + esc(it.nTrialsText) + '</span><span class="geo-bar" aria-hidden="true">' +
                    '<i style="width:' + (100 * it.nTrials / most).toFixed(2) + '%"></i></span></span></td>' +
                    '<td><span class="geo-share">' + dotSvg(it.value, model.domain) + '<span>' + esc(it.text) + '</span></span></td>' +
                    '<td class="geo-largest">' + esc(largest.text) + (it.badge ? ' ' + MARK + ' ' + trialLink(largest.id) : '') + '</td></tr>';
            }).join('') + '</tbody></table>';

        const note = byId('geo-table-note');
        note.hidden = !model.lookUpOnly.length;
        note.textContent = model.lookUpOnly.length ? 'Look these up by name: ' + model.lookUpOnly.join(', ') + '.' : '';
        const others = model.items.map(function (it) { return it.geo_name; })
            .filter(function (n) { return state.level === 'us_state' && NOT_STATES.indexOf(n) !== -1; })
            .map(function (n) { return n === 'District of Columbia' ? 'the ' + n : n; });
        byId('geo-table-more').dataset.label = 'Show all ' + model.items.length +
            (others.length ? ', including ' + others.join(' and ') : '');
        limitRows('table');
    }

    /** A list shows its first rows until the reader asks for all of them. The
     *  chosen place's row is always shown. */
    const LISTS = {
        table: { rows: '#geo-table tbody tr[data-code]', more: 'geo-table-more', wide: 20, phone: 8 },
        withheld: { rows: '#geo-withheld tbody tr', more: 'geo-withheld-more', wide: 12, phone: 5 },
    };
    function limitRows(name) {
        const list = LISTS[name], more = byId(list.more);
        const full = !!state.full[state.level][name];
        const limit = phone.matches ? list.phone : list.wide;
        const rows = all(list.rows);
        const picked = state.picked[state.level];
        rows.forEach(function (tr, i) {
            tr.hidden = !full && i >= limit && !(picked && tr.dataset.code === picked.code);
        });
        more.hidden = rows.length <= limit;
        more.setAttribute('aria-expanded', full ? 'true' : 'false');
        more.textContent = full ? 'Show fewer' : more.dataset.label;
    }

    // ── Adjusted shares, and the places that have none ────────────────────
    function renderAdjusted() {
        const words = LEVELS[state.level];
        const model = state.ctx.render.adjustedPanelModel(state.level);
        const domain = state.ctx.render.shareAxis(state.level);
        byId('geo-adjusted').innerHTML =
            '<table class="geo-table geo-adjusted-table"><thead><tr><th scope="col">' + words.One + '</th>' +
            '<th scope="col">' + shareHead('Adjusted female share', 'Adjusted', domain) + '</th>' +
            '<th scope="col">Interval</th>' +
            '<th scope="col">Change<span class="geo-wide"> from unadjusted</span>, points</th></tr></thead><tbody>' +
            model.shown.map(function (it) {
                return '<tr><th scope="row">' + esc(it.geo_name) + (it.badge ? ' ' + MARK : '') + '</th>' +
                    '<td><span class="geo-share">' + dotSvg(it.value, domain) + '<span>' + esc(it.text) + '</span></span></td>' +
                    '<td class="geo-interval">' + esc(it.interval) + '</td><td>' + esc(it.deltaText) + '</td></tr>';
            }).join('') + '</tbody></table>';
        byId('geo-withheld').innerHTML =
            '<table class="geo-table geo-withheld-table"><thead><tr><th scope="col">No adjusted value</th><th scope="col">Reason</th></tr></thead><tbody>' +
            model.withheld.map(function (w) {
                return '<tr><th scope="row">' + esc(w.geo_name) + '</th><td>' + reasonHtml(w.reason) + '</td></tr>';
            }).join('') + '</tbody></table>';
        byId('geo-withheld-more').dataset.label = 'Show all ' + model.withheld.length;
        limitRows('withheld');
    }

    // ── The card for one place ────────────────────────────────────────────
    let _card = null;
    function card() { return _card || (_card = byId('geo-detail-card')); }

    function cardHtml(m) {
        const words = LEVELS[m.geo_level];
        const rows = [];
        function add(term, value, note) {
            rows.push('<div><dt>' + term + '</dt><dd>' + value + (note ? '<small>' + note + '</small>' : '') + '</dd></div>');
        }
        function share(estimand) {
            return m.composition.find(function (c) { return c.estimand === estimand; });
        }
        if (m.hasFigures) {
            if (m.nTrials) add('Trials', esc(m.nTrials.text));
            if (m.nParticipants) add('Participants', esc(m.nParticipants.text));
            if (share('pw_raw')) add('Female share, all participants', esc(share('pw_raw').cell.text));
            if (share('tw_median')) {
                add('Female share, median trial', esc(share('tw_median').cell.text),
                    m.spreadPoints ? 'middle half of trials spans ' + esc(m.spreadPoints) + ' points' : '');
            }
            if (m.largestTrial && m.largestTrial.id) {
                const t = m.largestTrial;
                add('Largest trial', esc(t.text) + ' of participants' + (t.flagged ? ' ' + MARK : ''),
                    trialLink(t.id) + (t.sponsor ? ', ' + esc(t.sponsor) + '. ' + esc(t.femaleText) + ' female.' : ''));
            }
            const adjusted = share('std_gcomp');
            if (adjusted && adjusted.cell.kind === 'withheld') add('Adjusted for trial mix', 'No value', esc(adjusted.cell.text));
            else if (adjusted) add('Adjusted for trial mix', esc(adjusted.cell.text), adjusted.interval ? 'interval ' + esc(adjusted.interval) : '');
            if (m.oneSexText) add('Trials open to both sexes that reported only one', esc(m.oneSexText));
        } else {
            add('Female share', 'No figure', m.gateFail ? esc(m.gateFail.reason)
                : 'this run has no row for trials run only in this ' + words.one);
        }
        if (m.tier3) {
            add('Multinational trials it joined', esc(m.tier3.text) + ' female',
                'everyone in those trials, in every country' + (m.hasFigures ? '; not comparable with the rows above' : ''));
        }
        return '<h4>' + esc(m.geo_name) + '</h4>' +
            '<p class="note geo-card-hint">Select a ' + words.one + ' on the map or in the table to change this.</p>' +
            '<dl>' + rows.join('') + '</dl>';
    }

    /** Fill the card and put it where the reader is looking. */
    function renderCard() {
        const el = card(), picked = state.picked[state.level];
        const stale = byId('geography').querySelector('.geo-card-row');
        let slot = byId('geo-slot-map');
        el.hidden = !picked;
        if (picked) {
            el.innerHTML = cardHtml(state.ctx.render.detailCardModel(state.level, picked.code, { asked: !!picked.from }));
            if (narrow.matches && picked.from === 'search') slot = byId('geo-slot-find');
            const row = narrow.matches && picked.from === 'row' ? rowOf(picked.code) : null;
            if (row) {
                const tr = document.createElement('tr');
                tr.className = 'geo-card-row';
                tr.innerHTML = '<td colspan="4"></td>';
                row.after(tr);
                slot = tr.firstElementChild;
            }
        }
        slot.appendChild(el);
        if (stale) stale.remove();
        all('#geo-table tr[data-code]').forEach(function (tr) {
            const on = !!picked && tr.dataset.code === picked.code;
            const button = tr.querySelector('.geo-place');
            tr.classList.toggle('geo-picked', on);
            if (narrow.matches) {
                button.removeAttribute('aria-pressed');
                button.setAttribute('aria-expanded', on && picked.from === 'row' ? 'true' : 'false');
            } else {
                button.removeAttribute('aria-expanded');
                button.setAttribute('aria-pressed', on ? 'true' : 'false');
            }
        });
        outlinePicked();
    }

    function rowOf(code) {
        return all('#geo-table tr[data-code]').find(function (tr) { return tr.dataset.code === code; }) || null;
    }

    /**
     * Show one place. `from` says where the reader chose it, which decides
     * where the card opens on a narrow screen, and that they asked for it by
     * name, which the contract requires before some values may be shown.
     */
    function pick(level, code, from) {
        if (!state.ctx) return;
        const before = state.picked[level];
        const again = !!before && before.code === code && before.from === from;
        state.picked[level] = again && narrow.matches && from === 'row' ? null : { code: code, from: from };
        if (level !== state.level) root.setGeographyPane(level);    // draws the level, this place included
        else { limitRows('table'); renderCard(); }
        const m = state.picked[level] && state.ctx.render.detailCardModel(level, code);
        const share = m && m.composition.find(function (c) { return c.estimand === state.estimand; });
        byId('geo-status').textContent = !m ? '' : m.geo_name + (share ? ': ' + m.nTrials.text + ' trials, ' + share.cell.text + ' female.' : ': no figure.');
        if (m) reveal(from);
    }

    /** Bring the card into view when its name is off screen. A tapped row
     *  opens in place, so the page never moves under the reader's finger. */
    function reveal(from) {
        if (narrow.matches && from === 'row') return;
        const box = card().querySelector('h4').getBoundingClientRect();
        if (box.top >= 0 && box.bottom <= root.innerHeight) return;
        const calm = root.matchMedia('(prefers-reduced-motion: reduce)').matches;
        card().scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
    }

    // ── The map ───────────────────────────────────────────────────────────
    function token(name) { return getComputedStyle(byId('geography')).getPropertyValue(name).trim(); }

    /**
     * Female share runs from the Sex tab's blue through a neutral at 50% to its
     * pink, over the same distance either side, so equal gaps from 50% are the
     * same step. Pink is the lighter of the two and is taken a tenth further.
     */
    function shareColor(reach) {
        const toMale = d3.interpolateRgb(token('--scale-even'), token('--series-male'));
        const toFemale = d3.interpolateRgb(token('--scale-even'), token('--series-female'));
        return function (v) {
            const t = (v - 50) / reach;
            const depth = Math.pow(Math.min(1, Math.abs(t) * (t > 0 ? 1.1 : 1)), 0.85);
            return (t > 0 ? toFemale : toMale)(depth);
        };
    }

    /** Trial counts are one grey from light to dark. One country has most of the
     *  trials, so the world map steps by multiples; its legend says so. */
    function countColor(lo, hi, log) {
        const ramp = d3.interpolateRgb(token('--scale-count-low'), token('--scale-count-high'));
        return (log ? d3.scaleSequentialLog(ramp) : d3.scaleSequential(ramp)).domain([lo, hi]);
    }

    function loadAtlas(level) {
        const words = LEVELS[level];
        if (!state.atlas[level]) {
            state.atlas[level] = d3.json(words.atlas).then(function (topology) {
                const features = topojson.feature(topology, topology.objects[words.object]).features
                    .filter(function (f) { return f.properties.name !== 'Antarctica'; });
                if (words.projected) return { features: features, path: d3.geoPath(), height: 610 };
                const shapes = { type: 'FeatureCollection', features: features };
                const projection = d3.geoNaturalEarth1().fitWidth(MAP_WIDTH, shapes);
                return { features: features, path: d3.geoPath(projection), height: Math.ceil(d3.geoPath(projection).bounds(shapes)[1][1]) };
            });
            state.atlas[level].catch(function () { delete state.atlas[level]; });     // try again next time
        }
        return state.atlas[level];
    }

    function mapModel() {
        const r = state.ctx.render, counts = state.measure === 'trials';
        if (state.level === 'us_state') return counts ? r.countMapModel() : r.mapModel(state.estimand);
        return counts ? r.countryCountMapModel() : r.countryMapModel(state.estimand);
    }

    async function renderMap() {
        const level = state.level, words = LEVELS[level], box = byId('geo-map');
        let atlas;
        try {
            atlas = await loadAtlas(level);
        } catch (e) {
            if (level !== state.level) return;
            state.map = null;
            box.innerHTML = '<p class="note">The map did not load. The table has every value.</p>';
            byId('geo-legend').innerHTML = '';
            byId('geo-uncolored').hidden = true;
            return;
        }
        if (level !== state.level) return;              // the reader changed level while it loaded

        const counts = state.measure === 'trials';
        const model = mapModel();
        const shown = {};                               // what the table says about each place, for the tooltip
        state.ctx.render.placeTableModel(level, state.estimand).items
            .forEach(function (it) { shown[it.geo_code] = it; });
        const keyOf = function (f) { return words.keyOf(f.properties.name); };
        const colored = atlas.features.filter(function (f) { return (model.units[keyOf(f)] || {}).status === 'value'; });
        const units = colored.map(function (f) { return model.units[keyOf(f)]; })
            .sort(function (a, b) { return a.value - b.value; });
        const low = units[0], high = units[units.length - 1];
        const color = counts ? countColor(low.value, high.value, level === 'country')
            : shareColor(Math.max(50 - low.value, high.value - 50));
        const codeOf = function (f) {
            const u = model.units[keyOf(f)] || model.gateFailed[keyOf(f)];
            return u ? u.figuresUnder || u.geo_code : null;
        };

        box.innerHTML = '';
        const svg = d3.select(box).append('svg').attr('viewBox', '0 -4 ' + MAP_WIDTH + ' ' + (atlas.height + 8))
            .attr('role', 'img').attr('aria-label', words.title + ': ' +
                (counts ? 'number of trials run in one ' + words.one : 'female share of participants in trials run in one ' + words.one) +
                '. The table gives every value.');
        // Places without a figure first, so their outlines never cross a colored edge.
        const blank = atlas.features.filter(function (f) { return colored.indexOf(f) === -1; });
        svg.append('g').selectAll('path').data(blank.concat(colored)).enter().append('path')
            .attr('d', atlas.path)
            .attr('class', function (f) { return colored.indexOf(f) === -1 ? 'geo-shape geo-shape-blank' : 'geo-shape'; })
            .classed('geo-shape-open', function (f) { return codeOf(f) !== null; })
            .attr('fill', function (f) { return colored.indexOf(f) === -1 ? null : color(model.units[keyOf(f)].value); })
            .on('mousemove', function (event, f) { showTooltip(event, tooltipHtml(f, model, keyOf(f), shown)); })
            .on('mouseleave', hideTooltip)
            .on('click', function (event, f) {
                hideTooltip();
                if (codeOf(f)) pick(level, codeOf(f), 'map');
            });
        svg.append('path').attr('class', 'geo-shape-picked');
        svg.append('g').selectAll('path')
            .data(colored.filter(function (f) { return model.units[keyOf(f)].badge; })).enter().append('path')
            .attr('class', 'geo-shape-mark')
            .attr('d', function (f) {
                const c = largestPart(f, atlas.path), r = 10.5;
                return 'M' + c[0] + ',' + (c[1] - r) + 'l' + r + ',' + r + 'l' + (-r) + ',' + r + 'l' + (-r) + ',' + (-r) + 'Z';
            });
        state.map = { svg: svg, path: atlas.path, features: atlas.features, codeOf: codeOf };
        outlinePicked();
        renderLegend(low, high, color, counts, level);
        const missing = state.ctx.render.uncoloredNote(level, units.map(function (u) { return u.geo_code; }));
        byId('geo-uncolored').hidden = !missing;
        byId('geo-uncolored').textContent = missing;
    }

    /** The middle of a place's largest piece: Michigan's mark belongs on the
     *  Lower Peninsula, not in the lake between its two. */
    function largestPart(feature, path) {
        const g = feature.geometry;
        if (g.type !== 'MultiPolygon') return path.centroid(feature);
        const parts = g.coordinates.map(function (c) { return { type: 'Polygon', coordinates: c }; });
        return path.centroid(parts.reduce(function (a, b) { return path.area(b) > path.area(a) ? b : a; }));
    }

    function outlinePicked() {
        const picked = state.picked[state.level];
        if (!state.map) return;
        const f = picked && state.map.features.find(function (x) { return state.map.codeOf(x) === picked.code; });
        state.map.svg.select('.geo-shape-picked').attr('d', f ? state.map.path(f) : null);
    }

    function renderLegend(low, high, color, counts, level) {
        const stops = [];
        for (let i = 0; i <= 12; i++) {
            const v = counts && level === 'country' ? low.value * Math.pow(high.value / low.value, i / 12)
                : low.value + (high.value - low.value) * i / 12;
            stops.push(color(v));
        }
        const half = !counts && low.value < 50 && high.value > 50
            ? (100 * (50 - low.value) / (high.value - low.value)).toFixed(2) + '%' : null;
        byId('geo-legend').innerHTML =
            (half ? '<span class="geo-legend-half" style="left:' + half + '">50%</span>' : '') +
            '<span class="geo-legend-bar" style="background:linear-gradient(to right,' + stops.join(',') + ')"></span>' +
            '<span class="geo-legend-ends"><span>' + esc(low.geo_name + ' ' + low.text) + '</span>' +
            (counts && level === 'country' ? '<span>log scale</span>' : '') +
            '<span>' + esc(high.geo_name + ' ' + high.text) + '</span></span>';
        byId('geo-legend').classList.toggle('geo-legend-plain', !half);
    }

    function tooltipHtml(f, model, key, shown) {
        const u = model.units[key], failed = model.gateFailed[key];
        const it = u && shown[u.geo_code];
        if (it) {
            return '<strong>' + esc(it.geo_name) + '</strong><br>' + esc(it.text) + ' female' +
                (state.estimand === 'tw_median' ? ' in the median trial' : '') + ', ' + esc(it.nTrialsText) + ' trials' +
                (it.badge ? '<br>◆ One trial has ' + esc(it.largestTrial.text) + ' of participants' : '');
        }
        if (u) return '<strong>' + esc(u.geo_name) + '</strong><br>Select it to see its figure.';
        if (failed && failed.figuresUnder) {
            return '<strong>' + esc(failed.geo_name) + '</strong><br>Has figures but no color on this map. Select it to see them.';
        }
        return '<strong>' + esc(failed ? failed.geo_name : f.properties.name) + '</strong><br>No figure' +
            (failed ? ': ' + esc(failed.reason) : ' in this run');
    }
    function showTooltip(event, html) {
        const el = byId('map-tooltip');
        el.innerHTML = html;
        el.style.display = 'block';
        el.style.left = Math.max(8, Math.min(event.clientX + 12, root.innerWidth - el.offsetWidth - 8)) + 'px';
        el.style.top = Math.max(8, event.clientY - el.offsetHeight - 10) + 'px';
    }
    function hideTooltip() { byId('map-tooltip').style.display = 'none'; }

    // ── One level at a time ───────────────────────────────────────────────
    function renderShares() {
        const headline = byId('geo-headline');
        headline.textContent = state.ctx.render.headlineText(state.level, state.estimand);
        headline.hidden = false;
        renderTable();
        renderCard();
        renderMap();
    }

    function drawLevel() {
        const level = state.level;
        all('[data-geo-level]').forEach(function (el) { el.hidden = el.dataset.geoLevel !== level; });
        all('[data-geo-one]').forEach(function (el) { el.textContent = LEVELS[level].one; });
        byId('geo-search-status').textContent = '';
        startCard();
        renderShares();
        renderAdjusted();
    }

    /** With two columns the space under the map opens on the place with the
     *  most trials. Nobody asked for it by name, so its card holds no
     *  on-request value. In one column no card is open until a place is chosen. */
    function startCard() {
        const picked = state.picked[state.level];
        if (narrow.matches) {
            if (picked && !picked.from) state.picked[state.level] = null;
        } else if (!picked) {
            const first = state.ctx.render.placeTableModel(state.level, state.estimand).items[0];
            state.picked[state.level] = { code: first.geo_code, from: null };
        }
    }

    /** Called by app.js when the reader switches between US states and Countries. */
    function showLevel(level) {
        if (!(level in LEVELS)) throw new Error('geo_ui: unknown level ' + level);
        const changed = level !== state.level;
        state.level = level;
        if (state.ctx && changed) drawLevel();
    }

    // ── Controls ──────────────────────────────────────────────────────────
    function wire() {
        [['measure', 'geoMeasure', renderMap], ['estimand', 'geoEstimand', renderShares]].forEach(function (choice) {
            const key = choice[0], data = choice[1], draw = choice[2];
            const buttons = all('button').filter(function (b) { return b.dataset[data]; });
            buttons.forEach(function (btn) {
                btn.addEventListener('click', function () {
                    if (state[key] === btn.dataset[data]) return;
                    state[key] = btn.dataset[data];
                    buttons.forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
                    draw();
                });
            });
        });
        // The whole row is a target for a mouse; the button in it is the keyboard's.
        byId('geo-table').addEventListener('click', function (event) {
            const row = event.target.closest('tr[data-code]');
            if (row && !event.target.closest('a')) pick(state.level, row.dataset.code, 'row');
        });
        Object.keys(LISTS).forEach(function (name) {
            byId(LISTS[name].more).addEventListener('click', function () {
                state.full[state.level][name] = !state.full[state.level][name];
                limitRows(name);
            });
        });
        // A window resized, or a phone turned, across a layout change.
        narrow.addEventListener('change', function () { startCard(); renderCard(); });
        phone.addEventListener('change', function () { limitRows('table'); limitRows('withheld'); });
    }

    /** The look-up box. A label is unique: a US place says so, and a country
     *  that shares its name with one (Georgia) says it is the country. */
    function wireSearch() {
        const input = byId('geo-search-input'), status = byId('geo-search-status');
        const places = function (level) {
            return state.ctx.render.searchIndex(level).map(function (g) {
                return { level: level, code: g.geo_code, name: g.geo_name, alias: g.alias };
            });
        };
        const states = places('us_state'), countries = places('country');
        const stateNames = new Set(states.map(function (g) { return g.name; }));
        states.forEach(function (g) { g.label = g.name + ' (US)'; });
        countries.forEach(function (g) { g.label = g.name + (stateNames.has(g.name) ? ' (country)' : ''); });
        const index = countries.concat(states);
        byId('geo-search-list').innerHTML = index.map(function (g) { return '<option value="' + esc(g.label) + '">'; }).join('');

        function find(text) {
            const q = text.trim().toLowerCase();
            const onScreenFirst = index.slice().sort(function (a, b) {
                return (b.level === state.level) - (a.level === state.level);
            });
            const same = function (field) {
                return onScreenFirst.find(function (g) { return g[field].toLowerCase() === q; });
            };
            const exact = same('label') || same('name') || same('alias');
            if (exact) return exact;
            const near = index.filter(function (g) { return g.label.toLowerCase().indexOf(q) !== -1; });
            return near.length === 1 ? near[0] : null;
        }
        function lookUp() {
            if (!input.value.trim()) { status.textContent = ''; return; }
            const hit = find(input.value);
            if (hit) pick(hit.level, hit.code, 'search');
            status.textContent = hit ? '' : 'No one place matches “' + input.value.trim() + '”. Choose a name from the list.';
        }
        input.addEventListener('change', lookUp);
        input.addEventListener('keydown', function (event) { if (event.key === 'Enter') lookUp(); });
    }

    // ── Entry point (idempotent) ──────────────────────────────────────────
    let _started = null;
    function render() {
        if (!byId('geography')) return Promise.resolve();
        if (!_started) {
            _started = start();
            _started.catch(function () { _started = null; });       // the next visit to the tab tries again
        }
        return _started;
    }

    async function start() {
        try {
            if (typeof root.ensureD3 === 'function') await root.ensureD3();
            state.ctx = await GeoData.load();
        } catch (e) {
            byId('geo-state').textContent = 'The geography figures did not load (' + e.message + '). Open the tab again to retry.';
            throw e;
        }
        const pin = state.ctx.pin;
        byId('geo-run-pin').textContent = 'Trials run in one place · registry snapshot ' + pin.snapshot_date;
        byId('geo-run-id').textContent = pin.run_id;
        byId('geography').classList.remove('geo-waiting');
        wire();
        wireSearch();
        drawLevel();
    }

    root.GeoUI = { render: render, showLevel: showLevel };
}(typeof self !== 'undefined' ? self : this));
