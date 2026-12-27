const test = require('node:test');
const assert = require('node:assert/strict');
const { applyEdits } = require('./edits');
const { createHistory, follow, commitMessage } = require('./history');

const CSS = '.a {\n  color: red;\n  gap: 16px;\n}\n.b {\n  color: red;\n  gap: 16px;\n}\n.c { margin: 0 }\n';

// Files in memory, with the calls the extension makes. format: what saving does to a file.
function setup(files, format = (s) => s) {
  const disk = { ...files };
  const read = (file) => disk[file];
  const history = createHistory();
  const save = (...edits) => {
    const byFile = Map.groupBy(edits, (e) => e.file || 'a.css');
    const changes = [...byFile].map(([file, list]) => {
      const before = disk[file];
      const placed = list.map(({ find, nth = 0, old = find, text }) => {
        let at = -1;
        for (let i = 0; i <= nth; i++) at = before.indexOf(find, at + 1);
        assert.notEqual(at, -1, find);
        return { offset: old === '' ? at + find.length : at, old, text };
      });
      disk[file] = format(applyEdits(before, placed));
      return { file, before, after: disk[file], edits: placed };
    });
    return history.record({ files: changes, what: [] });
  };
  const turn = (plan) => {
    if (!plan.files) return plan;
    for (const { file, edits } of plan.files) disk[file] = format(applyEdits(disk[file], edits));
    history.settle(plan, read);
    return 'ok';
  };
  return { disk, history, save, undo: (id) => turn(history.undo(id, read)), redo: () => turn(history.redo(read)), read };
}
const put = (find, text, more) => ({ find, text, ...more });
const add = (after, text, more) => ({ find: after, old: '', text, ...more });

test('a change in the middle is undone, and the others stay', () => {
  const { disk, save, undo } = setup({ 'a.css': CSS });
  save(put('red', 'rebeccapurple'));
  const middle = save(put('16px', '8px'));
  save(put('red', 'blue'));
  assert.equal(undo(middle), 'ok');
  assert.equal(disk['a.css'], CSS.replace('red', 'rebeccapurple').replace('red', 'blue'));
});

test('text typed in the editor since then is kept', () => {
  const { disk, save, undo } = setup({ 'a.css': CSS });
  const first = save(put('16px', '8px'));
  const second = save(put('16px', '24px'));
  disk['a.css'] = `/* top */\n${disk['a.css'].replace('.b {', '.x { top: 0 }\n.b {')}/* end */\n`;
  assert.equal(undo(first), 'ok');
  assert.equal(undo(second), 'ok');
  assert.equal(disk['a.css'], `/* top */\n${CSS.replace('.b {', '.x { top: 0 }\n.b {')}/* end */\n`);
});

test('a spot that was edited since then is left alone, until it is back', () => {
  const { disk, save, undo } = setup({ 'a.css': CSS });
  const id = save(put('16px', '8px'));
  const saved = disk['a.css'];
  disk['a.css'] = saved.replace('8px', '9px');
  assert.deepEqual(undo(id), { changed: 'a.css' });
  assert.equal(disk['a.css'], saved.replace('8px', '9px'));
  disk['a.css'] = saved;
  assert.equal(undo(id), 'ok');
  assert.equal(disk['a.css'], CSS);
});

test('a value is found again after the file was laid out anew', () => {
  const { disk, save, undo } = setup({ 'a.css': CSS });
  const id = save(put('16px', '8px', { nth: 1 }));
  disk['a.css'] = disk['a.css'].replaceAll('\n  ', '\n    ');
  assert.equal(undo(id), 'ok');
  assert.equal(disk['a.css'], CSS.replaceAll('\n  ', '\n    '));
});

test('formatting while saving does not lose the change, also when it moves what was written', () => {
  const sorted = (s) => s.replace(/className="([^"]*)"/g, (_, names) => `className="${names.split(' ').sort().join(' ')}"`);
  const { disk, save, undo } = setup({ 'a.css': '<b className="flex text-lg">x</b>\n' }, sorted);
  const id = save(add('text-lg', ' gap-4'));
  assert.equal(disk['a.css'], '<b className="flex gap-4 text-lg">x</b>\n');
  assert.equal(undo(id), 'ok');
  assert.equal(disk['a.css'], '<b className="flex text-lg">x</b>\n');
});

test('a value that was changed twice goes back one step at a time', () => {
  const { disk, history, save, undo } = setup({ 'a.css': CSS });
  const a = save(put('16px', '20px'));
  const b = save(put('20px', '24px'));
  assert.deepEqual(undo(a), { blocked: b });
  assert.deepEqual(history.list().map((c) => [c.id, c.blocked]), [[b, false], [a, true]]);
  assert.equal(undo(b), 'ok');
  assert.equal(disk['a.css'], CSS.replace('16px', '20px'));
  assert.equal(undo(a), 'ok');
  assert.equal(disk['a.css'], CSS);
});

test('a value inside a line that was added is undone before the line', () => {
  const { disk, save, undo } = setup({ 'a.css': CSS });
  const line = save(add('gap: 16px;', '\n  margin-left: 4px;'));
  const value = save(put('4px', '40px'));
  assert.deepEqual(undo(line), { blocked: value });
  assert.equal(undo(value), 'ok');
  assert.equal(undo(line), 'ok');
  assert.equal(disk['a.css'], CSS);
});

test('classes and lines that were added are taken out whole, in any order', () => {
  const { disk, save, undo } = setup({ 'a.css': '<b className="flex">x</b>\n', 'b.css': CSS });
  const [one, two] = [save(add('flex', ' mt-4')), save(add('mt-4', ' gap-2'))];
  assert.equal(undo(one), 'ok');
  assert.equal(disk['a.css'], '<b className="flex gap-2">x</b>\n');
  assert.equal(undo(two), 'ok');
  assert.equal(disk['a.css'], '<b className="flex">x</b>\n');
  const line = save(add('margin: 0', '; top: 1px;', { file: 'b.css' }));
  assert.equal(undo(line), 'ok');
  assert.equal(disk['b.css'], CSS);
});

test('the semicolon that closed the line before stays when another line needs it', () => {
  const { disk, save, undo, redo } = setup({ 'a.css': CSS });
  const first = save(add('margin: 0', '; top: 1px;'));
  save(add('top: 1px;', ' left: 2px;'));
  const both = disk['a.css'];
  assert.equal(undo(first), 'ok');
  assert.match(disk['a.css'], /\.c \{ margin: 0; left: 2px; \}/);
  assert.equal(redo(), 'ok');
  assert.equal(disk['a.css'], both);
});

test('a value the formatter rewrote can still be undone', () => {
  const { disk, save, undo, redo } = setup({ 'a.css': CSS }, (s) => s.replace(/ \.(\d)/g, ' 0.$1'));
  const first = save(put('red', 'blue'));
  const id = save(put('16px', '.5px'));
  assert.match(disk['a.css'], /gap: 0\.5px/);
  assert.equal(undo(id), 'ok');
  assert.equal(disk['a.css'], CSS.replace('red', 'blue'));
  assert.equal(redo(), 'ok');
  assert.equal(undo(id), 'ok');
  assert.equal(undo(first), 'ok');
  assert.equal(disk['a.css'], CSS);
});

test('one save over two files is undone in both or in none', () => {
  const { disk, save, undo } = setup({ 'a.css': CSS, 'b.css': CSS });
  const id = save(put('16px', '8px'), put('red', 'blue', { file: 'b.css' }));
  const [a, b] = [disk['a.css'], disk['b.css']];
  disk['b.css'] = b.replace('blue', 'green');
  assert.deepEqual(undo(id), { changed: 'b.css' });
  assert.equal(disk['a.css'], a);
  disk['b.css'] = b;
  assert.equal(undo(id), 'ok');
  assert.deepEqual([disk['a.css'], disk['b.css']], [CSS, CSS]);
});

test('redo brings back what was undone, last undone first, until something new is saved', () => {
  const { disk, history, save, undo, redo } = setup({ 'a.css': '<b className="flex">16px</b>\n' });
  const ids = [save(add('flex', ' mt-4')), save(add('mt-4', ' gap-2')), save(put('16px', '20px')), save(put('20px', '24px'))];
  const all = disk['a.css'];
  for (const order of [[3, 2, 1, 0], [0, 1, 3, 2], [1, 3, 0, 2]]) {
    for (const i of order) assert.equal(undo(ids[i]), 'ok');
    assert.equal(disk['a.css'], '<b className="flex">16px</b>\n');
    assert.equal(history.list().length, 0);
    for (const _ of order) assert.equal(redo(), 'ok');
    assert.equal(disk['a.css'], all);
    assert.equal(history.canRedo(), false);
  }
  undo(ids[1]);
  assert.equal(history.canRedo(), true);
  save(put('flex', 'grid'));
  assert.equal(history.canRedo(), false);
});

test('changes of a file can be forgotten, and only so many are kept', () => {
  const { history, save } = setup({ 'a.css': CSS, 'b.css': CSS });
  save(put('red', 'blue'));
  save(put('red', 'blue', { file: 'b.css' }));
  save(put('16px', '1px'), put('16px', '1px', { file: 'b.css' }));
  history.forget('a.css');
  assert.deepEqual(history.list().map((c) => c.files.map((f) => f.file)), [['b.css'], ['b.css']]);
  for (let i = 0; i < 205; i++) save(put(i ? `${i - 1}em` : 'margin: 0', `${i ? '' : 'margin: '}${i}em`));
  assert.equal(history.list().length, 200);
});

test('the list says where each change is now', () => {
  const { disk, history, save, read } = setup({ 'a.css': CSS });
  save(put('16px', '8px'));
  disk['a.css'] = `\n\n${disk['a.css']}`;
  assert.equal(history.list(read)[0].files[0].offset, disk['a.css'].indexOf('8px'));
});

test('follow: a class beside it may change, a longer one is not it', () => {
  const from = '<b className="flex px-4 mt-2">';
  const [range] = follow([{ start: 19, end: 23 }], from, '<b className="grid px-4 mt-2">');
  assert.deepEqual(range, { start: 19, end: 23 });
  assert.deepEqual(follow([{ start: 19, end: 23 }], from, '<b className="flex px-40 mt-2">'), [null]);
});

test('follow: the same text elsewhere is not taken for it', () => {
  const from = 'x: 1px; y: 1px; z: 1px;';
  assert.deepEqual(follow([{ start: 11, end: 14 }], from, 'x: 1px; y: 2px; z: 1px;'), [null]);
  assert.deepEqual(follow([{ start: 11, end: 14 }], from, `a ${from} b`), [{ start: 13, end: 16 }]);
});

const value = (prop, from, to, more) => ({ file: 'src/About.tsx', name: 'div', kind: 'value', prop, from, to, ...more });
const cls = (prop, from, to, more) => value(prop, from, to, { kind: 'class', ...more });

test('commit message: one change is one line, more get a line each', () => {
  assert.equal(commitMessage([value('padding-left', '4px', '8px')]), 'Change padding in About.tsx');
  assert.equal(commitMessage([
    cls('padding-top', 'pt-4', 'pt-6'),
    cls('gap', 'gap-4', 'gap-6'),
    cls('justify-content', '', 'justify-center', { name: 'motion.div' }),
  ]), `Change padding, gap and alignment in About.tsx

- div: pt-4 to pt-6
- div: gap-4 to gap-6
- motion.div: add justify-center`);
});

test('commit message: more than three things are styles, also with text', () => {
  const four = [value('width', '1px', '2px'), value('background-color', 'red', 'blue'), value('margin-left', '', 'auto', { kind: 'add' }), value('margin-top', '1px', '2px')];
  assert.equal(commitMessage(four), `Change styles in About.tsx

- div: width 1px to 2px
- div: background-color red to blue
- div: add margin-left: auto
- div: margin-top 1px to 2px`);
  assert.match(commitMessage(four.slice(0, 3)), /^Change size, colour and alignment in About\.tsx\n/);
  assert.match(commitMessage([...four, value(undefined, 'a', 'b', { kind: 'words' })]), /^Change styles and text in About\.tsx\n/);
  assert.equal(commitMessage([cls('width', '', 'w-fit', { name: 'ul' }), cls('margin-left', '', 'mx-auto', { name: 'ul' })]), 'Change alignment in About.tsx\n\n- ul: add w-fit\n- ul: add mx-auto');
  assert.match(commitMessage([cls(undefined, 'btn', '')]), /^Change styles in About\.tsx$/);
});

test('commit message: words in two languages, long ones cut', () => {
  const words = (file, from, to) => ({ file, name: 'button', kind: 'words', from, to });
  assert.equal(commitMessage([words('i18n/en.json', 'Add Customer', 'New customer'), words('i18n/lo.json', 'ເພີ່ມລູກຄ້າ', `ລູກຄ້າ\n${'ໃໝ່'.repeat(40)}`)]).split('\n').map((l) => l.slice(0, 40)).join('\n'), `Change text in 2 files

- "Add Customer" to "New customer"
${`- "ເພີ່ມລູກຄ້າ" to "ລູກຄ້າ ${'ໃໝ່'.repeat(40)}`.slice(0, 40)}`);
  for (const line of commitMessage([words('a', 'x'.repeat(500), 'y'.repeat(500)), words('a', 'b', 'c')]).split('\n')) assert.ok(line.length < 140, line);
});

test('commit message: the first line stays within 72 characters, whole words only', () => {
  const file = 'src/CustomerAccountSettingsOverviewPanelWithAVery.module.css';
  const list = [value('padding', '1px', '2px', { file }), value('border-radius', '1px', '2px', { file })];
  assert.equal(commitMessage(list).split('\n')[0], 'Change styles in 1 file');
  assert.ok(commitMessage(list.map((c) => ({ ...c, file: 'src/CustomerAccountSettingsOverview.module.css' }))).split('\n')[0].length <= 72);
});

test('commit message: steps on the way are one change, and there and back is none', () => {
  assert.equal(commitMessage([value('gap', '16px', '20px'), value('gap', '20px', '24px'), value('padding', '1px', '2px')]), `Change gap and padding in About.tsx

- div: gap 16px to 24px
- div: padding 1px to 2px`);
  assert.equal(commitMessage([value('gap', '16px', '20px'), value('gap', '20px', '16px'), value('padding', '1px', '2px')]), 'Change padding in About.tsx');
});
