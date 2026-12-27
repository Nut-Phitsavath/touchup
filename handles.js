// The handles around the clicked element: pull one and its spacing or size changes in the box. Runs inside your dev page,
// joined with panel.js by pickerSource.js. Nothing is saved here: a drag only fills in values, as if typed.
const HANDLES_CSS = `
  #handles { position: fixed; inset: 0; pointer-events: none; }
  #handles .shade { position: fixed; }
  #handles .shade.padding { background: rgba(52, 168, 83, .38); }
  #handles .shade.margin { background: rgba(250, 123, 23, .38); }
  #handles .shade.gap { background: rgba(161, 66, 244, .34); }
  .handle { position: fixed; display: grid; place-items: center; padding: 0; border: 0; background: none; pointer-events: auto; touch-action: none; }
  .handle i { display: block; border: 1px solid #202124; border-radius: 3px; background: var(--set); }
  .handle.padding { --set: #81c995; --line: #188038; }
  .handle.margin { --set: #fcad70; --line: #c5570a; }
  .handle.gap { --set: #c58af9; --line: #8430ce; }
  .handle.x { cursor: ew-resize; }
  .handle.y { cursor: ns-resize; }
  .handle.x i { width: 6px; height: 20px; }
  .handle.y i { width: 20px; height: 6px; }
  .handle.low.x i { width: 5px; height: 14px; }
  .handle.low.y i { width: 14px; height: 5px; }
  .handle.missing i { border: 2px solid var(--line); background: #fff; }
  .handle.locked { cursor: not-allowed; }
  .handle.locked i { border: 1px solid #202124; background: #9aa0a6; }
  .handle.size i { width: 9px; height: 9px; border: 2px solid #1a73e8; border-radius: 2px; background: #fff; }
  .handle.size.x i { height: 16px; }
  .handle.size.y i { width: 16px; }
  .handle.size.xy { cursor: nwse-resize; }
  .handle.size.xy i { width: 11px; height: 11px; }
  .handle:not(.locked, .size):is(:hover, :focus-visible, .on) i { background: var(--set); box-shadow: 0 0 0 2px #202124; }
  .handle.size:is(:hover, :focus-visible, .on) i { background: #1a73e8; }
  .handle:focus-visible { outline: 2px solid #8ab4f8; }
  #handles.dragging .handle:not(.on), #handles.aside .handle { opacity: 0; }
  #handles .tip { position: fixed; padding: 4px 8px; border-radius: 3px; background: #202124; color: #fff; white-space: nowrap; }
  #handles .tip b { color: #fde293; font-weight: 600; }
  #handles .tip small { display: block; color: #bdc1c6; font: 12px/1.4 system-ui, sans-serif; }
  @media (prefers-reduced-motion: no-preference) { .handle { transition: opacity .12s; } }
`;

// What is computed for a side: padding-left, column-gap, width.
const sideName = (kind, side) => (kind === 'size' ? side : kind === 'gap' ? `${side}-gap` : `${kind}-${side}`);
const UP_DOWN = /^(?:top|bottom|row|height)$/;
// Padding grows towards the middle of the element. Everything else follows the pointer right and down.
const towards = (kind, side) => (kind === 'padding' && /right|bottom/.test(side) ? -1 : 1);

// note: the box, which handles keep clear of. source(kind, side): what in the code sets a side. pull(before, moves): shows a drag's
// values, starting from `before`. held(): the values there are now. ended(drag, idle), save(), changed(): is anything tried or just saved.
function createHandles({ root, note, source, held, pull, ended, save, changed }) {
  const style = document.createElement('style');
  style.textContent = HANDLES_CSS;
  const layer = document.createElement('div');
  layer.id = 'handles';
  layer.hidden = true;
  const shades = document.createElement('div');
  const tip = document.createElement('div');
  tip.className = 'tip';
  layer.append(shades);
  note.before(style, layer);

  let el = null;
  let drag = null;
  let mouse = null;
  let frame = 0;
  // The handle under the mouse or with the focus: { kind, side }.
  let over = null;
  // Taking away the handle with the focus is a focusout too.
  let removing = false;
  const buttons = new Map();
  const coarse = matchMedia('(pointer: coarse)');
  const px = (name) => parseFloat(getComputedStyle(el).getPropertyValue(name)) || 0;

  // The boxes of what stands in the element, words included: most buttons have a gap between an icon and plain words.
  function children() {
    return [...el.childNodes].flatMap((n) => {
      if (n.nodeType === Node.TEXT_NODE && n.data.trim()) {
        const g = document.createRange();
        g.selectNodeContents(n);
        return [g.getBoundingClientRect()];
      }
      if (n.nodeType !== Node.ELEMENT_NODE) return [];
      const s = getComputedStyle(n);
      return s.display === 'none' || /absolute|fixed/.test(s.position) ? [] : [n.getBoundingClientRect()];
    });
  }
  // The places of the gaps on one axis.
  function gaps(side) {
    if (!/flex|grid/.test(getComputedStyle(el).display)) return [];
    const r = el.getBoundingClientRect();
    const all = children();
    const size = px(`${side}-gap`);
    return all.slice(1).flatMap((b, i) => {
      const a = all[i];
      if (side === 'column') return b.left >= a.right - 1 ? [{ left: b.left - a.right > size ? b.left - size : a.right, top: r.top, width: size, height: r.height }] : [];
      return b.top >= a.bottom - 1 ? [{ left: r.left, top: a.bottom, width: r.width, height: size }] : [];
    });
  }
  function shadesOf(kind, side) {
    if (kind === 'size') return [];
    if (kind === 'gap') return gaps(side);
    const r = el.getBoundingClientRect();
    const size = Math.abs(px(`${kind}-${side}`));
    const edge = kind === 'padding' ? px(`border-${side}-width`) : -size;
    return [{
      top: { left: r.left, top: r.top + edge, width: r.width, height: size },
      bottom: { left: r.left, top: r.bottom - edge - size, width: r.width, height: size },
      left: { left: r.left + edge, top: r.top, width: size, height: r.height },
      right: { left: r.right - edge - size, top: r.top, width: size, height: r.height },
    }[side]];
  }

  // Where each handle stands: { kind, side, way, x, y, w, h, bar }. x and y are its middle.
  function places() {
    const r = el.getBoundingClientRect();
    const reach = coarse.matches ? 24 : 14;
    const inline = getComputedStyle(el).display === 'inline';
    // On a short edge the corner does it.
    const square = { right: !inline && r.height >= 72, bottom: !inline && r.width >= 72 };
    const out = [];
    for (const kind of ['padding', 'margin']) {
      for (const side of ['top', 'right', 'bottom', 'left']) {
        const flat = UP_DOWN.test(side);
        const long = flat ? r.width : r.height;
        if (long < 24) continue;
        const inside = kind === 'padding';
        // Without room inside, the handle would lie on the words: it goes on the outline.
        const tight = inside && px(`padding-${side}`) < 16;
        const off = tight ? 0 : (coarse.matches ? 15 : 12) * (inside ? 1 : -1);
        const aside = tight && square[side] ? -30 : 0;
        // In a low element the handles share the height with the one in the middle.
        const deep = inside && flat ? Math.max(10, Math.min(reach, (r.height - 16) / 2)) : reach;
        const span = Math.min(28, long - 4);
        const [x, y] = {
          top: [r.left + r.width / 2, r.top + off],
          bottom: [r.left + r.width / 2 + aside, r.bottom - off],
          left: [r.left + off, r.top + r.height / 2],
          right: [r.right - off, r.top + r.height / 2 + aside],
        }[side];
        const h = { kind, side, way: flat ? 'y' : 'x', x, y, w: flat ? span : deep, h: flat ? deep : span };
        // Of an element at the edge of the screen, the margin is outside it: that handle comes in, beside the one of the padding.
        const [axis, along, screen] = flat ? ['y', 'x', innerHeight] : ['x', 'y', innerWidth];
        const edge = side === 'top' || side === 'left' ? 0 : screen;
        if (Math.abs(r[side] - edge) < 20) {
          h[axis] = Math.max(8, Math.min(h[axis], screen - 8));
          if (!inside) {
            if (long < 110) continue;
            h[along] += 40;
          }
        }
        out.push(h);
      }
    }
    for (const side of ['column', 'row']) {
      const [g] = gaps(side);
      if (!g) continue;
      const flat = side === 'row';
      const span = Math.max(16, Math.min(28, (flat ? r.width : r.height) - 2 * reach));
      const bar = Math.max(3, Math.min(6, (flat ? g.height : g.width) - 3));
      out.push({ kind: 'gap', side, way: flat ? 'y' : 'x', x: g.left + g.width / 2, y: g.top + g.height / 2, w: flat ? span : reach, h: flat ? reach : span, bar });
    }
    const right = Math.min(r.right, innerWidth - 7);
    const bottom = Math.min(r.bottom, innerHeight - 7);
    if (square.right) out.push({ kind: 'size', side: 'width', way: 'x', x: right, y: r.top + r.height / 2, w: reach, h: 24 });
    if (square.bottom) out.push({ kind: 'size', side: 'height', way: 'y', x: r.left + r.width / 2, y: bottom, w: 24, h: reach });
    if (!inline) out.push({ kind: 'size', side: 'corner', way: 'xy', x: right, y: bottom, w: reach + 2, h: reach + 2 });
    const box = note.getBoundingClientRect();
    return out.filter((h) => clear(h, box, r)).filter((h) => h.x > 4 && h.y > 4 && h.x < innerWidth - 4 && h.y < innerHeight - 4);
  }
  // False when the box covers the handle. One on an edge first slides along it to where it can be reached.
  function clear(h, box, r) {
    const covered = () => h.x + h.w / 2 > box.left && h.x - h.w / 2 < box.right && h.y + h.h / 2 > box.top && h.y - h.h / 2 < box.bottom;
    if (!box.width || !covered()) return true;
    if (h.side === 'corner') {
      h.y = box.top - h.h / 2 - 2;
      return h.y > r.top;
    }
    const [at, from, to, start, end, screen] = h.way === 'y' ? ['x', r.left, r.right, box.left, box.right, innerWidth] : ['y', r.top, r.bottom, box.top, box.bottom, innerHeight];
    const [a, b] = [[Math.max(from, 0), start], [end, Math.min(to, screen)]].sort((m, n) => n[1] - n[0] - (m[1] - m[0]))[0];
    if (b - a < 36) return false;
    h[at] = (a + b) / 2;
    return !covered();
  }

  const sidesOf = (side) => (side === 'corner' ? ['width', 'height'] : [side]);
  const shownValue = (kind, side, s) => (s.missing || kind === 'size' ? `${Math.round(px(sideName(kind, side)) * 100) / 100}px` : s.text);
  const LABELS = { corner: 'Size', width: 'Width', height: 'Height', row: 'Gap between rows', column: 'Gap' };

  function draw() {
    if (!el?.isConnected) {
      layer.hidden = true;
      return;
    }
    layer.hidden = false;
    const low = el.getBoundingClientRect().height < 40;
    const seen = new Set();
    let at = null;
    const act = drag || over;
    for (const h of places()) {
      const id = `${h.kind}-${h.side}`;
      seen.add(id);
      let b = buttons.get(id);
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        Object.assign(b.dataset, { id, kind: h.kind, side: h.side });
        b.append(document.createElement('i'));
        buttons.set(id, b);
      }
      if (!b.isConnected) layer.append(b);
      const s = h.side === 'corner' ? {} : source(h.kind, h.side);
      const on = drag?.kind === h.kind && drag.side === h.side;
      b.className = `handle ${h.kind} ${h.way}${s.missing && h.kind !== 'size' ? ' missing' : ''}${s.locked ? ' locked' : ''}${low ? ' low' : ''}${on ? ' on' : ''}`;
      const name = LABELS[h.side] || `${h.side[0].toUpperCase()}${h.side.slice(1)} ${h.kind}`;
      b.setAttribute('aria-label', `${name}${h.side === 'corner' ? '' : `, ${shownValue(h.kind, h.side, s)}`}${s.locked ? `, ${s.locked}` : ''}`);
      Object.assign(b.style, { left: `${h.x - h.w / 2}px`, top: `${h.y - h.h / 2}px`, width: `${h.w}px`, height: `${h.h}px` });
      if (h.bar) b.firstChild.style[h.way === 'x' ? 'width' : 'height'] = `${h.bar}px`;
      if (act && act.kind === h.kind && act.side === h.side) at = h;
    }
    for (const [id, b] of buttons) {
      if (seen.has(id) || !b.isConnected || (drag && b.classList.contains('on'))) continue;
      removing = true;
      b.remove();
      removing = false;
    }
    layer.classList.toggle('dragging', !!drag?.moved);
    drawAct(act, at);
    stepAside();
  }

  function drawAct(act, at) {
    tip.remove();
    if (!act || !at) {
      shades.replaceChildren();
      return;
    }
    const s = act.side === 'corner' ? {} : source(act.kind, act.side);
    const sides = act.kind === 'size' ? [] : drag?.alone ? [act.side] : s.sides || [act.side];
    // A flex row has one gap to show, though `gap` sets two.
    shades.replaceChildren(...sides.flatMap((side) => shadesOf(act.kind, side)).filter((b) => b.width > 0 && b.height > 0).map((b) => {
      const shade = document.createElement('div');
      shade.className = `shade ${act.kind}`;
      for (const k of ['left', 'top', 'width', 'height']) shade.style[k] = `${b[k]}px`;
      return shade;
    }));
    tip.replaceChildren(...sidesOf(act.side).map((side) => {
      const of = source(act.kind, side);
      const line = document.createElement('div');
      const value = document.createElement(drag ? 'b' : 'span');
      value.textContent = of.classes && !of.missing ? `${Math.round(px(sideName(act.kind, side)) * 100) / 100}px` : drag && of.value ? of.value : shownValue(act.kind, side, of);
      line.append(`${of.name} `, value);
      return line;
    }));
    const more = s.locked || (!drag && s.sides?.length > 1 && act.kind !== 'gap' ? `Moves ${s.sides.length === 4 ? 'all sides' : s.sides.join(' and ')}. Alt: ${act.side} only` : '');
    if (more) tip.append(Object.assign(document.createElement('small'), { textContent: more }));
    layer.append(tip);
    const r = el.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = tip;
    const above = [at.x - w / 2, r.top - h - 26];
    const below = [at.x - w / 2, r.bottom + 26];
    const right = [r.right + 26, at.y - h / 2];
    // Beside the element, so it covers neither the element nor the handle.
    let [x, y] = drag?.moved && mouse ? [mouse.x + 16, mouse.y - 40]
      : { left: r.left - w - 26 > 4 ? [r.left - w - 26, at.y - h / 2] : above, right, width: right, bottom: below, height: below, corner: [r.right + 14, r.bottom + 14] }[act.side] || above;
    if (!drag?.moved && x + w > innerWidth - 4) [x, y] = above;
    tip.style.left = `${Math.max(4, Math.min(innerWidth - w - 4, x))}px`;
    tip.style.top = `${Math.max(4, Math.min(innerHeight - h - 4, y))}px`;
  }

  // Once something was changed, the handles make way for the result while the mouse is elsewhere. Fingers don't hover, so there they stay.
  function stepAside() {
    const near = (r, by) => mouse.x > r.left - by && mouse.x < r.right + by && mouse.y > r.top - by && mouse.y < r.bottom + by;
    const away = !drag && changed() && !over && matchMedia('(hover: hover)').matches && mouse && !(root.activeElement?.matches('.handle') && root.activeElement.matches(':focus-visible'))
      && (near(note.getBoundingClientRect(), 0) || !near(el.getBoundingClientRect(), 30));
    layer.classList.toggle('aside', !!away);
  }

  // Every place on the page, to tell whether a change did anything. What moves can be far from the element.
  const shape = () => JSON.stringify([...[...document.body.querySelectorAll('*')].slice(0, 2000).map((e) => e.getBoundingClientRect()), ...children()].map((r) => [r.x, r.y, r.width, r.height].map(Math.round)));

  function begin(kind, side, x = 0, y = 0) {
    const s = getComputedStyle(el);
    // Centred, it grows to both sides: twice as much keeps the edge under the pointer.
    const centred = parseFloat(s.marginLeft) > 0 && s.marginLeft === s.marginRight && !/flex|grid/.test(getComputedStyle(el.parentElement).display);
    const parts = sidesOf(side).filter((one) => !source(kind, one).locked).map((one) => ({ side: one, by: one === 'width' && centred ? 2 : towards(kind, one) }));
    if (!parts.length) return;
    drag = { kind, side, x, y, parts, before: held(), moved: false, shape: shape() };
  }
  function apply(moves, alone) {
    drag.moved = true;
    drag.alone = alone && drag.kind !== 'size';
    drag.moves = moves.map((px, i) => ({ kind: drag.kind, side: drag.parts[i].side, px, alone: drag.alone }));
    pull(drag.before, drag.moves);
    draw();
  }
  function move(e) {
    const by = (side) => (UP_DOWN.test(side) ? e.clientY - drag.y : e.clientX - drag.x);
    if (!drag.moved && Math.max(...drag.parts.map((p) => Math.abs(by(p.side)))) < 3) return;
    apply(drag.parts.map((p) => {
      const px = Math.round(by(p.side)) * p.by;
      return e.shiftKey ? Math.round(px / 10) * 10 : px;
    }), e.altKey);
  }
  function end() {
    if (!drag) return;
    cancelAnimationFrame(frame);
    const done = drag;
    drag = null;
    if (done.moved) ended(done, done.moves.some((m) => m.px) && done.shape === shape());
    if (el) draw();
  }

  const handleOf = (e) => e.composedPath()[0].closest?.('.handle');
  // The app must not take a drag for a click beside its menu.
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'touchstart', 'touchmove', 'touchend']) layer.addEventListener(type, (e) => e.stopPropagation());
  layer.addEventListener('pointerdown', (e) => {
    const b = handleOf(e);
    if (!b || e.button !== 0) return;
    e.preventDefault();
    b.focus({ preventScroll: true });
    mouse = { x: e.clientX, y: e.clientY };
    begin(b.dataset.kind, b.dataset.side, e.clientX, e.clientY);
    if (!drag) return;
    b.classList.add('on');
    b.setPointerCapture(e.pointerId);
  });
  // Otherwise the press selects text on the page.
  layer.addEventListener('mousedown', (e) => e.preventDefault());
  layer.addEventListener('pointermove', (e) => {
    mouse = { x: e.clientX, y: e.clientY };
    if (!drag) return;
    const { clientX, clientY, shiftKey, altKey } = e;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => drag && move({ clientX, clientY, shiftKey, altKey }));
  });
  layer.addEventListener('pointerup', (e) => {
    // A quick pull is over before its first frame.
    if (drag) move(e);
    end();
    // Let go over the page, the press ends in a click on what holds both, <html>, and the app would close its menu.
    released = true;
    setTimeout(() => (released = false));
  });
  layer.addEventListener('pointercancel', end);
  layer.addEventListener('lostpointercapture', end);
  for (const [type, on] of [['pointerover', true], ['pointerout', false], ['focusin', true], ['focusout', false]]) {
    layer.addEventListener(type, (e) => {
      const b = handleOf(e);
      if (!b || drag || (type === 'focusin' && !b.matches(':focus-visible'))) return;
      over = on ? b.dataset : null;
      if (el && !removing) draw();
    });
  }
  let released = false;
  addEventListener('click', (e) => {
    if (!released) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  addEventListener('mousemove', (e) => {
    if (layer.hidden || drag) return;
    mouse = { x: e.clientX, y: e.clientY };
    stepAside();
  }, { capture: true, passive: true });

  function hide() {
    if (drag) cancelAnimationFrame(frame);
    drag = over = el = null;
    layer.hidden = true;
    shades.replaceChildren();
  }

  // True when the key was meant for a handle.
  function key(e) {
    if (e.key === 'Escape' && drag) {
      cancelAnimationFrame(frame);
      const { before } = drag;
      drag = null;
      pull(before, []);
      draw();
      return true;
    }
    const b = handleOf(e);
    if (!b) return false;
    if (e.key === 'Enter') {
      e.preventDefault();
      save();
      return true;
    }
    const upDown = /^Arrow(?:Up|Down)$/.test(e.key);
    if (!/^Arrow/.test(e.key)) return false;
    e.preventDefault();
    if (drag || (b.dataset.side !== 'corner' && upDown !== b.classList.contains('y'))) return true;
    begin(b.dataset.kind, b.dataset.side);
    if (!drag) return true;
    const sign = /Down|Right/.test(e.key) ? 1 : -1;
    // A class moves by one of its steps.
    apply(drag.parts.map((p) => (UP_DOWN.test(p.side) === upDown ? sign * Math.sign(p.by) * (e.shiftKey ? 10 : 1) * (source(drag.kind, p.side).step || 1) : 0)), e.altKey);
    const done = drag;
    drag = null;
    ended(done, done.shape === shape(), true);
    draw();
    return true;
  }

  return { show: (element) => {
    el = element;
    draw();
  }, hide, key, dragging: () => !!drag };
}
