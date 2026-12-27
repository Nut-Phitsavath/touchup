// Finds where on-page text sits in a project's translation files: match the words, then confirm with the key the element's code names.
// Pure logic, no vscode import, so translations.test.js runs under plain node.

const TOKEN = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`|[\w$]+|[^\s\w$]/g;
const ESCAPES = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '' };
const unescape = (s) =>
  s.replace(/\\(?:u\{([\da-f]{1,6})\}|u([\da-f]{4})|x([\da-f]{2})|([\s\S]))/gi, (_, a, b, c, d) => (d === undefined ? String.fromCodePoint(Math.min(parseInt(a || b || c, 16), 0x10ffff)) : ESCAPES[d] ?? d));
const isString = (t) => /^["'`]/.test(t) && t.length > 1;
const CLOSES = { '}': '{', ']': '[', ')': '(' };

// The strings of a JS, TS or JSON file that are the whole value of an object key or a list item, as
// { value, root, path, line, column, length }. root is the variable they sit in; the position is inside the quotes.
function readStrings(source) {
  const tokens = [...source.matchAll(TOKEN)].filter((m) => !/^\/[/*]/.test(m[0]));
  const lineStarts = [0];
  for (let i = source.indexOf('\n'); i >= 0; i = source.indexOf('\n', i + 1)) lineStarts.push(i + 1);
  let line = 0;
  const found = [];
  const stack = [];
  let root = '';
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i][0];
    const prev = tokens[i - 1]?.[0];
    const next = tokens[i + 1]?.[0];
    const top = stack[stack.length - 1];
    if (t === '{' || t === '[' || t === '(') {
      // Only a value has a key: the braces of a function body or a second argument must not take the last one.
      const keyed = top && (top.open === '[' || (top.open === '{' && prev === ':') || (top.open === '(' && prev === '('));
      const path = !top ? [] : top.open === '[' ? [...top.path, String(top.index)] : keyed && top.key !== undefined ? [...top.path, top.key] : top.path;
      if (prev === '=') root = /(?:const|let|var)\s+([\w$]+)[^=;]*=\s*$/.exec(source.slice(Math.max(0, tokens[i].index - 200), tokens[i].index))?.[1] || '';
      else if (!stack.length) root = '';
      stack.push({ open: t, path: prev === '=' ? [] : path, index: 0, key: undefined });
    } else if (CLOSES[t]) {
      // Unbalanced code (JSX text, a regex) closes back to its own opener, or is ignored.
      const at = stack.findLastIndex((s) => s.open === CLOSES[t]);
      if (at >= 0) stack.length = at;
    } else if (top && t === ',') {
      top.index++;
      top.key = undefined;
    } else if (top?.open === '{' && next === ':' && (prev === '{' || prev === ',') && (isString(t) || /^[\w$]+$/.test(t))) {
      top.key = isString(t) ? unescape(t.slice(1, -1)) : t;
    } else if (top && isString(t) && /^(?:[,}\]]|as|satisfies)$/.test(next || '')) {
      const inList = top.open === '[' && (prev === '[' || prev === ',');
      if (!inList && !(top.open === '{' && prev === ':' && top.key !== undefined && isKeyColon(tokens, i))) continue;
      const start = tokens[i].index + 1;
      while (lineStarts[line + 1] <= start) line++;
      found.push({ value: unescape(t.slice(1, -1)), root, path: [...top.path, inList ? String(top.index) : top.key], line: line + 1, column: start - lineStarts[line] + 1, length: t.length - 2 });
    }
  }
  return found;
}

// The colon before token i belongs to a key, not to a ternary.
const isKeyColon = (tokens, i) => /^[{,]$/.test(tokens[i - 3]?.[0] || '');

// The JSX of the element at a position (1-based), from its < to its end, so a neighbour's keys don't count.
function elementCode(source, line, column) {
  const lines = source.split('\n');
  const lineStart = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
  let start = lineStart + column - 1;
  if (source[start] !== '<') {
    const before = source.lastIndexOf('<', start);
    start = before >= lineStart ? before : source.indexOf('<', start);
  }
  const tag = start >= 0 && /^<([\w$.:-]*)/.exec(source.slice(start, start + 100))?.[1];
  // Not JSX where it should be, as in a stale build: the lines around it are the best there is.
  if (typeof tag !== 'string') return lines.slice(line - 1, line + 9).join('\n');
  // Where the tag that opens at `from` ends. A > in quotes or in braces is code.
  const tagEnd = (from) => {
    let depth = 0;
    const re = /"[^"]*"|'[^'\n]*'|`[^`]*`|[{}>]/g;
    re.lastIndex = from;
    for (let m; (m = re.exec(source)); ) {
      if (m[0] === '{') depth++;
      else if (m[0] === '}') depth--;
      else if (m[0] === '>' && depth === 0) return m.index + 1;
    }
    return source.length;
  };
  let end = tagEnd(start);
  if (source[end - 2] === '/') return source.slice(start, end);
  const name = tag.replace(/[.$]/g, '\\$&');
  const same = new RegExp(`<(/?)${name}(?![\\w$.:-])`, 'g');
  same.lastIndex = end;
  let depth = 1;
  for (let m; (m = same.exec(source)); ) {
    end = tagEnd(m.index);
    same.lastIndex = end;
    if (m[1]) depth--;
    else if (source[end - 2] !== '/') depth++;
    if (!depth) break;
  }
  return source.slice(start, end);
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
const isLanguage = (s) => /^[a-z]{2}(?:[-_][a-z]{2,4})?$/i.test(s) && !!languageNames.of(s.slice(0, 2).toLowerCase());
const isIndex = (s) => /^\d+$/.test(s);

// Adds to each string its language, its key without that language, and a group shared with the same key in other languages.
function withLanguages({ path, rel, strings }) {
  const nested = new Set(strings.filter((s) => s.path.length > 1 && isLanguage(s.path[0])).map((s) => `${s.root}\0${s.path[0]}`));
  const rootLanguages = (root) => [...nested].filter((n) => n.startsWith(`${root}\0`)).length;
  const severalAt = new Set([...new Set(strings.map((s) => s.root))].filter((root) => rootLanguages(root) > 1));
  // Without the extension: "ts" is also the code for Tsonga.
  const parts = rel.replace(/\.\w+$/, '').split(/[\\/.]/);
  const inFile = parts.findLastIndex(isLanguage);

  // Lists count as [en, lo] pairs only where an object holds nothing but lists of one length, three or more of them.
  const lists = new Map();
  for (const s of strings) {
    if (s.path.length < 2 || !isIndex(s.path.at(-1))) continue;
    const list = s.path.slice(0, -1);
    const parent = `${s.root}\0${list.slice(0, -1).join('\0')}`;
    if (!lists.has(parent)) lists.set(parent, new Map());
    const sizes = lists.get(parent);
    sizes.set(list.at(-1), (sizes.get(list.at(-1)) || 0) + 1);
  }
  const isPair = (s) => {
    const sizes = lists.get(`${s.root}\0${s.path.slice(0, -2).join('\0')}`);
    return sizes?.size >= 3 && new Set(sizes.values()).size === 1 && !isIndex(s.path.at(-2));
  };

  return strings.map((s) => {
    let language = '';
    let key = s.path;
    let { root } = s;
    let where = rel;
    if (severalAt.has(s.root) && s.path.length > 1 && isLanguage(s.path[0])) {
      language = s.path[0];
      key = s.path.slice(1);
    } else if (inFile >= 0) {
      language = parts[inFile];
      where = parts.map((p, i) => (i === inFile ? '*' : p)).join('/');
      if (isLanguage(root)) root = '*';
    } else if (isLanguage(root)) {
      language = root;
      root = '*';
    } else if (s.path.length > 1 && isLanguage(s.path.at(-1))) {
      language = s.path.at(-1);
      key = s.path.slice(0, -1);
    } else if (s.path.length > 1 && isIndex(s.path.at(-1)) && isPair(s)) {
      language = s.path.at(-1);
      key = s.path.slice(0, -1);
    }
    return { ...s, file: path, language, key, group: [where, root, ...key].join('\0') };
  });
}

const spaced = (s) => s.replace(/\s+/g, ' ').trim();
const SLOT = /\$?\{\{?[^{}]*\}\}?/;

// 2 when the words are the same, 1 when they are once {slots} stand for anything, else 0.
function matchText(value, text) {
  const own = spaced(value);
  if (own === text) return 2;
  const fixed = own.split(SLOT);
  if (fixed.length < 2 || !/\p{L}/u.test(fixed.join(''))) return 0;
  const last = fixed.pop();
  const first = fixed.shift();
  if (text.length < first.length + last.length || !text.startsWith(first) || !text.endsWith(last)) return 0;
  let at = first.length;
  for (const part of fixed) {
    at = text.indexOf(part, at);
    if (at < 0) return 0;
    at += part.length;
  }
  return at <= text.length - last.length ? 1 : 0;
}

// How many of a key's last parts the code names: t.cancel, t("cancel"), t["cancel"], t("dialog.cancel"), i18nKey="cancel".
function keyNamed(key, codes) {
  const names = key.filter((k) => !isIndex(k)).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  for (let n = names.length; n > 0; n--) {
    const re = new RegExp(`(?:\\.|(?:[(\\[]|i18nKey=\\{?)\\s*["'\`](?:[\\w-]+[.:])*)${names.slice(-n).join('(?:\\??\\.|:|["\'`]\\]\\[["\'`])')}(?![\\w$-])`);
    if (codes.some((c) => re.test(c))) return n;
  }
  return 0;
}

// files: [{ path, rel, strings }]. codes: the JSX of the element and of the call sites that passed its text in.
// certain: exactly one key is confirmed. The hits are then that key's languages; otherwise every string that could be it.
function lookupTranslation(files, text, codes) {
  const wanted = spaced(text);
  if (!wanted) return { certain: false, hits: [] };
  const groups = new Map();
  const matched = [];
  for (const file of files) {
    // Languages can sit in separate files, so every file is grouped, but only once.
    file.entries ||= withLanguages(file);
    for (const entry of file.entries) {
      if (!groups.has(entry.group)) groups.set(entry.group, []);
      groups.get(entry.group).push(entry);
      const match = matchText(entry.value, wanted);
      if (match) matched.push({ entry, match });
    }
  }
  const translated = (e) => e.language && groups.get(e.group).some((o) => o.language && o.language !== e.language);
  for (const m of matched) m.named = keyNamed(m.entry.key, codes);
  const best = Math.max(0, ...matched.map((m) => m.named));
  const confirmed = (m) => best > 0 && m.named === best;
  const kept = matched.filter((m) => confirmed(m) || translated(m.entry)).sort((a, b) => confirmed(b) - confirmed(a) || b.match - a.match);
  const hit = (e, matches) => ({ key: e.key.join('.'), value: e.value, file: e.file, line: e.line, column: e.column, length: e.length, language: e.language, matches });
  const confirmedGroups = new Set(kept.filter(confirmed).map((m) => m.entry.group));
  if (confirmedGroups.size !== 1) return { certain: false, hits: kept.map((m) => hit(m.entry, true)) };
  const all = groups.get([...confirmedGroups][0]);
  const isMatch = (e) => kept.some((m) => m.entry === e);
  return { certain: true, hits: [...all.filter(isMatch).map((e) => hit(e, true)), ...all.filter((e) => !isMatch(e)).map((e) => hit(e, false))] };
}

module.exports = { readStrings, elementCode, lookupTranslation };
