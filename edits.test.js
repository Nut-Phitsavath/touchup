const test = require('node:test');
const assert = require('node:assert');
const { encode, addDeclaration, applyEdits, removal, readNotes, noteEntry, addNote, changeNote, tickNote } = require('./edits');

test('words are escaped for where they are written', () => {
  assert.equal(encode('string', "it's", "'"), "it\\'s");
  assert.equal(encode('string', "it's", '"'), "it's");
  assert.equal(encode('string', 'a `b` ${c}', '`'), 'a \\`b\\` \\${c}');
  assert.equal(encode('string', 'a\\b', "'"), 'a\\\\b');
  assert.equal(encode('string', 'costs $5', '`'), 'costs $5');
  assert.equal(encode('jsx', 'a < b {c} & d'), 'a &lt; b &#123;c&#125; &amp; d');
  assert.equal(encode('html', 'a < b {c} & d'), 'a &lt; b {c} &amp; d');
  assert.equal(encode('string', 'ເງິນສົດ', "'"), 'ເງິນສົດ');
});

// label="…" may be a JSX attribute, where a backslash is just a backslash.
test('an attribute takes words only when they need no escaping', () => {
  assert.equal(encode('attr', "it's", '"'), "it's");
  for (const v of ['say "hi"', 'a\\b', 'a &amp; b']) assert.throws(() => encode('attr', v, '"'), undefined, v);
  assert.equal(encode('number', ' 12.5 '), '12.5');
  assert.throws(() => encode('number', 'x'));
});

test('a value that would break out of its place is refused', () => {
  for (const v of ['red; } body { display: none', 'red /* x', 'a\nb', '', 'url(a', 'a)', '"a', 'red}']) assert.throws(() => encode('css', v), undefined, v);
  for (const v of ['px-4"', 'a b', 'x`', '', "it's", 'a{b', 'a<b']) assert.throws(() => encode('class', v), undefined, v);
  assert.throws(() => encode('string', 'a\nb', "'"));
  assert.throws(() => encode('jsx', ' '));
  assert.equal(encode('css', 'url("a;b.png")'), 'url("a;b.png")');
  assert.equal(encode('css', ' 0 0 16px '), '0 0 16px');
  assert.equal(encode('class', 'min-h-[52px]'), 'min-h-[52px]');
});

test('a declaration goes on its own line, or inside a one-line rule', () => {
  const add = (s, line) => {
    const e = addDeclaration(s, line, 'color: red');
    return s.slice(0, e.offset) + e.text + s.slice(e.offset);
  };
  assert.equal(add('.a {\n  top: 0;\n}\n', 1), '.a {\n  top: 0;\n  color: red;\n}\n');
  assert.equal(add('.a {\n  top: 0\n}\n', 1), '.a {\n  top: 0;\n  color: red;\n}\n');
  assert.equal(add('.a { top: 0; }', 1), '.a { top: 0; color: red; }');
  assert.equal(add('.a { top: 0 }', 1), '.a { top: 0; color: red; }');
  assert.equal(add('.a {\n  top: 0;\n\n  b { left: 0; }\n}\n', 1), '.a {\n  top: 0;\n  color: red;\n\n  b { left: 0; }\n}\n');
  assert.equal(add('.a {}', 1), '.a { color: red; }');
  assert.equal(add('.x {}\n.a {\n  .b {\n    top: 0;\n  }\n}\n', 3), '.x {}\n.a {\n  .b {\n    top: 0;\n    color: red;\n  }\n}\n');
});

test('edits land only where the old text still is', () => {
  assert.equal(applyEdits('a b c', [{ offset: 0, old: 'a', text: 'xx' }, { offset: 4, old: 'c', text: 'y' }]), 'xx b y');
  assert.equal(applyEdits('a b c', [{ offset: 0, old: 'b', text: 'x' }]), null);
  assert.equal(applyEdits('a b c', [{ offset: 0, old: 'a', text: 'x' }, { offset: 4, old: 'b', text: 'y' }]), null);
  // The same "0" two lines further down is not the value that was picked.
  assert.equal(applyEdits('top: 0', [{ offset: 5, old: '0', before: 'left: ', text: '1' }]), null);
  assert.equal(applyEdits('top: 0', [{ offset: 5, old: '0', before: 'top: ', text: '1' }]), 'top: 1');
});

const NOTE = { note: 'Bigger, it is the main button', name: 'button.pay', where: 'src/Pos.jsx:45', path: '/orders', selector: 'main > button:nth-of-type(2)', tried: ['min-height 52px → 64px'] };
const LINE = '- [ ] Bigger, it is the main button (button.pay, src/Pos.jsx:45) <!-- /orders | main > button:nth-of-type(2) -->';

test('a kept note is one line a person can read, and reads back the same', () => {
  assert.equal(noteEntry(NOTE), `${LINE}\n      try min-height 52px → 64px`);
  for (const change of [{}, { note: 'ໃຫຍ່ຂຶ້ນ (ປຸ່ມ) <!-- x --> | y' }, { note: '(a) (b, c)' }, { where: 'app/(shop)/my page.tsx:4', name: 'div.w-[calc(100%-2rem)]' }, { where: '' }, { selector: '#a--> b', path: '/a%20b' }]) {
    const n = { ...NOTE, ...change };
    const [read, more] = readNotes(addNote('', noteEntry(n)));
    assert.equal(more, undefined);
    assert.deepEqual({ ...n, tried: undefined, n: 1, done: false, raw: noteEntry(n).split('\n')[0] }, { ...read, tried: undefined });
  }
  assert.match(readNotes(noteEntry({ ...NOTE, note: '' }))[0].note, /^Look at this$/);
});

test('what a person wrote in the notes file stays, and is not taken for a note', () => {
  const own = '# My list\r\n\r\nCall the shop.\r\n- [ ] buy milk\r\n- [x] old (b, a.js:1) <!-- / | b -->\r\n\r\nlast words';
  const text = addNote(own, noteEntry(NOTE));
  assert.ok(text.startsWith(`${own}\n`));
  assert.deepEqual(readNotes(text).map((n) => [n.n, n.done, n.note]), [[1, true, 'old'], [2, false, NOTE.note]]);
  assert.equal(tickNote(text, LINE), text.replace(LINE, LINE.replace('[ ]', '[x]')));
  assert.ok(addNote('', LINE).startsWith('# UI notes\n\n- [ ] '));
});

test('a note that was edited in the file is not ticked or changed blindly', () => {
  const text = `${LINE.replace('Bigger', 'Smaller')}\n`;
  assert.equal(tickNote(text, LINE), null);
  assert.equal(tickNote(`x${LINE}`, LINE), null);
  assert.equal(changeNote(text, LINE, 'x'), null);
  assert.equal(tickNote(text, 'Smaller'), null);
});

test('a changed note takes the place of the old one, with its tried values', () => {
  const other = '- [ ] b (b) <!-- / | b -->';
  const text = `a\n${noteEntry(NOTE)}\n${other}\n`;
  assert.equal(changeNote(text, LINE, noteEntry({ ...NOTE, note: 'Red', tried: ['color a → b'] })), `a\n${LINE.replace(NOTE.note, 'Red')}\n      try color a → b\n${other}\n`);
  // Nothing new was tried, so what was tried before still holds.
  assert.equal(changeNote(text, LINE, noteEntry({ ...NOTE, note: 'Red', tried: [] })), text.replace(NOTE.note, 'Red'));
});

test('taking a class or a declaration off leaves no double space and no empty line', () => {
  const off = (source, old, kind) => applyEdits(source, [removal(source, { kind, offset: source.indexOf(old), old })]);
  assert.equal(off('<b className="flex mt-4 p-2">', 'mt-4', 'class'), '<b className="flex p-2">');
  assert.equal(off('<b className="mt-4 p-2">', 'mt-4', 'class'), '<b className="p-2">');
  assert.equal(off('<b className="mt-4">', 'mt-4', 'class'), '<b className="">');
  assert.equal(off('.a {\n  color: red;\n  justify-self: center;\n}\n', 'center', 'css'), '.a {\n  color: red;\n}\n');
  assert.equal(off('.a { color: red; justify-self: center }', 'center', 'css'), '.a { color: red; }');
  assert.equal(off('.a { justify-self : center; color: red }', 'center', 'css'), '.a { color: red }');
});
