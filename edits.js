// The text side of editing from the page: what may be written, and where. Pure, so edits.test.js runs under plain node.
const { ruleDeclarations } = require('./core');

const JSX = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '{': '&#123;', '}': '&#125;' };

// A CSS value that ends inside the declaration it is written in.
function isWholeValue(value) {
  const open = [];
  let quote = null;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === '\\') i++;
    else if (quote) quote = c === quote ? null : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') open.push(c === '(' ? ')' : ']');
    else if (c === ')' || c === ']') {
      if (open.pop() !== c) return false;
    } else if (/[;{}]/.test(c) || value.startsWith('/*', i)) return false;
  }
  return !quote && !open.length && !/\\$/.test(value);
}

// The value as it must stand in the file. kind: 'css', 'add' (a whole "property: value"), 'class', 'number', 'jsx' (text between tags),
// or 'string' and 'attr' (label="…"), where quote is the character around it.
function encode(kind, value, quote) {
  const v = value.trim();
  if (!v) throw new Error('an empty value was not saved');
  if (/[\r\n]/.test(v)) throw new Error('a value over several lines was not saved');
  if (kind === 'css') {
    if (!isWholeValue(v)) throw new Error(`"${v}" is not one CSS value`);
    return v;
  }
  if (kind === 'add') {
    const colon = v.indexOf(':');
    const prop = v.slice(0, Math.max(0, colon)).trim();
    if (!/^-{0,2}[a-z_][\w-]*$/i.test(prop) || !v.slice(colon + 1).trim()) throw new Error(`write it as "property: value", not "${v}"`);
    // Names of variables are case-sensitive, properties aren't.
    return `${prop.startsWith('--') ? prop : prop.toLowerCase()}: ${encode('css', v.slice(colon + 1))}`;
  }
  if (kind === 'class') {
    if (/[\s"'`{}<>\\]/.test(v)) throw new Error(`"${v}" is not one class`);
    return v;
  }
  if (kind === 'number') {
    if (!/^-?\d*\.?\d+$/.test(v)) throw new Error(`"${v}" is not a number`);
    return v;
  }
  if (kind === 'attr') {
    if (v.includes(quote) || /\\|&#?\w+;/.test(v)) throw new Error(`these words can't stand inside ${quote}…${quote}. Change them in the code`);
    return v;
  }
  if (kind === 'jsx') return v.replace(/[&<>{}]/g, (c) => JSX[c]);
  const escaped = v.replace(/\\/g, '\\\\').replaceAll(quote, `\\${quote}`);
  return quote === '`' ? escaped.replaceAll('${', '\\${') : escaped;
}

const offsetOf = (source, line, column) => source.split('\n').slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + column - 1;

// Where "prop: value" goes in the rule that starts on `line`: after its last own declaration, laid out like it.
function addDeclaration(source, line, text) {
  const last = ruleDeclarations(source, line).pop();
  if (!last) return { offset: source.indexOf('{', offsetOf(source, line, 1)) + 1, text: ` ${text}; ` };
  const start = offsetOf(source, last.line, 1);
  const end = offsetOf(source, last.line, last.column) + last.length;
  const semicolon = /^\s*;/.exec(source.slice(end));
  const indent = /^[ \t]*/.exec(source.slice(start))[0];
  // The first declaration of a one-line rule has its selector before it, not only spaces.
  const ownLine = source.slice(start + indent.length).startsWith(last.prop);
  return { offset: end + (semicolon ? semicolon[0].length : 0), text: `${semicolon ? '' : ';'}${ownLine ? `\n${indent}` : ' '}${text};` };
}

// The source with every edit in place, or null when one of them no longer finds its old text, or what stood before it.
function applyEdits(source, edits) {
  if (edits.some((e) => !source.startsWith(e.old, e.offset) || !source.slice(0, e.offset).endsWith(e.before || ''))) return null;
  return [...edits].sort((a, b) => b.offset - a.offset).reduce((s, e) => s.slice(0, e.offset) + e.text + s.slice(e.offset + e.old.length), source);
}

module.exports = { encode, addDeclaration, applyEdits, offsetOf };
