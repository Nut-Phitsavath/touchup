const test = require('node:test');
const assert = require('node:assert');
const { readStrings, elementCode, lookupTranslation } = require('./translations');

const keys = (source) => readStrings(source).map((s) => `${[s.root, ...s.path].join('.')}=${s.value}`);
const file = (rel, source) => ({ path: `/app/${rel}`, rel, strings: readStrings(source) });
const shown = ({ hits }) => hits.map((h) => `${h.key} ${h.value}`);

test('readStrings gives each string its key path in the styles real apps use', () => {
  assert.deepEqual(keys('export const translations = {\n  en: { refund: "Refund", "sign-out": \'Out\', },\n  lo: { refund: "ຄືນເງິນ" },\n} as const'), [
    'translations.en.refund=Refund', 'translations.en.sign-out=Out', 'translations.lo.refund=ຄືນເງິນ',
  ]);
  assert.deepEqual(keys("const t = { en: { hero: { facts: [{ label: 'Focus' }, { label: 'Stack' }] } } };"), ['t.en.hero.facts.0.label=Focus', 't.en.hero.facts.1.label=Stack']);
  assert.deepEqual(keys('export const words: Record<string, string[]> = {\n  ...copy,\n  back: ["Back", "ກັບ"],\n  next: [\n    "Next",\n    "ຕໍ່ໄປ",\n  ],\n};'), [
    'words.back.0=Back', 'words.back.1=ກັບ', 'words.next.0=Next', 'words.next.1=ຕໍ່ໄປ',
  ]);
  assert.deepEqual(keys('{ "cart": { "add": "Add" } }'), ['.cart.add=Add']);
  assert.deepEqual(keys('export default defineMessages({ save: "Save" as string })'), ['.save=Save']);
});

test('readStrings places a string at the text inside its quotes, escapes read', () => {
  assert.deepEqual(readStrings('const a = {\n  x: "Don\\"t \\u0041",\n}'), [{ value: 'Don"t A', root: 'a', path: ['x'], line: 2, column: 7, length: 13 }]);
});

test('readStrings skips comments and strings that are only part of a value', () => {
  const source = ['const a = {', '  // old: "Old", {', '  /* b: "B" { */', '  c: x ? "Yes" : "No",', '  d: "a" + b,', '  e: t("arg"),', '  url: "https://x.test/a",', '  f: "F",', '}'].join('\n');
  assert.deepEqual(keys(source), ['a.url=https://x.test/a', 'a.f=F']);
});

test('readStrings keeps its place after JSX with an apostrophe', () => {
  assert.deepEqual(keys("function A() {\n  return <p>Don't {x}</p>;\n}\nconst b = { en: { y: 'Yes' } };"), ['b.en.y=Yes']);
});

test('elementCode is the element alone, not its neighbours', () => {
  const src = '<div><B a={() => x > 1} t=">">{t.cancel}</B><B>{t.void}</B><Icon n={t.a} />{t.b}</div>';
  assert.equal(elementCode(src, 1, 6), '<B a={() => x > 1} t=">">{t.cancel}</B>');
  assert.equal(elementCode(src, 1, src.indexOf('<Icon') + 1), '<Icon n={t.a} />');
  assert.equal(elementCode('<b>\n  <b>x</b>{t.y}\n</b><i/>', 1, 1), '<b>\n  <b>x</b>{t.y}\n</b>');
});

const BAR = file('lib/translations.ts', `export const translations = {
  en: { cancel: "Cancel", state_void: "Voided", confirm_void: "Void it", pos: "POS", moved: "Moved {n} item(s)", dialog: { cancel: "Close" } },
  lo: { cancel: "ຍົກເລີກ", state_void: "ຍົກເລີກ", confirm_void: "ຍົກເລີກ", pos: "POS", moved: "ຍ້າຍ {n} ລາຍການ", dialog: { cancel: "ຍົກເລີກ" } },
}`);

test('one confirmed key gives that string, then its other languages', () => {
  for (const code of ['<B>{t.state_void}</B>', '<B>{t("state_void")}</B>', "<B>{t['state_void']}</B>", '<B>{t?.state_void}</B>']) {
    const r = lookupTranslation([BAR], 'ຍົກເລີກ', [code]);
    assert.equal(r.certain, true, code);
    assert.deepEqual(shown(r), ['state_void ຍົກເລີກ', 'state_void Voided']);
    assert.deepEqual(r.hits.map((h) => h.matches), [true, false]);
  }
});

test('more of the key path named wins; a key only partly named is not certain', () => {
  assert.deepEqual(shown(lookupTranslation([BAR], 'ຍົກເລີກ', ['<B>{t.dialog.cancel}</B>'])), ['dialog.cancel ຍົກເລີກ', 'dialog.cancel Close']);
  assert.equal(lookupTranslation([BAR], 'ຍົກເລີກ', ["<B>{t('dialog.cancel')}</B>"]).certain, true);
  const r = lookupTranslation([BAR], 'ຍົກເລີກ', ["<B>{t('cancel')}</B>"]);
  assert.equal(r.certain, false);
  assert.deepEqual(shown(r).slice(0, 2), ['cancel ຍົກເລີກ', 'dialog.cancel ຍົກເລີກ']);
  assert.equal(r.hits.length, 4);
});

test('no key, or two keys with the same words, lists every match', () => {
  for (const code of ['<B>{t[key]}</B>', '<B>{x ? t.cancel_all : label}</B>', '<B>{x ? t.state_void : t.confirm_void}</B>']) {
    const r = lookupTranslation([BAR], 'ຍົກເລີກ', [code]);
    assert.equal(r.certain, false, code);
    assert.equal(r.hits.length, 4);
  }
  assert.deepEqual(lookupTranslation([BAR], 'Missing', ['<B>{t.cancel}</B>']), { certain: false, hits: [] });
});

test('slots match any text, after exact matches, but never a string that is only slots', () => {
  assert.deepEqual(shown(lookupTranslation([BAR], 'Moved 12 item(s)', ['<p>{t.moved.replace("{n}", n)}</p>'])), ['moved Moved {n} item(s)', 'moved ຍ້າຍ {n} ລາຍການ']);
  const f = file('messages/en.json', '{ "any": "{{a}} {b}", "hi": "Hi {{name}}", "bob": "Hi Bob" }');
  const g = file('messages/lo.json', '{ "any": "{{a}} {b}", "hi": "ສະບາຍດີ {{name}}", "bob": "ສະບາຍດີ Bob" }');
  assert.deepEqual(shown(lookupTranslation([f, g], 'Hi Bob', [])), ['bob Hi Bob', 'hi Hi {{name}}']);
});

test('words that are the same in both languages are one key with two matching lines', () => {
  const r = lookupTranslation([BAR], 'POS', ['<b>{t.pos}</b>']);
  assert.equal(r.certain, true);
  assert.deepEqual(r.hits.map((h) => h.matches), [true, true]);
});

test('languages are found by file, folder, variable, last key or list', () => {
  const cases = [
    [file('messages/en.json', '{"a":{"b":"Hi"}}'), file('messages/lo.json', '{"a":{"b":"ສະບາຍດີ"}}')],
    [file('locales/en-US/common.json', '{"b":"Hi"}'), file('locales/lo/common.json', '{"b":"ສະບາຍດີ"}')],
    [file('i18n.ts', 'const en = { b: "Hi" }\nconst lo = { b: "ສະບາຍດີ" }')],
    [file('i18n.ts', 'const m = { b: { en: "Hi", lo: "ສະບາຍດີ" } }')],
    [file('words.ts', 'const m = { a: ["A", "ກ"], b: ["Hi", "ສະບາຍດີ"], c: ["C", "ຄ"] }')],
  ];
  for (const files of cases) assert.deepEqual(shown(lookupTranslation(files, 'Hi', ['<b>{t("b")}</b>'])).map((s) => s.replace('a.', '')), ['b Hi', 'b ສະບາຍດີ']);
});

test('ordinary strings are dropped unless their key is confirmed', () => {
  const f = file('data.ts', 'const p = [{ type: "personal", id: "x" }];\nconst tags = { a: ["personal", "work"] };');
  assert.deepEqual(lookupTranslation([f], 'personal', ['<b>{label}</b>']).hits, []);
  assert.deepEqual(shown(lookupTranslation([f], 'personal', ['<b>{p.type}</b>'])), ['0.type personal']);
});
