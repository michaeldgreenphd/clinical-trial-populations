/**
 * app.js's color constants as source, for a test that runs a part of app.js in
 * a context of its own. They are the page's real values, so a stub cannot keep
 * an old color alive.
 */
export function constSource(app, name) {
    const found = app.match(new RegExp(`^const ${name} = (?:\\{[\\s\\S]*?^\\}|\\{.*\\}|\\[[^\\]]*\\]);$`, 'm'));
    if (!found) throw new Error(`app.js no longer declares const ${name}`);
    return found[0];
}

export const chartColorSource = (app) =>
    ['CHART_COLORS', 'CHART_INK', 'RACE_RAMP', 'DEMO_COLORS'].map((name) => constSource(app, name)).join('\n') + '\n';
