// Runs inside your dev page. Look follows the Chrome DevTools inspect overlay.
(() => {
  const src = document.currentScript?.src || '';
  // Added by the extension's page address, not by a script tag in a project.
  const startOn = /[?&]auto=1\b/.test(src);
  // Gone before React hydrates, so it can't count as a mismatch.
  document.currentScript?.remove();
  if (window.__elementToClaude) return;
  window.__elementToClaude = true;

  const BASE_PORT = 5199;
  // The extension's page address names its window's port. BASE_PORT covers script tags in projects, and windows that moved port since.
  const OWN_PORT = Number(/[?&]port=(\d+)/.exec(src)?.[1]) || BASE_PORT;
  const api = (path, init) =>
    fetch(`http://127.0.0.1:${OWN_PORT}${path}`, init).catch((err) => (OWN_PORT === BASE_PORT ? Promise.reject(err) : fetch(`http://127.0.0.1:${BASE_PORT}${path}`, init)));
  const report = (message) => api('/log', { method: 'POST', body: message }).catch(() => {});


  const host = document.createElement('div');
  host.setAttribute('data-element-to-claude', '');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      * { box-sizing: border-box; font: 12px/1.4 ui-monospace, Consolas, Menlo, monospace; }
      #box { position: fixed; display: none; background: rgba(111, 168, 220, .55); outline: 1px solid #1a73e8; }
      #label { position: fixed; display: none; max-width: min(420px, calc(100vw - 16px)); padding: 3px 7px; border-radius: 3px; background: #202124; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #hint { color: #a8c7fa; font-family: system-ui, sans-serif; overflow: hidden; text-overflow: ellipsis; }
      .mark { position: fixed; outline: 2px solid #1a73e8; }
      .mark b { position: absolute; left: -2px; top: -18px; min-width: 18px; height: 18px; padding: 0 5px; background: #1a73e8; color: #fff; text-align: center; line-height: 18px; }
      #note { position: fixed; display: none; flex-direction: column; width: min(372px, calc(100vw - 16px)); max-height: calc(100vh - var(--bar, 68px) - 8px); z-index: 1; padding: 8px; border: 1px solid #5f6368; border-radius: 4px; background: #202124; color: #e8eaed; pointer-events: auto; }
      #chips { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 8px; }
      #note button { min-height: 28px; padding: 0 8px; border: 1px solid #5f6368; border-radius: 3px; background: none; color: #e8eaed; cursor: pointer; }
      #chips button { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      #note button:hover { background: #3c4043; }
      #note :focus-visible { outline: 2px solid #8ab4f8; outline-offset: 1px; }
      #row { display: flex; gap: 6px; }
      #note-text { flex: 1; min-width: 0; height: 36px; padding: 0 8px; border: 1px solid #5f6368; border-radius: 3px; background: #131314; color: #fff; font: 14px/1.5 system-ui, sans-serif; }
      #note-text::placeholder { color: #9aa0a6; opacity: 1; }
      #note #send { min-height: 36px; border-color: #1a73e8; background: #1a73e8; color: #fff; }
      #note #send:hover { background: #1967d2; }
      @media (pointer: coarse) { #note button, #note-text { min-height: 44px; font-size: 16px; } }
      .pin { position: fixed; min-width: 22px; height: 22px; padding: 0 6px; border: 1px solid #202124; border-radius: 3px; background: #fde293; color: #202124; cursor: pointer; font-weight: 600; pointer-events: auto; }
      @media (pointer: coarse) { .pin { min-width: 32px; height: 32px; } }
      .pin:focus-visible { outline: 2px solid #8ab4f8; outline-offset: 2px; }
      ${BAR_CSS}
    </style>
    <div id="pins"></div><div id="marks"></div><div id="box"></div><div id="label"></div>
    <div id="note" role="dialog" aria-label="Send to Claude">
      <div id="chips"></div>
      <div id="row"><input id="note-text" type="text" maxlength="1000" autocomplete="off" aria-label="Note for Claude" placeholder="What should change? (optional)"><button id="keep" type="button" title="Shift+Enter. Keeps the note in ui-notes.md for later">Keep</button><button id="send" type="button">Send ↵</button></div>
    </div>
    ${BAR_HTML}`;
  const $ = (id) => root.getElementById(id);
  const box = $('box');
  const label = $('label');
  const toast = $('toast');
  const note = $('note');
  const noteText = $('note-text');

  let handlesOn = true;
  const panel = createPanel({ aligned: () => bar.drawAlign(), root, note, post, snapshot, textPlace, moved: placeMarks, busy: () => picking || !handlesOn, cascade, classes: { read: classRules, has: hasClass, same: fromSameCode, colours: classColours }, send: (text) => {
    noteText.value = text;
    sendMarked();
  } });

  const bar = createBar({ root, post, say, actions: {
    pick: () => setPicking(!picking),
    step: (el) => {
      marked = [];
      markElement(el);
    },
    outline: (el) => {
      if (el) return highlight(el);
      current = null;
      box.style.display = label.style.display = 'none';
    },
    name: describe,
    counts,
    alignment: () => panel.alignment(),
    alignTo: (axis, place) => panel.alignTo(axis, place),
    waiting: () => panel.waiting(),
    turned: () => panel.renew(),
    drawNotes: () => drawNotes(),
    handles: (on) => {
      handlesOn = on;
      panel.follow();
    },
    away: (hidden) => {
      if (hidden) setPicking(false);
      else follow();
    },
  } });

  const crosshair = new CSSStyleSheet();
  crosshair.replaceSync('* { cursor: crosshair !important; }');

  let picking = false;
  let current = null;
  let toastTimer;

  const isOurs = (e) => e.composedPath().includes(host);
  // The element under the event, also inside a shadow root, where e.target only names the element that holds the root.
  const targetOf = (e) => (e.composedPath()[0] instanceof Element ? e.composedPath()[0] : null);
  // An icon inside a button or link stands for the button: nobody means the <svg>.
  const meant = (el) => (el?.closest('svg') && el.closest('button, a, summary, label, [role="button"]')) || el;
  const parentOf = (n) => n.parentElement || n.getRootNode().host || null;

  // The browser paints modal dialogs and popovers above any z-index, latest on top, so the picker is one too and goes back on top after each.
  const raise = () => {
    if (!host.showPopover) return;
    if (host.matches(':popover-open')) host.hidePopover();
    host.showPopover();
  };
  // A modal dialog makes everything outside it unclickable, our bar included, so a press there is recognised by its position.
  const blockedButton = (e) => (isOurs(e) || !document.querySelector(':modal') ? undefined : bar.buttonAt(e.clientX, e.clientY));

  function describe(el) {
    let s = el.tagName.toLowerCase();
    if (el.id) s += `#${el.id}`;
    else if (typeof el.className === 'string' && el.className.trim()) s += `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}`;
    return s;
  }

  function selectorFor(el) {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) {
      if (n.id && document.querySelectorAll(`#${CSS.escape(n.id)}`).length === 1) {
        parts.unshift(`#${CSS.escape(n.id)}`);
        break;
      }
      const same = n.parentElement ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName) : [n];
      const tag = n.tagName.toLowerCase();
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(n) + 1})` : tag);
    }
    return parts.join(' > ');
  }

  // ponytail: reads React's private fiber fields, so this gives nothing outside React and may need updating across majors.
  // Follows owners (who rendered this) rather than parents, which in Next are mostly its own router internals.
  // Server components are plain { name, owner } records, client ones are fibers.
  // forwardRef and memo keep the component inside; one written inline there has no name at all.
  const typeName = (type) => type?.displayName || type?.name || (type?.render && typeName(type.render)) || (type?.type && typeName(type.type)) || '';
  const nameOf = (o) => o.name || typeName(o.type);

  // A prop's text. Children can be a list: <Button><Plus /> Add</Button> passes an icon, a space and "Add".
  const isWord = (v) => typeof v === 'string' || typeof v === 'number';
  const wordsIn = (v) => (Array.isArray(v) ? v.filter(isWord).join('') : isWord(v) ? String(v) : '').trim();

  function reactInfo(el, text) {
    for (let n = el; n; n = parentOf(n)) {
      const key = Object.keys(n).find((k) => k.startsWith('__reactFiber$'));
      const fiber = key && n[key];
      if (!fiber) continue;
      const components = [];
      for (let o = fiber._debugOwner; o && components.length < 8; o = o._debugOwner || o.owner) {
        const name = nameOf(o);
        if (name && !components.includes(name)) components.push(name);
      }
      if (!components.length) continue;
      // Where each component around the element is used, nearest first: <Badge> in ProductCard, then <ProductCard> in App.
      // The root component is left out, since where it's mounted (createRoot) is never what anyone wants to change.
      // hasText: the component got the clicked text as a prop (tag="New"), so that text is written at its call site.
      const owners = [];
      for (let o = fiber._debugOwner; o && owners.length < 3; o = o._debugOwner || o.owner) {
        if (!(o._debugOwner || o.owner)) break;
        const name = nameOf(o);
        const stack = o._debugStack?.stack || o.debugStack?.stack;
        const props = o.memoizedProps || o.props || {};
        const hasText = !!text && Object.values(props).some((v) => wordsIn(v) === text);
        if (stack) owners.push({ name, stack, hasText });
      }
      const s = fiber._debugSource;
      // React 19 dropped _debugSource; _debugStack says where this element's JSX ran, which the extension maps back to the source line.
      return { components, source: s ? `${s.fileName}:${s.lineNumber}` : '', stack: fiber._debugStack?.stack || '', owners };
    }
    return { components: [], source: '', stack: '', owners: [] };
  }

  // Svelte dev builds put the template location on each element. Svelte 4 counts lines from 0 and also records `char`; Svelte 5 counts from 1.
  function svelteInfo(el) {
    for (let n = el; n; n = parentOf(n)) {
      const loc = n.__svelte_meta?.loc;
      if (!loc?.file) continue;
      const name = loc.file.split(/[\\/]/).pop().replace(/\.svelte$/, '');
      return { components: [name], source: `${loc.file}:${loc.line + ('char' in loc ? 1 : 0)}:${loc.column + 1}`, stack: '' };
    }
    return null;
  }

  // Vue keeps the owning component on each element. In dev its type knows the .vue file, but not the line.
  function vueInfo(el) {
    for (let n = el; n; n = parentOf(n)) {
      let c = n.__vueParentComponent;
      if (!c) continue;
      const file = c.type?.__file || '';
      const components = [];
      for (; c && components.length < 8; c = c.parent) {
        const name = c.type?.__name || c.type?.name;
        if (name && !components.includes(name)) components.push(name);
      }
      return { components, source: file, stack: '' };
    }
    return null;
  }

  function frameworkInfo(el, text = ownText(el)) {
    const react = reactInfo(el, text);
    return react.components.length ? react : svelteInfo(el) || vueInfo(el) || react;
  }

  const splitList = (s) => s.split(/,(?![^(]*\))/).map((part) => part.trim());

  // Every style rule of the page (or of a shadow root, which has its own), in page order, with the layers in theirs.
  // active: not switched off by @media or @supports. sure: outside @container and @scope, which can't be checked from here.
  // Vite tags each dev stylesheet with its file; other sheets give their URL, which the extension maps through its source map.
  function everyRule(root) {
    const found = [];
    const layers = [];
    const inLayer = (outer, name) => {
      const path = [...outer, ...name.split('.')];
      path.forEach((_, i) => {
        const key = path.slice(0, i + 1).join('.');
        if (!layers.includes(key)) layers.push(key);
      });
      return path;
    };
    const on = (media) => !media?.mediaText || matchMedia(media.mediaText).matches;
    // parents: the selectors a nested rule sits in. Its full selector is what the source lookup can find.
    const walk = (rules, at) => {
      for (const rule of rules) {
        const kind = rule.constructor.name;
        if (rule.selectorText) {
          const own = splitList(rule.selectorText);
          const list = at.parents ? at.parents.flatMap((p) => own.map((s) => (s.includes('&') ? s.replaceAll('&', p) : `${p} ${s}`))) : own;
          const top = at.top || rule;
          found.push({ ...at, top, rule, list, selector: at.parents ? list.join(', ') : rule.selectorText, order: found.length });
          if (rule.cssRules?.length) walk(rule.cssRules, { ...at, top, parents: list });
        } else if (kind === 'CSSNestedDeclarations') {
          // Declarations inside a nested @media, or after a nested rule. They count, but no rule in a file has this selector to itself.
          if (at.parents) found.push({ ...at, rule, list: at.parents, selector: at.parents.join(', '), order: found.length, loose: true });
        } else if (kind === 'CSSLayerStatementRule') rule.nameList.forEach((name) => inLayer(at.layer, name));
        else if (kind === 'CSSImportRule') {
          const layer = rule.layerName == null ? at.layer : inLayer(at.layer, rule.layerName || `anonymous${layers.length}`);
          if (rule.styleSheet) sheet(rule.styleSheet, { ...at, layer, active: at.active && on(rule.media) });
        } else if (rule.cssRules) {
          walk(rule.cssRules, {
            ...at,
            layer: kind === 'CSSLayerBlockRule' ? inLayer(at.layer, rule.name || `anonymous${layers.length}`) : at.layer,
            active: at.active && on(rule.media) && (kind !== 'CSSSupportsRule' || CSS.supports(rule.conditionText)),
            sure: at.sure && !['CSSContainerRule', 'CSSScopeRule', 'CSSStartingStyleRule'].includes(kind),
          });
        }
      }
    };
    const sheet = (s, at) => {
      const file = s.ownerNode?.dataset?.viteDevId || s.href || '';
      try {
        walk(s.cssRules, { ...at, file: file || at.file });
      } catch {
        // A stylesheet from another origin can't be read.
      }
    };
    for (const s of root.styleSheets || []) if (!s.disabled) sheet(s, { file: '', parents: null, layer: [], active: on(s.media), sure: true });
    return { rules: found, layers };
  }
  const applies = (el, selector) => {
    try {
      return el.matches(selector);
    } catch {
      // Selectors like ::before can't be matched against an element.
      return false;
    }
  };

  // Stylesheet rules that match this element: ones naming its own class or id first, then the latest in the page first.
  function cssRules(el) {
    const own = [...el.classList].map((c) => `.${CSS.escape(c)}`).concat(el.id ? [`#${CSS.escape(el.id)}`] : []);
    const direct = (selector) => selector.split(',').some((s) => s.trim().split(/[\s>+~]+/).pop().split(/(?=[.#:[])/).some((t) => own.includes(t)));
    return everyRule(el.getRootNode())
      .rules.filter((r) => r.file && r.active && !r.loose && applies(el, r.selector))
      .map((r) => ({ file: r.file, selector: r.selector, direct: direct(r.selector) }))
      .reverse()
      .sort((a, b) => b.direct - a.direct)
      .slice(0, 5)
      // shared: the rule doesn't name this element's own class or id, so it styles other elements too (input, select, button).
      .map(({ file, selector, direct }) => ({ file, selector, shared: !direct }));
  }

  // The rules that set at least one value this element really has, strongest first: { file, selector, nth, total, rule, wins, same }.
  // wins: the properties (longhands) this rule decides. nth of total: which one it is of the rules with this selector in its file.
  // same: the elements on the page that the rule styles.
  function cascade(el) {
    const { matching, rules } = ranked(el);
    return matching
      .filter((r) => r.file && r.wins.size && !r.loose)
      .slice(0, 40)
      .map((r) => {
        const anywhere = r.selector.replace(new RegExp(HOVER, 'g'), ':is(*)');
        const twins = rules.filter((o) => o.file === r.file && o.selector === r.selector && !o.loose);
        return { file: r.file, selector: r.selector, nth: twins.indexOf(r), total: twins.length, rule: r.rule, wins: r.wins, same: applies(el, anywhere) ? [...el.getRootNode().querySelectorAll(anywhere)] : [el] };
      });
  }

  const HOVER = /(?<!\\):hover\b/;
  // Every rule that applies to the element, strongest first, with the properties it decides in `wins`.
  function ranked(el) {
    const root = el.getRootNode();
    const { rules, layers } = everyRule(root);
    // Later layers win over earlier ones, and styles outside the layers of their level win over those inside.
    const byLayer = (a, b) => {
      for (let i = 0; i < Math.max(a.layer.length, b.layer.length); i++) {
        if (a.layer[i] === b.layer[i]) continue;
        if (a.layer[i] === undefined) return 1;
        if (b.layer[i] === undefined) return -1;
        return layers.indexOf(a.layer.slice(0, i + 1).join('.')) - layers.indexOf(b.layer.slice(0, i + 1).join('.'));
      }
      return 0;
    };
    const bySpecificity = (a, b) => a.weight[0] - b.weight[0] || a.weight[1] - b.weight[1] || a.weight[2] - b.weight[2];
    const all = rules.filter((r) => r.active && r.sure && applies(el, r.selector));
    // The mouse is on the element when it is clicked, but the box is about how it looks without. Those rules come last, on their own.
    const matching = all.filter((r) => r.list.some((s) => !HOVER.test(s) && applies(el, s)));
    const hovered = all.filter((r) => !matching.includes(r));
    for (const r of hovered) r.wins = new Set(r.rule.style);
    for (const r of matching) r.weight = r.list.filter((s) => applies(el, s)).map(specificity).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).at(-1) || [0, 0, 0];
    matching.sort((a, b) => byLayer(a, b) || bySpecificity(a, b) || a.order - b.order);
    const best = new Map();
    for (const r of matching) {
      r.wins = new Set();
      for (const prop of r.rule.style) {
        const important = r.rule.style.getPropertyPriority(prop) === 'important';
        const held = best.get(prop);
        // With !important the order of layers is turned around.
        if (held?.important && (!important || byLayer(r, held.r) > 0)) continue;
        best.set(prop, { r, important });
      }
    }
    for (const prop of el.style || []) if (!best.get(prop)?.important || el.style.getPropertyPriority(prop)) best.delete(prop);
    for (const [prop, { r }] of best) r.wins.add(prop);
    return { matching: [...matching.reverse(), ...hovered.reverse()], rules };
  }

  // The classes of the element that decide something about it: class -> { top: its rule, layer, wins }. Not those for a state, as in "hover:".
  function classRules(el) {
    const found = new Map();
    const { matching } = ranked(el);
    for (const name of el.classList) {
      const own = matching.filter((r) => r.selector === `.${CSS.escape(name)}`);
      if (own.length) found.set(name, { top: own[0].top || own[0].rule, layer: own[0].layer, wins: new Set(own.flatMap((r) => [...r.wins])) });
    }
    return found;
  }
  // Whether the page has CSS for a class.
  function hasClass(el, name) {
    const start = `.${CSS.escape(name)}`;
    return everyRule(el.getRootNode()).rules.some((r) => r.list.some((s) => s.includes(start) && !/^[\w\\-]/.test(s.slice(s.indexOf(start) + start.length))));
  }
  // The named colours the page has for classes: Tailwind 4 keeps them as variables, 3 only has them in its classes.
  function classColours(el) {
    const found = new Map();
    for (const { rule, list } of everyRule(el.getRootNode()).rules) {
      for (const prop of rule.style) if (prop.startsWith('--color-')) found.set(prop.slice(8), rule.style.getPropertyValue(prop));
      const name = /^\.(?:bg|text|border)-([a-z]+-\d{2,3}|white|black)$/.exec(list[0])?.[1];
      const colour = rule.style.backgroundColor || rule.style.color || rule.style.borderColor;
      // Tailwind 3 leaves the opacity to a variable of the class.
      if (name && colour && !found.has(name)) found.set(name, colour.replace(/var\(--tw-[\w-]*opacity[^)]*\)/, '1'));
    }
    return [...found].map(([name, css]) => ({ name, css })).slice(0, 60);
  }

  // The elements made by the same line of code: its own JSX, or where its component is used when `owner` says which one passed the class.
  function fromSameCode(el, owner) {
    // The message, React's own frame, and the line that made the element. What called that can differ.
    const line = (stack) => (stack || '').split('\n').slice(0, 3).join('\n');
    const codeOf = (e) => {
      const info = frameworkInfo(e, '');
      return (info.source || line(info.stack)) + (owner === undefined ? '' : `\n${line(info.owners[owner]?.stack)}`);
    };
    const code = codeOf(el);
    return [...el.getRootNode().querySelectorAll(el.localName)].filter((e) => e === el || (code ? codeOf(e) === code : e.getAttribute('class') === el.getAttribute('class')));
  }

  // How many elements on the page come from the same line as each of these. One pass over the page for all of them.
  function counts(els) {
    const codes = new Map();
    const codeOf = (e) => {
      if (!codes.has(e)) {
        const info = frameworkInfo(e, '');
        codes.set(e, info.source || (info.stack || '').split('\n').slice(0, 3).join('\n'));
      }
      return codes.get(e);
    };
    return new Map(els.map((el) => [el, codeOf(el) ? [...el.getRootNode().querySelectorAll(el.localName)].filter((e) => codeOf(e) === codeOf(el)).length : 1]));
  }

  // The text of an element with nothing but icons beside it, short enough to be a literal in the source ("New", "Add to cart").
  function ownText(el) {
    const wordless = (c) => c.localName === 'svg' || !c.textContent.trim();
    const t = [...el.children].every(wordless) ? [...el.childNodes].map((n) => (n.nodeType === Node.TEXT_NODE ? n.data : '')).join('').trim() : '';
    return t.length <= 120 ? t : '';
  }

  // Only what finds the element in the code. The text is used to find where it is written and is never sent to Claude.
  function snapshot(el, text = ownText(el)) {
    return { url: location.href, selector: selectorFor(el), tag: el.tagName.toLowerCase(), text, classes: el.getAttribute('class') || '', rules: cssRules(el), ...frameworkInfo(el, text) };
  }

  function say(message, isError) {
    toast.textContent = message;
    toast.className = isError ? 'error' : '';
    toast.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast.style.display = 'none'), isError ? 6000 : 2500);
  }

  // Without hot reload the page would not follow what is written to the files. Vite and Next.js bring their own.
  const hotReload = () => !!document.querySelector('script[src*="/@vite/client"], script[src*="/_next/"]');

  async function reloadSheets() {
    const sheets = [...document.querySelectorAll('link[rel~="stylesheet"]')].filter((l) => l.href && new URL(l.href).origin === location.origin);
    await Promise.all(sheets.map((old) => new Promise((done) => {
      const link = old.cloneNode();
      const url = new URL(old.href);
      url.searchParams.set('touchup', Date.now());
      link.href = url;
      link.onload = () => done(old.remove());
      link.onerror = () => done(link.remove());
      old.after(link);
    })));
  }

  // The texts of an HTML page, in order: those that findHtmlTexts sees in its file.
  function pageTexts(body) {
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) if (walker.currentNode.data.trim() && !walker.currentNode.parentElement.closest('script, style, template, noscript, title, textarea')) nodes.push(walker.currentNode);
    return nodes;
  }
  const words = (n) => n.data.replace(/\s+/g, ' ').trim();
  function textPlace(node) {
    const same = pageTexts(document.body).filter((n) => words(n) === words(node));
    return { nth: same.indexOf(node), total: same.length };
  }
  const fileTexts = () =>
    fetch(location.href, { cache: 'no-store' })
      .then((r) => (r.ok ? r.text() : ''))
      .then((html) => pageTexts(new DOMParser().parseFromString(html, 'text/html').body), () => []);

  // Puts the words that changed in the HTML file on the page. was: the file's texts from before.
  async function followTexts(was) {
    const now = await fileTexts();
    if (now.length !== was.length) return;
    const live = pageTexts(document.body);
    const changed = was.flatMap((old, i) => {
      if (words(old) === words(now[i])) return [];
      const same = live.filter((n) => words(n) === words(old));
      // A script can have changed them too, and then it isn't certain which one this is.
      return same.length === was.filter((n) => words(n) === words(old)).length ? [[same[was.slice(0, i).filter((n) => words(n) === words(old)).length], now[i].data]] : [];
    });
    for (const [node, data] of changed) node.data = data;
  }

  // A page that a window opened belongs to that window, which has its project. Other pages go to the window used last.
  async function windowPort() {
    if (startOn && (await fetch(`http://127.0.0.1:${OWN_PORT}/status`).then((r) => r.ok, () => false))) return OWN_PORT;
    return (await api('/target').then((r) => r.json())).port;
  }

  // mode is 'pick' (mention in Claude), 'open' (the JSX), 'css' (the stylesheet rule) or 'peek' (what is known about its text).
  async function post(mode, body) {
    const port = await windowPort();
    if (mode === 'save') body = { ...body, name: marked[0]?.name.slice(0, 80) };
    const was = ['save', 'undo', 'redo'].includes(mode) && !hotReload() ? await fileTexts() : null;
    const res = await fetch(`http://127.0.0.1:${port}/${mode}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const answer = await res.json();
    if (!res.ok) throw new Error(answer.error || `HTTP ${res.status}`);
    // After a save the box first puts back what was typed on the page, if that may not be the place that was changed.
    if (was && mode === 'save') setTimeout(() => followTexts(was));
    else if (was) await Promise.all([reloadSheets(), followTexts(was)]);
    if (['save', 'undo', 'redo'].includes(mode)) bar.refresh();
    return answer;
  }

  async function openInEditor(el, mode) {
    const what = `${mode === 'css' ? 'the CSS' : 'the code'} for ${describe(el)}`;
    say(`Opening ${what}`);
    try {
      await post(mode, snapshot(el));
      report(`${mode} ${describe(el)}`);
    } catch (err) {
      say(`Could not open ${what}: ${err.message}`, true);
      report(`${mode} failed ${describe(el)}: ${err.message}`);
    }
  }

  // The elements to send: { el, name, pick, mark }. pick is taken at the click, since a re-render can replace the element.
  const NOTES = 'ui-notes.md';
  let marked = [];
  let sending = false;
  // The element whose words the box shows.
  let shown = null;

  // A modal dialog makes everything outside it unusable, and many others pull focus back in, so the box has to sit in the element's dialog.
  function moveInto(parent) {
    if (host.parentElement === parent) return;
    parent.appendChild(host);
    raise();
    // The app can remove its dialog with the box still in it.
    if (parent === document.documentElement) removed.disconnect();
    else removed.observe(document, { subtree: true, childList: true });
  }
  const removed = new MutationObserver(() => {
    if (host.isConnected) return;
    moveInto(document.documentElement);
    if (marked.length) showMarks();
  });
  function dialogOf(el) {
    for (let n = el; n; n = parentOf(n)) if (n.matches('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]')) return n;
    return document.documentElement;
  }

  // hold: the box only changed size, so it stays where it is and scrolls inside, rather than moving under the mouse.
  let floor = 0;
  function placeMarks(hold = false) {
    let last = null;
    for (const { el, mark } of marked) {
      const r = el.getBoundingClientRect();
      mark.style.display = el.isConnected ? 'block' : 'none';
      Object.assign(mark.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      if (el.isConnected) last = r;
    }
    if (!last) return;
    // Below the last element, or above it, but always clear of the bar. On a phone it would cover what you want
    // to mark next, so there it stays at the bottom, unless that hides the one element being changed.
    // Once picking has stopped it goes beside the element; before that it would cover the neighbours still to be marked.
    if (hold && note.style.top) {
      note.style.maxHeight = `${floor - note.offsetTop}px`;
      panel.follow();
      return;
    }
    note.style.maxHeight = '';
    const end = innerHeight - bar.height();
    host.style.setProperty('--bar', `${innerHeight - end}px`);
    const w = note.offsetWidth;
    const right = last.right + 28 + w <= innerWidth - 8 ? last.right + 28 : null;
    const beside = picking ? null : right ?? (last.left - 28 - w >= 8 ? last.left - 28 - w : null);
    // The one element being changed stays in sight: a box too tall for the space above and below it scrolls inside.
    const above = Math.floor(last.top) - 34;
    const below = end - 8 - Math.ceil(last.bottom);
    const room = Math.max(above, below);
    // On a screen too short for both it covers less than half, so there is something left to pull at.
    const tight = beside === null && marked.length === 1 && note.offsetHeight > room;
    if (tight) note.style.maxHeight = `${room >= 220 ? room : Math.max(220, innerHeight * 0.45)}px`;
    const h = note.offsetHeight;
    const lowest = end - h;
    let top = beside !== null ? last.top : last.bottom + 8 <= lowest ? last.bottom + 8 : last.top - h - 26;
    if (innerWidth < 480) top = marked.length === 1 && last.bottom > lowest && last.top - 26 >= h + 8 ? 8 : lowest;
    top = Math.max(8, Math.min(top, lowest));
    note.style.top = `${top}px`;
    // How far down it may grow while it holds its place.
    floor = tight && room < 220 ? top + h : beside === null && marked.length === 1 && top + h <= last.top ? last.top - 26 : end;
    note.style.left = `${beside ?? Math.max(8, Math.min(last.left, innerWidth - w - 8))}px`;
    panel.follow();
  }

  // Hot reload, a loading image or an animation moves an element without any event. Only runs while something is marked.
  let seen = '';
  let watching = 0;
  function watch() {
    const now = marked.map(({ el }) => { const { x, y, width, height } = el.getBoundingClientRect(); return [x, y, width, height]; }).join();
    if (now !== seen) placeMarks(true);
    seen = now;
    watching = marked.length && requestAnimationFrame(watch);
  }

  // The one element the bar's row is about. While more can be picked the row would come and go, and push the box around.
  const alone = () => (!picking && marked.length === 1 ? marked[0].el : null);
  function showMarks() {
    $('marks').replaceChildren(...marked.map((m) => m.mark));
    $('chips').replaceChildren(
      ...marked.map((m, i) => {
        m.mark.firstChild.textContent = i + 1;
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.textContent = `${i + 1} ${m.name} ×`;
        chip.setAttribute('aria-label', `Remove ${i + 1}, ${m.name}`);
        chip.addEventListener('click', () => unmark(m));
        return chip;
      }),
    );
    note.style.display = marked.length ? 'flex' : 'none';
    // Words are changed one element at a time.
    const only = marked.length === 1 ? marked[0].el : null;
    if (only !== shown) {
      shown = only;
      if (only) panel.open(only);
      else panel.close();
    }
    bar.draw({ picked: alone() });
    if (!marked.length) {
      noteText.value = '';
      opened = null;
      moveInto(document.documentElement);
      return;
    }
    placeMarks();
    if (!watching) watch();
    noteText.focus({ preventScroll: true });
  }
  function unmark(m) {
    marked = marked.filter((x) => x !== m);
    showMarks();
  }

  function markElement(el, again) {
    const known = marked.find((m) => m.el === el);
    if (known) return again ? unmark(known) : showMarks();
    if (marked.length === 10) return say('Ten elements is the most for one message', true);
    const mark = document.createElement('div');
    mark.className = 'mark';
    mark.appendChild(document.createElement('b'));
    bar.open(null);
    marked.push({ el, name: describe(el), pick: snapshot(el), mark });
    moveInto(dialogOf(el));
    showMarks();
  }

  async function sendMarked() {
    if (sending || !marked.length) return;
    sending = true;
    const names = marked.length === 1 ? marked[0].name : `${marked.length} elements`;
    setPicking(false);
    say(`Sending ${names} to Claude`);
    try {
      const { missed } = await post('pick', { note: noteText.value, changes: panel.changes(), picks: marked.map((m) => m.pick) });
      marked = [];
      showMarks();
      say(missed ? `Mentioned in Claude, but ${missed} of ${names} could not be found in the code` : `Mentioned in Claude: ${names}`);
      report(`pick ${names}`);
    } catch (err) {
      // The box stays, so the note isn't lost.
      say(`Could not mention ${names}: ${err.message}`, true);
      report(`pick failed ${names}: ${err.message}`);
    }
    sending = false;
  }

  // ---- kept notes: the open lines of ui-notes.md ----

  let notes = [];
  // The spot that opens the file.
  let notesAt = '';
  // The note whose element is in the box: { el, raw }. Keeping it again changes its line.
  let opened = null;
  const list = $('notes');

  async function readNotes() {
    try {
      const answer = await post('notes', {});
      notes = answer.notes.filter((n) => !n.done);
      notesAt = answer.at;
    } catch {
      // No VS Code window to ask. What was known stays.
    }
    bar.draw({ notes: notes.length });
    drawPins();
  }

  const here = (n) => n.path === location.pathname;
  function elementOf(n) {
    try {
      return here(n) ? document.querySelector(n.selector) : null;
    } catch {
      // Someone edited the selector in the file.
      return null;
    }
  }
  let drawing = 0;
  const pageChanged = new MutationObserver(() => {
    cancelAnimationFrame(drawing);
    drawing = requestAnimationFrame(drawPins);
  });
  function drawPins() {
    const found = picking ? notes.map((n) => [n, elementOf(n)]).filter(([, el]) => el) : [];
    // The app can add and remove elements at any time, and draws its first ones after this script has started.
    pageChanged.disconnect();
    if (picking && notes.some(here)) pageChanged.observe(document, { subtree: true, childList: true });
    const old = [...$('pins').children];
    if (old.length === found.length && found.every(([n, el], i) => old[i].of === el && old[i].raw === n.raw)) return placePins();
    $('pins').replaceChildren(
      ...found.map(([n, el]) => {
        const pin = document.createElement('button');
        pin.type = 'button';
        pin.className = 'pin';
        pin.textContent = n.n;
        pin.title = n.note;
        pin.setAttribute('aria-label', `Note ${n.n}: ${n.note}`);
        pin.addEventListener('click', () => openNote(n));
        pin.of = el;
        pin.raw = n.raw;
        return pin;
      }),
    );
    placePins();
  }
  function placePins() {
    // Several notes on one element stand side by side.
    const taken = new Map();
    for (const pin of $('pins').children) {
      const r = pin.of.getBoundingClientRect();
      const x = taken.get(pin.of) || 0;
      Object.assign(pin.style, { left: `${r.left + x}px`, top: `${r.bottom > 0 ? Math.max(2, r.top - pin.offsetHeight + 4) : -99}px`, display: pin.of.isConnected && r.width ? '' : 'none' });
      taken.set(pin.of, x + pin.offsetWidth + 2);
    }
  }

  function openNote(n) {
    const el = elementOf(n);
    if (!el) return say(here(n) ? `That element is not on the page now. It is in ${n.where || NOTES}` : `That note is for ${n.path}`, true);
    setPicking(false);
    marked = [];
    showMarks();
    el.scrollIntoView({ block: 'nearest' });
    markElement(el);
    noteText.value = n.note;
    opened = { el, raw: n.raw };
  }

  async function keepMarked() {
    if (sending || !marked.length) return;
    sending = true;
    try {
      const raw = marked.length === 1 && opened?.el === marked[0].el ? opened.raw : undefined;
      const { changed, saved, unsaved } = await post('keep', { note: noteText.value, changes: panel.changes(), picks: marked.map((m) => m.pick), raw });
      if (changed) throw new Error(`its line was changed in ${changed}`);
      marked = [];
      showMarks();
      say(unsaved ? `Added to ${saved}. That file has unsaved typing, so save it in VS Code.` : `Kept in ${saved}`);
      // Notes come in rows: the next click can mark the next one.
      setPicking(true);
    } catch (err) {
      say(`Could not keep the note: ${err.message}`, true);
    }
    sending = false;
  }

  function drawNotes() {
    const make = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text }, tag === 'button' ? { type: 'button' } : {});
    const failed = (err) => say(err.message, true);
    const top = list.querySelector('ul')?.scrollTop || 0;
    const file = make('button', 'file', NOTES);
    file.addEventListener('click', () => post('goto', { spot: notesAt }).catch(failed));
    const rows = make('ul', '');
    rows.append(
      ...notes.map((n, i) => {
        const li = make('li', '');
        const open = make('button', 'open');
        open.append(make('strong', '', n.note), make('span', '', [n.n, here(n) ? '' : n.path, n.name, n.where].filter(Boolean).join(' · ')));
        open.addEventListener('click', () => openNote(n));
        const done = make('button', 'btn tick', 'Done');
        done.setAttribute('aria-label', `Done: ${n.note}`);
        done.addEventListener('click', async () => {
          try {
            const { changed } = await post('tick', { raw: n.raw });
            if (changed) say(`That line was changed in ${changed}. Tick it there.`, true);
            await readNotes();
            const next = list.querySelectorAll('.tick');
            (next[Math.min(i, next.length - 1)] || $('notes-open')).focus({ preventScroll: true });
          } catch (err) {
            failed(err);
          }
        });
        li.append(open, done);
        return li;
      }),
    );
    const send = make('button', 'btn go', 'Send all to Claude');
    send.id = 'notes-send';
    send.addEventListener('click', async () => {
      send.disabled = true;
      try {
        await post('send-notes', {});
        bar.open(null);
        say(`Sent ${NOTES} to Claude`);
      } catch (err) {
        failed(err);
        send.disabled = false;
      }
    });
    const foot = make('div', 'foot', '');
    foot.append(file, send);
    list.replaceChildren(make('h4', '', 'Notes kept for later'), ...(notes.length ? [rows, foot] : [make('p', 'empty', 'None. Pick an element, type a note and press Keep.')]));
    rows.scrollTop = top;
  }

  // What the editor knows about an element's text, asked once the mouse rests on it.
  const hints = new WeakMap();
  let restTimer;
  function showHint(el) {
    const hint = hints.get(el);
    if (hint) {
      const line = document.createElement('div');
      line.id = 'hint';
      line.textContent = hint;
      label.appendChild(line);
      return;
    }
    clearTimeout(restTimer);
    if (hint === undefined && ownText(el)) {
      restTimer = setTimeout(async () => {
        hints.set(el, '');
        const { translation } = await post('peek', snapshot(el)).catch(() => ({}));
        hints.set(el, translation || '');
        if (translation && current === el) highlight(el);
      }, 250);
    }
  }

  function highlight(el) {
    current = el;
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const name = frameworkInfo(el).components[0];
    label.textContent = `${describe(el)}  ${Math.round(r.width)}×${Math.round(r.height)}${name ? `  <${name}>` : ''}`;
    label.style.display = 'block';
    showHint(el);
    const h = label.offsetHeight;
    label.style.left = `${Math.max(8, Math.min(r.left, innerWidth - label.offsetWidth - 8))}px`;
    label.style.top = `${r.top - h - 6 >= 0 ? r.top - h - 6 : Math.min(r.bottom + 6, innerHeight - h - 8)}px`;
  }

  function setPicking(on) {
    picking = on;
    if (on) bar.open(null);
    bar.draw({ picking: on, picked: alone() });
    // Not a style attribute on <html>: this can run before React hydrates, and it would count as a mismatch.
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== crosshair).concat(on ? [crosshair] : []);
    report(`picking ${on ? 'on' : 'off'}`);
    if (!on) {
      clearTimeout(restTimer);
      current = hovered = null;
      box.style.display = label.style.display = 'none';
    }
    drawPins();
    panel.follow();
    if (on) readNotes();
    else if (marked.length) placeMarks();
  }

  // Browsers send no click for a disabled control, only pointer events. Some do for what is inside it: that click is swallowed.
  // Added before swallow, which stops every listener after it.
  let pressed = null;
  let pickedOnRelease = false;
  addEventListener('pointerdown', (e) => (pressed = targetOf(e)), true);
  addEventListener('pointerup', (e) => {
    const el = targetOf(e);
    if (!picking || isOurs(e) || blockedButton(e) || e.button !== 0 || el !== pressed || !el?.closest(':disabled')) return;
    pickAt(e);
    // The mouseup and click of this same press come before the timeout.
    pickedOnRelease = true;
    setTimeout(() => (pickedOnRelease = false));
  }, true);

  // Picking stops with the first click, so the second one of a double-click would press the app's own button.
  let picked = null;
  const secondPress = (e) => !!picked && !isOurs(e) && e.timeStamp - picked.time < 700 && Math.hypot(e.clientX - picked.x, e.clientY - picked.y) < 6;
  addEventListener('dblclick', (e) => {
    if (!secondPress(e) || marked.length !== 1 || marked[0].el !== picked.el) return;
    panel.edit({ x: e.clientX, y: e.clientY });
  }, true);

  // Stop the app seeing presses while picking, so a picked link or button does nothing.
  const swallow = (e) => {
    if (!secondPress(e) && !blockedButton(e) && !pickedOnRelease && (!picking || isOurs(e))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick', 'submit']) addEventListener(type, swallow, true);

  // `hovered` is the element under the mouse; `current` can be one of its ancestors after ↑ or Alt+scroll.
  let hovered = null;
  addEventListener('mousemove', (e) => {
    if (!picking || isOurs(e)) return;
    const el = targetOf(e);
    // Only a new element under the mouse resets the level, so a small move keeps a chosen parent.
    if (el && el !== hovered) highlight(meant((hovered = el)));
  }, true);

  // up: one level out, stopping at <body>. down: one level back toward the hovered element.
  function climb(up) {
    if (!current || !hovered) return;
    if (up) {
      if (parentOf(current) && current !== document.body) highlight(parentOf(current));
      return;
    }
    for (let n = hovered; n && n !== current; n = parentOf(n)) {
      if (parentOf(n) === current) return highlight(n);
    }
  }

  // A notch on a mouse wheel is one level; a trackpad sends many small events, so steps are spaced out.
  let lastClimb = -Infinity;
  addEventListener('wheel', (e) => {
    if (!picking || !e.altKey || !current) return;
    e.preventDefault();
    if (e.timeStamp - lastClimb < 120) return;
    lastClimb = e.timeStamp;
    climb(e.deltaY < 0);
  }, { capture: true, passive: false });

  function pickAt(e) {
    // A level chosen with ↑ or Alt+scroll wins over the element right under the mouse.
    const el = current && e.composedPath().includes(current) ? current : meant(targetOf(e)) || current;
    if (!el) return;
    // Alt+Shift+click opens the CSS, so Shift only keeps picking on for plain picks.
    if (!e.shiftKey || e.altKey) setPicking(false);
    if (e.altKey) openInEditor(el, e.shiftKey ? 'css' : 'open');
    else markElement(el, e.shiftKey);
    picked = e.altKey || e.shiftKey ? null : { el, x: e.clientX, y: e.clientY, time: e.timeStamp };
  }

  addEventListener('click', (e) => {
    const button = blockedButton(e);
    if (button) {
      swallow(e);
      // Its lists have to work as well, so it goes into the dialog. Picking works from where it is.
      if (button.id !== 'toggle') moveInto([...document.querySelectorAll(':modal')].pop());
      button.click();
      return;
    }
    if (pickedOnRelease || secondPress(e)) return swallow(e);
    if (!picking || isOurs(e)) return;
    swallow(e);
    pickAt(e);
  }, true);

  addEventListener('keydown', (e) => {
    if (e.altKey && e.shiftKey && e.code === 'KeyX') {
      e.preventDefault();
      if (bar.hidden()) bar.away(false);
      setPicking(!picking);
    } else if (bar.key(e)) {
      e.stopImmediatePropagation();
    } else if (bar.hidden()) {
      // The page is the app's own until the bar is back.
    } else if (isOurs(e) && panel.key(e)) {
      e.stopImmediatePropagation();
    } else if (e.key === 'Escape' && (picking || marked.length)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      setPicking(false);
      marked = [];
      showMarks();
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && picking && current && !panel.editing()) {
      e.preventDefault();
      e.stopImmediatePropagation();
      climb(e.key === 'ArrowUp');
    } else if (isOurs(e)) {
      // Typing in the box must not trigger the app's shortcuts.
      e.stopImmediatePropagation();
      if (e.key === 'Enter' && !e.isComposing && e.composedPath()[0] === noteText) (e.shiftKey ? keepMarked : sendMarked)();
    }
  }, true);

  for (const type of ['keyup', 'keypress']) addEventListener(type, (e) => isOurs(e) && e.stopImmediatePropagation(), true);

  const follow = () => {
    if (current) highlight(current);
    placeMarks();
    placePins();
  };
  addEventListener('scroll', follow, { capture: true, passive: true });
  addEventListener('resize', follow);
  $('send').addEventListener('click', sendMarked);
  $('keep').addEventListener('click', keepMarked);
  // Claude or the user can have ticked some meanwhile, or committed.
  const lookUp = () => {
    readNotes();
    bar.refresh();
  };
  addEventListener('focus', (e) => e.target === window && lookUp());

  host.popover = 'manual';
  document.documentElement.appendChild(host);
  raise();
  new MutationObserver((changes) => changes.some((c) => c.target.matches(':modal')) && raise()).observe(document, { subtree: true, attributeFilter: ['open'] });
  addEventListener('toggle', (e) => e.target !== host && e.newState === 'open' && raise(), true);
  report(`picker loaded on ${location.href}`);

  // On when the page first opens, since opening it means you want to pick. A refresh shouldn't re-arm it.
  let alreadyStarted = false;
  try {
    alreadyStarted = sessionStorage.getItem('elementToClaudeStarted') === '1';
    sessionStorage.setItem('elementToClaudeStarted', '1');
  } catch {
    // Blocked storage only means it can start on again after a refresh.
  }
  bar.refresh();
  if (startOn && !alreadyStarted) setPicking(true);
  else readNotes();
})();
