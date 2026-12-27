// Pure logic, no vscode import, so core.test.js can run under plain node.
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

function isAllowedOrigin(origin) {
  try {
    const u = new URL(origin);
    return (u.protocol === 'http:' || u.protocol === 'https:') && LOOPBACK.has(u.hostname);
  } catch {
    return false;
  }
}

function isAllowedHost(host) {
  if (!host) return false;
  return LOOPBACK.has(host.replace(/:\d+$/, ''));
}

const clip = (v, max) => {
  if (typeof v !== 'string') return '';
  return v.length > max ? v.slice(0, max) + '\n... truncated' : v;
};
const oneLine = (v, max) => clip(v, max).replace(/\s+/g, ' ').trim();

function parsePick(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.selector !== 'string' || !raw.selector) {
    throw new Error('invalid pick');
  }
  return {
    url: oneLine(raw.url, 500),
    selector: oneLine(raw.selector, 1000),
    tag: oneLine(raw.tag, 40),
    components: (Array.isArray(raw.components) ? raw.components : []).filter((c) => typeof c === 'string').slice(0, 8).map((c) => oneLine(c, 80)),
    source: oneLine(raw.source, 300),
    // Only used to find the text in the source for Alt+click; it is never sent to Claude.
    text: oneLine(raw.text, 1500),
    // On a page without a framework: which of the texts that read the same it is.
    place: Number.isInteger(raw.place?.nth) && Number.isInteger(raw.place.total) ? { nth: raw.place.nth, total: raw.place.total } : null,
    // Only used to tell which class strings in the code end up on the element.
    classes: oneLine(raw.classes, 2000),
    stack: typeof raw.stack === 'string' ? raw.stack.slice(0, 4000) : '',
    owners: (Array.isArray(raw.owners) ? raw.owners : [])
      .filter((o) => o && typeof o.name === 'string' && typeof o.stack === 'string')
      .slice(0, 3)
      .map((o) => ({ name: oneLine(o.name, 80), stack: o.stack.slice(0, 4000), hasText: o.hasText === true })),
    rules: (Array.isArray(raw.rules) ? raw.rules : [])
      .filter((r) => r && typeof r.file === 'string' && typeof r.selector === 'string')
      .slice(0, 5)
      .map((r) => ({ file: oneLine(r.file, 500), selector: oneLine(r.selector, 300), shared: r.shared === true })),
    // Every rule that styles the element, strongest first, for the box. nth of total: which of the rules with this selector it is.
    cascade: (Array.isArray(raw.cascade) ? raw.cascade : [])
      .filter((r) => r && typeof r.file === 'string' && typeof r.selector === 'string' && Number.isInteger(r.nth) && Number.isInteger(r.total))
      .slice(0, 40)
      .map((r) => ({ file: oneLine(r.file, 500), selector: oneLine(r.selector, 1000), nth: r.nth, total: r.total })),
  };
}

// What a click sends: the marked elements, what the user typed about them, and the values tried in the box.
function parsePicks(raw) {
  if (!Array.isArray(raw?.picks) || !raw.picks.length) throw new Error('invalid pick');
  // A change that makes no sense is left out: the note is worth sending without it.
  const changes = (Array.isArray(raw.changes) ? raw.changes : []).filter((c) => /^s\d+$/.test(c?.spot) && typeof c.value === 'string').slice(0, 40);
  return { note: oneLine(raw.note, 1000), changes: changes.map((c) => ({ spot: c.spot, value: oneLine(c.value, 200) })), picks: raw.picks.slice(0, 10).map(parsePick) };
}

// What the box saves: new values for places the extension gave out itself. A page never names a file.
function parseSave(raw) {
  const edits = raw?.edits;
  const ok = Array.isArray(edits) && edits.length && edits.length <= 40
    && edits.every((e) => /^s\d+$/.test(e?.spot) && typeof e.value === 'string' && e.value.length <= 2000 && (e.prop === undefined || /^[a-z-]{1,40}$/.test(e.prop)))
    && (raw.name === undefined || (typeof raw.name === 'string' && raw.name.length <= 80 && !/[\r\n]/.test(raw.name)));
  if (!ok) throw new Error('invalid save');
  return { edits: edits.map(({ spot, value, prop, off }) => ({ spot, value: off === true ? '' : value, ...(prop && { prop }), ...(off === true && { off }) })), ...(raw.name && { name: raw.name }) };
}

function parseUndo(raw) {
  if (!/^u\d+$/.test(raw?.undo)) throw new Error('invalid undo');
  return { undo: raw.undo };
}

// A note about the page itself.
function parseTell(raw) {
  const [note, url] = [oneLine(raw?.note, 1000), oneLine(raw?.url, 500)];
  if (!note || !isAllowedOrigin(url)) throw new Error('invalid note');
  return { note, url };
}

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Commas inside parentheses, as in :is(a, b), don't separate selectors.
const selectorList = (s) => s.split(/,(?![^(]*\))/).map((part) => part.trim());

// The browser respaces selectors and quotes attribute values, so both sides are compared in one form, in any order.
const selectorKey = (list) =>
  list
    .map((s) => s.replace(/=\s*(["'])(.*?)\1/g, '=$2').replace(/\s+/g, ' ').replace(/ ?([>+~,()]) ?/g, '$1').trim())
    .sort()
    .join();

const nestSelectors = (parents, list) => (parents.length ? parents.flatMap((p) => list.map((s) => (s.includes('&') ? s.replaceAll('&', p) : `${p} ${s}`))) : list);

const QUOTED = String.raw`"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|url\((?!\s*["'])[^)]*\)`;
const blank = (s) => s.replace(/[^\n]/g, ' ');

// Same length, so offsets still fit the file. A // inside a string or url() is not a comment.
const blankComments = (css) => css.replace(new RegExp(String.raw`${QUOTED}|/\*[\s\S]*?(?:\*/|$)|//[^\n]*`, 'g'), (m) => (m[0] === '/' ? blank(m) : m));

// The lines where a rule with exactly this selector starts in a stylesheet. Nested rules (CSS, Sass, Less) count
// as the full selector the browser reports: ".title" inside ".card" is ".card .title".
function findRuleLines(source, selector) {
  // In a .vue or .svelte file, everything outside <style> is blanked.
  const styles = /<style[\s>]/.test(source) ? source.replace(/(^|<\/style>)[\s\S]*?(<style[^>]*>|$)/g, blank) : source;
  const css = blankComments(styles);
  const wanted = selectorKey(selectorList(selector));
  const stack = [[]];
  const found = [];
  let start = 0;
  for (const m of css.matchAll(new RegExp(String.raw`${QUOTED}|[#@]\{[^}]*\}|[;{}]`, 'g'))) {
    if (!/^[;{}]$/.test(m[0])) continue;
    if (m[0] === '{') {
      const prelude = css.slice(start, m.index);
      const parents = stack[stack.length - 1];
      // @media and the like don't change what the rules inside them are nested in.
      const rule = prelude.trim().startsWith('@') ? parents : nestSelectors(parents, selectorList(prelude));
      if (rule !== parents && selectorKey(rule) === wanted) found.push(css.slice(0, start + prelude.search(/\S/)).split('\n').length);
      stack.push(rule);
    } else if (m[0] === '}' && stack.length > 1) stack.pop();
    start = m.index + 1;
  }
  return found;
}
const findRuleLine = (source, selector) => findRuleLines(source, selector)[0] || null;

const cleanLogLine = (v) => oneLine(v, 200);

// Asked from the extension, not the page: a page probing closed ports fills its console with errors.
async function chooseTarget(ownPort, ownFocusedAt, ports, probe) {
  let best = { port: ownPort, focusedAt: ownFocusedAt };
  const others = ports.filter((p) => p !== ownPort);
  const times = await Promise.all(others.map((p) => probe(p).catch(() => -1)));
  others.forEach((p, i) => {
    if (times[i] > best.focusedAt) best = { port: p, focusedAt: times[i] };
  });
  return best.port;
}

// The fallback when no exact line is known: finds where the component is declared, not the clicked element's line.
function findComponent(components, files) {
  for (const name of components) {
    // Names come from the page, so only plain identifiers may reach a RegExp.
    if (!/^[A-Za-z_]\w*$/.test(name)) continue;
    const declaration = new RegExp(`^[ \\t]*(?:export[ \\t]+)?(?:default[ \\t]+)?(?:async[ \\t]+)?(?:function|class|const|let|var)[ \\t]+${name}\\b`, 'm');
    const matches = [];
    for (const { path, text } of files) {
      const hit = declaration.exec(text);
      if (hit) matches.push({ path, line: text.slice(0, hit.index).split('\n').length });
    }
    if (matches.length) return { name, matches };
  }
  return null;
}

// Build folders can have any name (Next here writes to .next-editor), and their bundles declare the same components.
const isProjectSource = (relativePath) => !relativePath.split(/[\\/]/).some((part) => part.startsWith('.') || part.startsWith('dist-') || ['node_modules', 'dist', 'build', 'out'].includes(part));

// "src/App.svelte:12:5", "C:\app\Badge.jsx:3" or a bare "src/Card.vue" as the picker sends it, from React 18, Vue or Svelte.
function parseSource(source) {
  const m = /^(.+?)(?::(\d+)(?::(\d+))?)?$/.exec(source || '');
  return m ? { path: m[1], line: m[2] ? Number(m[2]) : null, column: Number(m[3] || 1) } : null;
}

// How a character of on-page text can be written in the source.
const WRITTEN = { '&': '(?:&amp;|&)', '<': '(?:&lt;|<)', '>': '(?:&gt;|>)', '"': '(?:&quot;|\\\\"|")', "'": "(?:&apos;|&#39;|\\\\'|')", '’': '(?:&rsquo;|’)' };
const SPACE = String.raw`(?:\s|&nbsp;|\{\s*(?:' '|" ")\s*\})+`;

// Only a whole literal counts: text between tags, a quoted string or a number in braces. "New" in <NewBadge> or a class name is code.
function literalPattern(text) {
  const written = text.trim().split(/\s+/).map((word) => word.replace(/[\s\S]/g, (c) => WRITTEN[c] || escapeRegExp(c))).join(SPACE);
  const forms = [
    String.raw`(?<=[>}]\s*)${written}(?=\s*[<{])`,
    String.raw`(?<!\b(?:class|className|aria-[\w-]+)=\{?["'${'`'}]\s*)(?<=(["'${'`'}])\s*)${written}(?=\s*\1)`,
    ...(/^[\d.]+$/.test(text) ? [String.raw`(?<=\{\s*)${written}(?=\s*\})`] : []),
  ];
  return new RegExp(forms.join('|'), 'g');
}

// Every place `text` is written in the source, as { offset, length }.
const findTexts = (source, text) => (text ? [...source.matchAll(literalPattern(text))].map((m) => ({ offset: m.index, length: m[0].length })) : []);

// What stands between tags in an HTML file: tags, comments and what a page doesn't show as text are skipped.
const HTML_SKIP = /<!--[\s\S]*?-->|<(script|style|template|noscript|title|textarea)\b[\s\S]*?<\/\1\s*>|<[a-z/!](?:"[^"]*"|'[^']*'|[^'">])*>/gi;

// Every text of an HTML file that reads as `text`, in the order of the page, as { offset, length }.
function findHtmlTexts(source, text) {
  if (!text) return [];
  // A character can also be written as &mdash; or &#8212;. Which one a name stands for is not looked up.
  const char = (c) => WRITTEN[c] || (c > '~' ? `(?:${escapeRegExp(c)}|&#${c.codePointAt(0)};|&#x0*${c.codePointAt(0).toString(16)};|&[a-zA-Z]\\w*;)` : escapeRegExp(c));
  const exact = new RegExp(`^\\s*(${text.trim().split(/\s+/).map((word) => [...word].map(char).join('')).join('(?:\\s|&nbsp;|&#160;|&#xa0;)+')})\\s*$`);
  const found = [];
  let at = 0;
  for (const m of [...source.matchAll(HTML_SKIP), { index: source.length, 0: '' }]) {
    const hit = exact.exec(source.slice(at, m.index));
    if (hit) found.push({ offset: at + hit[0].indexOf(hit[1]), length: hit[1].length });
    at = m.index + m[0].length;
  }
  return found;
}

// Where `text` is written in the source, searching `span` lines from fromLine (1-based), as { line, column, length }.
// A JSX element or a call with its props can run over several lines, hence the span.
function findText(source, fromLine, text, span = 10) {
  if (!text) return null;
  const lines = source.split('\n');
  const start = lines.slice(0, fromLine - 1).reduce((n, l) => n + l.length + 1, 0);
  const part = lines.slice(fromLine - 1, fromLine - 1 + span).join('\n');
  const hit = literalPattern(text).exec(part);
  if (!hit) return null;
  const before = source.slice(0, start + hit.index).split('\n');
  return { line: before.length, column: before[before.length - 1].length + 1, length: hit[0].length };
}

// The declarations of the CSS rule that starts on `line` (1-based), each with where its value sits, so the value can be selected.
// Skips comments, nested rules and the ; or } inside quotes and url(...).
function ruleDeclarations(source, line) {
  const css = blankComments(source);
  let i = css.split('\n').slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
  i = css.indexOf('{', i);
  if (i < 0) return [];
  const at = (offset) => {
    const before = css.slice(0, offset).split('\n');
    return { line: before.length, column: before[before.length - 1].length + 1 };
  };
  const decls = [];
  let start = i + 1;
  let depth = 1;
  let quote = null;
  let parens = 0;
  const take = (end) => {
    const raw = css.slice(start, end);
    const colon = raw.indexOf(':');
    if (depth === 1 && colon > 0) {
      const prop = raw.slice(0, colon).trim();
      const valueRaw = raw.slice(colon + 1);
      const value = valueRaw.trim();
      if (prop && value && !/[{}]/.test(prop)) decls.push({ prop, value, ...at(start + colon + 1 + valueRaw.indexOf(value)), length: value.length });
    }
  };
  for (i += 1; i < css.length; i++) {
    const c = css[i];
    if (quote) {
      if (c === quote && css[i - 1] !== '\\') quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(') parens++;
    else if (c === ')') parens--;
    else if (parens > 0) continue;
    else if (c === ';') {
      take(i);
      start = i + 1;
    } else if (c === '{') {
      depth++;
    } else if (c === '}') {
      if (depth === 1) {
        take(i);
        return decls;
      }
      depth--;
      start = i + 1;
    }
  }
  return decls;
}

// The class strings in the opening tag of the element at a position (1-based) that share a class with the element on the page,
// as { value, line, column, length }: className="a b", the strings inside className={cn('a b', ...)}, and the fixed parts of `a ${b} c`.
// length: up to the end of the first line.
function findClasses(source, line, column, classes) {
  const wanted = new Set(classes.split(/\s+/).filter(Boolean));
  const found = [];
  let i = source.split('\n').slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + column - 1;
  let inClass = false;
  const keep = (from, to) => {
    const text = source.slice(from, to);
    const value = text.trim();
    if (!inClass || !value.split(/\s+/).some((c) => wanted.has(c))) return;
    const before = source.slice(0, from + text.indexOf(value)).split('\n');
    found.push({ value, line: before.length, column: before.at(-1).length + 1, length: value.split('\n')[0].trimEnd().length });
  };
  const template = () => {
    let from = ++i;
    for (; i < source.length && source[i] !== '`'; i++) {
      if (source[i] === '\\') i++;
      else if (source.startsWith('${', i)) {
        keep(from, i);
        i += 2;
        code();
        from = i + 1;
      }
    }
    keep(from, i);
  };
  // Leaves i on the character that closes the string. An apostrophe in the words of <b>don't</b> closes nowhere on its line.
  const string = (overLines) => {
    const quote = source[i];
    let end = i + 1;
    while (end < source.length && source[end] !== quote && (overLines || source[end] !== '\n')) end += source[end] === '\\' && !overLines ? 2 : 1;
    if (source[end] !== quote) return;
    keep(i + 1, end);
    i = end;
  };
  // From inside { to the } that closes it.
  const code = () => {
    for (; i < source.length && source[i] !== '}'; i++) {
      if (source[i] === '{') {
        i++;
        code();
      } else if (source[i] === '`') template();
      else if (source[i] === '"' || source[i] === "'") string(false);
      else if (source.startsWith('//', i) && source[i - 1] !== ':') i = (source.indexOf('\n', i) + 1 || source.length + 1) - 1;
      else if (source.startsWith('/*', i)) i = (source.indexOf('*/', i) + 1 || source.length);
    }
  };
  for (; i < source.length && source[i] !== '>'; i++) {
    if (source[i] === '"' || source[i] === "'") string(true);
    else if (source[i] === '{') {
      i++;
      code();
    } else {
      // Which attribute the next value belongs to.
      const name = /^([\w:.-]+)=/.exec(/[\w:.-]/.test(source[i - 1] || '') ? '' : source.slice(i, i + 80));
      if (name) inClass = /(?:^|:)class(?:Name)?$/.test(name[1]);
    }
  }
  return found;
}

module.exports = { findHtmlTexts, parsePicks, findClasses, isAllowedOrigin, isAllowedHost, parsePick, chooseTarget, cleanLogLine, findComponent, isProjectSource, parseSource, findRuleLine, findText, ruleDeclarations, parseSave, parseUndo, parseTell, findTexts, findRuleLines };
