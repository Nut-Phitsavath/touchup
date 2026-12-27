const test = require('node:test');
const assert = require('node:assert');
const { encode, addDeclaration, applyEdits } = require('./edits');

test('words are escaped for where they are written', () => {
  assert.equal(encode('string', "it's", "'"), "it\\'s");
  assert.equal(encode('string', "it's", '"'), "it's");
  assert.equal(encode('string', 'a `b` ${c}', '`'), 'a \\`b\\` \\${c}');
  assert.equal(encode('string', 'a\\b', "'"), 'a\\\\b');
  assert.equal(encode('string', 'costs $5', '`'), 'costs $5');
  assert.equal(encode('jsx', 'a < b {c} & d'), 'a &lt; b &#123;c&#125; &amp; d');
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
