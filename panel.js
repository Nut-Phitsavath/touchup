// The part of the box that changes the page's words and styles. Runs inside your dev page, joined with picker.js by pickerSource.js.
const PANEL_CSS = `
  #fix { flex: 1; min-height: 0; margin: 0 -8px 0 -4px; padding: 0 8px 0 4px; overflow: auto; scrollbar-width: thin; scrollbar-color: #5f6368 transparent; }
  #fix:not(:empty) { margin-top: 8px; padding-top: 6px; border-top: 1px solid #3c4043; }
  #fix p { margin: 0; color: #bdc1c6; font: 13px/1.5 system-ui, sans-serif; overflow-wrap: anywhere; }
  #fix p.bad { color: #f6aea9; }
  #fix .line { display: flex; align-items: center; gap: 8px; min-height: 32px; }
  #fix .words { flex: 1; min-width: 0; overflow: hidden; color: #fff; font: 14px/1.6 system-ui, sans-serif; text-overflow: ellipsis; white-space: nowrap; }
  #fix .where { color: #a8c7fa; overflow-wrap: anywhere; }
  #fix .end { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; margin-top: 8px; padding-top: 8px; border-top: 1px solid #3c4043; background: #202124; }
  #fix .end:empty { display: none; }
  #fix .end p { flex: 1; min-width: 120px; }
  #fix .end p.wide { flex-basis: 100%; }
  #fix .end p.none { color: #fde293; }
  #fix .rule { display: flex; align-items: center; gap: 8px; min-height: 32px; margin-top: 6px; }
  #fix .rule .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #fix .rule .many { flex: none; color: #fde293; }
  #note #fix .link { flex: none; max-width: 50%; min-height: 24px; margin-left: auto; padding: 0 2px; overflow: hidden; border: 0; color: #a8c7fa; text-decoration: underline; text-decoration-color: #5f6368; text-overflow: ellipsis; text-underline-offset: 3px; white-space: nowrap; }
  #fix .decl { display: grid; grid-template-columns: minmax(0, 9.5em) minmax(0, 1fr); align-items: center; min-height: 28px; margin: 0; border-radius: 3px; }
  #fix .decl:hover, #fix .decl:focus-within { background: #2d2f33; }
  #fix .decl > span:first-child { overflow: hidden; padding-left: 6px; color: #9fd0ff; text-overflow: ellipsis; white-space: nowrap; }
  #fix .decl.tried > span:first-child { color: #fff; }
  #fix .value-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
  #fix .value, #fix .fixed { flex: 1; min-width: 0; height: 24px; padding: 0 5px; border: 1px solid transparent; border-radius: 3px; background: none; color: #fff; line-height: 22px; }
  #fix .fixed { overflow: hidden; color: #bdc1c6; text-overflow: ellipsis; white-space: nowrap; }
  #fix .value:hover { border-color: #5f6368; }
  #fix .value:focus { border-color: #8ab4f8; outline: 0; background: #131314; }
  #fix .tried .value { color: #fde293; }
  #fix .bad-value .value, #fix .add.bad-value { border-color: #f6aea9; }
  #fix .swatch { flex: none; appearance: none; width: 18px; height: 18px; padding: 0; overflow: hidden; border: 1px solid #9aa0a6; border-radius: 3px; background: none; }
  #fix input.swatch { cursor: pointer; }
  #fix .swatch::-webkit-color-swatch-wrapper { padding: 0; }
  #fix .swatch::-webkit-color-swatch { border: 0; border-radius: 0; }
  #fix .is { flex: none; max-width: 45%; overflow: hidden; color: #9aa0a6; text-overflow: ellipsis; white-space: nowrap; }
  #fix .plain-row { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px 0 4px 6px; }
  #note #fix .plain { min-height: 24px; padding: 0 5px; color: #bdc1c6; }
  #note #fix .plain:hover { border-color: #9aa0a6; color: #fff; }
  #fix .add { width: 100%; height: 28px; margin-top: 2px; padding: 0 6px; border: 1px dashed #5f6368; border-radius: 3px; background: none; color: #fff; }
  #fix .add::placeholder { color: #9aa0a6; opacity: 1; }
  #fix .colours { display: flex; flex-basis: 100%; gap: 5px; overflow-x: auto; padding: 3px; scrollbar-width: none; }
  #note #fix .colours button { flex: none; width: 24px; min-height: 24px; padding: 0; border-color: #9aa0a6; }
  #note #fix .step { display: none; flex: none; padding: 0; }
  #also div { position: fixed; outline: 2px dashed #1a73e8; outline-offset: 1px; }
  /* Only the button Enter will press is blue. */
  #note:has(#fix :focus) #send { border-color: #5f6368; background: none; color: #e8eaed; }
  #note #fix:not(:focus-within) button.go { border-color: #5f6368; background: none; color: #e8eaed; }
  #note #fix button.go { border-color: #1a73e8; background: #1a73e8; color: #fff; }
  #note #fix button.go:hover { background: #1967d2; }
  #fix .place { display: grid; width: 100%; min-height: 44px; margin-top: 4px; padding: 5px 8px; text-align: left; }
  #fix .place span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #fix label { display: grid; gap: 2px; margin-top: 6px; }
  .field { width: 100%; field-sizing: content; min-height: 36px; max-height: 190px; padding: 6px 8px; border: 1px solid #5f6368; border-radius: 3px; background: #131314; color: #fff; font: 14px/22px system-ui, sans-serif; overflow-wrap: anywhere; resize: none; scrollbar-width: thin; scrollbar-color: #5f6368 transparent; }
  #note.editing #row { display: none; }
  #over { position: fixed; display: none; margin: 0; padding: 0; border: 0; border-radius: 1px; outline: 2px solid #1a73e8; outline-offset: 3px; background: none; color: transparent; resize: none; overflow: hidden; white-space: pre; pointer-events: auto; }
  #over::selection { background: rgba(26, 115, 232, .35); color: transparent; }
  @media (pointer: coarse) {
    .field { min-height: 44px; padding-block: 9px; font-size: 16px; line-height: 24px; }
    #fix .add { height: 44px; font-size: 16px; }
    #fix .value { height: 38px; font-size: 16px; }
    #fix .swatch { width: 32px; height: 32px; }
    #note #fix .step { display: block; width: 40px; }
    #note #fix .colours button { width: 36px; }
  }
`;

// note: the box. post(route, body), snapshot(el, text), cascade(el), classes: the picker's own. send(text): to Claude, as if typed in the note.
// moved(hold): the box changed size; hold keeps it where it is.
// busy(): whether an element is being picked, when handles would be in the way.
function createPanel({ root, note, post, snapshot, textPlace, cascade, classes, send, moved, busy, aligned }) {
  const style = document.createElement('style');
  style.textContent = PANEL_CSS;
  const fix = document.createElement('div');
  fix.id = 'fix';
  note.append(fix);
  // Lies over the words on the page with see-through text, so they are typed in place without touching the app's own elements:
  // React breaks when its text is moved or wrapped.
  const over = document.createElement('textarea');
  over.id = 'over';
  over.rows = 1;
  over.spellcheck = false;
  over.setAttribute('aria-label', 'Words on the page');
  // Outlines the other elements a shared style changes.
  const also = document.createElement('div');
  also.id = 'also';
  root.prepend(also);
  root.append(style, over);

  let el = null;
  let node = null;
  // What the extension knows about the words: { state, key, places }.
  let words = null;
  // While words are typed: { places, values, old, live }. old is what the text node held, live whether typing shows on the page.
  let editing = null;
  // The rules that style the element: what the extension found in the files, with `live`, the same rule in the page.
  let groups = [];
  // Values typed and not saved: spot -> { spot, group, prop, old, value }. Without a prop it is a whole new "property: value".
  // Those pulled out with a handle also have a `line`, and the key spot + line: a rule can get several.
  const tries = new Map();
  // What the last drag left to say: { idle: it moved nothing, side, alone: does it again for that side only }.
  let pulled = null;
  // The row being changed: { group, decl }.
  let row = null;
  // Only the newest look at an element may draw.
  let turn = 0;
  let saving = false;
  // The code of this element was looked up.
  let looked = false;

  const make = (tag, className, text) => {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const button = (text, onClick, className) => {
    const b = make('button', className, text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  };
  // Set while the same element is drawn again, after a save for one: its buttons must not move from under the mouse.
  let still = false;
  const draw = (...parts) => {
    row = null;
    fix.replaceChildren(...parts.filter(Boolean));
    note.classList.toggle('editing', !!editing);
    moved(still);
  };

  const trimmed = (n) => n.data.replace(/\s+/g, ' ').trim();
  const textNodes = (e) => [...e.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.data.trim());
  const rectOf = (n) => {
    const range = document.createRange();
    range.selectNodeContents(n);
    return range.getBoundingClientRect();
  };
  // In "Table 4" the word and the number are two text nodes, and only one of them is in the code.
  function nodeAt(e, at) {
    const nodes = textNodes(e);
    if (at) {
      const away = (r) => Math.hypot(Math.max(r.left - at.x, 0, at.x - r.right), Math.max(r.top - at.y, 0, at.y - r.bottom));
      return nodes.sort((a, b) => away(rectOf(a)) - away(rectOf(b)))[0] || null;
    }
    return nodes.find((n) => /\p{L}/u.test(n.data)) || nodes[0] || null;
  }

  async function look() {
    const mine = ++turn;
    const text = node ? trimmed(node) : '';
    // Read together: a hot reload during the wait below makes every rule a new object.
    const rules = cascade(el);
    const css = classes.read(el);
    // Longer than what the extension searches for.
    const asked = snapshot(el, text.length > 1500 ? '' : text);
    // Nothing says where the element is written, as on a plain HTML page.
    if (node && !asked.source && !asked.stack && !asked.owners.length) asked.place = textPlace(node);
    const answer = await post('inspect', { ...asked, cascade: rules.map(({ file, selector, nth, total }) => ({ file, selector, nth, total })) });
    if (mine !== turn) return undefined;
    unpaint();
    groups = (answer.groups || []).map((g) => ({ ...g, live: rules[g.rule] })).map((g) => ({ ...g, decls: inForce(g) })).filter((g) => g.decls.length);
    const strings = (answer.classes || []).map((group, nth) => classGroup(group, nth, css));
    // A class like "card" only gives a stylesheet its name, and the values to change are there.
    const useful = (g) => g.decls.some((d) => !d.plain);
    groups = [...strings.filter(useful), ...groups, ...strings.filter((g) => !useful(g))];
    return answer.words;
  }

  // ---- styles ----

  const probe = document.createElement('i').style;
  const longhands = (prop) => {
    probe.cssText = '';
    probe.setProperty(prop, 'inherit');
    return [...probe];
  };
  // The values that decide how the element looks. Left out: those another rule, or a later line of this one, overrides.
  function inForce({ decls, live }) {
    const covered = new Set();
    return [...decls].reverse().filter((d) => {
      const all = longhands(d.prop);
      d.sets = new Set(all.filter((p) => live.wins.has(p) && !covered.has(p)));
      all.forEach((p) => covered.add(p));
      return d.sets.size;
    }).reverse();
  }

  // Hot reload replaces a stylesheet's text, and its old rules no longer change anything.
  const isCurrent = (rule) => {
    let sheet = rule.parentStyleSheet;
    while (sheet?.ownerRule) sheet = sheet.ownerRule.parentStyleSheet;
    return !!sheet?.ownerNode && sheet.ownerNode.isConnected && sheet.ownerNode.sheet === sheet;
  };
  function liveRule(group) {
    if (!isCurrent(group.live.rule)) {
      const { file, selector, nth } = group.live;
      const now = cascade(el).find((r) => r.file === file && r.selector === selector && r.nth === nth);
      if (!now) return null;
      group.live = now;
      group.before = undefined;
    }
    return group.live.rule;
  }
  const split = (text) => {
    const m = /^\s*(-{0,2}[a-z_][\w-]*)\s*:\s*([\s\S]*\S)/i.exec(text);
    return m && { prop: m[1], value: m[2].replace(/;\s*$/, '') };
  };
  const plain = (value) => value.replace(/\s*!\s*important\s*$/i, '');

  // ---- Tailwind classes: rows of a group whose `classes` is true ----

  // Makes a group of one class string in the code. The rows are the classes with a size or a colour that decide something.
  function classGroup({ owner, where, at, add, classes: names }, nth, css) {
    const colours = classes.colours(el);
    const decls = names.map(({ value, spot }) => {
      // One from the project's own stylesheet has its values there.
      const found = groups.some((g) => g.live.rule === css.get(value)?.top) ? null : css.get(value);
      const body = found && bodyOf(found.top);
      const wins = found ? [...found.wins].filter((p) => !p.startsWith('--')) : [];
      const colour = wins.find((p) => /color$|^(?:fill|stroke)$/.test(p));
      // Not border-style: var(--tw-border-style), which Tailwind puts before what border-2 is about.
      const prop = (/(?:^|[{;])\s*(?!--)([a-z-]+)\s*:(?!\s*var\(--tw-)/.exec(body) || /(?:^|[{;])\s*(?!--)([a-z-]+)\s*:/.exec(body))?.[1] || 'class';
      return { spot, value, prop, body, sets: found?.wins || new Set(), layer: found?.layer, main: wins[0], colour, plain: !wins.length || !(colour || /\[/.test(value) || stepClass(value, 1) !== stepClass(value, -1)) };
    });
    return { classes: true, selector: `classes ${nth}`, where, at, add, decls, colours, live: { nth, same: classes.same(el, owner) } };
  }
  const bodyOf = (rule) => rule.cssText.slice(rule.cssText.indexOf('{') + 1, rule.cssText.lastIndexOf('}')).trim();
  const colourPart = /^((?:.*:)?(?:bg|text|border(?:-[trblxyse])?|ring|fill|stroke|outline|divide|from|via|to|accent|caret|decoration|shadow|placeholder)-)(.+?)(\/[^/]+)?$/;

  // Tailwind makes the CSS of a new class once it is in the code. Until then this stands in for it, made from the class it replaces.
  let made = null;
  // Whether the page can show the class now.
  function canShow({ decl, value, body: known }) {
    if (classes.has(el, value)) return true;
    const body = known || (decl?.body && retune(decl.body, decl.value, value)) || spacingBody(value, getComputedStyle(el).direction === 'rtl');
    if (!body) return false;
    const now = getComputedStyle(el);
    if ([...body.matchAll(/var\((--[\w-]+)\)/g)].some((m) => !now.getPropertyValue(m[1]).trim())) return false;
    const home = el.getRootNode();
    if (!made) {
      made = make('style');
      (home.head || home).append(made);
    }
    const rule = `.${CSS.escape(value)} { ${body} }`;
    made.append(decl?.layer?.length && !decl.layer.some((l) => l.startsWith('anonymous')) ? `@layer ${decl.layer.join('.')} { ${rule} }\n` : `${rule}\n`);
    return true;
  }
  // A transition on the element would show every step late, and its old value beside the class.
  const settle = (e) => e.getAnimations().forEach((a) => a instanceof CSSTransition && a.finish());
  const oneClass = (value) => /^[^\s"'`{}<>\\]+$/.test(value);
  // The class strings the page had, by element. What React has written since is left alone.
  function takeOff(group) {
    for (const [e, { from, to }] of group.worn || []) {
      if (e.getAttribute('class') !== to) continue;
      e.setAttribute('class', from);
      settle(e);
    }
    group.worn = undefined;
  }
  function putOn(group, mine) {
    takeOff(group);
    const wanted = mine.filter((t) => t.off || oneClass(t.value));
    group.later = wanted.filter((t) => !t.off && !canShow(t)).map((t) => t.value);
    if (!wanted.length) return;
    group.worn = new Map();
    for (const e of group.live.same) {
      const from = e.getAttribute('class') || '';
      const names = from.split(/\s+/).filter(Boolean).map((n) => wanted.find((t) => t.old === n)?.value ?? n).filter(Boolean);
      const to = [...names, ...wanted.filter((t) => !t.prop).map((t) => t.value)].join(' ');
      if (to === from) continue;
      e.setAttribute('class', to);
      settle(e);
      group.worn.set(e, { from, to });
    }
  }

  // Shows the tried values in the page's own rules, so everything that shares a rule changes along.
  function paint() {
    for (const group of groups) {
      const mine = [...tries.values()].filter((t) => t.group === group);
      if (group.classes) {
        if (mine.length || group.worn) putOn(group, mine);
        continue;
      }
      if (!mine.length && group.before === undefined) continue;
      const rule = liveRule(group);
      if (!rule) continue;
      group.before ??= rule.style.cssText;
      rule.style.cssText = group.before;
      for (const t of mine) {
        const d = t.prop ? t : split(t.value);
        if (d) rule.style.setProperty(d.prop, plain(d.value), plain(d.value) === d.value ? '' : 'important');
      }
    }
  }
  function unpaint() {
    for (const group of groups) {
      if (group.classes) {
        takeOff(group);
        continue;
      }
      if (group.before !== undefined && isCurrent(group.live.rule)) group.live.rule.style.cssText = group.before;
      group.before = undefined;
    }
  }

  // ---- Aligning, for the six buttons of the bar ----

  const WHOLE = /^.*:/; // the "md:" of a class
  const bare = (value) => value.replace(WHOLE, '');
  // The value in force that sets a property: { group, decl, text }. For a margin, text is that side's part.
  function setter(prop) {
    for (const group of groups) {
      for (const decl of group.decls) {
        if (!decl.sets.has(prop) || onPage(group)) continue;
        const side = /^margin-(\w+)$/.exec(prop)?.[1];
        const text = group.classes ? '' : side ? sidePart(decl.prop, plain(decl.value), side, rtl())?.text : decl.prop === prop ? plain(decl.value) : '';
        return { group, decl, side, text };
      }
    }
    return null;
  }
  // The way that puts the element where it is now, or undefined.
  function alignedBy(axis) {
    for (const place of ['center', 'end', 'start']) {
      // The way that says the most first: fit-content goes with the margins that came with it.
      const option = alignOptions(el, axis, place).reverse().find(({ css, classes: names }) => {
        const inCode = groups.some((g) => g.classes && names.every((n) => [...g.decls.filter((d) => d.sets.size).map((d) => tries.get(d.spot)?.value ?? d.value), ...linesOf(g)].some((v) => bare(v) === n)));
        return inCode || Object.entries(css).every(([prop, value]) => {
          const tried = [...tries.values()].find((t) => t.line === prop && !t.group.classes);
          return (tried ? split(tried.value).value : setter(prop)?.text) === value;
        });
      });
      if (option) return { place, option };
    }
    return undefined;
  }
  const linesOf = (group) => [...tries.values()].filter((t) => t.group === group && t.line).map((t) => t.value);

  // For the bar: { locked: why the buttons are off, x, y: the place in force, can: { x, y } }.
  function alignment() {
    if (!el || editing || !looked) return { locked: 'Looking for its place in the code' };
    if (!ownGroup()) return { locked: 'There is no class or rule of its own to put this in' };
    return { x: alignedBy('x')?.place, y: alignedBy('y')?.place, can: { x: alignOptions(el, 'x', 'center').length > 0, y: alignOptions(el, 'y', 'center').length > 0 } };
  }

  // Puts one way in the tries, or takes it off.
  function tryAlign(home, option, off) {
    const put = (decl, value) => tries.set(decl.spot, { spot: decl.spot, group: home, decl, prop: decl.prop, old: decl.value, value, off: !value });
    const props = Object.keys(option.css);
    const add = (line, value, body) => tries.set(`${home.add}|${line}`, { spot: home.add, group: home, line, value, body });
    if (home.classes) {
      const now = home.decls.filter((d) => d.sets.size && (option.family.includes(bare(d.value)) || (!off && [...d.sets].every((p) => props.includes(p)))));
      const wanted = off ? [] : option.classes.filter((name) => !now.some((d) => bare(d.value) === name));
      for (const d of now) {
        if (!off && option.classes.includes(bare(d.value))) continue;
        const next = wanted.shift();
        put(d, next ? (WHOLE.exec(d.value)?.[0] || '') + next : '');
      }
      for (const name of wanted) {
        const mine = props.filter((p) => (name === 'w-fit') === (p === 'width'));
        add(mine[0], name, mine.map((p) => `${p}: ${option.css[p]}`).join('; '));
      }
      return;
    }
    for (const prop of [...props, ...(option.clear || []).map((side) => `margin-${side}`)]) {
      const wanted = !off && option.css[prop];
      const now = setter(prop);
      if (!wanted && now?.text !== (option.css[prop] || 'auto')) continue;
      if (!now || now.group !== home || !now.decl.spot || (!now.text && wanted)) add(prop, `${prop}: ${wanted}`);
      else if (now.decl.prop === prop) put(now.decl, wanted || '');
      else {
        const value = tries.get(now.decl.spot)?.value ?? now.decl.value;
        put(now.decl, shortSides(setSide(now.decl.prop, value, now.side, wanted || '0', true, rtl())));
      }
    }
  }

  // Moves the element, saved at once when nothing else shares the change. Otherwise it is shown, and the box asks.
  // Answers with what to say when nothing happened.
  async function alignTo(axis, place) {
    const { locked } = alignment();
    if (locked) return locked;
    if (saving) return undefined;
    const home = ownGroup();
    const now = alignedBy(axis);
    const waiting = tries.size;
    let { option } = now || {};
    const off = now?.place === place;
    if (!off) {
      const found = alignOptions(el, axis, place).filter(({ css }) => !Object.keys(css).some((p) => [...el.style].includes(p))).map((o) => [o, moves(home.live.same.slice(0, 100), axis, o)]);
      option = found.find(([, what]) => what === 'moved')?.[0];
      if (!option) return found.some(([, what]) => what === 'ragged') ? 'That would put the rows out of line. Pick the block around them, then align it.' : 'Nothing to move: it already fills this space, or is already there.';
      const stronger = Object.keys(option.css).map(setter).find((s) => s && s.group !== home && groups.indexOf(s.group) < groups.indexOf(home));
      if (stronger) return `This is set in ${stronger.group.where}, which wins. Change it there.`;
      // Another way that was in force would pull at it as well.
      if (now && !now.option.family.some((n) => option.family.includes(n))) tryAlign(home, now.option, true);
    }
    tryAlign(home, option, off);
    told = pulled = null;
    paint();
    settle(el);
    followRows();
    drawEnd();
    outline();
    if (!waiting && !sharedTry()) await write([...tries.values()].map(asEdit));
    return undefined;
  }

  // ---- What the handles pull at ----

  const rtl = () => getComputedStyle(el).direction === 'rtl';
  // The names a rule can set a side by.
  const LOGICAL = { left: ['inline-start', 'inline-end'], right: ['inline-end', 'inline-start'], top: ['block-start'], bottom: ['block-end'] };
  const longhandsOf = (kind, side) => {
    if (kind === 'size') return [`max-${side}`, `min-${side}`, side];
    return [sideName(kind, side), ...(kind === 'gap' ? [] : [`${kind}-${LOGICAL[side][rtl() && LOGICAL[side][1] ? 1 : 0]}`])];
  };

  // A rule for tags or *, without a class or an id. It can be about the whole page.
  const forTags = (group) => !group.classes && splitSelectors(group.selector).every((s) => { const [ids, names] = specificity(s); return !ids && !names; });

  // A rule for the whole page is no place for one element.
  const onPage = (group) => group.live?.same.length > 1 && forTags(group);
  // Where a new value of this element goes: its Tailwind classes, or a rule of its own.
  function ownGroup() {
    const own = groups.filter((g) => g.add && !onPage(g));
    const styled = (g) => g.decls.some((d) => d.sets.size);
    return own.find((g) => g.classes && g.decls.some((d) => !d.plain && d.sets.size)) || own.find((g) => !g.classes && g.live.same.length === 1) || own.find((g) => !g.classes) || own.find((g) => g.classes && styled(g));
  }

  // What in the code sets a side: { group, decl, sides, text, value, name, step }, { missing } with the group a new line goes in,
  // or { locked } with the reason why it can't be dragged.
  function source(kind, side) {
    const names = longhandsOf(kind, side);
    const name = sideName(kind, side);
    // Pulled out before and not saved yet.
    const mine = [...tries.values()].find((t) => t.line && names.includes(t.line));
    if (mine) return { group: mine.group, classes: mine.group.classes, line: mine.line, sides: [side], name: mine.group.classes ? mine.value : mine.line, value: mine.group.classes ? mine.value : split(mine.value).value, text: mine.value, step: mine.group.classes ? 4 : 1 };
    if ([...el.style].some((p) => names.includes(p))) return { locked: 'set in the code of this element, so change it there', name, sides: [side], text: el.style.getPropertyValue(names.find((n) => el.style.getPropertyValue(n))) };
    const found = [];
    for (const group of groups) {
      for (const decl of group.decls) {
        if (!names.some((n) => decl.sets.has(n))) continue;
        const value = tries.get(decl.spot)?.value ?? decl.value;
        const part = group.classes ? sideClass(value, rtl()) : sidePart(decl.prop, value, side, rtl());
        if (!part?.sides.includes(side) || (part.kind && part.kind !== kind)) continue;
        // A reset is not where this element gets its spacing from: a drag gives it a value of its own.
        if (group.live && group.live.same.length > 1 && forTags(group) && (group.selector.includes('*') || parseFloat(part.text) === 0)) continue;
        // Full width stays: a max-width beside it can still shrink on a phone.
        if (kind === 'size' && /^(?:100%|full)$/.test(part.text)) continue;
        found.push({ group, decl, classes: group.classes, sides: part.sides, text: part.text, value, free: part.free, name: group.classes ? value : decl.prop });
      }
    }
    // The narrower class wins in Tailwind, and of several sizes the one the element has.
    const now = parseFloat(getComputedStyle(el).getPropertyValue(name)) || 0;
    const holds = (s) => names.some((n) => s.decl.sets.has(n) && Math.abs(parseFloat(getComputedStyle(el).getPropertyValue(n)) - now) < 1);
    const best = kind === 'size' ? found.find(holds) || found[0] : found.sort((a, b) => a.sides.length - b.sides.length)[0];
    if (!best) {
      const group = ownGroup() || groups.find((g) => g.add && !onPage(g));
      return group ? { missing: true, group, classes: group.classes, name, sides: [side], step: group.classes ? 4 : 1 } : { locked: 'no class here to put it on', name, sides: [side], text: '' };
    }
    if (!best.decl.spot) return { ...best, locked: `change it in ${best.group.where}` };
    if (best.classes ? dragClass(best.value, 0) === null : dragLength(best.text, 0, 1, -Infinity) === null) return { ...best, locked: `${best.text} can only be changed in the box` };
    // How many pixels one step of the class is.
    return { ...best, step: best.classes && !best.free ? (+best.text && now ? Math.abs(now / best.text) : 4) : 1 };
  }

  // Shows the values of a drag that began with the values `before`. px: how much larger the side gets.
  function pull(before, moves) {
    tries.clear();
    for (const [key, t] of before) tries.set(key, t);
    paint();
    told = pulled = null;
    let last = null;
    for (const { kind, side, px, alone } of moves) if (px) last = pullOne(kind, side, px, alone) || last;
    paint();
    settle(el);
    followRows();
    row = last && { ...last, input: fix.querySelector(`[data-spot="${CSS.escape(last.key)}"]`) };
    if (!row?.input) row = null;
    drawEnd();
    outline();
  }
  // Rows of a value that was typed or tried differently show it, and new lines get or lose theirs.
  function followRows() {
    for (const group of groups) {
      for (const decl of group.decls) {
        const input = decl.spot && inputOf(decl);
        const value = tries.get(decl.spot)?.value ?? decl.value;
        if (!input || input.value === value) continue;
        input.value = value;
        input.measure();
      }
      drawLines(group);
    }
  }
  function pullOne(kind, side, px, alone) {
    const s = source(kind, side);
    if (s.locked) return null;
    const { group, decl } = s;
    const style = getComputedStyle(el);
    const now = parseFloat(style.getPropertyValue(sideName(kind, side))) || 0;
    const min = kind === 'margin' ? -Infinity : 0;
    const lineFor = (line, value) => {
      const key = `${group.add}|${line}`;
      tries.set(key, { spot: group.add, group, line, value: group.classes ? value : `${line}: ${value}` });
      return { group, key };
    };
    if (kind === 'size' && !decl) {
      // The size it has by itself decides between a max and a min.
      for (const line of longhandsOf(kind, side)) tries.delete(`${group.add}|${line}`);
      paint();
      settle(el);
      const own = parseFloat(getComputedStyle(el).getPropertyValue(side)) || 0;
      const to = Math.max(0, group.classes ? Math.round((now + px) / 4) * 4 : Math.round(now + px));
      const line = newSize(side, to, own);
      return Math.abs(to - own) < 1 ? null : lineFor(line, group.classes ? `${line.slice(0, 4)}${side[0]}-${to / 4}` : `${to}px`);
    }
    if (!decl || (alone && group.classes && s.sides.length > 1)) {
      if (!group.add) return null;
      const line = sideName(kind, side);
      const to = Math.max(min, now + px);
      if (!group.classes) {
        if (Math.round(to) || now) return lineFor(line, `${Math.round(to)}px`);
        tries.delete(`${group.add}|${line}`);
        return null;
      }
      const n = Math.round(to / 4);
      const root = kind === 'gap' ? `gap-${side === 'row' ? 'y' : 'x'}` : `${kind[0]}${side[0]}`;
      if (n || now) return lineFor(line, `${n < 0 ? '-' : ''}${root}-${Math.abs(n)}`);
      tries.delete(`${group.add}|${line}`);
      return null;
    }
    // A max-width wider than the element only starts to count once it is narrower.
    const slack = kind === 'size' ? now - (parseFloat(style.getPropertyValue(longhandsOf(kind, side).find((n) => decl.sets.has(n)))) || now) : 0;
    let value;
    if (group.classes) value = dragClass(s.value, Math.round((px + slack) / s.step));
    else {
      const unit = /rem$/i.test(s.text) ? parseFloat(getComputedStyle(document.documentElement).fontSize) : /em$/i.test(s.text) ? parseFloat(style.fontSize) : /%$/.test(s.text) ? el.parentElement.clientWidth / 100 : 1;
      value = setSide(decl.prop, s.value, side, dragLength(s.text, px + slack, unit, min), alone, rtl());
    }
    if (value === decl.value) tries.delete(decl.spot);
    else tries.set(decl.spot, { spot: decl.spot, group, decl, prop: decl.prop, old: decl.value, value });
    return { group, decl, key: decl.spot };
  }
  const handles = createHandles({
    root,
    note,
    source,
    pull,
    held: () => new Map(tries),
    save: () => saveStyles(),
    changed: () => tries.size > 0 || !!told,
    ended: ({ before, moves, side }, idle, byKey) => {
      if (!tries.size) return;
      const [one] = moves;
      const shared = moves.length === 1 && !one.alone && /padding|margin/.test(one.kind) && source(one.kind, side).sides.length > 1;
      pulled = { idle, side, alone: shared && (() => {
        pull(before, [{ ...one, alone: true }]);
        drawEnd();
      }) };
      const kept = pulled;
      drawEnd();
      // Enter saves from the row. A finger would only get a keyboard over the page.
      if (!byKey && row && !matchMedia('(pointer: coarse)').matches) row.input.focus({ preventScroll: true });
      pulled = kept;
    },
  });
  const drawHandles = () => (el && groups.length && !editing && !busy() ? handles.show(el) : handles.hide());

  const sharedTry = () => [...tries.values()].find((t) => t.group.live.same.length > 1)?.group;
  function outline() {
    const group = !editing && (sharedTry() || row?.group);
    const others = group && group.live.same.length > 1 ? group.live.same.filter((e) => e !== el && e.isConnected).slice(0, 100) : [];
    also.replaceChildren(...others.map((e) => {
      const r = e.getBoundingClientRect();
      const box = make('div');
      Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      return box;
    }));
    if (!handles.dragging()) drawHandles();
    aligned();
  }

  const isHex = (v) => /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(v);
  const isColour = (v) => CSS.supports('color', v) && !/^(?:inherit|initial|unset|revert|revert-layer|transparent|currentcolor)$/i.test(v);
  const spotOf = (group, decl) => (decl ? decl.spot : group.add);

  function setTry(group, decl, value) {
    const spot = spotOf(group, decl);
    if (decl ? value === decl.value : !value.trim()) tries.delete(spot);
    else tries.set(spot, { spot, group, decl, prop: decl?.prop, old: decl?.value, value: group.classes ? value.trim() : value });
    told = pulled = null;
    paint();
    drawEnd();
    outline();
  }

  function declLine(group, decl) {
    const line = make('label', 'decl');
    line.append(make('span', '', decl.prop));
    const values = make('span', 'value-row');
    line.append(values);
    if (!decl.spot) {
      const fixed = make('span', 'fixed', decl.value);
      fixed.title = `Change it in ${group.where}`;
      values.append(fixed);
      return line;
    }
    const input = make('input', 'value');
    input.value = decl.value;
    input.autocomplete = 'off';
    input.spellcheck = false;
    let swatch = null;
    // What a class comes down to on the element.
    const is = group.classes && !decl.colour && decl.main ? make('span', 'is') : null;
    const show = () => {
      if (group.classes) {
        const now = getComputedStyle(el);
        if (is) is.textContent = now.getPropertyValue(decl.main);
        if (decl.colour) {
          if (!swatch) values.prepend((swatch = make('span', 'swatch')));
          swatch.style.background = now.getPropertyValue(decl.colour);
        }
        line.classList.toggle('tried', input.value !== decl.value);
        line.classList.remove('bad-value');
        return;
      }
      const colour = isColour(input.value);
      if (colour && !swatch) {
        swatch = make(isHex(input.value) ? 'input' : 'span', 'swatch');
        if (swatch.localName === 'input') {
          swatch.type = 'color';
          swatch.setAttribute('aria-label', `Pick a colour for ${decl.prop}`);
          swatch.addEventListener('input', () => change(swatch.value));
        }
        values.prepend(swatch);
      }
      if (swatch) {
        swatch.hidden = !colour;
        if (swatch.localName === 'input' && isHex(input.value)) swatch.value = input.value.length === 4 ? input.value.replace(/[\da-f]/gi, '$&$&') : input.value;
        else swatch.style.background = input.value;
      }
      line.classList.toggle('tried', input.value !== decl.value);
      line.classList.remove('bad-value');
    };
    const change = (value) => {
      if (input.value !== value) input.value = value;
      setTry(group, decl, value);
      show();
    };
    const step = (by) => {
      if (group.classes) {
        change(stepClass(input.value, by));
        return;
      }
      const next = stepNumber(input.value, input.selectionStart ?? 0, by);
      if (!next) return;
      change(next.value);
      input.setSelectionRange(next.start, next.end);
    };
    input.addEventListener('input', () => change(input.value));
    line.addEventListener('focusin', () => {
      if (row?.decl === decl) return;
      row = { group, decl, line, input, change };
      drawEnd();
      outline();
    });
    input.measure = show;
    input.stepBy = step;
    input.dataset.spot = decl.spot;
    values.append(input, is || '');
    // Fingers have no arrow keys.
    if (group.classes ? !decl.plain && stepClass(decl.value, 1) !== stepClass(decl.value, -1) : stepNumber(decl.value, 0, 1)) {
      for (const [sign, by, name] of [['−', -1, 'Less'], ['+', 1, 'More']]) {
        const b = button(sign, () => step(by), 'step');
        b.setAttribute('aria-label', `${name} ${decl.prop}`);
        values.append(b);
      }
    }
    show();
    return line;
  }

  // The rows of the lines pulled out with a handle.
  function drawLines(group) {
    group.lines?.replaceChildren(...[...tries].filter(([, t]) => t.group === group && t.line).map(([key, t]) => {
      const line = make('label', 'decl tried');
      const input = make('input', 'value');
      const text = (v) => (group.classes ? v : `${t.line}: ${v}`);
      input.value = group.classes ? t.value : split(t.value).value;
      input.dataset.spot = key;
      input.autocomplete = 'off';
      input.spellcheck = false;
      const change = (value) => {
        input.value = value;
        // Emptied, it is no line any more. The row stays while it is typed in.
        if (value.trim()) tries.set(key, { ...t, value: text(value.trim()) });
        else tries.delete(key);
        told = pulled = null;
        paint();
        drawEnd();
        outline();
      };
      input.addEventListener('input', () => change(input.value));
      input.addEventListener('focus', () => {
        row = { group, input, line, change };
        drawEnd();
        outline();
      });
      input.measure = () => {};
      input.stepBy = (by) => {
        const next = group.classes ? { value: stepClass(input.value, by) } : stepNumber(input.value, input.selectionStart ?? 0, by);
        if (next) change(next.value);
      };
      const values = make('span', 'value-row');
      values.append(input);
      line.append(make('span', '', t.line), values);
      return line;
    }));
  }

  function groupParts(group) {
    const head = make('div', 'rule');
    const name = make('span', 'name', group.classes ? 'Classes' : group.selector);
    name.title = name.textContent;
    head.append(name);
    if (group.live.same.length > 1) head.append(make('span', 'many', `${group.live.same.length} on this page`));
    const link = button(group.where, () => post('goto', { spot: group.at }).catch((err) => tell(err.message, true)), 'link');
    link.title = `Open ${group.where}`;
    head.append(link);
    const parts = [head, ...group.decls.filter((d) => !d.plain).map((d) => declLine(group, d))];
    const others = group.decls.filter((d) => d.plain);
    if (others.length) {
      const list = make('div', 'plain-row');
      list.append(...others.map((d) => {
        const b = button(d.value, () => {
          const line = declLine(group, d);
          b.remove();
          list.before(line);
          if (!list.children.length) list.remove();
          line.querySelector('.value').focus({ preventScroll: true });
        }, 'plain');
        b.title = `Change ${d.value}`;
        return b;
      }));
      parts.push(list);
    }
    group.lines = make('div');
    drawLines(group);
    parts.push(group.lines);
    if (!group.add) {
      if (group.decls.some((d) => !d.spot)) parts.push(make('p', '', 'This selector is in the file more than once, so change it there.'));
      return parts;
    }
    const add = make('input', 'add');
    add.dataset.spot = group.add;
    add.placeholder = group.classes ? 'Add a class' : 'Add property: value';
    add.setAttribute('aria-label', group.classes ? `Add a class in ${group.where}` : `Add a property to ${group.selector}`);
    add.autocomplete = 'off';
    add.spellcheck = false;
    add.addEventListener('input', () => {
      add.classList.remove('bad-value');
      setTry(group, null, add.value);
    });
    add.addEventListener('focus', () => {
      row = { group, input: add };
      drawEnd();
      outline();
    });
    parts.push(add);
    return parts;
  }

  // What stands at the bottom of the rows: a message, or what to do with the tried values.
  let told = null;
  const tell = (text, bad, ...buttons) => {
    told = { text, bad, buttons };
    drawEnd();
  };
  function colourStrip() {
    if (!row?.decl || !row.group.colours.length || !(row.group.classes ? row.decl.colour && colourPart.test(row.input.value) : isColour(row.input.value))) return null;
    const { change, input } = row;
    const strip = make('div', 'colours');
    strip.append(...row.group.colours.map((c) => {
      const name = c.name || c;
      const b = button('', () => {
        change(c.name ? input.value.replace(colourPart, (_, start, old, opacity = '') => `${start}${name}${opacity}`) : c);
        input.focus({ preventScroll: true });
      });
      b.title = name;
      b.setAttribute('aria-label', name);
      b.style.background = c.css || c;
      return b;
    }));
    return strip;
  }
  function drawEnd() {
    const end = fix.querySelector('.end');
    if (!end || editing) return;
    const left = end.querySelector('.colours')?.scrollLeft || 0;
    const strip = colourStrip();
    const parts = [strip];
    if (told) parts.push(make('p', told.bad ? 'bad' : '', told.text), ...told.buttons);
    else if (tries.size) {
      const group = sharedTry();
      const n = group?.live.same.length;
      const later = groups.flatMap((g) => (g.classes && g.later) || []);
      if (pulled?.idle) parts.push(make('p', 'wide none', 'This has no effect here.'));
      if (later.length) parts.push(make('p', 'wide', `${later.join(', ')} isn't in the page's CSS yet, so it shows after saving.`));
      parts.push(
        make('p', 'wide', group ? `Changes all ${n} on this page ${group.classes ? 'made by this line' : `that use ${group.selector}`}.` : `${tries.size === 1 ? '1 change' : `${tries.size} changes`}, not saved. Send passes ${tries.size === 1 ? 'it' : 'them'} to Claude.`),
        button('Discard', discard),
        pulled?.alone && button(`Only ${pulled.side}`, pulled.alone),
        group && button('Only this one', onlyThis),
        button(`${group ? `Save for all ${n}` : 'Save'} ↵`, saveStyles, 'go'),
      );
    }
    end.replaceChildren(...parts.filter(Boolean));
    if (strip) strip.scrollLeft = left;
    moved(true);
    // The buttons stand over the rows, and must not hide the one being typed in.
    const hidden = row ? row.input.getBoundingClientRect().bottom + 4 - end.getBoundingClientRect().top : 0;
    if (hidden > 0) fix.scrollTop += hidden;
  }

  // Draws the rows again and puts the cursor back in the row it was in.
  function redraw(said, bad, ...buttons) {
    const at = row && { selector: row.group.selector, where: row.group.where, prop: row.decl?.prop };
    const scroll = fix.scrollTop;
    still = true;
    drawRow();
    still = false;
    told = said ? { text: said, bad, buttons } : null;
    drawEnd();
    fix.scrollTop = scroll;
    const again = at && groups.flatMap((g) => (g.selector === at.selector ? g.decls.filter((d) => d.prop === at.prop && d.spot) : []))[0];
    const input = again ? inputOf(again) : root.getElementById('note-text');
    // Someone at work in the bar stays there.
    if (!root.activeElement?.closest('#bar')) input?.focus({ preventScroll: true });
  }
  const inputOf = (decl) => fix.querySelector(`[data-spot="${decl.spot}"]`);

  function discard() {
    tries.clear();
    pulled = null;
    paint();
    told = null;
    redraw();
    outline();
  }

  // A value the browser can't read is a typing mistake nearly every time.
  function unreadable() {
    for (const [spot, t] of tries) {
      if (t.off || (t.group.classes && oneClass(t.value))) continue;
      const d = t.prop ? t : split(t.value);
      const known = d && (d.prop.startsWith('--') || /\b(?:var|env)\(/.test(d.value) || CSS.supports(d.prop, plain(d.value)));
      if (known) continue;
      const input = fix.querySelector(`[data-spot="${spot}"]`);
      (input.closest('.decl') || input).classList.add('bad-value');
      if (t.group.classes) return 'Write one class, without spaces or quotes.';
      return d ? `The browser can't read "${d.value}" as a value for ${d.prop}.` : 'Write it as property: value.';
    }
    return null;
  }

  // A class doesn't say which property it is about, and the commit message wants to.
  function asEdit({ spot, value, group, line, prop, off }) {
    const about = line || (prop !== 'class' && prop);
    return { spot, value, ...(group.classes && about && { prop: about }), ...(off && { off }) };
  }

  async function saveStyles() {
    if (saving || !tries.size) return;
    const wrong = unreadable();
    if (wrong) {
      tell(wrong, true);
      return;
    }
    await write([...tries.values()].map(asEdit));
  }

  async function write(edits) {
    saving = true;
    const mine = el;
    let answer;
    try {
      answer = await post('save', { edits });
    } catch (err) {
      if (el === mine) tell(`Not saved: ${err.message}`, true, button('Discard', discard), button('Try again ↵', saveStyles, 'go'));
      return;
    } finally {
      saving = false;
    }
    if (el !== mine) return;
    if (answer.changed) {
      tell(`${answer.changed} changed in VS Code after you picked this, so nothing was written. Your change is still here.`, true, button('Discard', discard), button('Look again and save', lookAgain, 'go'));
      return;
    }
    // What is shown now is what the file says, until hot reload brings the same.
    const shown = groups.filter((g) => g.before !== undefined || g.worn).map((g) => {
      const { live: { rule }, before, worn } = g;
      if (g.classes) return () => takeOff({ worn });
      return () => isCurrent(rule) && (rule.style.cssText = before);
    });
    tries.clear();
    pulled = null;
    if (answer.unsaved) unpaint();
    else for (const g of groups) g.before = g.worn = undefined;
    const at = answer.saved.join(', ');
    await refresh(answer.unsaved ? `Changed in ${at}. That file has unsaved typing, so save it in VS Code.` : `Saved in ${at}`, () => undoStyles(answer.undo, shown));
  }

  // After a save every place in the file can have moved, so they are looked up anew.
  async function refresh(said, onUndo) {
    try {
      const found = await look();
      if (found === undefined) return;
      words = found;
    } catch (err) {
      groups = [];
      said = `${said}. ${err.message}`;
    }
    redraw(said, false, ...(onUndo ? [button('Undo', onUndo)] : []));
    outline();
  }

  async function undoStyles(id, shown) {
    try {
      const { changed } = await post('undo', { undo: id });
      if (changed) return tell(`${changed} was changed after that. Use Cmd+Z in the file.`);
      for (const putBack of shown) putBack();
      await refresh('Undone');
    } catch (err) {
      tell(err.message, true);
    }
  }

  // Something else changed the files: what is shown is looked up anew, unless a change is under way here.
  function renew() {
    if (el && !editing && !tries.size && !saving) refresh('');
  }

  async function lookAgain() {
    const wanted = [...tries.values()].map((t) => ({ ...t, selector: t.group.selector, nth: t.group.live.nth }));
    try {
      // As it was before trying, or the look would find the tried values.
      unpaint();
      const found = await look();
      if (found === undefined) return;
      words = found;
    } catch (err) {
      tell(err.message, true, button('Discard', discard));
      return;
    }
    tries.clear();
    for (const t of wanted) {
      const group = groups.find((g) => g.selector === t.selector && g.live.nth === t.nth);
      const decl = t.prop && group?.decls.find((d) => d.prop === t.prop && d.value === t.old);
      const spot = group && (t.prop ? decl?.spot : group.add);
      if (!spot) {
        tries.clear();
        redraw(`${t.prop || 'That rule'} is not what it was in the file any more. These are the values of now.`, true);
        return;
      }
      tries.set(t.line ? `${spot}|${t.line}` : spot, { ...t, spot, group, decl });
    }
    paint();
    await write([...tries.values()].map(asEdit));
  }

  // Moves the change to the strongest rule that styles nothing but this element. Without one, Claude has to make it.
  async function onlyThis() {
    if (saving) return;
    const wrong = unreadable();
    if (wrong) {
      tell(wrong, true);
      return;
    }
    const mine = [...tries].filter(([, t]) => t.group.live.same.length > 1);
    const first = Math.min(...mine.map(([, t]) => groups.indexOf(t.group)));
    // A weaker rule would lose against the shared one.
    const own = mine.some(([, t]) => t.group.classes) ? null : groups.slice(0, first).find((g) => !g.classes && g.live.same.length === 1 && g.add);
    const text = (t) => (t.prop ? `${t.prop}: ${t.value}` : t.value.trim());
    if (!own) {
      const typed = root.getElementById('note-text').value.trim();
      send(`${typed ? `${typed}. ` : ''}Change this element only, not the others that share its style.`);
      return;
    }
    const rest = [...tries].filter(([, t]) => t.group.live.same.length === 1).map(([, t]) => asEdit(t));
    const moving = mine.map(([, t]) => ({ spot: own.add, value: text(t) }));
    // On the page too: out of the shared rule, into this one.
    for (const [spot] of mine) tries.delete(spot);
    paint();
    await write([...rest, ...moving]);
  }

  function drawRow(said, undo) {
    editing = null;
    watch();
    over.style.display = 'none';
    const line = make('div', 'line');
    if (words && node) {
      line.append(make('span', '', 'Text'), make('span', 'words', trimmed(node)));
      if (words.places.length) line.append(button('Edit', () => edit()));
    }
    told = said ? { text: said, buttons: undo ? [button('Undo', undo)] : [] } : null;
    draw(line.childNodes.length && line, words?.state === 'data' && make('p', '', "These words weren't found in the code, so they can't be changed here. A note still works."), ...groups.flatMap(groupParts), make('div', 'end'));
    drawEnd();
    drawHandles();
  }

  function failed(err) {
    draw(make('p', 'bad', err.message));
  }

  // While the mouse was on the element, its colours were those of "hover:".
  const atRest = () => {
    settle(el);
    for (const input of fix.querySelectorAll('.value')) input.measure();
  };

  async function open(element) {
    close();
    el = element;
    el.addEventListener('pointerleave', atRest);
    node = nodeAt(el);
    try {
      const found = await look();
      if (found === undefined) return;
      words = found;
      if ((words && words.state !== 'none') || groups.length) drawRow();
    } catch {
      // The note works without it.
    }
    if (el !== element) return;
    looked = true;
    aligned();
  }

  // at: where on the page the words were double-clicked.
  async function edit(at) {
    // Words and styles are saved one after the other.
    tries.clear();
    unpaint();
    if (at) node = nodeAt(el, at);
    if (!node) return;
    try {
      const found = await look();
      if (found === undefined) return;
      words = found;
    } catch (err) {
      return failed(err);
    }
    if (!words) return;
    if (words.state === 'one') return type(words.places);
    if (words.state === 'choose') return choose();
    drawRow();
  }

  function choose() {
    const { places } = words;
    editing = { places: [], values: [] };
    const all = places.length === 2 ? 'Change both' : `Change all ${places.length}`;
    draw(
      make('p', '', places.length === 1 ? 'These words are in the code here. Is this the one?' : `These words are in the code ${places.length} times. Which one is it?`),
      ...places.map((p) => {
        const b = button('', () => type([p]), 'place');
        b.append(make('span', 'where', p.where), make('span', '', p.code));
        return b;
      }),
      places.length > 1 && button(all, () => type(places, true), 'place'),
    );
    fix.querySelector('button').focus({ preventScroll: true });
  }

  // The code holds the words on one line, so pasted line breaks become spaces.
  const oneLine = (value) => value.replace(/\s*\n\s*/g, ' ');

  // together: one text for all the places, as for the same words in two files.
  function type(places, together = false) {
    const text = trimmed(node);
    // A string like "Hello {name}" can't be typed over the finished words.
    const live = node.isConnected && places[0].value.replace(/\s+/g, ' ').trim() === text;
    editing = { places, values: places.map((p) => p.value), old: node.data, live, together };
    const fields = (together ? places.slice(0, 1) : places).map((p, i) => {
      const label = make('label');
      label.append(make('span', 'where', [p.lang, together ? places.map((q) => q.where).join(', ') : p.where].filter(Boolean).join('  ')));
      const field = make('textarea', 'field');
      field.value = oneLine(p.value);
      // For browsers without field-sizing.
      field.rows = field.value.length > 45 ? 4 : 1;
      field.autocomplete = 'off';
      field.spellcheck = false;
      if (p.lang) field.lang = p.lang;
      field.addEventListener('input', () => {
        const value = oneLine(field.value);
        if (value !== field.value) {
          const caret = oneLine(field.value.slice(0, field.selectionStart)).length;
          field.value = value;
          field.setSelectionRange(caret, caret);
        }
        typed(i, value);
      });
      label.append(field);
      return label;
    });
    const end = make('div', 'end');
    end.append(make('p'), button('Cancel', cancel), button('Save ↵', save, 'go'));
    draw(words.key && make('p', '', words.key), ...fields, end);
    over.value = text;
    over.style.display = live && lines(node) === 1 ? 'block' : 'none';
    watch();
    placeOver();
    const first = over.style.display === 'block' ? over : fix.querySelector('.field');
    first.focus({ preventScroll: true });
    // In a paragraph one word is changed more often than all of them.
    if (lines(node) > 1) first.setSelectionRange(first.value.length, first.value.length);
    else first.select();
  }

  // The app can redraw the element without anything scrolling.
  const redrawn = new MutationObserver(() => {
    placeOver();
    const row = fix.querySelector('.words');
    if (row && node?.isConnected && row.textContent !== trimmed(node)) row.textContent = trimmed(node);
  });
  const watch = () => {
    redrawn.disconnect();
    if (node?.isConnected) redrawn.observe(node.getRootNode(), { subtree: true, childList: true, characterData: true });
  };

  const lines = (n) => {
    const range = document.createRange();
    range.selectNodeContents(n);
    return new Set([...range.getClientRects()].filter((r) => r.width).map((r) => Math.round(r.top))).size;
  };

  function typed(i, value) {
    editing.values = editing.together ? editing.values.map(() => value) : editing.values.map((v, j) => (j === i ? value : v));
    const field = fix.querySelector('.field');
    if (i === 0 && field.value !== value) field.value = value;
    moved(true);
    if (i !== 0 || !editing.live) return;
    if (over.value !== value) over.value = value;
    // The app may have replaced the text while it was typed: the box still has it.
    if (node.isConnected) node.data = /^\s*/.exec(editing.old)[0] + value + /\s*$/.exec(editing.old)[0];
    placeOver();
  }
  over.addEventListener('input', () => typed(0, oneLine(over.value)));

  function placeOver() {
    if (over.style.display !== 'block') return;
    if (!node.isConnected) {
      over.style.display = 'none';
      fix.querySelector('.field')?.focus({ preventScroll: true });
      return;
    }
    const css = getComputedStyle(node.parentElement || node.getRootNode().host);
    for (const prop of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'letterSpacing', 'wordSpacing', 'textTransform', 'textAlign', 'direction']) over.style[prop] = css[prop];
    over.style.caretColor = css.color;
    const r = rectOf(node);
    // No text left has no size: the caret stays where the words were.
    const at = r.height ? r : { left: parseFloat(over.style.left), top: parseFloat(over.style.top), width: 0, height: parseFloat(over.style.height) };
    Object.assign(over.style, { left: `${at.left}px`, top: `${at.top}px`, width: `${Math.max(at.width + 2, 12)}px`, height: `${at.height}px`, lineHeight: `${at.height}px` });
  }

  function putBack() {
    if (editing?.live && node?.isConnected) node.data = editing.old;
  }

  function cancel() {
    putBack();
    drawRow();
    root.getElementById('note-text').focus({ preventScroll: true });
  }

  const message = (text, ...buttons) => {
    const end = fix.querySelector('.end');
    const p = make('p', 'bad', text);
    end.replaceChildren(p, ...buttons);
    moved();
  };

  const typedWords = () => editing.places.map((p, i) => ({ spot: p.spot, value: editing.values[i] })).filter((e, i) => e.value !== editing.places[i].value);
  // What was tried and not saved, to send along with a note.
  const changes = () => (editing?.places.length ? typedWords() : [...tries.values()].map(({ spot, value }) => ({ spot, value })));

  async function save() {
    if (!editing?.places.length || saving) return;
    const now = editing;
    const edits = typedWords();
    if (!edits.length) return cancel();
    saving = true;
    let answer;
    try {
      answer = await post('save', { edits });
    } catch (err) {
      if (editing === now) message(`Not saved: ${err.message}`, button('Cancel', cancel), button('Save ↵', save, 'go'));
      return;
    } finally {
      saving = false;
    }
    // Closed or cancelled meanwhile.
    if (editing !== now) return;
    if (answer.changed) return message(`${answer.changed} changed in VS Code after you picked this, so nothing was written. Your words are still here.`, button('Cancel', cancel), button('Look again and save', again, 'go'));
    // The page shows what the dev server has: the place the user chose may not be the one shown here, or isn't on disk yet.
    if (words.state === 'choose' || answer.unsaved) putBack();
    const at = answer.saved.join(', ');
    drawRow(answer.unsaved ? `Changed in ${at}. That file has unsaved typing, so save it in VS Code.` : `Saved in ${at}`, () => undo(answer.undo));
    root.getElementById('note-text').focus({ preventScroll: true });
  }

  // The same words at their new places, with what was typed.
  async function again() {
    const now = editing;
    const typedNow = now.live && node.isConnected ? node.data : null;
    try {
      // The words are looked up as they were before typing.
      if (typedNow !== null) node.data = now.old;
      const looking = look();
      if (typedNow !== null) node.data = typedNow;
      const found = await looking;
      if (editing !== now) return;
      const fresh = now.places.map((p) => found?.places.find((q) => q.value === p.value && q.lang === p.lang && q.where.replace(/:\d+$/, '') === p.where.replace(/:\d+$/, '')));
      if (fresh.some((p) => !p)) return message('These words are not in the code any more. Pick the element again.', button('Cancel', cancel));
      now.places = fresh;
    } catch (err) {
      return message(err.message, button('Cancel', cancel));
    }
    return save();
  }

  async function undo(id) {
    try {
      const { changed } = await post('undo', { undo: id });
      drawRow(changed ? `${changed} was changed after that. Use Cmd+Z in the file.` : 'Undone');
    } catch (err) {
      failed(err);
    }
  }

  function close() {
    looked = false;
    el?.removeEventListener('pointerleave', atRest);
    turn++;
    putBack();
    unpaint();
    tries.clear();
    pulled = null;
    groups = [];
    made?.remove();
    made = null;
    editing = words = el = node = null;
    outline();
    redrawn.disconnect();
    over.style.display = 'none';
    draw();
  }

  // True when the key was meant for this part of the box.
  function key(e) {
    if (handles.key(e)) return true;
    const at = e.composedPath()[0];
    if (!editing) {
      if (e.key === 'Escape' && tries.size) {
        discard();
        return true;
      }
      if (!at.matches?.('.value, .add')) return false;
      if (at.stepBy && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        at.stepBy((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1));
        return true;
      }
      if (e.key !== 'Enter' || e.isComposing) return false;
      e.preventDefault();
      saveStyles();
      return true;
    }
    if (e.key === 'Escape') {
      cancel();
      return true;
    }
    const target = e.composedPath()[0];
    if (e.key === 'Enter' && !e.isComposing && (target === over || target.matches('.field'))) {
      e.preventDefault();
      save();
      return true;
    }
    return false;
  }

  return { open, edit, changes, close, key, renew, alignment, alignTo, waiting: () => tries.size > 0, follow: () => {
    placeOver();
    outline();
  }, editing: () => !!editing };
}
