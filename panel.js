// The part of the box that changes the page's words. Runs inside your dev page, joined with picker.js by pickerSource.js.
const PANEL_CSS = `
  #fix { flex: 1; min-height: 0; overflow: auto; scrollbar-width: thin; scrollbar-color: #5f6368 transparent; }
  #fix:not(:empty) { margin-top: 8px; padding-top: 6px; border-top: 1px solid #3c4043; }
  #fix p { margin: 0; color: #bdc1c6; font: 13px/1.5 system-ui, sans-serif; overflow-wrap: anywhere; }
  #fix p.bad { color: #f6aea9; }
  #fix .line { display: flex; align-items: center; gap: 8px; min-height: 32px; }
  #fix .words { flex: 1; min-width: 0; overflow: hidden; color: #fff; font: 14px/1.6 system-ui, sans-serif; text-overflow: ellipsis; white-space: nowrap; }
  #fix .where { color: #a8c7fa; overflow-wrap: anywhere; }
  #fix .end { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; margin-top: 8px; }
  #fix .end p { flex: 1; min-width: 120px; }
  #note #fix button.go { border-color: #1a73e8; background: #1a73e8; color: #fff; }
  #note #fix button.go:hover { background: #1967d2; }
  #fix .place { display: grid; width: 100%; min-height: 44px; margin-top: 4px; padding: 5px 8px; text-align: left; }
  #fix .place span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #fix label { display: grid; gap: 2px; margin-top: 6px; }
  .field { width: 100%; height: 36px; padding: 0 8px; border: 1px solid #5f6368; border-radius: 3px; background: #131314; color: #fff; font: 14px/1.5 system-ui, sans-serif; }
  #note.editing #row { display: none; }
  #over { position: fixed; display: none; margin: 0; padding: 0; border: 0; border-radius: 1px; outline: 2px solid #1a73e8; outline-offset: 3px; background: none; color: transparent; resize: none; overflow: hidden; white-space: pre; pointer-events: auto; }
  #over::selection { background: rgba(26, 115, 232, .35); color: transparent; }
  @media (pointer: coarse) { .field { height: 44px; font-size: 16px; } }
`;

// note: the box. post(route, body), snapshot(el, text): the picker's own. moved(): the box changed size.
function createPanel({ root, note, post, snapshot, moved }) {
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
  root.append(style, over);

  let el = null;
  let node = null;
  // What the extension knows about the words: { state, key, places }.
  let words = null;
  // While words are typed: { places, values, old, live }. old is what the text node held, live whether typing shows on the page.
  let editing = null;
  // Only the newest look at an element may draw.
  let turn = 0;
  let saving = false;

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
  const draw = (...parts) => {
    fix.replaceChildren(...parts.filter(Boolean));
    note.classList.toggle('editing', !!editing);
    moved();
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
    const text = node && trimmed(node);
    // Longer than what the extension searches for.
    if (!text || text.length > 120) return null;
    const answer = await post('inspect', snapshot(el, text));
    return mine === turn ? answer.words : undefined;
  }

  function drawRow(said, undo) {
    editing = null;
    watch();
    over.style.display = 'none';
    const line = make('div', 'line');
    if (words && node) {
      line.append(make('span', '', 'Text'), make('span', 'words', trimmed(node)));
      if (words.state !== 'data') line.append(button('Edit', () => edit()));
    }
    const end = make('div', 'end');
    if (said) end.append(make('p', '', said));
    if (undo) end.append(button('Undo', undo));
    draw(line.childNodes.length && line, words?.state === 'data' && make('p', '', 'Worked out while the app runs, so there are no words in the code to change. A note still works.'), said && end);
  }

  function failed(err) {
    draw(make('p', 'bad', err.message));
  }

  async function open(element) {
    close();
    el = element;
    node = nodeAt(el);
    try {
      const found = await look();
      if (found === undefined) return;
      words = found;
      if (words && words.state !== 'none') drawRow();
    } catch {
      // The note works without it.
    }
  }

  // at: where on the page the words were double-clicked.
  async function edit(at) {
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

  // together: one text for all the places, as for the same words in two files.
  function type(places, together = false) {
    const text = trimmed(node);
    // A string like "Hello {name}" can't be typed over the finished words.
    const live = node.isConnected && places[0].value.replace(/\s+/g, ' ').trim() === text;
    editing = { places, values: places.map((p) => p.value), old: node.data, live, together };
    const fields = (together ? places.slice(0, 1) : places).map((p, i) => {
      const label = make('label');
      label.append(make('span', 'where', [p.lang, together ? places.map((q) => q.where).join(', ') : p.where].filter(Boolean).join('  ')));
      const field = make('input', 'field');
      field.value = p.value;
      field.autocomplete = 'off';
      field.spellcheck = false;
      if (p.lang) field.lang = p.lang;
      field.addEventListener('input', () => typed(i, field.value));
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
    first.select();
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
    if (i !== 0 || !editing.live) return;
    const field = fix.querySelector('.field');
    if (field.value !== value) field.value = value;
    if (over.value !== value) over.value = value;
    // The app may have replaced the text while it was typed: the box still has it.
    if (node.isConnected) node.data = /^\s*/.exec(editing.old)[0] + value + /\s*$/.exec(editing.old)[0];
    placeOver();
  }
  over.addEventListener('input', () => typed(0, over.value.replace(/\s*\n\s*/g, ' ')));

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

  async function save() {
    if (!editing?.places.length || saving) return;
    const now = editing;
    const edits = now.places.map((p, i) => ({ spot: p.spot, value: now.values[i] })).filter((e, i) => e.value !== now.places[i].value);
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
    turn++;
    putBack();
    editing = words = el = node = null;
    redrawn.disconnect();
    over.style.display = 'none';
    draw();
  }

  // True when the key was meant for this part of the box.
  function key(e) {
    if (!editing) return false;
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

  return { open, edit, close, key, follow: placeOver, editing: () => !!editing };
}
