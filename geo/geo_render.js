/**
 * geo_render.js — pure render-model layer for the geography tab.
 *
 * Every function here turns contract rows into plain objects the DOM code
 * displays verbatim. The contract's rendering rules are enforced in THIS
 * layer, so the acceptance tests can assert them without a browser:
 *
 *   - display_rule is handled by one exhaustive switch; an unrecognised value
 *     throws rather than rendering a default (acceptance test 5).
 *   - a withheld row contributes gate_reason text and carries no value under
 *     any key (tests 2, 3); nothing here ever substitutes another estimand.
 *   - ranked models are built from rankable() rows only (test 4).
 *   - every model declares one geo_level and one tier and throws on mixed
 *     input, so no screen can put two levels or two tiers on one axis
 *     (tests 8, 9).
 *   - a blank cell renders the meaning documented in d3_blank_inventory.csv,
 *     never zero (test 10).
 *   - the map only attaches data to geographies with has_polygon = TRUE
 *     (test 7), and omit_from_ranking units are 'on_request': uncolored until
 *     the user asks for that geography by name (click).
 */
(function (root, factory) {
    if (typeof module !== 'undefined' && module.exports) module.exports = factory();
    else root.GeoRender = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const VIEWS = {
        country: { descriptive: 'country_descriptive', adjusted: 'country_adjusted', kind: 'single-country' },
        us_state: { descriptive: 'state_descriptive', adjusted: 'state_adjusted', kind: 'single-state' },
    };

    function fmtShare(v) { return v === null ? null : v.toFixed(1) + '%'; }
    function fmtCount(v) { return v === null ? null : v.toLocaleString('en-US'); }
    /** A shipped difference in points, under a heading that names the unit. */
    function fmtPoints(v) {
        if (v === null) return null;
        const size = Math.abs(v).toFixed(1);
        return (v === 0 ? '' : v > 0 ? '+' : '\u2212') + size;
    }

    /** A place name as shipped can hold R's byte escapes for a non-ASCII
     *  letter ("T<c3><bc>rkiye"). Decode those; every other name is unchanged. */
    function placeName(name) {
        return String(name).replace(/(?:<[0-9a-f]{2}>)+/g, function (bytes) {
            try {
                return decodeURIComponent(bytes.replace(/<([0-9a-f]{2})>/g, '%$1'));
            } catch (e) {
                return bytes;                       // not UTF-8: show it as shipped
            }
        });
    }

    // English takes "the" before these names inside a sentence.
    const TAKES_THE = new Set(['United States', 'United Kingdom', 'United Arab Emirates', 'Netherlands',
        'Philippines', 'Czech Republic', 'Dominican Republic', 'District of Columbia']);
    function inSentence(name) { return (TAKES_THE.has(name) ? 'the ' : '') + name; }
    function possessive(name) { return name + (/s$/.test(name) ? '\u2019' : '\u2019s'); }
    function sentenceStart(text) { return text.charAt(0).toUpperCase() + text.slice(1); }
    function listOf(parts) {
        return parts.length < 2 ? parts.join('') : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
    }

    /** Single geo_level and single tier per model — throws on mixed input. */
    function assertHomogeneous(rows, what) {
        const levels = Array.from(new Set(rows.map(function (r) { return r.geo_level; })));
        const tiers = Array.from(new Set(rows.map(function (r) { return r.tier; })));
        if (levels.length > 1) {
            throw new Error(what + ': refusing to build a model mixing geo_levels [' +
                levels.join(', ') + '] — country and us_state rows never share an axis');
        }
        if (tiers.length > 1) {
            throw new Error(what + ': refusing to build a model mixing tiers [' +
                tiers.join(', ') + '] — tier 1 and tier 3 never share an axis or scale');
        }
        return { geo_level: levels[0], tier: tiers[0] };
    }

    function createGeoRender(deps) {
        const reader = deps.reader;
        const geoDict = deps.geoDict;               // geo_dictionary.csv rows
        const blankInventory = deps.blankInventory; // d3_blank_inventory.csv rows
        const unitDrivers = deps.unitDrivers;       // g1_unit_drivers.csv rows

        const dictByKey = {};
        geoDict.forEach(function (r) { dictByKey[r.geo_level + '|' + r.geo_code] = r; });

        const blankMeans = {};
        blankInventory.forEach(function (r) { blankMeans[r.column] = r.blank_means; });

        const driversByUnit = {};
        unitDrivers.forEach(function (r) {
            (driversByUnit[r.unit_code] = driversByUnit[r.unit_code] || []).push(r);
        });

        // One place can have two codes at a level: this run files Turkey's
        // trials under X-TUR and keeps an empty TUR entry, which owns the map
        // shape. The code that has figures speaks for the name, so the look-up
        // and the map never answer "fewer than 50 trials" for such a place.
        const codesByName = {};
        geoDict.forEach(function (r) {
            const key = r.geo_level + '|' + placeName(r.geo_name);
            (codesByName[key] = codesByName[key] || []).push(r.geo_code);
        });
        const hasFigures = new Set(reader.readGeo({ metric: 'n_trials', includeGateFailures: false })
            .map(function (r) { return r.geo_level + '|' + r.geo_code; }));

        /** The code to show for a place: itself, or its namesake with figures. */
        function entryFor(geoLevel, geoCode) {
            const dict = dictByKey[geoLevel + '|' + geoCode];
            if (!dict || hasFigures.has(geoLevel + '|' + geoCode)) return geoCode;
            const namesakes = codesByName[geoLevel + '|' + placeName(dict.geo_name)];
            return namesakes.find(function (c) { return hasFigures.has(geoLevel + '|' + c); }) || geoCode;
        }

        /** The meaning of a blank in `column`, from d3_blank_inventory.csv. */
        function blankMeaning(column) {
            if (!(column in blankMeans)) {
                throw new Error('geo_render: blank in column "' + column +
                    '" which d3_blank_inventory.csv does not document');
            }
            return blankMeans[column];
        }

        /**
         * The one display_rule switch. Returns what a value cell shows.
         * kind 'value'      -> render `text` (and optional badge)
         * kind 'on_request' -> render `text` ONLY in a by-name context
         *                      (detail card, explicit search); never in a
         *                      ranking, top-N, or default map coloring
         * kind 'withheld'   -> render `text` (the gate_reason) and nothing
         *                      else; the object carries no value key at all
         */
        function valueCell(row, fmt) {
            fmt = fmt || fmtShare;
            switch (row.display_rule) {
                case 'show':
                    return { kind: 'value', text: fmt(row.value), value: row.value, badge: null };
                case 'badge_concentration':
                    return {
                        kind: 'value', text: fmt(row.value), value: row.value,
                        badge: {
                            topTrialId: row.top_trial_id,
                            topTrialSharePct: row.top_trial_share_pct,
                            drivers: driversByUnit[row.geo_code] || [],
                        },
                    };
                case 'omit_from_ranking':
                    return { kind: 'on_request', text: fmt(row.value), value: row.value, badge: null };
                case 'withheld':
                    return { kind: 'withheld', text: row.gate_reason };
                default:
                    throw new Error('geo_render: unrecognised display_rule "' + row.display_rule +
                        '" — refusing to render a default');
            }
        }

        /** The trial that supplies most of a place's participants: a shipped
         *  column of every tier-1 row, whether or not the row is flagged. */
        function largestTrial(row) {
            return {
                id: row.top_trial_id,
                sharePct: row.top_trial_share_pct,
                text: row.top_trial_share_pct === null ? blankMeaning('top_trial_share_pct') : fmtShare(row.top_trial_share_pct),
            };
        }

        /**
         * A ranked list for one descriptive view and one estimand.
         * Only rankable rows (show, badge_concentration) enter the ranking;
         * the model records how many geographies were viewable-on-request so
         * the UI can say so instead of silently shortening the list.
         */
        function rankedListModel(viewName, estimand) {
            const viewRows = reader.geoView(viewName)
                .filter(function (r) { return r.estimand === estimand; });
            if (!viewRows.length) throw new Error('rankedListModel: no rows for ' + viewName + ' / ' + estimand);
            const axis = assertHomogeneous(viewRows, 'rankedListModel(' + viewName + ')');
            const ranked = reader.rankable(viewRows)
                .slice()
                .sort(function (a, b) { return b.value - a.value; });
            const onRequest = viewRows.filter(function (r) { return r.display_rule === 'omit_from_ranking'; });

            return {
                axis: { geo_level: axis.geo_level, tier: axis.tier, metric: 'female_share_pct', estimand: estimand },
                items: ranked.map(function (r) {
                    const cell = valueCell(r);
                    return {
                        geo_code: r.geo_code, geo_name: placeName(r.geo_name),
                        value: cell.value, text: cell.text, badge: cell.badge,
                        display_rule: r.display_rule,
                        largestTrial: largestTrial(r),
                    };
                }),
                onRequestCount: onRequest.length,
                onRequestNames: onRequest.map(function (r) { return placeName(r.geo_name); }).sort(),
                totalGeographies: new Set(viewRows.map(function (r) { return r.geo_code; })).size,
            };
        }

        /**
         * The adjusted panel for one level: the view's geographies (withheld
         * rows are excluded BY DEFINITION of the view), plus the withheld
         * list rendering gate_reason text and no number, drawn from the long
         * table where those rows still live.
         */
        function adjustedPanelModel(geoLevel) {
            const viewName = VIEWS[geoLevel].adjusted;
            const viewRows = reader.geoView(viewName);
            const axis = assertHomogeneous(viewRows, 'adjustedPanelModel(' + viewName + ')');

            const shown = viewRows.slice()
                .sort(function (a, b) { return b.value - a.value; })
                .map(function (r) {
                    const cell = valueCell(r);
                    if (cell.kind === 'withheld') {
                        throw new Error('adjustedPanelModel: a withheld row leaked into ' + viewName);
                    }
                    return {
                        geo_code: r.geo_code, geo_name: placeName(r.geo_name),
                        value: cell.value, text: cell.text, badge: cell.badge,
                        display_rule: r.display_rule, kind: cell.kind,
                        lo: r.lo, hi: r.hi,
                        interval: (r.lo === null || r.hi === null) ? blankMeaning('lo')
                            : r.lo.toFixed(1) + ' to ' + r.hi.toFixed(1),
                        delta_from_raw_pp: r.delta_from_raw_pp,
                        deltaText: r.delta_from_raw_pp === null ? blankMeaning('delta_from_raw_pp')
                            : fmtPoints(r.delta_from_raw_pp),
                    };
                });

            const withheld = reader.readGeo({
                geoLevel: geoLevel, estimand: 'std_gcomp', metric: 'female_share_pct',
                includeGateFailures: false, includeWithheld: true,
            }).filter(function (r) { return r.display_rule === 'withheld'; })
                .map(function (r) {
                    const cell = valueCell(r);   // kind 'withheld' — text is gate_reason, no value key
                    return { geo_code: r.geo_code, geo_name: placeName(r.geo_name), reason: cell.text, nTrials: r.n_trials };
                })
                .sort(function (a, b) {          // the places with most trials first, as in the table above it
                    return b.nTrials - a.nTrials || (a.geo_name < b.geo_name ? -1 : 1);
                });

            return {
                axis: { geo_level: axis.geo_level, tier: axis.tier, metric: 'female_share_pct', estimand: 'std_gcomp' },
                shown: shown,
                shownGeographies: new Set(shown.map(function (s) { return s.geo_code; })).size,
                withheld: withheld,
            };
        }

        /**
         * The US map model. Data attaches only to geographies whose
         * geo_dictionary entry has has_polygon = TRUE. Fills:
         *   'value'      show / badge_concentration rows — colored by value
         *   'on_request' omit_from_ranking rows — uncolored until clicked
         * Units absent from the model (gate failures, absent geographies)
         * take the UI's 'not in spine' fill; gate-failed units with a polygon
         * get their gate_reason for the tooltip via `gateFailed`.
         */
        function mapUnits(rows, fmt) {
            const units = {};
            rows.forEach(function (r) {
                const dict = dictByKey[r.geo_level + '|' + r.geo_code];
                if (!dict) throw new Error('mapModel: ' + r.geo_code + ' missing from geo_dictionary.csv');
                if (dict.has_polygon !== 'TRUE') return;    // never on a map
                const cell = valueCell(r, fmt);
                units[dict.polygon_key] = {
                    geo_code: r.geo_code, geo_name: placeName(r.geo_name),
                    status: cell.kind === 'on_request' ? 'on_request' : 'value',
                    value: cell.kind === 'on_request' ? null : cell.value,   // no color before the user asks
                    text: cell.kind === 'on_request' ? null : cell.text,
                    badge: cell.badge || null,
                };
            });
            return units;
        }

        function gateFailedUnits(geoLevel) {
            const gateFailed = {};
            reader.readGeo({ geoLevel: geoLevel, metric: 'no_value_gate_failed' })
                .forEach(function (r) {
                    const dict = dictByKey[r.geo_level + '|' + r.geo_code];
                    if (!dict || dict.has_polygon !== 'TRUE') return;
                    // `figuresUnder`: the code that holds this place's figures when its shape belongs to an empty entry
                    const shown = entryFor(r.geo_level, r.geo_code);
                    gateFailed[dict.polygon_key] = {
                        geo_code: r.geo_code, geo_name: placeName(r.geo_name), reason: r.gate_reason,
                        figuresUnder: shown === r.geo_code ? null : shown,
                    };
                });
            return gateFailed;
        }

        function mapModel(estimand) {
            const viewRows = reader.geoView('state_descriptive')
                .filter(function (r) { return r.estimand === estimand; });
            const axis = assertHomogeneous(viewRows, 'mapModel');
            return {
                axis: { geo_level: axis.geo_level, tier: axis.tier, metric: 'female_share_pct', estimand: estimand },
                units: mapUnits(viewRows, fmtShare),
                gateFailed: gateFailedUnits('us_state'),
            };
        }

        /** The world map, same terms as the US one: data attaches only where
         *  geo_dictionary ships has_polygon = TRUE, keyed by its polygon_key. */
        function countryMapModel(estimand) {
            const viewRows = reader.geoView('country_descriptive')
                .filter(function (r) { return r.estimand === estimand; });
            const axis = assertHomogeneous(viewRows, 'countryMapModel');
            return {
                axis: { geo_level: axis.geo_level, tier: axis.tier, metric: 'female_share_pct', estimand: estimand },
                units: mapUnits(viewRows, fmtShare),
                gateFailed: gateFailedUnits('country'),
            };
        }

        /**
         * "Where the trials are" — the shipped tier-1 `n_trials` metric rows
         * for one level, ranked within that level only. Deliberately NOT one
         * of the four b1 views (those define the share views and stay the
         * only source for them): each geography's count is a shipped row
         * rendered verbatim through the same display_rule switch. Counts are
         * never compared across levels (the model is level-homogeneous, and
         * metric_dictionary.csv marks n_trials not comparable across the two
         * spines) and never differenced or summed client-side.
         */
        function countListModel(geoLevel) {
            const rows = reader.readGeo({
                geoLevel: geoLevel, metric: 'n_trials', includeGateFailures: false,
            });
            if (!rows.length) throw new Error('countListModel: no n_trials rows for ' + geoLevel);
            const axis = assertHomogeneous(rows, 'countListModel(' + geoLevel + ')');
            const ranked = reader.rankable(rows).slice()
                .sort(function (a, b) { return b.value - a.value; });
            const onRequest = rows.filter(function (r) { return r.display_rule === 'omit_from_ranking'; });

            return {
                axis: { geo_level: axis.geo_level, tier: axis.tier, metric: 'n_trials', estimand: 'not_applicable' },
                items: ranked.map(function (r) {
                    const cell = valueCell(r, fmtCount);
                    return {
                        geo_code: r.geo_code, geo_name: placeName(r.geo_name),
                        value: cell.value, text: cell.text, badge: cell.badge,
                        display_rule: r.display_rule,
                    };
                }),
                onRequestCount: onRequest.length,
                onRequestNames: onRequest.map(function (r) { return placeName(r.geo_name); }).sort(),
                totalGeographies: new Set(rows.map(function (r) { return r.geo_code; })).size,
            };
        }

        /** The US map colored by trials sited — same terms as countListModel. */
        function countMapModel() {
            const rows = reader.readGeo({
                geoLevel: 'us_state', metric: 'n_trials', includeGateFailures: false,
            });
            const axis = assertHomogeneous(rows, 'countMapModel');
            return {
                axis: { geo_level: axis.geo_level, tier: axis.tier, metric: 'n_trials', estimand: 'not_applicable' },
                units: mapUnits(rows, fmtCount),
                gateFailed: gateFailedUnits('us_state'),
            };
        }

        /** The world map colored by single-country trials — same terms. */
        function countryCountMapModel() {
            const rows = reader.readGeo({
                geoLevel: 'country', metric: 'n_trials', includeGateFailures: false,
            });
            const axis = assertHomogeneous(rows, 'countryCountMapModel');
            return {
                axis: { geo_level: axis.geo_level, tier: axis.tier, metric: 'n_trials', estimand: 'not_applicable' },
                units: mapUnits(rows, fmtCount),
                gateFailed: gateFailedUnits('country'),
            };
        }

        // ── The table, its axis and its headline ──────────────────────────
        const SHOWN_ESTIMANDS = ['pw_raw', 'tw_median', 'std_gcomp'];

        /** The female-share axis for one level: its own shipped tier-1 values,
         *  rounded out to tens, with 50 always on it. One axis serves every
         *  dot at that level, so changing the estimand never moves the scale. */
        function shareAxis(geoLevel) {
            const values = reader.rankable(reader.readGeo({
                geoLevel: geoLevel, metric: 'female_share_pct', estimand: SHOWN_ESTIMANDS, includeGateFailures: false,
            })).map(function (r) { return r.value; });
            return {
                min: Math.min(50, 10 * Math.floor(Math.min.apply(null, values) / 10)),
                max: Math.max(50, 10 * Math.ceil(Math.max.apply(null, values) / 10)),
            };
        }

        /**
         * One row per place that may be ranked, most trials first: its shipped
         * trial count, its shipped share under one estimand, and its largest
         * trial. Built from the two ranked models, so a place the contract
         * keeps out of either never enters the table; it is named instead.
         */
        function placeTableModel(geoLevel, estimand) {
            const shares = rankedListModel(VIEWS[geoLevel].descriptive, estimand);
            const counts = countListModel(geoLevel);
            const shareOf = {};
            shares.items.forEach(function (it) { shareOf[it.geo_code] = it; });
            const items = counts.items
                .filter(function (c) { return shareOf[c.geo_code]; })
                .map(function (c) {
                    const share = shareOf[c.geo_code];
                    return {
                        geo_code: c.geo_code, geo_name: c.geo_name, display_rule: share.display_rule,
                        nTrials: c.value, nTrialsText: c.text,
                        value: share.value, text: share.text, badge: share.badge,
                        largestTrial: share.largestTrial,
                    };
                })
                .sort(function (a, b) { return b.nTrials - a.nTrials || (a.geo_name < b.geo_name ? -1 : 1); });
            const lookUpOnly = Array.from(new Set(shares.onRequestNames.concat(counts.onRequestNames))).sort();
            return {
                axis: { geo_level: geoLevel, tier: shares.axis.tier, metric: 'female_share_pct', estimand: estimand },
                domain: shareAxis(geoLevel),
                items: items,
                lookUpOnly: lookUpOnly,
            };
        }

        /**
         * The finding above the map: the shares of the three places with the
         * most trials, as shipped. A place whose participants come mostly from
         * one trial says so in its own sentence, because the number describes
         * that trial more than the place. A median counts each trial once, so
         * the largest trial cannot carry it and no such sentence is needed.
         */
        function headlineText(geoLevel, estimand) {
            const kind = VIEWS[geoLevel].kind;
            const top = placeTableModel(geoLevel, estimand).items.slice(0, 3);
            const shares = function (list) {
                return listOf(list.map(function (it, i) {
                    return it.text + (i === 0 ? ' female' : '') + ' in ' + inSentence(it.geo_name);
                }));
            };
            if (estimand === 'tw_median') return 'The median ' + kind + ' trial is ' + shares(top) + '.';
            const spread = top.filter(function (it) { return !it.badge; });
            const sentences = spread.length ? [sentenceStart(kind) + ' trials are ' + shares(spread) + '.'] : [];
            top.filter(function (it) { return it.badge; }).forEach(function (it) {
                sentences.push(sentenceStart(possessive(inSentence(it.geo_name))) + ' ' +
                    (sentences.length ? it.text : 'female share, ' + it.text + ',') +
                    (it.largestTrial.sharePct > 50 ? ' comes mostly from one trial.' : ' depends on one trial.'));
            });
            return sentences.join(' ');
        }

        /** Places in the table that the drawn map could not color: no shape in
         *  the dictionary, or none at this map's scale. Named, never placed. */
        function uncoloredNote(geoLevel, coloredCodes) {
            const colored = new Set(coloredCodes);
            const names = countListModel(geoLevel).items
                .filter(function (it) { return !colored.has(it.geo_code); })
                .map(function (it) { return it.geo_name; });
            return names.length ? listOf(names) + (names.length === 1 ? ' has' : ' have') + ' figures but no color on this map.' : '';
        }

        /**
         * Everything the tab shows about one place. Opening this card is the
         * "asks for this geography by name" act that makes on-request values
         * renderable; `asked: false` is the card the page opens with, before
         * anybody asked, and carries none of them. Tier 3 is a separate block
         * flagged `separateAxis`: the UI never charts it with tier 1.
         *
         * A place has figures whenever a tier-1 row passed the gate. The run
         * can also list the same code under an older name that failed it
         * (South Korea as "Korea, Republic of"); that row says nothing about
         * the figures and must not hide them.
         */
        function detailCardModel(geoLevel, geoCode, opts) {
            const asked = !(opts && opts.asked === false);
            const code = entryFor(geoLevel, geoCode);
            const rows = reader.readGeo({ geoLevel: geoLevel })
                .filter(function (r) { return r.geo_code === code; });
            if (!rows.length) throw new Error('detailCardModel: no rows for ' + geoLevel + '/' + geoCode);
            const dict = dictByKey[geoLevel + '|' + code];

            // Tier 1 only: a tier-3 portfolio row carries its own n_trials, a
            // different quantity that must never stand in for the spine count.
            const passed = rows.filter(function (r) { return r.tier === '1' && r.gate_status === 'pass'; });
            const failed = passed.length ? null : rows.find(function (r) { return r.metric === 'no_value_gate_failed'; });

            function cellOf(metric, estimand, fmt) {
                const r = passed.find(function (x) { return x.metric === metric && (!estimand || x.estimand === estimand); });
                if (!r) return null;
                if (r.value === null && r.display_rule !== 'withheld') {
                    // blank with the row present: render the documented meaning
                    return { row: r, cell: { kind: 'blank', text: blankMeaning('value') } };
                }
                const cell = valueCell(r, fmt);
                return cell.kind === 'on_request' && !asked ? null : { row: r, cell: cell };
            }
            function countCell(metric) {
                const c = cellOf(metric, null, fmtCount);
                if (c) return { text: c.cell.text };
                // The gate-fail registry row leaves its counts blank, and the blank has a documented meaning.
                return failed ? { text: blankMeaning(metric) } : null;
            }

            const composition = SHOWN_ESTIMANDS.map(function (est) {
                const c = cellOf('female_share_pct', est);
                if (!c) return null;
                const out = { estimand: est, cell: c.cell, display_rule: c.row.display_rule };
                if (est === 'std_gcomp' && c.cell.kind === 'value') {
                    out.interval = c.row.lo === null || c.row.hi === null ? null : fmtShare(c.row.lo) + ' to ' + fmtShare(c.row.hi);
                }
                return out;
            }).filter(Boolean);

            const share = cellOf('female_share_pct', 'pw_raw');
            const spread = cellOf('iqr_width_pp', 'tw_median', function (v) { return v.toFixed(1); });
            const oneSex = cellOf('pct_single_sex_reported');
            let largest = null;
            if (share) {
                largest = largestTrial(share.row);
                largest.flagged = share.row.display_rule === 'badge_concentration';
                const known = (driversByUnit[code] || []).find(function (d) { return d.nct_id === largest.id; });
                largest.sponsor = known ? known.lead_sponsor : null;
                largest.femaleText = known ? fmtShare(Number(known.female_share_pct)) : null;
            }
            // One code can hold several places' portfolio rows (Guam and
            // Guadeloupe share X-GUA): take the row filed under this name.
            const portfolio = asked ? rows.filter(function (r) { return r.metric === 'portfolio_female_share_pct'; }) : [];
            const tier3row = portfolio.find(function (r) { return r.geo_name === dict.geo_name; }) || portfolio[0];

            return {
                geo_code: code, geo_name: placeName(dict.geo_name), geo_level: geoLevel,
                hasFigures: passed.length > 0,
                gateFail: failed ? { reason: failed.gate_reason } : null,
                composition: composition,
                nTrials: countCell('n_trials'),
                nParticipants: countCell('n_participants'),
                spreadPoints: spread ? spread.cell.text : null,
                oneSexText: oneSex ? oneSex.cell.text : null,
                largestTrial: largest,
                tier3: tier3row ? {
                    separateAxis: true, tier: '3',
                    text: tier3row.value === null ? blankMeaning('value') : fmtShare(tier3row.value),
                } : null,
            };
        }

        /** Names for the look-up box (names are public; on-request values
         *  render only after the reader picks one, which is the "ask"). A
         *  place listed under two codes appears once, as the one with figures. */
        function searchIndex(geoLevel) {
            return geoDict
                .filter(function (r) { return r.geo_level === geoLevel && entryFor(geoLevel, r.geo_code) === r.geo_code; })
                .map(function (r) { return { geo_code: r.geo_code, geo_name: placeName(r.geo_name), alias: r.polygon_key }; })
                .sort(function (a, b) { return a.geo_name < b.geo_name ? -1 : 1; });
        }

        return {
            valueCell: valueCell,
            rankedListModel: rankedListModel,
            countListModel: countListModel,
            adjustedPanelModel: adjustedPanelModel,
            mapModel: mapModel,
            countMapModel: countMapModel,
            countryMapModel: countryMapModel,
            countryCountMapModel: countryCountMapModel,
            shareAxis: shareAxis,
            placeTableModel: placeTableModel,
            uncoloredNote: uncoloredNote,
            headlineText: headlineText,
            detailCardModel: detailCardModel,
            searchIndex: searchIndex,
            assertHomogeneous: assertHomogeneous,
            blankMeaning: blankMeaning,
        };
    }

    return { createGeoRender: createGeoRender, assertHomogeneous: assertHomogeneous };
}));
