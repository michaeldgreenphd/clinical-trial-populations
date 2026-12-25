/**
 * The password question (app.js showPasswordGate) at every tab that asks it:
 * app.js's own menus, tabs, question and pop-up helpers, run on index.html's
 * markup (page_stub.mjs) with a stand-in for the password. What a browser
 * makes of a key that nothing on the page stopped is in press(). How it looks,
 * and what a screen reader says aloud, is checked by hand.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { between, fnSource, html } from './industry_page.mjs';
import { pageStub } from './page_stub.mjs';

const ASKING = [...between('const BETA_GATED_TABS = ', ';').matchAll(/'([^']+)'/g)].map((m) => m[1]);
const later = () => new Promise((resolve) => setTimeout(resolve, 45));   // the question's own timers take 30 ms

function askingPage() {
    const page = pageStub(html.slice(html.indexOf('<body'))), { document } = page, kept = new Map(), opened = [];
    const context = vm.createContext({
        document, opened, setTimeout, clearTimeout,
        sessionStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) },
        escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    });
    vm.runInContext(`
        const BETA_UNLOCKED_KEY = 'unlocked', BETA_PASSWORD = 'stand-in', data = [];
        // What the rest of the page does for a tab: noted, or left out.
        const opens = (tab) => () => { opened.push(tab); };
        const DevicePilot = { open: opens('fda-extraction') }, loadLitExtractionTab = opens('lit-extraction'),
            loadApprovalQueueTab = opens('approval-queue'), loadIndustryView = opens('industry');
        function showFilterChrome() {} function renderPhoneScope() {} function updateShareUrl() {} function labelChartsForA11y() {}
        ${between('const overlayOpeners = {};', 'window.overlayKeydown')}
        ${['function studiesFocusKey(', 'function findStudiesControl(', 'function closeNavGroups(', 'function markCurrentTab(', 'function initNavGroups(', 'function initTabs(',
        'function isBetaUnlocked(', 'function unlockBeta(', 'function showPasswordGate(', 'async function promptForBetaAccess('].map(fnSource).join('')}
        initNavGroups(); initOverlayOpeners(); initTabs();`, context);
    const overlay = document.getElementById('password-gate-overlay');
    const p = {
        document, overlay, opened, kept,
        asked: () => overlay.style.display === 'flex' && !!p.field(),
        field: () => document.getElementById('password-gate-input'),
        saysWrong: () => document.getElementById('password-gate-error').classList.contains('visible'),
        /** The tab on screen: its button and its section, which have to agree. */
        shown: () => [...document.querySelectorAll('.tab.active').map((t) => t.dataset.tab), ...document.querySelectorAll('.tab-content.active').map((c) => c.id)],
        menuOpen: () => document.querySelectorAll('.nav-group').some((g) => g.open),
        /** The tab, chosen in its menu as a reader does. */
        async choose(tab) {
            const button = document.querySelector(`.tab[data-tab="${tab}"]`), name = button.closest('.nav-group').querySelector('summary');
            name.focus();
            name.click();
            button.focus();
            button.click();
            await later();
            return { button, name };
        },
        /** Where the keyboard goes when a reader clicks on nothing: the page. */
        leave: () => { page.focused = null; },
        /** A key where the keyboard is. A browser then presses the control that has the keyboard by then, unless the page stopped the key. */
        async press(key, more) {
            const event = { type: 'keydown', key, ...more };
            (document.activeElement ?? document.documentElement).dispatchEvent(event);
            const now = document.activeElement;
            if (key === 'Enter' && !event.defaultPrevented && now?.matches('button, a[href], summary')) now.click();
            await later();
            return event;
        }
    };
    return p;
}

test('a tab behind the password stays shut until the answer is right, and then opens once', async () => {
    assert.ok(ASKING.length, 'no tab asks any more');
    for (const tab of ASKING) {
        const p = askingPage(), before = p.shown();
        assert.equal(before.length, 2);
        const { name } = await p.choose(tab);
        const shut = (how) => {
            assert.deepEqual([p.shown(), p.opened, p.kept.size], [before, [], 0], `${tab}: ${how} opens it`);
            assert.equal(p.menuOpen(), false, `${tab}: ${how}, and the menu lies over the page`);
        };
        assert.ok(p.asked(), `${tab} opens without asking`);
        shut('the question');
        assert.ok(p.document.activeElement === p.field(), 'the keyboard is not in the field');
        // A wrong one, by button and by Enter. The line goes and comes back each time, as a screen reader says it when it appears.
        for (const answer of [() => p.overlay.querySelector('.btn-submit').click(), () => p.press('Enter'), () => p.press('Enter')]) {
            p.field().focus();
            p.field().value = 'another';
            const done = answer();
            assert.equal(p.saysWrong(), false, 'the line about the last wrong answer never left');
            await done;
            await later();
            assert.ok(p.asked() && p.saysWrong(), 'a wrong password is not called wrong');
            shut('a wrong password');
        }
        p.field().value = 'stand-in';
        await p.press('Enter');
        assert.equal(p.asked(), false);
        assert.deepEqual([p.shown(), p.opened], [[tab, tab], [tab]], `${tab} did not open once`);
        assert.equal(p.menuOpen(), false, `${tab}: the Enter that answered also opened the menu`);
        assert.ok(p.document.activeElement === name, 'the keyboard is not on the menu’s name');
        // One yes holds for the session.
        for (const other of ASKING) {
            await p.choose(other);
            assert.deepEqual([p.asked(), p.shown()], [false, [other, other]]);
        }
    }
});

test('every way to turn the question down leaves the page as it was', async () => {
    const p = askingPage(), before = p.shown();
    const no = {
        Cancel: () => p.overlay.querySelector('.btn-cancel').click(),
        'the cross': () => p.overlay.querySelector('.close-btn').click(),
        'a click beside it': () => p.overlay.dispatchEvent({ type: 'click', detail: 1 }),
        Escape: () => p.press('Escape'),
        'Enter on Cancel': () => { p.overlay.querySelector('.btn-cancel').focus(); return p.press('Enter'); },
        // After a click on the loading screen, or the Back button, the keyboard is on the page.
        'Escape once the keyboard has left it': () => { p.leave(); return p.press('Escape'); }
    };
    for (const [how, answer] of Object.entries(no)) {
        const { name } = await p.choose(ASKING[0]);
        p.field().value = 'stand-in';   // typed and not sent: no answer
        await answer();
        await later();
        assert.deepEqual([p.asked(), p.shown(), p.opened, p.kept.size, p.menuOpen()], [false, before, [], 0, false], how);
        assert.ok(p.document.activeElement === name, `${how}: the keyboard is not back on the menu’s name`);
    }
    // The page has its keys back.
    for (const key of ['Tab', 'Escape']) assert.equal((await p.press(key)).defaultPrevented, undefined, `a closed question still takes ${key}`);
});

test('the keyboard stays in the question, and comes back to it', async () => {
    const p = askingPage();
    await p.choose(ASKING[0]);
    const [input, no, yes, cross] = ['input', '.btn-cancel', '.btn-submit', '.close-btn'].map((s) => p.overlay.querySelector(s));
    const goes = async (from, keys) => {
        from ? from.focus() : p.leave();
        const at = [];
        for (const [key, more] of keys) { await p.press(key, more); at.push(p.document.activeElement); }
        return at.map((el) => [input, no, yes, cross].indexOf(el));
    };
    const tab = ['Tab'], back = ['Tab', { shiftKey: true }];
    assert.deepEqual(await goes(input, [tab, tab, tab, tab, back]), [1, 2, 3, 0, 3]);
    assert.deepEqual(await goes(null, [tab]), [3], 'from the page, Tab does not go into the question');
    assert.deepEqual(await goes(null, [back]), [2]);
    assert.ok(p.asked());
});

test('a double click opens the question and leaves it open; asked twice, one answer opens the tab once', async () => {
    const p = askingPage(), tab = ASKING[0], { button } = await p.choose(tab);
    p.overlay.dispatchEvent({ type: 'click', detail: 2 });
    await later();
    assert.ok(p.asked(), 'the second click of a double click answers the question');
    button.click();
    await later();
    p.field().value = 'stand-in';
    await p.press('Enter');
    assert.deepEqual([p.asked(), p.opened], [false, [tab]]);
    assert.equal((await p.press('Escape')).defaultPrevented, undefined, 'the first question still waits for an answer');
});

test('a screen reader is given the question’s name, its text, the field’s name and the wrong answer', async () => {
    const p = askingPage();
    await p.choose(ASKING[0]);
    const box = p.overlay.firstElementChild, text = (id) => p.document.getElementById(id).textContent.trim();
    assert.deepEqual(['role', 'aria-modal'].map((a) => box.getAttribute(a)), ['dialog', 'true']);
    const words = fnSource('async function promptForBetaAccess(');
    for (const a of ['aria-labelledby', 'aria-describedby']) {
        const said = text(box.getAttribute(a));
        assert.ok(said && words.includes(`'${said}'`), `${a}: ${said}`);
    }
    assert.equal(p.field().getAttribute('aria-label'), 'Password');
    assert.equal(p.overlay.querySelector('.close-btn').getAttribute('aria-label'), 'Cancel');
    assert.equal(p.document.getElementById('password-gate-error').getAttribute('role'), 'alert');
    assert.match(text('password-gate-error'), /^Incorrect password/);
});
