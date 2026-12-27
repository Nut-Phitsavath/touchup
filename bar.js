// The bar at the bottom of the page: pick, undo and redo, what was changed and noted, and a word to Claude about the page.
const BAR_CSS = `
  #bar, #back { --s: #202124; --hov: #3c4043; --ln: #4a4d51; --mut: #b0b4b9; --code: #a8c7fa; --mono: 12.5px/1.5 ui-monospace, Consolas, Menlo, monospace; color: #e8eaed; font: 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
  #bar { position: fixed; z-index: 2; left: 50%; bottom: 14px; display: flex; flex-direction: column; align-items: center; gap: 8px; width: 940px; max-width: calc(100% - 16px); transform: translateX(-50%); }
  #bar *, #back { font: inherit; }
  #bar button, #back { color: inherit; cursor: pointer; }
  #bar :focus-visible, #back:focus-visible { outline: 2px solid #8ab4f8; outline-offset: -2px; }
  #shell { position: relative; width: 100%; border: 1px solid var(--ln); border-radius: 8px; background: var(--s); box-shadow: 0 10px 28px #0007, 0 2px 6px #0005; pointer-events: auto; }
  #main { display: flex; align-items: stretch; gap: 2px; height: 44px; padding: 4px; }
  #bar .b { display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 7px; min-width: 36px; height: 36px; padding: 0 10px; border: 0; border-radius: 5px; background: none; white-space: nowrap; transition: background-color .12s; }
  #bar .b:hover, #bar .b[aria-expanded="true"] { background: var(--hov); }
  #bar .b[aria-disabled="true"] { background: none; color: #80868b; cursor: default; }
  #bar .b svg { flex: none; width: 18px; height: 18px; }
  #bar #toggle { background: #2d2e31; font-weight: 600; }
  #bar #toggle:hover { background: var(--hov); }
  #bar #toggle[aria-pressed="true"] { background: #1a73e8; color: #fff; }
  #bar .count { min-width: 24px; padding: 0 5px; border-radius: 9px; background: var(--hov); font-size: 12px; font-variant-numeric: tabular-nums; line-height: 18px; text-align: center; }
  #bar .count.lit { background: #fde293; color: #202124; }
  #bar .count.none { background: none; color: var(--mut); }
  #bar .sep { flex: none; width: 1px; margin: 6px 4px; background: var(--ln); }
  #el-row { display: none; align-items: center; gap: 4px; padding: 4px; border-bottom: 1px solid var(--ln); }
  #bar.picked #el-row { display: flex; }
  #bar .trail { display: flex; flex: 1; align-items: center; min-width: 0; overflow-x: auto; color: var(--mut); font: var(--mono); scrollbar-width: none; }
  #bar .trail::-webkit-scrollbar { display: none; }
  #bar .crumb { flex: none; max-width: 240px; height: 32px; padding: 0 7px; overflow: hidden; border: 0; border-radius: 4px; background: none; color: var(--code); text-overflow: ellipsis; white-space: nowrap; }
  #bar .crumb:hover { background: var(--hov); }
  #bar .crumb.in { color: var(--mut); }
  #bar .crumb[aria-current] { background: #1a73e8; color: #fff; }
  #bar .crumb u { margin-left: 5px; color: #fde293; text-decoration: none; }
  #bar .crumb[aria-current] u { color: #fff; }
  #aligns { display: flex; flex: none; gap: 6px; padding-left: 4px; border-left: 1px solid var(--ln); }
  #aligns > div { display: flex; gap: 1px; }
  #bar #aligns .b { width: 34px; min-width: 34px; height: 32px; padding: 0; }
  #bar #aligns .b[aria-pressed="true"] { box-shadow: inset 0 0 0 1px #8ab4f8; background: #2d2e31; color: #8ab4f8; }
  #bar #align-open { display: none; }
  #say { display: flex; flex: 1; align-items: center; gap: 6px; min-width: 0; margin: 0; }
  #bar #say input { flex: 1; min-width: 0; height: 36px; padding: 0 10px; border: 1px solid transparent; border-radius: 5px; outline: 0; background: #131314; color: #fff; }
  #bar #say input::placeholder { color: var(--mut); opacity: 1; }
  #bar #say input:focus { border-color: #8ab4f8; }
  #bar #say .btn, #bar #say-open { display: none; }
  #pick-hint { display: none; flex: 1; align-self: center; min-width: 0; padding: 0 10px; overflow: hidden; color: var(--mut); text-overflow: ellipsis; white-space: nowrap; }
  #bar kbd { padding: 1px 5px; border: 1px solid var(--ln); border-radius: 3px; color: #e8eaed; font: 12px ui-monospace, Menlo, monospace; }
  #bar.picking #pick-hint { display: block; }
  #bar.picking #say { display: none; }
  #bar .btn { flex: none; height: 32px; padding: 0 12px; border: 1px solid var(--ln); border-radius: 5px; background: none; white-space: nowrap; }
  #bar .btn:hover { background: var(--hov); }
  #bar .btn:disabled { border-color: var(--hov); background: none; color: #80868b; cursor: default; }
  #bar .btn.go { border-color: #1a73e8; background: #1a73e8; color: #fff; }
  #bar .btn.go:hover { background: #1967d2; }
  .pop { display: none; flex-direction: column; align-self: flex-start; width: 400px; max-width: 100%; max-height: min(380px, calc(100vh - 160px)); overflow: hidden; border: 1px solid var(--ln); border-radius: 8px; background: var(--s); box-shadow: 0 10px 28px #0007, 0 2px 6px #0005; pointer-events: auto; }
  .pop.on { display: flex; animation: up .18s cubic-bezier(.16, 1, .3, 1); }
  @keyframes up { from { transform: translateY(8px); opacity: 0; } }
  #more { align-self: flex-end; width: 290px; }
  #bar h4 { margin: 0; padding: 10px 12px 8px; font-size: 14px; font-weight: 600; }
  #bar ul { flex: 1; min-height: 0; margin: 0; padding: 0; overflow: auto; list-style: none; scrollbar-width: thin; scrollbar-color: #5f6368 transparent; }
  #bar li { display: flex; align-items: center; gap: 8px; padding: 7px 8px 7px 12px; border-top: 1px solid var(--ln); }
  #bar li > div { flex: 1; min-width: 0; }
  #bar li code { display: -webkit-box; overflow: hidden; font: var(--mono); overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
  #bar li code i { color: #9fd0ff; font-style: normal; }
  #bar li del { color: var(--mut); text-decoration: none; }
  #bar li.off code, #bar li.off i { color: var(--mut); }
  #bar li small { color: var(--mut); font-size: 12px; }
  #bar .file { max-width: 100%; min-height: 24px; padding: 0; overflow: hidden; border: 0; background: none; color: var(--code); font: var(--mono); font-size: 12px; text-align: left; text-decoration: underline; text-decoration-color: #5f6368; text-overflow: ellipsis; text-underline-offset: 3px; white-space: nowrap; }
  #bar .open { display: grid; flex: 1; gap: 1px; min-width: 0; padding: 0; border: 0; background: none; text-align: left; }
  #bar .open strong { font-size: 14px; overflow-wrap: anywhere; }
  #bar .open span { overflow: hidden; color: var(--code); font: var(--mono); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
  #bar .foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 8px 8px 12px; border-top: 1px solid var(--ln); color: var(--mut); }
  #bar .empty { margin: 0; padding: 4px 12px 14px; color: var(--mut); }
  #bar .item { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; padding: 0 12px; border: 0; background: none; text-align: left; }
  #bar .item:hover { background: var(--hov); }
  #bar .item span:last-child { color: var(--mut); }
  #bar .keys { display: grid; justify-content: start; gap: 5px; }
  #bar #toast { display: none; max-width: 100%; padding: 8px 12px; border: 1px solid var(--ln); border-radius: 8px; background: var(--s); box-shadow: 0 10px 28px #0007; overflow-wrap: anywhere; }
  #bar #toast.error { border-color: #b3261e; background: #b3261e; color: #fff; }
  #back { position: fixed; z-index: 2; right: 12px; bottom: 12px; display: none; height: 36px; padding: 0 12px; border: 1px solid var(--ln); border-radius: 8px; background: var(--s); pointer-events: auto; }
  :host([data-away]) > *, :host([data-away]) #bar { display: none !important; }
  :host([data-away]) > #back { display: block !important; }
  @media (max-width: 679px) { #bar .w { display: none; } }
  @media (pointer: coarse) { #main { height: 52px; } #bar .b { min-width: 44px; height: 44px; } #bar #say input { height: 44px; font-size: 16px; } #bar .btn, #bar .item, #bar .file, #back { min-height: 44px; } #bar .crumb { height: 44px; } #bar #aligns .b { width: 44px; height: 44px; } }
  @media (max-width: 479px) {
    #bar { bottom: 8px; }
    #main { justify-content: space-between; height: 52px; }
    #bar .b { gap: 4px; min-width: 44px; height: 44px; padding: 0 6px; }
    #bar .count { min-width: 18px; padding: 0 2px; }
    #bar .sep, #bar.picking #pick-hint { display: none; }
    #bar #say-open { display: inline-flex; }
    .pop, #more { width: 100%; }
    #bar .btn, #bar .item, #bar .file, #back { min-height: 44px; }
    #say, #bar.picking #say { position: absolute; right: -1px; bottom: calc(100% + 9px); left: -1px; display: none; padding: 8px; border: 1px solid var(--ln); border-radius: 8px; background: var(--s); }
    #bar.telling #say { display: flex; }
    #bar #say input { height: 44px; border-color: var(--ln); font-size: 16px; }
    #bar #say .btn { display: block; }
    #bar .crumb { height: 44px; max-width: 200px; }
    #bar #align-open { display: inline-flex; }
    #aligns { position: absolute; right: -1px; bottom: calc(100% + 9px); left: -1px; display: none; justify-content: center; gap: 10px; padding: 8px; border: 1px solid var(--ln); border-radius: 8px; background: var(--s); }
    #bar.aligning #aligns { display: flex; }
    #bar #aligns .b { width: 50px; height: 44px; }
    #note.aside { visibility: hidden; }
  }
  @media (max-width: 359px) { #bar .b { min-width: 38px; padding: 0 4px; } }
  @media (prefers-reduced-motion: reduce) { #bar * { animation: none !important; transition: none !important; } }
`;
const BAR_ICONS = {
  pick: '<path d="M3 8V4.5A1.5 1.5 0 0 1 4.500 3H8M16 3h3.500A1.500 1.500 0 0 1 21 4.500V8M3 16v3.500A1.500 1.500 0 0 0 4.500 21H8"/><path d="m11 11 10 3.500-4.300 2.200L14.500 21z" fill="currentColor"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.500a5.500 5.500 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.500a5.500 5.500 0 0 0 0 11H13"/>',
  changes: '<path d="M14 3H6.500A1.500 1.500 0 0 0 5 4.500v15A1.500 1.500 0 0 0 6.500 21h11a1.500 1.500 0 0 0 1.500-1.500V8z"/><path d="M9 11h6M12 8v6M9 17h6"/>',
  notes: '<path d="M12 21s7-6.200 7-11.500a7 7 0 1 0-14 0C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.300"/>',
  say: '<path d="M20 15a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z"/>',
  x0: '<path d="M4 3v18"/><rect x="8" y="6" width="12" height="4" rx="1"/><rect x="8" y="14" width="7" height="4" rx="1"/>',
  x1: '<path d="M12 3v3M12 10v4M12 18v3"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>',
  x2: '<path d="M20 3v18"/><rect x="4" y="6" width="12" height="4" rx="1"/><rect x="9" y="14" width="7" height="4" rx="1"/>',
  y0: '<path d="M3 4h18"/><rect x="6" y="8" width="4" height="12" rx="1"/><rect x="14" y="8" width="4" height="7" rx="1"/>',
  y1: '<path d="M3 12h3M10 12h4M18 12h3"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>',
  y2: '<path d="M3 20h18"/><rect x="6" y="4" width="4" height="12" rx="1"/><rect x="14" y="9" width="4" height="7" rx="1"/>',
  more: '<circle cx="5" cy="12" r="1.300" fill="currentColor"/><circle cx="12" cy="12" r="1.300" fill="currentColor"/><circle cx="19" cy="12" r="1.300" fill="currentColor"/>',
};
const barIcon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BAR_ICONS[name]}</svg>`;
const ALIGN_WORDS = { x: ['Left', 'Centre', 'Right'], y: ['Top', 'Middle', 'Bottom'] };
const alignButtons = (axis) => `<div role="group" aria-label="${axis === 'x' ? 'Sideways' : 'Up and down'}">${['start', 'center', 'end'].map((place, i) => `<button class="b" type="button" data-al="${axis}-${place}" aria-pressed="false" aria-label="${ALIGN_WORDS[axis][i]}">${barIcon(axis + i)}</button>`).join('')}</div>`;
const BAR_HTML = `
  <div id="bar" role="region" aria-label="Touchup">
    <div id="toast" role="status"></div>
    <div id="changes" class="pop" role="dialog" aria-label="Changes saved to your files"></div>
    <div id="notes" class="pop" role="dialog" aria-label="Kept notes"></div>
    <div id="more" class="pop" role="dialog" aria-label="More">
      <button id="handles-on" class="item" type="button" role="switch" aria-checked="true"><span>Spacing and size handles</span><span>On</span></button>
      <button id="hide" class="item" type="button"><span>Hide the bar</span><span>Alt+Shift+H</span></button>
      <div class="foot keys"><span><kbd>Alt</kbd> + click opens the code</span><span><kbd>Shift</kbd> + click picks several</span><span><kbd>↑</kbd> grabs the block around it</span><span><kbd>Esc</kbd> goes back one step</span></div>
    </div>
    <div id="shell">
      <div id="el-row">
        <div class="trail" role="group" aria-label="Blocks around the element"></div>
        <button id="align-open" class="b" type="button">${barIcon('x1')}Align</button>
        <div id="aligns">${alignButtons('x')}${alignButtons('y')}</div>
      </div>
      <div id="main">
        <button id="toggle" class="b" type="button" aria-pressed="false" aria-label="Pick an element" title="Pick an element (Alt+Shift+X)">${barIcon('pick')}<span class="w">Pick</span></button>
        <span class="sep"></span>
        <button id="undo" class="b" type="button" aria-label="Undo the last change" title="Undo the last change">${barIcon('undo')}</button>
        <button id="redo" class="b" type="button" aria-label="Redo" title="Redo">${barIcon('redo')}</button>
        <span class="sep"></span>
        <button id="changes-open" class="b" type="button" title="Changes saved to your files">${barIcon('changes')}<span class="w">Changes</span><span class="count">0</span></button>
        <button id="notes-open" class="b" type="button" title="Notes kept for later">${barIcon('notes')}<span class="w">Notes</span><span class="count">0</span></button>
        <span class="sep"></span>
        <span id="pick-hint">Click an element. <kbd>↑</kbd> grabs the block around it</span>
        <form id="say"><input id="say-text" type="text" maxlength="1000" autocomplete="off" aria-label="Tell Claude about this page" placeholder="Tell Claude about this page"><button class="btn go" type="submit">Send</button></form>
        <button id="say-open" class="b" type="button" aria-label="Tell Claude about this page">${barIcon('say')}</button>
        <button id="more-open" class="b" type="button" aria-label="More" title="More">${barIcon('more')}</button>
      </div>
    </div>
  </div>
  <button id="back" type="button" title="Alt+Shift+H">Show Touchup</button>`;

// actions: { pick(), step(el), outline(el or null), name(el), counts(els), alignment(), alignTo(axis, place), turned(), drawNotes(), handles(on), away(hidden), resized() }, what the bar leaves to the picker.
function createBar({ root, post, say, actions }) {
  const $ = (id) => root.getElementById(id);
  const bar = $('bar');
  const shell = $('shell');
  const make = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text }, tag === 'button' ? { type: 'button' } : {});
  // name of a list -> the button that opens it. 'say' and 'align' only are lists on a phone.
  const OPENERS = { changes: 'changes-open', notes: 'notes-open', more: 'more-open', say: 'say-open', align: 'align-open' };
  let opened = null;
  let known = { changes: [], redo: false, git: false };
  let noteCount = 0;
  let picking = false;
  let busy = false;

  const count = (id, n, lit) => {
    const at = $(id).querySelector('.count');
    at.textContent = n;
    at.className = `count${n ? (lit ? ' lit' : '') : ' none'}`;
  };

  function draw(state = {}) {
    if ('picking' in state) picking = state.picking;
    if ('notes' in state) noteCount = state.notes;
    bar.classList.toggle('picking', picking);
    bar.classList.toggle('telling', opened === 'say');
    bar.classList.toggle('aligning', opened === 'align');
    if ('picked' in state) drawPath(state.picked);
    $('note').classList.toggle('aside', !!opened);
    $('toggle').setAttribute('aria-pressed', String(picking));
    $('undo').setAttribute('aria-disabled', String(!known.changes.length));
    $('redo').setAttribute('aria-disabled', String(!known.redo));
    count('changes-open', known.changes.length);
    count('notes-open', noteCount, true);
    $('changes-open').setAttribute('aria-label', `Changes, ${known.changes.length}`);
    $('notes-open').setAttribute('aria-label', `Notes, ${noteCount}`);
    for (const [name, id] of Object.entries(OPENERS)) {
      $(id).setAttribute('aria-expanded', String(opened === name));
      $(name)?.classList.contains('pop') && $(name).classList.toggle('on', opened === name);
    }
    if (opened === 'changes') drawChanges();
    if (opened === 'notes') actions.drawNotes();
  }

  // The picked element, and the innermost one picked on the way here: what is inside a block stays in the path.
  let picked = null;
  let leaf = null;
  const trail = bar.querySelector('.trail');
  function drawPath(el) {
    if (el === picked && [...trail.children].every((b) => !b.of || b.of.isConnected)) return;
    if (!el || !leaf?.isConnected || !stepping) leaf = el;
    picked = el;
    bar.classList.toggle('picked', !!el);
    if (!el && opened === 'align') opened = null;
    if (!el) return trail.replaceChildren();
    const path = [];
    for (let n = leaf; n && n !== document.body && n !== document.documentElement; n = n.parentElement || n.getRootNode().host) path.unshift(n);
    if (!path.includes(el)) path.push(el); // <body> itself
    const at = path.indexOf(el);
    trail.replaceChildren(...path.flatMap((n, i) => {
      const b = make('button', `crumb${i > at ? ' in' : ''}`, actions.name(n));
      b.of = n;
      b.title = b.textContent;
      if (n === el) b.setAttribute('aria-current', 'true');
      b.addEventListener('pointerenter', () => actions.outline(n));
      b.addEventListener('pointerleave', () => actions.outline(null));
      b.addEventListener('click', () => step(n));
      return i ? [make('span', '', '›'), b] : [b];
    }));
    inView();
    drawAlign();
    // Counting goes through the page, so the path is there first.
    setTimeout(() => {
      if (picked !== el) return;
      const counts = actions.counts(path);
      for (const b of trail.querySelectorAll('.crumb')) {
        const n = counts.get(b.of);
        if (n < 2) continue;
        const many = make('u', '', `×${n}`);
        many.title = `${n} elements come from this line`;
        b.append(many);
      }
      inView();
    });
  }
  function inView() {
    const now = trail.querySelector('[aria-current]');
    if (now) trail.scrollLeft = now.offsetLeft - trail.offsetLeft - (trail.clientWidth - now.offsetWidth) / 2;
  }
  let stepping = false;
  function step(el) {
    const byKey = root.activeElement?.matches('.crumb:focus-visible');
    actions.outline(null);
    stepping = true;
    actions.step(el);
    stepping = false;
    if (byKey) trail.querySelector('[aria-current]')?.focus({ preventScroll: true });
  }

  let drawn = '';
  function drawAlign() {
    if (!picked) return;
    const state = actions.alignment();
    const now = JSON.stringify(state);
    if (now === drawn) return;
    drawn = now;
    for (const b of bar.querySelectorAll('[data-al]')) {
      const [axis, place] = b.dataset.al.split('-');
      const why = state.locked || (!state.can[axis] && 'It has no room of its own up and down here');
      b.setAttribute('aria-disabled', String(!!why));
      b.setAttribute('aria-pressed', String(state[axis] === place));
      b.title = why || b.getAttribute('aria-label');
    }
  }
  for (const b of bar.querySelectorAll('[data-al]')) {
    b.addEventListener('click', async () => {
      if (b.getAttribute('aria-disabled') === 'true') return say(b.title, true);
      const why = await actions.alignTo(...b.dataset.al.split('-'));
      if (why) say(why);
      // On a phone the box with the question is under this list.
      else if (opened === 'align' && actions.waiting()) open(null);
    });
  }

  function drawChanges() {
    const list = $('changes');
    const top = list.querySelector('ul')?.scrollTop || 0;
    const focused = [...list.querySelectorAll('.undo')].indexOf(root.activeElement);
    const { changes, git } = known;
    const rows = make('ul');
    rows.append(...changes.map((c) => {
      const li = make('li', c.blocked ? 'off' : '');
      const text = make('div');
      for (const { prop, from, to } of c.lines.slice(0, 4)) {
        const code = make('code');
        if (prop) code.append(make('i', '', prop), ' ');
        if (from) code.append(make('del', '', from), ' → ');
        code.append(to ? (from || prop ? to : `+ ${to}`) : 'taken off');
        code.title = code.textContent;
        text.append(code);
      }
      if (c.lines.length > 4) text.append(make('small', '', `and ${c.lines.length - 4} more`), make('br'));
      const file = make('button', 'file', c.where);
      file.title = 'Open in VS Code';
      file.addEventListener('click', () => post('goto', { spot: c.at }).catch((err) => say(err.message, true)));
      text.append(file, make('small', '', ` ${[c.name, c.blocked && 'changed again later'].filter(Boolean).join(', ')}`));
      const undo = make('button', 'btn undo', 'Undo');
      undo.setAttribute('aria-label', `Undo ${c.lines[0].to || c.lines[0].from}`);
      undo.disabled = c.blocked;
      if (c.blocked) undo.title = 'Undo the later change first';
      undo.addEventListener('click', () => turn('undo', { undo: c.id }));
      li.append(text, undo);
      return li;
    }));
    const foot = make('div', 'foot');
    foot.append(make('span', '', git ? 'Not committed yet' : 'Saved in your files'));
    if (git) {
      const review = make('button', 'btn', 'Review in VS Code');
      review.id = 'review';
      review.addEventListener('click', openReview);
      foot.append(review);
    }
    list.replaceChildren(make('h4', '', 'Changes saved to your files'), ...(changes.length ? [rows, foot] : [make('p', 'empty', 'Nothing yet. What you save on the page is listed here, and each change can be undone.')]));
    rows.scrollTop = top;
    const left = [...list.querySelectorAll('.undo')];
    if (focused >= 0) (left[Math.min(focused, left.length - 1)] || $('changes-open')).focus({ preventScroll: true });
  }

  async function openReview() {
    try {
      const { git, kept } = await post('review', {});
      if (!git) return say('Git is off in VS Code. The changes are saved in your files.');
      say(kept ? 'Source Control is open. Your own commit message was left as it is.' : 'Source Control is open, with the commit message filled in.');
    } catch (err) {
      say(err.message, true);
    }
  }

  async function turn(kind, body = {}) {
    if (busy) return;
    busy = true;
    try {
      const { changed, blocked } = await post(kind, body);
      if (changed) say(`${changed} was changed there after that. Use Cmd+Z in the file.`, true);
      else if (blocked) say('That was changed again later. Undo the later change first.', true);
      else {
        say(kind === 'undo' ? 'Undone' : 'Brought back');
        actions.turned();
      }
    } catch (err) {
      say(err.message, true);
    }
    busy = false;
  }

  // What VS Code knows. Without a window to ask, what was known stays.
  async function refresh() {
    known = await post('changes', {}).catch(() => known);
    draw();
  }

  function open(name) {
    const from = opened;
    opened = name;
    draw();
    if (name === 'changes') refresh();
    if (name === 'say') $('say-text').focus({ preventScroll: true });
    // Whoever was in the list goes back to its button.
    if (!name && from && (root.activeElement === null || root.activeElement.closest('.pop, #say, #aligns'))) $(OPENERS[from]).focus({ preventScroll: true });
  }

  function away(hidden) {
    root.host.toggleAttribute('data-away', hidden);
    if (hidden) opened = null;
    actions.away(hidden);
    draw();
    if (hidden) $('back').focus({ preventScroll: true });
    else $('toggle').focus({ preventScroll: true });
  }
  const hidden = () => root.host.hasAttribute('data-away');

  // True when the key was meant for the bar.
  function key(e) {
    if (e.altKey && e.shiftKey && e.code === 'KeyH') {
      e.preventDefault();
      away(!hidden());
      return true;
    }
    if (e.key === 'Escape' && opened) {
      const from = opened;
      e.preventDefault();
      open(null);
      $(OPENERS[from]).focus({ preventScroll: true });
      return true;
    }
    return false;
  }

  $('toggle').addEventListener('click', () => actions.pick());
  for (const kind of ['undo', 'redo']) {
    $(kind).addEventListener('click', () => {
      if ($(kind).getAttribute('aria-disabled') === 'true') return;
      turn(kind, kind === 'undo' ? { undo: known.changes[0].id } : {});
    });
  }
  for (const [name, id] of Object.entries(OPENERS)) $(id).addEventListener('click', () => open(opened === name ? null : name));
  $('handles-on').addEventListener('click', (e) => {
    const on = e.currentTarget.getAttribute('aria-checked') !== 'true';
    e.currentTarget.setAttribute('aria-checked', String(on));
    e.currentTarget.lastElementChild.textContent = on ? 'On' : 'Off';
    actions.handles(on);
  });
  $('hide').addEventListener('click', () => away(true));
  $('back').addEventListener('click', () => away(false));
  $('say').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('say-text');
    const note = input.value.trim();
    if (!note || busy) return;
    busy = true;
    try {
      const { pasted } = await post('tell', { note, url: location.href });
      input.value = '';
      if (opened === 'say') open(null);
      say(pasted ? 'Added to Claude’s input, with the address of this page. Send it there.' : 'It is on your clipboard. Paste it into Claude.');
    } catch (err) {
      say(err.message, true);
    }
    busy = false;
  });

  return {
    draw,
    drawAlign,
    refresh,
    open,
    opened: () => opened,
    key,
    hidden,
    away,
    // What the bar takes from the bottom of the window, with some air above it.
    height: () => (hidden() ? 8 : Math.ceil(innerHeight - shell.getBoundingClientRect().top) + 8),
    // The button of ours at a point, for when the page can't press it.
    buttonAt: (x, y) => [...bar.querySelectorAll('button:not(:disabled)')].find((b) => {
      const r = b.getBoundingClientRect();
      return r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }),
  };
}
