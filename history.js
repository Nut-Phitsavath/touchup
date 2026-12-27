// The changes saved from the page, each of which can be undone on its own. Pure functions: the extension reads and writes the files.
const { applyEdits } = require('./edits');

const LINE = /\S.*\S|\S/g; // without the space around it, so a file laid out anew has the same lines
const PART = '[\\p{L}\\p{M}\\p{N}_.%#-]';
const WORD = new RegExp(`${PART}+|\\S`, 'gu');
const GLUED = new RegExp(`^${PART}{2}$`, 'u');
const MOST_CELLS = 4e6; // of the comparison table: about 2000 changed lines against 2000

const pieces = (text, start, end, kind) => [...text.slice(start, end).matchAll(kind)].map((m) => ({ at: start + m.index, text: m[0] }));

// The pieces two lists have in common, in order, as pairs of indexes.
function common(a, b) {
  const pairs = [];
  let start = 0;
  while (start < a.length && start < b.length && a[start].text === b[start].text) pairs.push([start, start++]);
  let [endA, endB] = [a.length, b.length];
  const tail = [];
  while (endA > start && endB > start && a[endA - 1].text === b[endB - 1].text) tail.unshift([--endA, --endB]);
  const [rows, cols] = [endA - start, endB - start];
  if (rows && cols && rows * cols <= MOST_CELLS) {
    const width = cols + 1;
    const longest = new Uint32Array((rows + 1) * width);
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        longest[i * width + j] = a[start + i].text === b[start + j].text
          ? longest[(i + 1) * width + j + 1] + 1
          : Math.max(longest[(i + 1) * width + j], longest[i * width + j + 1]);
      }
    }
    for (let i = 0, j = 0; i < rows && j < cols;) {
      if (a[start + i].text === b[start + j].text) pairs.push([start + i++, start + j++]);
      else if (longest[(i + 1) * width + j] >= longest[i * width + j + 1]) i++;
      else j++;
    }
  }
  return [...pairs, ...tail];
}

// Where each character of `from` is in `to` (-1: gone), and the stretches that differ.
function align(from, to) {
  const map = new Int32Array(from.length).fill(-1);
  const stretches = [];
  const keep = (a, b) => { for (let k = 0; k < a.text.length; k++) map[a.at + k] = b.at + k; };
  const [a, b] = [pieces(from, 0, from.length, LINE), pieces(to, 0, to.length, LINE)];
  let [i, j] = [0, 0];
  for (const [nextI, nextJ] of [...common(a, b), [a.length, b.length]]) {
    if (nextI > i && nextJ > j) {
      const [lastA, lastB] = [a[nextI - 1], b[nextJ - 1]];
      const s = { from: [a[i].at, lastA.at + lastA.text.length], to: [b[j].at, lastB.at + lastB.text.length] };
      stretches.push(s);
      const [wordsA, wordsB] = [pieces(from, ...s.from, WORD), pieces(to, ...s.to, WORD)];
      for (const [x, y] of common(wordsA, wordsB)) keep(wordsA[x], wordsB[y]);
    }
    if (nextI < a.length) keep(a[nextI], b[nextJ]);
    [i, j] = [nextI + 1, nextJ + 1];
  }
  return { map, stretches };
}

const isSpace = (c) => c !== undefined && /\s/.test(c);
const squeeze = (s) => s.replace(/\s+/g, '');
// Where a text stands on its own, so .5px is not found in 0.5px.
function finds(text, part) {
  const glued = (a, b) => GLUED.test(text.slice(a, b));
  const found = [];
  for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1)) {
    if (!(at && glued(at - 1, at + 1)) && !glued(at + part.length - 1, at + part.length + 1)) found.push(at);
  }
  return found;
}
function before(text, at) { do at--; while (isSpace(text[at])); return at; }
function after(text, at) { while (isSpace(text[at])) at++; return at; }

// The same ranges in the text of now, or null for one whose own text was changed.
// formatted: only a formatter came between, so a word that moved within its stretch is still ours.
function follow(ranges, from, to, formatted = false) {
  if (from === to) return ranges.map((r) => ({ ...r }));
  const { map, stretches } = align(from, to);
  const place = (at) => (at < 0 ? -1 : at >= from.length ? to.length : map[at]);
  const gone = (at) => at >= 0 && at < from.length && map[at] < 0;
  return ranges.map(({ start, end }) => {
    const own = from.slice(start, end);
    const text = own.trim();
    if (!text) {
      // Nothing of its own to look for: it stays next to its neighbour.
      const [left, right] = [before(from, start), after(from, end)];
      const touches = left === start - 1;
      let at;
      if (!gone(left) && (touches || gone(right))) at = Math.min(place(left) + start - left, after(to, place(left) + 1));
      else if (!gone(right)) at = Math.max(place(right) - (right - end), before(to, place(right)) + 1);
      else return null;
      return { start: at, end: at + (to.startsWith(own, at) ? own.length : 0) };
    }
    const first = start + own.indexOf(text);
    const last = first + text.length - 1;
    let [newFirst, newLast] = [map[first], map[last]];
    const whole = newFirst >= 0 && newLast >= 0 && squeeze(to.slice(newFirst, newLast + 1)) === squeeze(text);
    // The same word can stand in many places: one of its neighbours has to be there as well.
    const [left, right] = [before(from, first), after(from, last + 1)];
    const known = whole && ((!gone(left) && place(left) === before(to, newFirst)) || (!gone(right) && place(right) === after(to, newLast + 1)));
    if (!known && !(formatted && whole)) {
      const s = formatted && stretches.find((x) => x.from[0] <= first && last < x.from[1]);
      const found = s && finds(to.slice(...s.to), text);
      if (!s || found.length !== 1 || finds(from.slice(...s.from), text).length !== 1) return null;
      newFirst = s.to[0] + found[0];
      newLast = newFirst + text.length - 1;
    }
    // The space it brought along goes with it, also when that is written differently now.
    const space = (had, has, neighbour) => (isSpace(neighbour) ? Math.min(had, has) : had && has);
    return {
      start: newFirst - space(first - start, newFirst - 1 - before(to, newFirst), from[start - 1]),
      end: newLast + 1 + space(end - 1 - last, after(to, newLast + 1) - newLast - 1, from[end]),
    };
  });
}

// Takes ranges along through one edit. The edit's own part gets the new text's place.
function shift(parts, own, edit, holds) {
  const [from, to] = [edit.offset, edit.offset + edit.old.length];
  const grown = edit.text.length - edit.old.length;
  const over = [];
  for (const p of parts) {
    if (p === own) continue;
    const held = holds.get(p);
    holds.delete(p);
    const nothing = from === to && p.start === from && p.end === from;
    if (held) Object.assign(p, { start: from + held.start, end: from + held.end });
    else if (nothing ? !p.after.has(own) : p.end <= from) { if (p.end === from) own.after.add(p); }
    else if (p.start >= to) {
      if (p.start === to) p.after.add(own); // so they come back in this order when neither has any text left
      Object.assign(p, { start: p.start + grown, end: p.end + grown });
    } else {
      over.push(p);
      if (p.start <= from && p.end >= to) p.end += grown;
      else {
        holds.set(p, { start: p.start - from, end: p.end - from });
        Object.assign(p, { start: from, end: from + edit.text.length });
      }
    }
  }
  Object.assign(own, { start: from, end: from + edit.text.length });
  return over;
}

const newPart = (e) => ({ start: e.offset, end: e.offset + e.old.length, old: e.old, text: e.text, after: new Set(), holds: new Map() });

function createHistory({ limit = 200 } = {}) {
  let changes = []; // oldest first: { id, what, files: [{ file, text, parts }], undone, over }
  let undone = []; // what redo brings back, last one last
  let count = 0;

  const of = (file) => changes.flatMap((c) => c.files.filter((f) => f.file === file).map((f) => ({ change: c, f })));

  // Brings every change's places to the text of now. One whose own text was changed keeps the text it was last
  // found in, and is found again once that is back.
  function sync(file, text, formatted) {
    for (const [from, list] of Map.groupBy(of(file).filter(({ f }) => f.text !== text), ({ f }) => f.text)) {
      const places = follow(list.flatMap(({ f }) => f.parts), from, text, formatted);
      for (const { f } of list) {
        const mine = places.splice(0, f.parts.length);
        if (mine.includes(null)) continue;
        f.parts.forEach((p, i) => Object.assign(p, mine[i]));
        f.text = text;
      }
    }
  }

  // The file went from `text` to what it is now by these edits of one change, and maybe a formatter.
  function moved(change, f, edits, text, now) {
    sync(f.file, text);
    const others = of(f.file).filter((o) => o.f.text === text);
    const owner = new Map(others.flatMap((o) => o.f.parts.map((p) => [p, o.change])));
    const parts = [...owner.keys()];
    // The same order as applyEdits: from the end of the file to its start.
    for (const { part, edit } of f.parts.map((part, i) => ({ part, edit: edits[i] })).sort((a, b) => b.edit.offset - a.edit.offset)) {
      for (const p of shift(parts, part, edit, part.holds)) {
        if (!change.undone && !owner.get(p).undone && owner.get(p) !== change) change.over.add(owner.get(p));
      }
    }
    const applied = applyEdits(text, edits);
    for (const o of others) o.f.text = applied;
    sync(f.file, now, true);
  }

  // What has to be written to turn a change around, or why it can't be.
  function plan(change, read) {
    const files = [];
    for (const f of change.files) {
      const text = read(f.file);
      if (text === undefined) return { changed: f.file };
      sync(f.file, text);
      if (f.text !== text) return { changed: f.file };
      files.push({
        file: f.file,
        edits: f.parts.map((p) => {
          const old = text.slice(p.start, p.end);
          if (!change.undone && !p.old && p.text.startsWith(';') && !/^\s*(?:[;}]|$)/.test(text.slice(p.end))) return { offset: p.start, old, text: ';' }; // it closed the line before, and another one follows
          return { offset: p.start, old, text: change.undone ? p.text : p.old };
        }),
      });
    }
    return { id: change.id, files };
  }

  const later = (change) => changes.findLast((c) => !c.undone && c.over.has(change));

  return {
    // files: [{ file, before, after, edits }], with offsets in `before`; `after` is the file once it was saved.
    record({ files, what }) {
      const change = { id: `u${++count}`, what, undone: false, over: new Set(), files: [] };
      changes = changes.filter((c) => !c.undone);
      undone = [];
      changes.push(change);
      for (const { file, before: text, after: now, edits } of files) {
        const list = stillThere(edits, text, now) ? edits : [difference(text, now)];
        const f = { file, text, parts: list.map(newPart) };
        change.files.push(f);
        moved(change, f, list, text, now);
      }
      if (changes.length > limit) changes.shift();
      return change.id;
    },
    undo(id, read) {
      const change = changes.find((c) => c.id === id && !c.undone);
      if (!change) return {};
      const blocked = later(change);
      return blocked ? { blocked: blocked.id } : plan(change, read);
    },
    redo: (read) => (undone.length ? plan(undone.at(-1), read) : {}),
    // Once the files of an undo or redo are written.
    settle({ id, files }, read) {
      const change = changes.find((c) => c.id === id);
      change.undone = !change.undone;
      if (change.undone) undone.push(change);
      else undone.pop();
      for (const { file, edits } of files) {
        const f = change.files.find((x) => x.file === file);
        moved(change, f, edits, f.text, read(file));
      }
    },
    // Newest first. With `read`, the places are those in the files of now.
    list(read) {
      if (read) for (const file of this.files()) { const text = read(file); if (text !== undefined) sync(file, text); }
      return changes.filter((c) => !c.undone).reverse().map((c) => ({
        id: c.id,
        what: c.what,
        files: c.files.map((f) => ({ file: f.file, offset: f.parts[0].start })),
        blocked: Boolean(later(c)),
      }));
    },
    canRedo: () => undone.length > 0,
    files: () => [...new Set(changes.flatMap((c) => c.files.map((f) => f.file)))],
    forget(file) {
      for (const c of changes) c.files = c.files.filter((f) => f.file !== file);
      changes = changes.filter((c) => c.files.length);
      undone = undone.filter((c) => c.files.length);
    },
  };
}

// Whether what was written can still be told apart once the file was saved. A formatter may have rewritten it (.5px to 0.5px).
function stillThere(edits, text, now) {
  const parts = edits.map(newPart);
  for (const { part, edit } of parts.map((part, i) => ({ part, edit: edits[i] })).sort((a, b) => b.edit.offset - a.edit.offset)) shift(parts, part, edit, part.holds);
  return !follow(parts, applyEdits(text, edits), now, true).includes(null);
}

// Everything between the first and the last character that differ, as one edit.
function difference(from, to) {
  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) start++;
  let end = 0;
  while (end < Math.min(from.length, to.length) - start && from.at(-1 - end) === to.at(-1 - end)) end++;
  return { offset: start, old: from.slice(start, from.length - end), text: to.slice(start, to.length - end) };
}

const COLOUR = /^(?:color|fill|stroke|.*-color|background)$/;
const SIZE = /^(?:min-|max-)?(?:width|height|inline-size|block-size)$/;
const ALIGN = /^(?:align|justify|place)-|^text-align$/;

// What a change is called in the first line.
function nameOf({ kind, prop = '', to }) {
  if (kind === 'words') return 'text';
  if (ALIGN.test(prop) || (prop.startsWith('margin') && /\bauto$/.test(to)) || /^(?:w-)?fit(?:-content)?$/.test(to)) return 'alignment';
  if (/^(?:padding|margin)/.test(prop)) return prop.split('-')[0];
  if (/^(?:row-|column-)?gap$/.test(prop)) return 'gap';
  if (SIZE.test(prop)) return 'size';
  if (COLOUR.test(prop)) return 'colour';
  if (/^border-.*radius$/.test(prop)) return 'border-radius';
  return prop || 'styles';
}

function lineFor({ kind, prop, name, from, to }) {
  const short = (s) => { const one = s.replace(/\s+/g, ' ').trim(); return one.length > 60 ? `${one.slice(0, 57)}...` : one; };
  if (kind === 'words') return `- "${short(from)}" to "${short(to)}"`;
  const what = kind === 'class' ? '' : `${prop} `;
  const did = !from ? `add ${kind === 'class' ? '' : `${prop}: `}${short(to)}` : !to ? `remove ${what}${short(from)}` : `${what}${short(from)} to ${short(to)}`;
  return `- ${name ? `${name}: ` : ''}${did}`;
}

// changes: what `record` was given, oldest first, each with its file. Put together by rule: it knows what changed, not why.
function commitMessage(changes) {
  const net = [];
  for (const c of changes) {
    const same = net.findLast((n) => n.file === c.file && n.name === c.name && n.kind === c.kind && n.prop === c.prop && n.to === c.from);
    if (same) same.to = c.to;
    else net.push({ ...c });
  }
  const list = net.filter((c) => c.from !== c.to);
  const files = [...new Set(list.map((c) => c.file))];
  const names = [...new Set(list.map(nameOf))];
  const join = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0]);
  const styles = names.includes('text') ? (names.length > 1 ? 'styles and text' : 'text') : 'styles';
  const count = `${files.length} file${files.length > 1 ? 's' : ''}`;
  const file = files.length > 1 ? count : files[0]?.split(/[\\/]/).pop();
  const first = [names.length <= 3 && join(names), styles].filter(Boolean).map((n) => `Change ${n} in ${file}`).find((l) => l.length <= 72) || `Change ${styles} in ${count}`;
  return list.length > 1 ? `${first}\n\n${[...new Set(list.map(lineFor))].join('\n')}` : first;
}

module.exports = { createHistory, follow, commitMessage };
