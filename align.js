// Aligning a block: which property moves it depends on the layout it is in, so each way is measured before one is taken.

const isFlex = (style) => /flex$/.test(style.display);
// Words, with nothing but inline parts between them.
function holdsText(el, style) {
  return !isFlex(style) && !/grid$/.test(style.display) && !!el.textContent.trim() && [...el.children].every((c) => /^(?:inline|none|contents)/.test(getComputedStyle(c).display));
}

// The ways to put a block at the 'start', 'center' or 'end' of its place, along 'x' or 'y', in the order to try them:
// css: the values. classes: the same in Tailwind. family: the classes of all three places. clear: margins that must not be auto.
// uneven: the edges of the lines may differ after it, as in centred text.
function alignOptions(el, axis, place) {
  const x = axis === 'x';
  const own = getComputedStyle(el);
  const around = el.parentElement ? getComputedStyle(el.parentElement) : own;
  const other = { start: 'end', center: 'center', end: 'start' };
  const from = (turned) => (turned ? other[place] : place);
  const rtl = (style) => x && style.direction === 'rtl';
  const named = (prefix) => ['start', 'center', 'end'].map((p) => `${prefix}-${p}`);
  const flexed = (p) => (p === 'center' ? p : `flex-${p}`);
  const options = [];

  if (x && holdsText(el, own)) {
    const side = { start: 'left', center: 'center', end: 'right' }[place];
    options.push({ css: { 'text-align': side }, classes: [`text-${side}`], family: ['text-left', 'text-center', 'text-right'], uneven: true });
  }
  if (isFlex(own) && own.flexDirection.startsWith('row') === x) {
    const p = from(rtl(own) !== own.flexDirection.endsWith('reverse'));
    options.push({ css: { 'justify-content': flexed(p) }, classes: [`justify-${p}`], family: named('justify') });
  }
  const p = from(rtl(around));
  const inRow = isFlex(around) && around.flexDirection.startsWith('row');
  if (/grid$/.test(around.display)) {
    options.push(x ? { css: { 'justify-self': p }, classes: [`justify-self-${p}`], family: named('justify-self') } : { css: { 'align-self': p }, classes: [`self-${p}`], family: named('self') });
  } else if (isFlex(around) && inRow !== x) {
    options.push({ css: { 'align-self': flexed(p) }, classes: [`self-${p}`], family: named('self') });
  } else if (isFlex(around) || x) {
    const [before, after] = x ? ['left', 'right'] : ['top', 'bottom'];
    const auto = place === 'center' ? [before, after] : [place === 'end' ? before : after];
    const short = { left: 'ml', right: 'mr', top: 'mt', bottom: 'mb' };
    const margins = {
      css: Object.fromEntries(auto.map((side) => [`margin-${side}`, 'auto'])),
      clear: [before, after].filter((side) => !auto.includes(side)),
      classes: [place === 'center' ? `m${axis}-auto` : `${short[auto[0]]}-auto`],
      family: [`m${axis}-auto`, `${short[before]}-auto`, `${short[after]}-auto`],
    };
    options.push(margins);
    // A plain block fills its line, so there is only room once it is as wide as what is in it.
    if (!isFlex(around)) options.push({ ...margins, css: { width: 'fit-content', ...margins.css }, classes: ['w-fit', ...margins.classes], family: ['w-fit', ...margins.family] });
  }
  return options;
}

// Tries one way on the elements and puts the page back: 'moved', 'same', or 'ragged' when what was in line no longer is.
function moves(els, axis, { css, clear = [], uneven }) {
  const edge = axis === 'x' ? 'left' : 'top';
  const boxes = (e) => {
    const parts = [...e.childNodes].flatMap((n) => {
      if (n.nodeType === Node.ELEMENT_NODE) return [n.getBoundingClientRect()];
      if (n.nodeType !== Node.TEXT_NODE || !n.data.trim()) return [];
      const g = document.createRange();
      g.selectNodeContents(n);
      return [g.getBoundingClientRect()];
    });
    return { self: e.getBoundingClientRect(), parts };
  };
  const near = (a, b) => Math.abs(a - b) <= 1;
  const [left, top] = [scrollX, scrollY];
  const before = els.map(boxes);
  const was = els.map((e) => e.getAttribute('style'));
  const put = (e, values) => Object.entries(values).forEach(([prop, value]) => e.style.setProperty(prop, value, 'important'));
  for (const e of els) put(e, { transition: 'none', ...css, ...Object.fromEntries(clear.map((side) => [`margin-${side}`, '0'])) });
  const after = els.map(boxes);
  els.forEach((e, i) => {
    e.setAttribute('style', was[i] || '');
    // Measured once more without a transition, or going back would be one.
    put(e, { transition: 'none' });
  });
  els.forEach((e) => e.getBoundingClientRect());
  els.forEach((e, i) => (was[i] === null ? e.removeAttribute('style') : e.setAttribute('style', was[i])));
  if (scrollX !== left || scrollY !== top) scrollTo({ left, top, behavior: 'instant' });

  const lists = els.map((_, i) => [before[i].parts, after[i].parts]);
  // The elements themselves are a list too, for each parent.
  for (const parent of new Set(els.map((e) => e.parentNode))) {
    const mine = els.map((e, i) => i).filter((i) => els[i].parentNode === parent);
    lists.push([mine.map((i) => before[i].self), mine.map((i) => after[i].self)]);
  }
  const moved = lists.some(([a, b]) => a.some((r, i) => !near(r.left, b[i].left) || !near(r.top, b[i].top)));
  if (!moved) return 'same';
  const ragged = !uneven && lists.some(([a, b]) => a.some((r, i) => a.some((q, j) => j > i && near(r[edge], q[edge]) && !near(b[i][edge], b[j][edge]))));
  return ragged ? 'ragged' : 'moved';
}
