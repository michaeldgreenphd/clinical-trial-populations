/**
 * What app.js's pop-ups are drawn with, as source, for a test that runs a
 * part of app.js in a context of its own: the real box, sections and rows, so
 * a stub cannot keep an old pop-up alive. The context gives escapeHtml.
 */
import { chartColorSource } from './chart_colors.mjs';

// From one marker of app.js to the end of the other.
export function sourceBetween(app, start, end) {
    const at = app.indexOf(start);
    if (at < 0) throw new Error(`app.js lost ${start}`);
    const stop = app.indexOf(end, at);
    if (stop < 0) throw new Error(`could not find the end of ${start}`);
    return app.slice(at, stop + end.length);
}
const fn = (app, sig) => sourceBetween(app, sig, '\n}\n');

// The box, its sections, lists and rows, and the labeled rows of the tabs.
export const popupSource = (app) => [
    chartColorSource(app),
    fn(app, 'function demoScale(maxPct)'),
    fn(app, 'function demoRowsHtml(rows, opts = {})'),
    sourceBetween(app, '// ── What the pop-ups share', '// ── end what the pop-ups share')
].join('\n') + '\n';

// The race, ethnicity, sex and gender pop-up, down to its markup.
export const breakdownSource = (app) => [
    popupSource(app),
    sourceBetween(app, 'const RACE_ETHNICITY_ONLY_LABEL', '\n}\n'),
    sourceBetween(app, 'const BREAKDOWN_CATEGORIES = {', '\n};\n'),
    sourceBetween(app, 'const BREAKDOWN_COLORS = {', '\n};\n'),
    fn(app, 'function labelMark(rc)'),
    fn(app, 'function breakdownSource(own, key, name, count)'),
    sourceBetween(app, 'const LEFT_OUT_REASONS = {', '\n};\n'),
    fn(app, 'function leftOutRowsHtml(labels)'),
    fn(app, 'function breakdownHtml(study, categoryName, tab)')
].join('\n') + '\n';

// The labeled rows of a pop-up: [label, participants, share, what stands below].
export const popupRows = (html) => html.split(/<div class="demo-row[ "]/).slice(1).map((row) => {
    const text = (cls) => (new RegExp(`class="${cls}"[^>]*>([^<]*)`).exec(row) || [])[1];
    return [text('demo-label'), text('demo-n'), text('demo-pct'), text('demo-small') || ''];
});
