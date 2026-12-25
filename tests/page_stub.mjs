/**
 * A stand-in for a page, enough to run app.js's drawing code on index.html's
 * markup without a browser: elements read from HTML text, ids, classes, data
 * attributes, innerHTML, events that bubble, and the focus. It has no styles
 * and no layout, so a test that needs an element's width sets it.
 *
 * An id that is in no markup gives null, as in a browser: code that reaches
 * for an element another view draws fails here too.
 */
const VOID = new Set(['br', 'col', 'hr', 'img', 'input', 'link', 'meta']);
const NAMED = {
    amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0', hellip: '\u2026', ndash: '\u2013', mdash: '\u2014',
    lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d', times: '\u00d7', middot: '\u00b7'
};
const decode = (s) => s.replace(/&(#\d+|\w+);/g, (all, name) => (name[0] === '#' ? String.fromCodePoint(+name.slice(1)) : NAMED[name] ?? all));
const encode = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dashed = (key) => 'data-' + key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

function parse(page, html, parent) {
    const top = [], open = [];
    const add = (node) => {
        const into = open.at(-1);
        if (typeof node !== 'string') node.parentElement = into || parent;
        (into ? into.childNodes : top).push(node);
    };
    for (const [, close, tag, attrs, text] of html.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/gi)) {
        if (text !== undefined) { add(decode(text)); continue; }
        if (!tag) continue;   // a comment
        const name = tag.toLowerCase();
        if (close) {
            const at = open.findLastIndex((n) => n.localName === name);
            if (at >= 0) open.length = at;
            continue;
        }
        const node = new Element(page, name, Object.fromEntries([...attrs.matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)]
            .map(([, key, a, b]) => [key, decode(a ?? b ?? '')])));
        add(node);
        if (!VOID.has(name)) open.push(node);
    }
    return top;
}

const write = (n) => (typeof n === 'string' ? encode(n)
    : `<${n.localName}${Object.entries(n.attrs).map(([k, v]) => ` ${k}="${encode(v)}"`).join('')}>` +
      (VOID.has(n.localName) ? '' : `${n.childNodes.map(write).join('')}</${n.localName}>`));

// One compound selector: tag, #id, .class, [attribute], [attribute="value"], :enabled.
function fits(el, compound) {
    return (compound.match(/:enabled|\[[^\]]+\]|[#.]?[\w-]+/g) || []).every((part) => {
        if (part === ':enabled') return !el.disabled;
        if (part[0] === '#') return el.id === part.slice(1);
        if (part[0] === '.') return el.classList.contains(part.slice(1));
        if (part[0] !== '[') return el.localName === part;
        const [, key, value] = part.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
        return key in el.attrs && (value === undefined || el.attrs[key] === value);
    });
}
function matches(el, selector) {
    const [last, ...before] = selector.trim().split(/\s+/).reverse();
    if (!fits(el, last)) return false;
    let up = el.parentElement;
    for (const compound of before) {
        while (up && !fits(up, compound)) up = up.parentElement;
        if (!up) return false;
        up = up.parentElement;
    }
    return true;
}

class Element {
    constructor(page, localName, attrs = {}) {
        Object.assign(this, { page, localName, attrs, childNodes: [], parentElement: null, listeners: {}, style: {}, clientWidth: 0, scrollWidth: 0 });
        this.dataset = new Proxy({}, {
            get: (_, key) => (typeof key === 'string' ? this.attrs[dashed(key)] : undefined),
            set: (_, key, value) => { this.attrs[dashed(key)] = String(value); return true; },
            has: (_, key) => dashed(key) in this.attrs,
            deleteProperty: (_, key) => { delete this.attrs[dashed(key)]; return true; }
        });
        const names = () => (this.attrs.class || '').split(/\s+/).filter(Boolean);
        const set = (list) => { this.attrs.class = list.join(' '); };
        this.classList = {
            contains: (c) => names().includes(c),
            add: (...c) => set([...new Set([...names(), ...c])]),
            remove: (...c) => set(names().filter((n) => !c.includes(n))),
            toggle: (c, on = !names().includes(c)) => (on ? this.classList.add(c) : this.classList.remove(c))
        };
    }
    get id() { return this.attrs.id || ''; }
    get tagName() { return this.localName.toUpperCase(); }
    get children() { return this.childNodes.filter((n) => typeof n !== 'string'); }
    get firstElementChild() { return this.children[0] ?? null; }
    get isConnected() { return this.page.document.documentElement.contains(this); }
    get textContent() { return this.childNodes.map((n) => (typeof n === 'string' ? n : n.textContent)).join(''); }
    set textContent(text) { this.empty(); this.childNodes = text === '' ? [] : [String(text)]; }
    get innerHTML() { return this.childNodes.map(write).join(''); }
    set innerHTML(html) { this.empty(); this.childNodes = parse(this.page, String(html), this); }
    /** What was inside leaves the page. */
    empty() { for (const child of this.children) child.parentElement = null; }
    get options() { return this.querySelectorAll('option'); }
    get selectedIndex() { return this.options.findIndex((o) => o.value === this.value); }
    get text() { return this.textContent.trim(); }
    get value() {
        if (this.typed !== undefined) return this.typed;
        if (this.localName !== 'select') return this.attrs.value ?? '';
        const all = this.options;
        return (all.find((o) => o.hasAttribute('selected')) || all[0])?.value ?? '';
    }
    // As in a browser, a value that a menu does not offer leaves nothing selected.
    set value(v) { this.typed = this.localName !== 'select' || this.options.some((o) => o.value === String(v)) ? String(v) : ''; }
    get checked() { return this.ticked ?? 'checked' in this.attrs; }
    set checked(v) { this.ticked = !!v; }
    get tabIndex() { return Number(this.attrs.tabindex ?? (this.matches('a[href], button, input, select, textarea, summary') ? 0 : -1)); }
    set tabIndex(v) { this.attrs.tabindex = String(v); }
    /** One box, or none when the element or something around it is hidden. */
    getClientRects() { return this.hidden || this.style.display === 'none' ? [] : this.parentElement?.getClientRects() ?? [{}]; }
    getAttribute(key) { return this.attrs[key] ?? null; }
    setAttribute(key, value) { this.attrs[key] = String(value); }
    removeAttribute(key) { delete this.attrs[key]; }
    hasAttribute(key) { return key in this.attrs; }
    matches(selector) { return selector.split(',').some((s) => matches(this, s)); }
    closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null; }
    contains(el) { return el === this || (!!el?.parentElement && this.contains(el.parentElement)); }
    querySelectorAll(selector) {
        return this.children.flatMap((c) => [...(c.matches(selector) ? [c] : []), ...c.querySelectorAll(selector)]);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    dispatchEvent(event) {
        event.target ||= this;
        event.preventDefault ||= () => { event.defaultPrevented = true; };
        if (event.type !== 'toggle') for (const fn of [...this.page.capture[event.type] || []]) fn({ ...event, currentTarget: this.page.document });
        const path = [];
        for (let n = this; n; n = event.type === 'toggle' ? null : n.parentElement) path.push(n);
        for (const node of path) for (const fn of [...node.listeners[event.type] || [], node['on' + event.type]]) fn?.({ ...event, currentTarget: node });
        if (event.type !== 'toggle') for (const fn of this.page.listeners[event.type] || []) fn({ ...event, currentTarget: this.page.document });
        return true;
    }
    /** A reader's click: a menu's summary opens or closes it, a checkbox flips. */
    click() {
        if (this.disabled) return;
        if (this.attrs.type === 'checkbox') this.checked = !this.checked;
        this.dispatchEvent({ type: 'click' });
        if (this.attrs.type === 'checkbox') this.dispatchEvent({ type: 'change' });
        if (this.localName === 'summary') {
            this.parentElement.open = !this.parentElement.open;
            this.parentElement.dispatchEvent({ type: 'toggle' });
        }
    }
    /** As in a browser, only what is in the page takes focus. */
    focus() {
        if (!this.isConnected) return;
        this.page.focused = this;
        this.dispatchEvent({ type: 'focusin' });
    }
    select() {}
}
for (const key of ['hidden', 'disabled', 'open']) {
    Object.defineProperty(Element.prototype, key, {
        get() { return key in this.attrs; },
        set(on) { if (on) this.attrs[key] = ''; else delete this.attrs[key]; }
    });
}

for (const key of ['min', 'max', 'type', 'title']) {
    Object.defineProperty(Element.prototype, key, {
        get() { return this.attrs[key] ?? ''; },
        set(v) { this.attrs[key] = String(v); }
    });
}

/** The page: `document` as app.js uses it, over the markup given. */
export function pageStub(html) {
    const page = { listeners: {}, capture: {}, focused: null };   // the document's listeners, and those of its capture phase
    const root = new Element(page, 'html');
    root.innerHTML = html;
    page.document = {
        documentElement: root,
        get activeElement() { return page.focused; },
        getElementById: (id) => root.querySelector('#' + id),
        querySelector: (s) => root.querySelector(s),
        querySelectorAll: (s) => root.querySelectorAll(s),
        addEventListener: (type, fn, capture) => { (page[capture ? 'capture' : 'listeners'][type] ||= []).push(fn); },
        removeEventListener(type, fn, capture) {
            const at = page[capture ? 'capture' : 'listeners'];
            at[type] = (at[type] || []).filter((f) => f !== fn);
        }
    };
    /** Runs the listeners a document event has, such as DOMContentLoaded. */
    page.fire = (type) => (page.listeners[type] || []).forEach((fn) => fn({ type }));
    return page;
}
