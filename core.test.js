const test = require('node:test');
const assert = require('node:assert');
const { isAllowedOrigin, isAllowedHost, parsePick, chooseTarget, cleanLogLine, findComponent, isProjectSource, parseSource, findRuleLine, findText, ruleDeclarations, parsePicks, findClasses, findRuleLines } = require('./core');

const valid = { url: 'http://localhost:3000/', selector: 'main > button.save', tag: 'button', components: ['SaveButton'], source: null };

test('only localhost pages may talk to the extension', () => {
  for (const o of ['http://localhost:3000', 'https://localhost', 'http://127.0.0.1:5173', 'http://[::1]:3000']) assert.ok(isAllowedOrigin(o), o);
  for (const o of ['https://evil.com', 'http://localhost.evil.com', 'http://evil.com/localhost', 'null', '', undefined]) assert.ok(!isAllowedOrigin(o), String(o));
});

test('a rebound DNS name in the Host header is rejected', () => {
  assert.ok(isAllowedHost('127.0.0.1:5199'));
  assert.ok(isAllowedHost('localhost:5199'));
  assert.ok(!isAllowedHost('evil.com:5199'));
  assert.ok(!isAllowedHost(undefined));
});

test('parsePick keeps known fields and drops the rest', () => {
  const p = parsePick({ ...valid, path: '../../secret' });
  assert.equal(p.tag, 'button');
  assert.equal(p.path, undefined);
});

test('parsePick keeps the React creation stack as a string, capped', () => {
  assert.equal(parsePick({ ...valid, stack: 'Error\n    at A (http://localhost:5173/a.jsx:1:1)' }).stack, 'Error\n    at A (http://localhost:5173/a.jsx:1:1)');
  assert.equal(parsePick({ ...valid, stack: 'x'.repeat(9000) }).stack.length, 4000);
  assert.equal(parsePick({ ...valid, stack: { evil: true } }).stack, '');
});

test('parsePick rejects a pick with no selector', () => {
  assert.throws(() => parsePick({ ...valid, selector: 42 }));
  assert.throws(() => parsePick(null));
});

test('parsePick ignores non-string components', () => {
  const p = parsePick({ ...valid, components: ['A', 3] });
  assert.deepEqual(p.components, ['A']);
});

test('a log line from a page stays on one short line', () => {
  assert.equal(cleanLogLine('picking\non'), 'picking on');
  assert.ok(cleanLogLine('x'.repeat(5000)).length <= 300);
  assert.equal(cleanLogLine(42), '');
});

test('the most recently focused window gets the pick', async () => {
  const times = { 5200: 500, 5201: 900 };
  assert.equal(await chooseTarget(5199, 100, [5199, 5200, 5201], async (p) => times[p]), 5201);
});

test('this window wins when it was focused last', async () => {
  assert.equal(await chooseTarget(5199, 1000, [5199, 5200], async () => 500), 5199);
});

test('a port nobody answers on is skipped', async () => {
  const probe = async () => { throw new Error('refused'); };
  assert.equal(await chooseTarget(5199, 0, [5199, 5200, 5201], probe), 5199);
});

test('findComponent gives the file and line for each way of declaring a component', () => {
  const forms = [
    'function Card() {}',
    'export function Card() {}',
    'export default function Card() {}',
    'export default async function Card() {}',
    'async function Card() {}',
    'const Card = () => null;',
    'export const Card: FC<Props> = () => null;',
    'const Card = memo(() => null);',
    'export class Card extends Component {}',
    '  function Card() {}',
  ];
  for (const form of forms) {
    const found = findComponent(['Card'], [{ path: 'a.tsx', text: `import x from 'x';\r\n\r\n${form}\r\n` }]);
    assert.deepEqual(found, { name: 'Card', matches: [{ path: 'a.tsx', line: 3 }] }, form);
  }
});

test('findComponent ignores places that only use the name', () => {
  const text = "import { Card } from './card';\nexport { Card };\nconst x = <Card />;\nconst y = Card;\nfunction CardList() {}\n// function Card\n";
  assert.equal(findComponent(['Card'], [{ path: 'a.tsx', text }]), null);
});

test('findComponent skips names not in the project and uses the next one out', () => {
  const files = [{ path: 'header.tsx', text: 'export function Header() {}' }, { path: 'layout.tsx', text: 'function SiteLayout() {}' }];
  assert.deepEqual(findComponent(['LinkComponent', 'Header', 'SiteLayout'], files), { name: 'Header', matches: [{ path: 'header.tsx', line: 1 }] });
});

test('findComponent returns every file that declares the name', () => {
  const files = [{ path: 'a/page.tsx', text: 'export default function Home() {}' }, { path: 'b/page.tsx', text: '\nexport default function Home() {}' }];
  assert.deepEqual(findComponent(['Home'], files).matches, [{ path: 'a/page.tsx', line: 1 }, { path: 'b/page.tsx', line: 2 }]);
});

test('findComponent treats names from the page as names, never as patterns', () => {
  const files = [{ path: 'a.tsx', text: 'function Card() {}' }];
  for (const hostile of ['.*', 'C.rd', '(', 'Card|x', 'Card\\b', '']) assert.equal(findComponent([hostile], files), null, hostile);
});

test('findComponent returns null with nothing to look for', () => {
  assert.equal(findComponent([], [{ path: 'a.tsx', text: 'function Card() {}' }]), null);
  assert.equal(findComponent(['Card'], []), null);
});

test('isProjectSource keeps your code and drops build output, whatever the build folder is called', () => {
  for (const p of ['components/Header.tsx', 'app/(site)/page.tsx', 'src/out-of-stock.tsx', 'app\\page.tsx']) assert.ok(isProjectSource(p), p);
  for (const p of ['.next/server/a.js', '.next-editor/dev/chunks/a.js', '.turbo/a.js', 'node_modules/next/a.js', 'packages/web/.next/a.js', 'packages\\web\\dist\\a.js', 'build/a.js', 'out/a.js']) assert.ok(!isProjectSource(p), p);
});

test('parseSource reads file, line and optional column, Windows paths included', () => {
  assert.deepEqual(parseSource('src/App.svelte:12:5'), { path: 'src/App.svelte', line: 12, column: 5 });
  assert.deepEqual(parseSource('C:\\app\\src\\Badge.jsx:3'), { path: 'C:\\app\\src\\Badge.jsx', line: 3, column: 1 });
  assert.deepEqual(parseSource('src/Card.vue'), { path: 'src/Card.vue', line: null, column: 1 });
  assert.equal(parseSource(''), null);
});

test('findRuleLine finds the rule a selector opens, not a list that only contains it', () => {
  const css = ['.stack { position: relative; }', '.under, .over { position: absolute; }', '.under { background: #fff; }', '.over { background: red; }', '', '@media (min-width: 600px) {', '  .card  >  p.price { color: blue }', '}'].join('\n');
  assert.equal(findRuleLine(css, '.over'), 4);
  assert.equal(findRuleLine(css, '.under, .over'), 2);
  assert.equal(findRuleLine(css, '.card > p.price'), 7);
  assert.equal(findRuleLine(css, '.missing'), null);
});

test('findRuleLine treats the selector as text, never as a pattern', () => {
  assert.equal(findRuleLine('a { }\n.x\:hover { }', '.*'), null);
  assert.equal(findRuleLine('.a+.b { }', '.a + .b'), 1);
});

test('parsePick keeps at most five stylesheet rules with string fields', () => {
  const rules = [...Array(7)].map((_, i) => ({ file: `/src/${i}.css`, selector: `.r${i}` })).concat([{ file: 1, selector: '.x' }]);
  const pick = parsePick({ ...valid, rules });
  assert.equal(pick.rules.length, 5);
  assert.deepEqual(pick.rules[0], { file: '/src/0.css', selector: '.r0', shared: false });
  assert.equal(parsePick({ ...valid, rules: [{ file: 'a.css', selector: 'button', shared: true }] }).rules[0].shared, true);
  assert.deepEqual(parsePick(valid).rules, []);
});

test('parsePick keeps at most three component call sites with string fields', () => {
  const owners = [...Array(5)].map((_, i) => ({ name: `C${i}`, stack: `Error\n at C${i}` })).concat([{ name: 'X', stack: 1 }]);
  const pick = parsePick({ ...valid, owners });
  assert.deepEqual(pick.owners.map((o) => o.name), ['C0', 'C1', 'C2']);
  assert.deepEqual(parsePick(valid).owners, []);
});

test('findText finds the text on the start line or within the span after it', () => {
  const src = ['<div>', '  <ProductCard', '    name="Iced latte"', '    tag="New"', '  />', '</div>', '<p>New</p>'].join('\n');
  assert.deepEqual(findText(src, 2, 'New'), { line: 4, column: 10, length: 3 });
  assert.deepEqual(findText(src, 2, 'New', 2), null);
  assert.equal(findText(src, 1, ''), null);
  assert.equal(findText(src, 1, 'Missing'), null);
});

test('ruleDeclarations lists each declaration with where its value starts', () => {
  const css = ['.a { color: red; }', '.badge { justify-self: start; background: #1f1f1f; color: #fff }'].join('\n');
  assert.deepEqual(ruleDeclarations(css, 2), [
    { prop: 'justify-self', value: 'start', line: 2, column: 24, length: 5 },
    { prop: 'background', value: '#1f1f1f', line: 2, column: 43, length: 7 },
    { prop: 'color', value: '#fff', line: 2, column: 59, length: 4 },
  ]);
});

test('ruleDeclarations handles multi-line rules, url(...), quotes, comments and nested rules', () => {
  const css = [
    '.card {',
    '  /* the frame */',
    '  background: url("a;b.png") no-repeat;',
    "  content: 'x}y';",
    '  &:hover { color: blue; }',
    '  padding: 16px',
    '}',
    '.next { color: red }',
  ].join('\n');
  assert.deepEqual(ruleDeclarations(css, 1).map((d) => `${d.prop}=${d.value}@${d.line}:${d.column}`), [
    'background=url("a;b.png") no-repeat@3:15',
    "content='x}y'@4:12",
    'padding=16px@6:12',
  ]);
  assert.deepEqual(ruleDeclarations('.x {}', 1), []);
});

test('parsePick keeps the text for the source search and each owner marks whether it passed that text in', () => {
  const pick = parsePick({ ...valid, text: 'New', owners: [{ name: 'Badge', stack: 'Error', hasText: true }, { name: 'Card', stack: 'Error', hasText: 'yes' }] });
  assert.equal(pick.text, 'New');
  assert.deepEqual(pick.owners.map((o) => o.hasText), [true, false]);
});

const selected = (src, text) => {
  const hit = findText(src, 1, text);
  if (!hit) return null;
  const start = src.split('\n').slice(0, hit.line - 1).reduce((n, l) => n + l.length + 1, 0) + hit.column - 1;
  return { before: src.slice(0, start), text: src.slice(start, start + hit.length) };
};

test('findText never selects part of a component, handler or class name', () => {
  assert.deepEqual(selected('<NewBadge tag="New" />', 'New'), { before: '<NewBadge tag="', text: 'New' });
  assert.deepEqual(selected('<button onClick={onAdd} className="Add">Add</button>', 'Add'), { before: '<button onClick={onAdd} className="Add">', text: 'Add' });
  assert.equal(findText('<Add label={t("cart.add")} />', 1, 'Add'), null);
  assert.equal(findText('<b className="new">{kind}</b>', 1, 'new'), null);
});

test('findText finds text in every way JSX can write a literal', () => {
  for (const src of ["<b>{x ? 'New' : null}</b>", '<b>{`New`}</b>', '<b> New {" "}</b>', '<b>\n  New\n</b>']) assert.equal(selected(src, 'New')?.text, 'New', src);
  assert.deepEqual(selected('<Count gap={13} value={3} />', '3'), { before: '<Count gap={13} value={', text: '3' });
});

test('findText finds text wrapped over lines, selecting all of it', () => {
  assert.deepEqual(selected('<p>\n  Add to\n  cart\n</p>', 'Add to cart'), { before: '<p>\n  ', text: 'Add to\n  cart' });
  assert.equal(selected("<p>Add to{' '}\n  cart</p>", 'Add to cart').text, "Add to{' '}\n  cart");
});

test('findText finds text written with HTML entities or escaped quotes', () => {
  assert.equal(selected('<p>Terms &amp; Conditions</p>', 'Terms & Conditions').text, 'Terms &amp; Conditions');
  assert.equal(selected('<p>Don&apos;t&nbsp;go</p>', "Don't go").text, 'Don&apos;t&nbsp;go');
  assert.equal(selected("<p>{'Don\\'t'}</p>", "Don't").text, "Don\\'t");
});

test('findRuleLine skips commented-out rules', () => {
  assert.equal(findRuleLine('/*\n.card { color: red }\n*/\n.card { color: blue }', '.card'), 4);
  assert.equal(findRuleLine('// .card { color: red }\n.card { color: blue }', '.card'), 2);
  assert.equal(findRuleLine('.a { background: url(http://x.test/a.png) }\n.card { }', '.card'), 2);
});

test('findRuleLine finds nested rules by the selector the browser reports', () => {
  const scss = [
    "// don't trip on this apostrophe",
    '.card, .tile {',
    '  color: red;',
    '  .title { color: blue; }',
    '  &:hover { color: green; }',
    '  &-wide { width: #{$w}; }',
    '  @media (min-width: 600px) {',
    '    > li { color: pink; }',
    '  }',
    '}',
    '.title { color: black; }',
  ].join('\n');
  assert.equal(findRuleLine(scss, '.card .title, .tile .title'), 4);
  assert.equal(findRuleLine(scss, '.card:hover, .tile:hover'), 5);
  assert.equal(findRuleLine(scss, '.card-wide, .tile-wide'), 6);
  assert.equal(findRuleLine(scss, '.card > li, .tile > li'), 8);
  assert.equal(findRuleLine(scss, '.title'), 11);
});

test('findRuleLine matches attribute selectors however they are quoted', () => {
  for (const q of ['', '"', "'"]) assert.equal(findRuleLine(`input[type=${q}text${q}] { }`, 'input[type="text"]'), 1);
});

test('findRuleLine reads only the style block of a Vue or Svelte file', () => {
  assert.equal(findRuleLine('<template><p>Don\'t {{ x }}</p></template>\n<style lang="scss">\n.card { .title { } }\n</style>', '.card .title'), 3);
});

test('ruleDeclarations is not thrown off by // comments', () => {
  const scss = ['.card {', "  // don't: use red;", '  color: blue; // was red', '  margin: 0;', '}'].join('\n');
  assert.deepEqual(ruleDeclarations(scss, 1).map((d) => `${d.prop}=${d.value}@${d.line}:${d.column}`), ['color=blue@3:10', 'margin=0@4:11']);
});

test('isProjectSource skips build folders with a suffix, not source folders that only look similar', () => {
  assert.equal(isProjectSource('dist-live/assets/index-CkdgZ66A.js'), false);
  assert.equal(isProjectSource('src/distance/map.ts'), true);
});

test('parsePicks takes a note and up to ten picks', () => {
  const one = { selector: 'b', classes: 'h-12 px-4' };
  const r = parsePicks({ note: '  make this\n bigger ', picks: Array(12).fill(one) });
  assert.equal(r.note, 'make this bigger');
  assert.equal(r.picks.length, 10);
  assert.equal(r.picks[0].classes, 'h-12 px-4');
  assert.equal(parsePicks({ picks: [one] }).note, '');
  assert.deepEqual(parsePicks({ picks: [one] }).changes, []);
  const changes = [{ spot: 's1', value: ' a\n b ', file: '/x' }, { spot: '/etc/passwd', value: 'x' }, { spot: 's2' }, null];
  assert.deepEqual(parsePicks({ picks: [one], changes }).changes, [{ spot: 's1', value: 'a b' }]);
  assert.equal(parsePicks({ picks: [one], changes: Array(50).fill(changes[0]) }).changes.length, 40);
  assert.deepEqual(parsePicks({ picks: [one], changes: 'x' }).changes, []);
  for (const bad of [null, {}, { picks: [] }, { picks: 'x' }, { picks: [{}] }]) assert.throws(() => parsePicks(bad));
});

test('findClasses finds the class strings in an element that end up on the page', () => {
  const src = ['<Button', "  className={cn('h-12 px-4', wide && \"w-full\", `gap-2`)}", '  title="px-4"', '>', '  <i className="px-4" />', '</Button>'].join('\n');
  assert.deepEqual(findClasses(src, 1, 1, 'h-12 px-4 gap-2 text-sm'), [
    { value: 'h-12 px-4', line: 2, column: 18, length: 9 },
    { value: 'gap-2', line: 2, column: 49, length: 5 },
  ]);
  assert.deepEqual(findClasses('<div><b class="a b">x</b></div>', 1, 6, 'b'), [{ value: 'a b', line: 1, column: 16, length: 3 }]);
  assert.deepEqual(findClasses('<b className={styles.card}>x</b>', 1, 1, '_card_1x'), []);
  assert.deepEqual(findClasses('<b className="">x</b>', 1, 1, ''), []);
});

test('every rule with a selector is found, in the order of the file', () => {
  assert.deepEqual(findRuleLines('.a { top: 0 }\n@media print { .a { top: 1px } }\n.b { .a { top: 2px } }\n/* .a { } */', '.a'), [1, 2]);
  assert.deepEqual(findRuleLines('.a { top: 0 }', '.b'), []);
});

test('the rules the box asks about are cleaned like everything else from a page', () => {
  const rule = { file: 'a.css', selector: '.a', nth: 1, total: 2, extra: 'x' };
  assert.deepEqual(parsePick({ selector: '#x', cascade: [rule, { file: 'a.css' }, { file: 'a.css', selector: '.b', nth: 'x' }] }).cascade, [{ file: 'a.css', selector: '.a', nth: 1, total: 2 }]);
  assert.equal(parsePick({ selector: '#x', cascade: Array(100).fill(rule) }).cascade.length, 40);
});

test('findClasses reads template strings with values in them, and stops where the tag ends', () => {
  const values = (src, classes, column = 1) => findClasses(src, 1, column, classes).map((f) => f.value);
  const button = "<b className={`h-11 px-5 ${on\n  ? \"bg-black\"\n  : `bg-white ${wide ? 'w-full' : ''}`} font-bold`}\n>\n  <i className=\"h-11\">x</i><i className={`px-5`} /></b>";
  assert.deepEqual(values(button, 'h-11 px-5 bg-black font-bold'), ['h-11 px-5', 'bg-black', 'font-bold']);
  assert.deepEqual(values(button, 'h-11 px-5 bg-white w-full'), ['h-11 px-5', 'bg-white', 'w-full']);
  assert.deepEqual(values('<Card\n  onPick={() => a > b}\n/>\n)}\n<p className="h-11">x</p>', 'h-11'), []);
  assert.deepEqual(values("<b icon={<i className=\"px-5\">don't</i>} className={cn(\n  // it's a comment, \"h-11\"\n  'h-11', /* 'px-5' */ `px-5`)}>", 'h-11 px-5'), ['h-11', 'px-5']);
  const lines = findClasses('<b className="\n    h-11\n    px-5\n  ">', 1, 1, 'px-5');
  assert.deepEqual(lines, [{ value: 'h-11\n    px-5', line: 2, column: 5, length: 4 }]);
});

test('words in an HTML file are found between tags, in the order of the page, and nowhere else', () => {
  const { findHtmlTexts } = require('./core');
  const html = `<!doctype html><head><title>Work</title><meta content="Work"></head>
<!-- <a>Work</a> --><script>const a = '<b>Work</b>'</script><style>/* >Work< */</style><noscript><p>Work</p></noscript>
<a href="#w" title="a > Work <b">Work</a><h2>
  Fish &amp; chips &mdash;
  it&rsquo;s&nbsp;good
</h2><p>Work <b>Work</b> Work here</p>`;
  const found = (text) => findHtmlTexts(html, text).map((h) => html.slice(h.offset, h.offset + h.length));
  assert.deepEqual(found('Work'), ['Work', 'Work', 'Work']);
  assert.equal(html.slice(0, findHtmlTexts(html, 'Work')[0].offset).endsWith('Work <b">'), true);
  assert.deepEqual(found('Fish & chips — it’s good'), ['Fish &amp; chips &mdash;\n  it&rsquo;s&nbsp;good']);
  assert.deepEqual(found('Work here'), ['Work here']);
  assert.deepEqual(found('Wor'), []);
  assert.deepEqual(found(''), []);
});
