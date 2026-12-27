// The editor side of a pick, with a stand-in for the vscode module that behaves like its tabs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2c-ext-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const file = path.join(dir, 'Card.jsx');
fs.writeFileSync(file, 'export function Card() {\n  return <b>\n    Add to\n    cart\n  </b>\n}\n');
const dictionary = path.join(dir, 'translations.js');
fs.writeFileSync(dictionary, 'export const translations = {\n  en: { cancel: "Cancel", void: "Voided", ok: "OK" },\n  lo: { cancel: "ຍົກເລີກ", void: "ຍົກເລີກ", ok: "OK" },\n}\n');
const button = path.join(dir, 'Buttons.jsx');
fs.writeFileSync(button, 'const a = <b>{t.cancel}</b>\nconst b = <b>{t[key]}</b>\nconst c = <b>{t.ok}</b>\nconst d = <b>{user.name}</b>\nconst e = <b className="h-12 px-4">{user.name}</b>\n');
const shop = path.join(dir, 'Shop.jsx');
const menu = path.join(dir, 'menu.js');
const SHOP = 'const bill = ["Latte"]\nconst a = <b>{name}</b>\nconst b = <b>{price}</b>\nconst c = <Tag label="New" />\nconst d = <b>{a}</b>, e = <b>Go</b>\nconst f = <p><b>Yes</b><i>Yes</i></p>\n';
const MENU = "export const menu = ['Latte', 'Mocha']\n";
const tagged = path.join(dir, 'Tagged.jsx');
const sheet = path.join(dir, 'shop.css');
const SHEET = '.pay {\n  color: #FFF;\n  background: $brand;\n}\n.row button { min-height: 52px; color: var(--ink) }\n@media (max-width: 600px) {\n  .pay { color: #2f6b4f; }\n}\n';
fs.writeFileSync(sheet, SHEET);
fs.writeFileSync(shop, SHOP);
fs.writeFileSync(menu, MENU);
// The HTML files of a test: path -> text.
let pages = {};
// path -> text typed in the editor and not saved.
const unsaved = new Map();

const uri = (fsPath) => ({ fsPath });
const document = (fsPath) => {
  const text = unsaved.get(fsPath) ?? fs.readFileSync(fsPath, 'utf8');
  const lines = text.split('\n');
  const offsetAt = (p) => lines.slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.character;
  const positionAt = (o) => ({ line: text.slice(0, o).split('\n').length - 1, character: o - (text.lastIndexOf('\n', o - 1) + 1) });
  return { fsPath, uri: uri(fsPath), isDirty: unsaved.has(fsPath), save: async () => (fs.writeFileSync(fsPath, unsaved.get(fsPath) ?? text), unsaved.delete(fsPath)), lineCount: lines.length, getText: () => text, lineAt: (n) => ({ text: lines[n], range: n }), offsetAt, positionAt, validatePosition: (p) => p, validateRange: (r) => r };
};

const disposable = () => ({ dispose() {} });
const groups = [];
const commands = {};
let quickPick;
let shown;
let mentioned = [];
let clipboard = 'mine';
let executed = () => {};
let messages = [];
let git; // what VS Code's Git extension would export
const vscode = {
  extensions: { getExtension: (id) => (id === 'vscode.git' && git ? { isActive: true, exports: git } : undefined) },
  Uri: { file: uri, parse: (s) => s },
  Position: class { constructor(line, character) { Object.assign(this, { line, character }); } translate(l, c) { return new vscode.Position(this.line + l, this.character + c); } },
  Range: class { constructor(start, end) { Object.assign(this, { start, end }); } },
  WorkspaceEdit: class { edits = []; replace(u, range, text) { this.edits.push({ path: u.fsPath, range, text }); } },
  ViewColumn: { Active: -1, Beside: -2 },
  TabInputText: class {},
  TextEditorRevealType: {},
  OverviewRulerLane: {},
  StatusBarAlignment: {},
  QuickPickItemKind: { Separator: -1 },
  ThemeColor: class {},
  workspace: {
    get workspaceFolders() { return [{ uri: uri(dir) }]; },
    getWorkspaceFolder: () => ({ uri: uri(dir) }),
    asRelativePath: (p) => path.relative(dir, p.fsPath || p),
    findFiles: async (glob) => /html$/.test(glob) ? Object.keys(pages).filter((f) => path.basename(f) === path.basename(glob)).map(uri) : glob.includes('package.json') ? (glob.includes('*.html') ? [uri(path.join(dir, 'index.html'))] : []) : (glob.endsWith('.css') ? [sheet] : [file, dictionary, button, shop, menu, tagged]).map(uri),
    get textDocuments() { return [...unsaved.keys()].map(document); },
    openTextDocument: async (u) => document(u.fsPath),
    // Like VS Code: positions are those of the text before the edit, and the document is dirty until it is saved.
    applyEdit: async ({ edits }) => {
      for (const p of new Set(edits.map((e) => e.path))) {
        const doc = document(p);
        const own = edits.filter((e) => e.path === p).map((e) => [doc.offsetAt(e.range.start), doc.offsetAt(e.range.end), e.text]).sort((a, b) => b[0] - a[0]);
        unsaved.set(p, own.reduce((t, [from, to, text]) => t.slice(0, from) + text + t.slice(to), doc.getText()));
      }
      return true;
    },
    createFileSystemWatcher: () => ({ onDidChange: disposable, onDidCreate: disposable, onDidDelete: disposable, dispose() {} }),
  },
  window: {
    state: { focused: false },
    tabGroups: {
      all: groups,
      get activeTabGroup() { return groups[0]; },
      close: async (tab) => groups.forEach((g) => (g.tabs = g.tabs.filter((t) => t !== tab))),
    },
    // Like VS Code: a group has at most one preview tab, and the next preview replaces it.
    showTextDocument: async (doc, { preview, selection, viewColumn }) => {
      shown = selection;
      mentioned.push(`${path.basename(doc.fsPath)}:${(selection === undefined ? 'all' : (selection.start?.line ?? selection) + 1)}`);
      const group = groups.find((g) => g.viewColumn === viewColumn) || groups[0];
      if (!group.tabs.some((t) => t.input.uri.fsPath === doc.fsPath)) {
        if (preview) group.tabs = group.tabs.filter((t) => !t.isPreview);
        group.tabs.push({ input: { uri: uri(doc.fsPath) }, isPreview: preview });
      }
      return { document: doc, revealRange() {}, setDecorations() {} };
    },
    showQuickPick: (items, options) => quickPick(items, options),
    showInputBox: async () => '3005',
    showErrorMessage: (m) => assert.fail(m),
    showInformationMessage: async (m) => void messages.push(m),
    setStatusBarMessage: (m) => messages.push(m),
    createOutputChannel: () => ({ appendLine() {}, dispose() {} }),
    createTextEditorDecorationType: disposable,
    createStatusBarItem: () => ({ show: () => void (buttonShown = true), dispose() {} }),
    onDidChangeWindowState: disposable,
  },
  commands: { executeCommand: async (name) => executed(name), registerCommand: (name, fn) => ((commands[name] = fn), { dispose() {} }) },
  env: { clipboard: { readText: async () => clipboard, writeText: async (t) => void (clipboard = t) } },
};

let buttonShown = false;

const load = Module._load;
Module._load = (name, ...rest) => (name === 'vscode' ? vscode : load(name, ...rest));
const proxied = [];
Object.assign(require('./proxy'), {
  findOpenPorts: async () => [4321],
  isHttps: async () => false,
  startProxy: async ({ targetPort }) => (proxied.push(targetPort), { port: targetPort + 2300, server: { close() {} } }),
});
// No real server: activate() would take a port a running editor window may be using.
require('http').createServer = () => ({ once() {}, listen: (port, host, done) => done(), close() {} });
let run;
const server = require('./server');
server.createHandler = (options) => ((run = options.run), () => {});
const { activate } = require('./extension');
Module._load = load;

const pick = { selector: '#x', tag: 'b', classes: '', url: '', text: 'Add to cart', components: ['Card'], source: `${file}:2`, stack: '', owners: [], rules: [], cascade: [] };
const tab = (name, isPreview) => ({ input: { uri: uri(path.join(dir, name)) }, isPreview });
const open = () => groups.map((g) => g.tabs.map((t) => path.basename(t.input.uri.fsPath)));

test('a pick leaves the preview tab the user had open', async () => {
  groups.splice(0, 9, { viewColumn: 1, tabs: [tab('Reading.md', true)] });
  await run('pick', { note: '', picks: [pick] });
  assert.deepEqual(open(), [['Reading.md']]);
});

test('a pick of a file open in another group uses that tab', async () => {
  groups.splice(0, 9, { viewColumn: 1, tabs: [tab('Reading.md', true)] }, { viewColumn: 2, tabs: [tab('Card.jsx', false)] });
  await run('pick', { note: '', picks: [pick] });
  assert.deepEqual(open(), [['Reading.md'], ['Card.jsx']]);
});

test('Alt+click selects text wrapped over two lines', async () => {
  groups.splice(0, 9, { viewColumn: 1, tabs: [] });
  quickPick = async (items) => items.find((i) => i.label === '"Add to cart"');
  await run('open', pick);
  assert.deepEqual([shown.start.line, shown.start.character, shown.end.line, shown.end.character], [2, 4, 3, 8]);
});

const translated = (line, text) => ({ ...pick, text, components: [], source: `${button}:${line}` });
const list = async (p) => {
  let items;
  quickPick = async (shownItems) => void (items = shownItems);
  await run('open', p);
  return items?.filter((i) => i.label.startsWith('"')).map((i) => `${i.label} ${i.description}`);
};

test('Alt+click on translated text offers its string, then the other language, and selects the chosen one', async () => {
  groups.splice(0, 9, { viewColumn: 1, tabs: [] });
  assert.deepEqual(await list(translated(1, 'ຍົກເລີກ')), ['"ຍົກເລີກ" cancel · translations.js:3', '"Cancel" cancel · translations.js:2']);
  quickPick = async (items) => items.find((i) => i.label === '"Cancel"');
  await run('open', translated(1, 'ຍົກເລີກ'));
  assert.deepEqual([shown.start.line, shown.start.character, shown.end.character], [1, 17, 23]);
});

test('Alt+click lists every string it could be when no key confirms one, and none for other text', async () => {
  groups.splice(0, 9, { viewColumn: 1, tabs: [] });
  assert.deepEqual(await list(translated(2, 'ຍົກເລີກ')), ['"ຍົກເລີກ" cancel · translations.js:3', '"ຍົກເລີກ" void · translations.js:3']);
  assert.equal(await list(translated(4, 'Bounmy')), undefined);
});

test('Alt+click follows a translation file that is edited but not saved', async (t) => {
  groups.splice(0, 9, { viewColumn: 1, tabs: [] });
  unsaved.set(dictionary, `// one line more\n${fs.readFileSync(dictionary, 'utf8')}`);
  t.after(() => unsaved.clear());
  assert.equal((await list(translated(1, 'Cancel')))[0], '"Cancel" cancel · translations.js:3');
});

test('a click mentions the translation line only when one key and one language fit', async () => {
  const mentions = async (p) => {
    groups.splice(0, 9, { viewColumn: 1, tabs: [] });
    mentioned = [];
    await run('pick', { note: '', picks: [].concat(p) });
    return mentioned;
  };
  assert.deepEqual(await mentions(translated(1, 'ຍົກເລີກ')), ['Buttons.jsx:1', 'translations.js:3']);
  assert.deepEqual(await mentions(translated(2, 'ຍົກເລີກ')), ['Buttons.jsx:2']);
  assert.deepEqual(await mentions(translated(3, 'OK')), ['Buttons.jsx:3']);
  assert.deepEqual(await mentions(pick), ['Card.jsx:2']);
});

const claudeTab = { label: 'Claude Code', input: { viewType: 'mainThreadWebview-claudeVSCodePanel' } };
const sendNote = async (note, picks, focusClaude, changes) => {
  groups.splice(0, 9, { viewColumn: 1, tabs: [], activeTab: undefined });
  [mentioned, messages, clipboard] = [[], [], 'mine'];
  const pasted = [];
  executed = (name) => {
    if (name === 'claude-vscode.focus' && focusClaude) groups[0].activeTab = claudeTab;
    if (name === 'editor.action.clipboardPasteAction') pasted.push(clipboard);
  };
  const result = await run('pick', { note, picks, changes });
  executed = () => {};
  return { pasted, result };
};

test('several picks are mentioned together, a shared line once, then the note is pasted and the clipboard put back', async () => {
  const { pasted } = await sendNote('make both bigger', [translated(1, 'ຍົກເລີກ'), translated(1, 'Cancel'), translated(3, 'OK')], true);
  assert.deepEqual(mentioned, ['Buttons.jsx:1', 'translations.js:3', 'translations.js:2', 'Buttons.jsx:3']);
  assert.deepEqual(pasted, [' make both bigger']);
  assert.equal(clipboard, 'mine');
});

test('a note is never pasted when a Claude tab is not the active one: it waits on the clipboard', async () => {
  const { pasted } = await sendNote('make it bigger', [translated(3, 'OK')], false);
  assert.deepEqual(pasted, []);
  assert.equal(clipboard, 'make it bigger');
  assert.match(messages[0], /paste/i);
});

test('without a note nothing touches the clipboard', async () => {
  assert.deepEqual((await sendNote('', [translated(3, 'OK')], true)).pasted, []);
  assert.equal(clipboard, 'mine');
});

test('a pick that matches nothing is counted, and does not stop the others', async () => {
  const lost = { ...pick, components: ['Nowhere'], source: '' };
  assert.deepEqual((await sendNote('', [lost, translated(3, 'OK')], true)).result, { missed: 1 });
  assert.deepEqual(mentioned, ['Buttons.jsx:3']);
  await assert.rejects(sendNote('', [lost], true), /no source file/);
});

test('Alt+click says when the text is not in the project, and offers the class names in the code', async () => {
  groups.splice(0, 9, { viewColumn: 1, tabs: [] });
  messages = [];
  let items;
  quickPick = async (all) => void (items = all);
  await run('open', { ...translated(5, 'Bounmy'), classes: 'h-12 px-4' });
  assert.ok(items.some((i) => /"Bounmy" isn't written in this project/.test(i.label)));
  const classes = items.find((i) => i.label === 'h-12 px-4');
  await classes.go();
  assert.deepEqual([shown.start.line, shown.start.character, shown.end.character], [4, 24, 33]);
  // With nothing else to choose, the code opens straight away and the status bar says it.
  await run('open', translated(4, 'Bounmy'));
  assert.match(messages[0], /isn't written in this project/);
});

test('a peek gives the key and other languages, and nothing when unsure', async () => {
  assert.deepEqual(await run('peek', translated(1, 'ຍົກເລີກ')), { translation: 'cancel · "Cancel"' });
  assert.deepEqual(await run('peek', translated(2, 'ຍົກເລີກ')), {});
  assert.deepEqual(await run('peek', pick), {});
  assert.deepEqual(await run('peek', { ...pick, source: '' }), {});
});

test('a dev server on an unusual port can be chosen when another app is on a usual one', async (t) => {
  const context = { subscriptions: [] };
  activate(context);
  t.after(() => context.subscriptions.forEach((s) => s.dispose()));
  groups.splice(0, 9, { viewColumn: 1, tabs: [] });
  quickPick = async (items) => items.find((i) => /^Other port/.test(i));
  await commands['elementToClaude.open']();
  assert.deepEqual(proxied, [3005]);
});

const TEXTS = { [dictionary]: fs.readFileSync(dictionary, 'utf8'), [shop]: SHOP, [menu]: MENU, [sheet]: SHEET };
const disk = (f) => fs.readFileSync(f, 'utf8');
const inShop = (line, column, text) => ({ ...pick, text, components: ['Shop'], source: `${shop}:${line}:${column}` });
// The files as they were, then what the box would show for the element.
const wordsOf = async (p) => {
  unsaved.clear();
  for (const c of (await run('changes', {})).changes) await run('undo', { undo: c.id });
  return (await run('inspect', p)).words;
};
const saveAll = (...edits) => run('save', { edits: edits.map(([spot, value]) => ({ spot, value })) });

test('translated words come with every language, and saving writes both files lines in one go', async () => {
  const words = await wordsOf(translated(1, 'ຍົກເລີກ'));
  assert.equal(words.state, 'one');
  assert.equal(words.key, 'cancel');
  assert.deepEqual(words.places.map((p) => [p.where, p.lang, p.value]), [['translations.js:3', 'lo', 'ຍົກເລີກ'], ['translations.js:2', 'en', 'Cancel']]);
  const r = await saveAll([words.places[0].spot, 'ຍົກເລີກບິນ'], [words.places[1].spot, 'Void "it"']);
  assert.deepEqual([r.saved, r.unsaved], [['translations.js:3', 'translations.js:2'], false]);
  assert.equal(disk(dictionary), TEXTS[dictionary].replace('"ຍົກເລີກ"', '"ຍົກເລີກບິນ"').replace('"Cancel"', '"Void \\"it\\""'));
  // The new places are right at once, before any file watcher has run.
  const again = (await run('inspect', translated(1, 'ຍົກເລີກບິນ'))).words;
  assert.equal(again.places[1].value, 'Void "it"');
  assert.deepEqual(await run('undo', { undo: r.undo }), { undone: true });
  assert.equal(disk(dictionary), TEXTS[dictionary]);
});

test('words in the JSX itself, and in a prop, are one place', async () => {
  const go = await wordsOf(inShop(5, 28, 'Go'));
  assert.deepEqual([go.state, go.places.map((p) => [p.where, p.code])], ['one', [['Shop.jsx:5', 'const d = <b>{a}</b>, e = <b>Go</b>']]]);
  await saveAll([go.places[0].spot, 'Go {now}']);
  assert.match(disk(shop), /<b>Go &#123;now&#125;<\/b>/);
  const label = await wordsOf(inShop(4, 11, 'New'));
  await assert.rejects(saveAll([label.places[0].spot, 'So "new"']), /can't stand inside/);
  assert.equal(disk(shop), SHOP);
});

test('a neighbour with the same words is not taken for the element', async () => {
  assert.equal((await wordsOf(inShop(5, 11, 'Go'))).state, 'choose');
  const twice = await wordsOf(inShop(6, 11, 'Yes'));
  assert.deepEqual([twice.state, twice.places.length], ['choose', 2]);
});

test('words in two files offer both, each with its code, and both can be changed', async () => {
  const words = await wordsOf(inShop(2, 11, 'Latte'));
  assert.equal(words.state, 'choose');
  assert.deepEqual(words.places.map((p) => [p.where, p.code]), [['Shop.jsx:1', 'const bill = ["Latte"]'], ['menu.js:1', "export const menu = ['Latte', 'Mocha']"]]);
  const r = await saveAll(...words.places.map((p) => [p.spot, "Joe's"]));
  assert.deepEqual([disk(shop).split('\n')[0], disk(menu)], ['const bill = ["Joe\'s"]', "export const menu = ['Joe\\'s', 'Mocha']\n"]);
  await run('undo', { undo: r.undo });
  assert.deepEqual([disk(shop), disk(menu)], [SHOP, MENU]);
});

test('a price is data, and an element without words has none', async () => {
  assert.equal((await wordsOf(inShop(3, 11, '₭28,000'))).state, 'data');
  assert.equal((await wordsOf(inShop(3, 11, ''))).state, 'none');
});

test('nothing is written when one of the files changed after the pick', async () => {
  const { places } = await wordsOf(inShop(2, 11, 'Latte'));
  fs.writeFileSync(menu, '// new line\n' + MENU);
  assert.deepEqual(await saveAll([places[0].spot, 'Tea'], [places[1].spot, 'Tea']), { changed: 'menu.js' });
  assert.equal(disk(shop), SHOP);
  assert.equal(disk(menu), '// new line\n' + MENU);
  fs.writeFileSync(menu, MENU);
});

test('a file with unsaved typing is edited but left unsaved', async () => {
  await wordsOf(pick);
  unsaved.set(menu, MENU + '// typing');
  const { places } = (await run('inspect', inShop(2, 11, 'Latte'))).words;
  const r = await saveAll([places[1].spot, 'Tea']);
  assert.equal(r.unsaved, true);
  assert.equal(disk(menu), MENU);
  assert.equal(unsaved.get(menu), MENU.replace('Latte', 'Tea') + '// typing');
  await run('undo', { undo: r.undo });
  assert.equal(unsaved.get(menu), MENU + '// typing');
  unsaved.clear();
});

test('undo keeps what was typed elsewhere, and refuses once the spot itself was changed', async () => {
  const { places } = await wordsOf(inShop(2, 11, 'Latte'));
  const r = await saveAll([places[1].spot, 'Tea']);
  unsaved.set(menu, disk(menu).replace('Tea', 'Te'));
  assert.deepEqual(await run('undo', { undo: r.undo }), { changed: 'menu.js' });
  assert.equal(unsaved.get(menu), MENU.replace('Latte', 'Te'));
  unsaved.set(menu, '// top\n' + disk(menu) + '// more');
  assert.deepEqual(await run('undo', { undo: r.undo }), { undone: true });
  // Unsaved typing is the user's to save.
  assert.equal(unsaved.get(menu), '// top\n' + MENU + '// more');
  assert.match(disk(menu), /Tea/);
  fs.writeFileSync(menu, MENU);
  unsaved.clear();
});

test('every save is a change of its own: listed, undone in any order, and brought back', async () => {
  const [pay, row] = await groupsOf(['.pay', 0, 2], ['.row button']);
  const valueOf = (group, prop) => group.decls.find((d) => d.prop === prop).spot;
  const name = 'button "Pay"';
  const save = async (...edits) => run('save', { edits: edits.map(([spot, value, prop]) => ({ spot, value, prop })), name });
  const first = await save([valueOf(pay, 'color'), '#000']);
  const middle = await save([valueOf(row, 'min-height'), '60px'], [row.add, 'gap: 4px']);
  const again = (await run('inspect', styled(['.pay', 0, 2], ['.row button']))).groups[1];
  const last = await save([valueOf(again, 'color'), 'red']);
  const { changes, redo } = await run('changes', {});
  assert.equal(redo, false);
  assert.deepEqual(changes.map((c) => [c.id, c.where, c.name, c.blocked, c.lines]), [
    [last.undo, 'shop.css:5', name, false, [{ prop: 'color', from: 'var(--ink)', to: 'red' }]],
    [middle.undo, 'shop.css:5', name, false, [{ prop: 'min-height', from: '52px', to: '60px' }, { prop: 'gap', from: '', to: '4px' }]],
    [first.undo, 'shop.css:2', name, false, [{ prop: 'color', from: '#FFF', to: '#000' }]],
  ]);
  assert.match(changes[0].at, /^s\d+$/);
  const all = disk(sheet);
  assert.deepEqual(await run('undo', { undo: middle.undo }), { undone: true });
  assert.equal(disk(sheet), SHEET.replace('#FFF', '#000').replace('var(--ink)', 'red'));
  assert.equal((await run('changes', {})).redo, true);
  assert.deepEqual(await run('redo', {}), { redone: true, saved: ['shop.css:5'] });
  assert.equal(disk(sheet), all);
  for (const id of [first, last, middle]) assert.deepEqual(await run('undo', { undo: id.undo }), { undone: true });
  assert.equal(disk(sheet), SHEET);
  assert.deepEqual((await run('changes', {})).changes, []);
});

test('a value can be taken off, declaration and all, but only when asked for', async () => {
  const [pay] = await groupsOf(['.pay', 0, 2]);
  await assert.rejects(saveAll([pay.decls[0].spot, '']), /empty/);
  await assert.rejects(run('save', { edits: [{ spot: pay.add, value: '', off: true }] }), /taken off/);
  const r = await run('save', { edits: [{ spot: pay.decls[0].spot, value: '', off: true }] });
  assert.equal(disk(sheet), SHEET.replace('\n  color: #FFF;', ''));
  assert.deepEqual((await run('changes', {})).changes[0].lines, [{ prop: 'color', from: '#FFF', to: '' }]);
  await run('undo', { undo: r.undo });
  assert.equal(disk(sheet), SHEET);
});

test('a value changed twice: the first change waits for the second', async () => {
  const [pay] = await groupsOf(['.pay', 0, 2]);
  const one = await saveAll([pay.decls[0].spot, '#111']);
  const [again] = (await run('inspect', styled(['.pay', 0, 2]))).groups;
  const two = await saveAll([again.decls[0].spot, '#222']);
  assert.deepEqual(await run('undo', { undo: one.undo }), { blocked: true });
  assert.deepEqual((await run('changes', {})).changes.map((c) => c.blocked), [false, true]);
  assert.equal(disk(sheet), SHEET.replace('#FFF', '#222'));
  await run('undo', { undo: two.undo });
  assert.deepEqual(await run('undo', { undo: one.undo }), { undone: true });
  assert.equal(disk(sheet), SHEET);
});

// A stand-in for Git in VS Code: one repository for each folder or file given.
function gitWith(...roots) {
  const repositories = roots.map((root) => {
    const listeners = [];
    const repo = {
      root,
      rootUri: uri(root),
      inputBox: { value: '' },
      state: { HEAD: { commit: 'one' }, workingTreeChanges: [], indexChanges: [], mergeChanges: [], onDidChange: (f) => (listeners.push(f), disposable()) },
      commit(...left) {
        repo.state.HEAD = { commit: `${repo.state.HEAD.commit}+` };
        repo.state.workingTreeChanges = left.map((f) => ({ uri: uri(f) }));
        for (const f of listeners) f();
      },
    };
    return repo;
  });
  git = { enabled: true, getAPI: () => ({ getRepository(u) {
    const repo = repositories.find((r) => u.fsPath.startsWith(r.root));
    return repo ? { ...repo } : null; // VS Code's Git answers with a new object each time
  } }) };
  return repositories;
}

const twoFiles = async () => {
  const { places } = await wordsOf(inShop(2, 11, 'Latte'));
  await saveAll([places[1].spot, 'Tea']);
  const [pay] = (await run('inspect', styled(['.pay', 0, 2]))).groups;
  await saveAll([pay.decls[0].spot, '#000']);
};

test('review fills in an empty commit message and its own earlier one, never what someone typed', async () => {
  const [repo] = gitWith(dir);
  await twoFiles();
  assert.equal((await run('changes', {})).git, true);
  let opened;
  executed = (name) => (opened = name);
  assert.deepEqual(await run('review', {}), { git: true, kept: false });
  assert.equal(opened, 'workbench.view.scm');
  assert.equal(repo.inputBox.value, 'Change text and colour in 2 files\n\n- "Latte" to "Tea"\n- color #FFF to #000');
  await run('undo', { undo: (await run('changes', {})).changes[0].id });
  await run('review', {});
  assert.equal(repo.inputBox.value, 'Change text in menu.js');
  repo.inputBox.value = 'My own words';
  assert.deepEqual(await run('review', {}), { git: true, kept: true });
  assert.equal(repo.inputBox.value, 'My own words');
  executed = () => {};
});

test('each repository gets the message for its own files, and without Git there is none', async () => {
  const repos = gitWith(menu, sheet);
  await twoFiles();
  await run('review', {});
  assert.deepEqual(repos.map((r) => r.inputBox.value), ['Change text in menu.js', 'Change colour in shop.css']);
  for (const none of [undefined, { enabled: false, getAPI() { throw new Error('Git model not found'); } }]) {
    git = none;
    assert.equal((await run('changes', {})).git, false);
    assert.deepEqual(await run('review', {}), { git: false });
  }
});

test('what is committed leaves the list, and the rest stays', async () => {
  const [repo] = gitWith(`${dir}/`); // not the root of the test above, which is watched already
  await twoFiles();
  const wheres = async () => (await run('changes', {})).changes.map((c) => c.where);
  assert.deepEqual(await wheres(), ['shop.css:2', 'menu.js:1']);
  repo.commit(menu);
  assert.deepEqual(await wheres(), ['menu.js:1']);
  unsaved.set(menu, disk(menu));
  repo.commit();
  assert.deepEqual(await wheres(), ['menu.js:1'], 'still unsaved, so not in the commit');
  unsaved.clear();
  repo.commit();
  assert.deepEqual(await wheres(), []);
  for (const [f, text] of Object.entries(TEXTS)) fs.writeFileSync(f, text);
  git = undefined;
});

test('a note about the page goes to Claude with the address of the dev server', async () => {
  const tell = async (focusClaude, note) => {
    groups.splice(0, 9, { viewColumn: 1, tabs: [], activeTab: undefined });
    clipboard = 'mine';
    const pasted = [];
    executed = (name) => {
      if (name === 'claude-vscode.focus' && focusClaude) groups[0].activeTab = claudeTab;
      if (name === 'editor.action.clipboardPasteAction') pasted.push(clipboard);
    };
    const answer = await run('tell', note);
    executed = () => {};
    return { pasted, answer };
  };
  const note = { note: 'the menu is too wide', url: 'http://localhost:5305/menu?x=1' }; // Touchup's address for port 3005, opened above
  assert.deepEqual(await tell(true, note), { pasted: [' On http://localhost:3005/menu?x=1: the menu is too wide'], answer: { pasted: true } });
  assert.equal(clipboard, 'mine');
  assert.deepEqual(await tell(false, note), { pasted: [], answer: { pasted: false } });
  assert.match(clipboard, /the menu is too wide/);
});

test('an id the extension never gave out is refused', async () => {
  await assert.rejects(saveAll(['s999999', 'x']), /pick it again/i);
  await assert.rejects(run('undo', { undo: 'u999' }), /Cmd\+Z/);
});

const styled = (...cascade) => ({ ...inShop(3, 11, ''), cascade: cascade.map(([selector, nth = 0, total = 1]) => ({ file: sheet, selector, nth, total })) });
const groupsOf = async (...rules) => {
  await wordsOf(pick);
  return (await run('inspect', styled(...rules))).groups;
};

test('the values of each rule come with their place, and one is saved without touching the rest', async () => {
  const [pay, row] = await groupsOf(['.pay', 0, 2], ['.row button']);
  assert.deepEqual([pay.rule, pay.selector, pay.where, row.rule, row.where], [0, '.pay', 'shop.css:1', 1, 'shop.css:5']);
  assert.deepEqual(pay.decls.map((d) => [d.prop, d.value, !!d.spot]), [['color', '#FFF', true], ['background', '$brand', false]]);
  assert.deepEqual(pay.colours, ['#fff', '#2f6b4f']);
  const r = await saveAll([row.decls[0].spot, '64px']);
  assert.deepEqual(r.saved, ['shop.css:5']);
  assert.equal(disk(sheet), SHEET.replace('52px', '64px'));
});

test('a selector written twice is told apart by its order, and not guessed when the page has more of them', async () => {
  const [small] = await groupsOf(['.pay', 1, 2]);
  assert.equal(small.where, 'shop.css:7');
  await saveAll([small.decls[0].spot, 'red']);
  assert.equal(disk(sheet), SHEET.replace('#2f6b4f', 'red'));
  const [unsure] = await groupsOf(['.pay', 0, 3]);
  assert.deepEqual([unsure.where, unsure.add, unsure.decls.some((d) => d.spot)], ['shop.css:1', undefined, false]);
});

test('a property is added to the rule, together with a changed value', async () => {
  const [pay, row] = await groupsOf(['.pay', 0, 2], ['.row button']);
  const r = await saveAll([pay.add, 'Font-weight :  700 '], [row.add, 'gap: 4px'], [row.decls[1].spot, 'red']);
  assert.equal(disk(sheet), SHEET.replace('$brand;\n', '$brand;\n  font-weight: 700;\n').replace('color: var(--ink) }', 'color: red; gap: 4px; }'));
  assert.deepEqual(r.saved, ['shop.css:4', 'shop.css:6']);
  const [again] = await groupsOf(['.pay', 0, 2]);
  for (const bad of ['700', 'a b: 1', 'color:', 'color: red; } body { top: 0', '}: x']) await assert.rejects(saveAll([again.add, bad]), undefined, bad);
  assert.equal(disk(sheet), SHEET);
});

test('two properties are added to one rule in one save, and undone together', async () => {
  const [pay, row] = await groupsOf(['.pay', 0, 2], ['.row button']);
  const { undo } = await saveAll([pay.add, 'margin-left: 4px'], [pay.add, 'margin-top: 8px'], [row.add, 'gap: 4px'], [row.add, 'min-height: 9px']);
  assert.equal(disk(sheet), SHEET.replace('$brand;\n', '$brand;\n  margin-left: 4px;\n  margin-top: 8px;\n').replace('color: var(--ink) }', 'color: var(--ink); gap: 4px; min-height: 9px; }'));
  await run('undo', { undo });
  assert.equal(disk(sheet), SHEET);
});

test('a rule that is nowhere in the project is left out, and a rule opens in the editor', async () => {
  assert.deepEqual(await groupsOf(['.px-4']), []);
  const [, row] = await groupsOf(['.pay', 0, 2], ['.row button']);
  groups.splice(0, 9, { viewColumn: 1, tabs: [] });
  await run('goto', { spot: row.at });
  assert.equal(shown.start.line, 4);
  await assert.rejects(saveAll([row.at, 'x']), /pick it again/i);
});

const TAGGED = 'const list = names.map((n) => <Chip className="ms-2" />)\nfunction Chip({ className }) {\n  return <b className={cn(\'h-12 px-4 \', on ? "px-4 font-bold" : "px-4 font-normal", className)}>{n}</b>\n}\n';
const classesOf = async (classes, owners = []) => {
  fs.writeFileSync(tagged, TAGGED);
  return (await run('inspect', { ...pick, text: '', components: ['Chip'], source: `${tagged}:3:10`, classes, owners })).classes;
};

test('the classes of the element come with their place, each from the string it was written in', async () => {
  const found = await classesOf('h-12 px-4 font-bold');
  assert.deepEqual(found.map((g) => [g.where, g.owner, g.classes.map((c) => c.value)]), [['Tagged.jsx:3', undefined, ['h-12', 'px-4']], ['Tagged.jsx:3', undefined, ['font-bold']]]);
  const [first, second] = found;
  const r = await saveAll([first.classes[1].spot, 'px-5'], [first.add, 'gap-2'], [second.classes[0].spot, 'font-black']);
  assert.deepEqual(r.saved, ['Tagged.jsx:3']);
  assert.equal(disk(tagged), TAGGED.replace("px-4 '", "px-5 gap-2 '").replace('font-bold', 'font-black'));
});

test('an element that a library makes, like <motion.div>, is found where the project writes it', async (t) => {
  // Generated 3:1 is Tagged.jsx 3:10.
  const map = Buffer.from(JSON.stringify({ version: 3, sources: ['Tagged.jsx'], mappings: ';;AAES' })).toString('base64');
  const server = new (require('http').Server)((_, res) => res.end(`a\nb\nc\n//# sourceMappingURL=data:application/json;base64,${map}`));
  await new Promise((done) => server.listen(0, 'localhost', done));
  t.after(() => server.close());
  const at = `http://localhost:${server.address().port}`;
  fs.writeFileSync(tagged, TAGGED);
  const inLibrary = `Error\n    at MotionDOMComponent (${at}/node_modules/motion.js:9:9)`;
  const owners = [{ name: 'motion.b', stack: `Error\n    at Chip (${at}/Tagged.js:3:12)`, hasText: false }];
  const { classes } = await run('inspect', { ...pick, text: '', components: ['motion.b', 'Chip'], source: '', stack: inLibrary, classes: 'h-12 px-4 font-bold', owners });
  // The owner tells the page which other elements come from this line: in the library, all of them do.
  assert.deepEqual(classes.map((g) => [g.where, g.owner, g.classes.map((c) => c.value)]), [['Tagged.jsx:3', 0, ['h-12', 'px-4']], ['Tagged.jsx:3', 0, ['font-bold']]]);
});

test('a class with a space or a quote in it is refused', async () => {
  const [first] = await classesOf('h-12 px-4');
  for (const bad of ['a b', "a'b", '', 'a{b}']) await assert.rejects(saveAll([first.classes[0].spot, bad]), undefined, bad);
  assert.equal(disk(tagged), TAGGED);
});

test('values tried on the page go along with the note, or on their own, and are not written', async () => {
  const [pay] = await groupsOf(['.pay', 0, 2]);
  const [first] = await classesOf('h-12 px-4');
  const { places } = await wordsOf(translated(1, 'ຍົກເລີກ'));
  const changes = [{ spot: pay.decls[0].spot, value: 'red' }, { spot: pay.add, value: 'gap: 4px' }, { spot: first.classes[0].spot, value: 'h-14' }, { spot: first.add, value: 'gap-2' }, { spot: places[0].spot, value: 'ປິດ' }, { spot: 's999999', value: 'x' }];
  const all = 'Tried on the page, not saved: color #FFF → red (shop.css:2); new line gap: 4px (shop.css:3); h-12 → h-14 (Tagged.jsx:3); new class gap-2 (Tagged.jsx:3); "ຍົກເລີກ" → "ປິດ" (translations.js:3)';
  assert.deepEqual((await sendNote('Too pale', [pick], true, changes)).pasted, [` Too pale. ${all}`]);
  assert.deepEqual((await sendNote('Why?', [pick], true, changes.slice(5))).pasted, [' Why?']);
  assert.deepEqual((await sendNote('', [pick], true, changes)).pasted, [` ${all}`]);
  assert.equal(disk(sheet), SHEET);
});

const NOTES = path.join(dir, 'ui-notes.md');
const kept = async () => (await run('notes', {})).notes;

test('Keep writes a note with its place and what was tried, and Tick ticks it', async (t) => {
  t.after(() => fs.rmSync(NOTES, { force: true }));
  assert.deepEqual(await run('notes', {}), { notes: [] });
  assert.equal(fs.existsSync(NOTES), false);
  const [pay] = await groupsOf(['.pay', 0, 2]);
  const one = { ...pick, tag: 'button', classes: 'pay big wide', url: 'http://localhost:7473/orders?x=1', selector: 'main > button' };
  assert.deepEqual(await run('keep', { note: 'Too pale', picks: [one], changes: [{ spot: pay.decls[0].spot, value: 'red' }] }), { saved: 'ui-notes.md', unsaved: false });
  assert.equal(disk(NOTES), '# UI notes\n\n- [ ] Too pale (button.pay.big, Card.jsx:2) <!-- /orders | main > button -->\n      try color #FFF → red (shop.css:2)\n');
  await run('keep', { note: 'Both', picks: [one, { ...one, selector: 'main > i', source: '', components: [] }], changes: [] });
  const notes = await kept();
  assert.deepEqual(notes.map((n) => [n.n, n.note, n.where, n.path, n.selector]), [[1, 'Too pale', 'Card.jsx:2', '/orders', 'main > button'], [2, 'Both', 'Card.jsx:2', '/orders', 'main > button'], [3, 'Both', '', '/orders', 'main > i']]);
  assert.deepEqual(await run('tick', { raw: notes[0].raw }), {});
  assert.deepEqual((await kept()).map((n) => n.done), [true, false, false]);
  await run('keep', { note: 'Only this', picks: [one], changes: [], raw: notes[1].raw });
  assert.deepEqual((await kept()).map((n) => n.note), ['Too pale', 'Only this', 'Both']);
  assert.deepEqual(await run('tick', { raw: notes[1].raw }), { changed: 'ui-notes.md' });
  assert.deepEqual(await run('keep', { note: 'x', picks: [one], changes: [], raw: notes[1].raw }), { changed: 'ui-notes.md' });
});

test('Send all mentions the notes file once, with what to do', async (t) => {
  t.after(() => fs.rmSync(NOTES, { force: true }));
  await assert.rejects(run('send-notes', {}), /no notes/i);
  await run('keep', { note: 'a', picks: [pick, translated(1, 'Cancel')], changes: [] });
  groups.splice(0, 9, { viewColumn: 1, tabs: [], activeTab: undefined });
  [mentioned, clipboard] = [[], 'mine'];
  const pasted = [];
  executed = (name) => {
    if (name === 'claude-vscode.focus') groups[0].activeTab = claudeTab;
    if (name === 'editor.action.clipboardPasteAction') pasted.push(clipboard);
  };
  await run('send-notes', {});
  executed = () => {};
  assert.deepEqual(mentioned.map((m) => m.split(':')[0]), ['ui-notes.md']);
  assert.deepEqual(pasted, [' Work through the open notes and tick each one off when it is done.']);
});

test('the button shows in a plain HTML project too', () => assert.equal(buttonShown, true));

test('words on a plain HTML page are changed in the file of that page', async () => {
  const home = path.join(dir, 'index.html');
  const about = path.join(dir, 'about', 'index.html');
  fs.mkdirSync(path.dirname(about), { recursive: true });
  pages = { [home]: '<title>Work</title>\n<a>Work</a>\n<h2>Work</h2>\n<p>Fish &amp; chips</p>\n', [about]: '<h1>Work</h1>\n' };
  for (const [f, text] of Object.entries(pages)) fs.writeFileSync(f, text);
  const on = (url, text, nth, total) => ({ ...pick, url: `http://localhost:7473${url}`, text, components: [], source: '', place: { nth, total } });
  const where = (w) => [w.state, w.places.map((p) => p.where)];
  assert.deepEqual(where(await wordsOf(on('/', 'Work', 1, 2))), ['one', ['index.html:3']]);
  assert.deepEqual(where(await wordsOf(on('/index.html?a=1', 'Work', 0, 2))), ['one', ['index.html:2']]);
  assert.deepEqual(where(await wordsOf(on('/about/', 'Work', 0, 1))), ['one', [path.join('about', 'index.html') + ':1']]);
  assert.deepEqual(where(await wordsOf(on('/about', 'Work', 0, 1))), ['one', [path.join('about', 'index.html') + ':1']]);
  // A script added one more to the page, so which one it is, is not certain.
  assert.deepEqual(where(await wordsOf(on('/', 'Work', 2, 3))), ['choose', ['index.html:2', 'index.html:3']]);
  // Written by a script instead.
  assert.deepEqual(where(await wordsOf(on('/', 'Mocha', 0, 1))), ['choose', ['menu.js:1']]);
  assert.deepEqual(where(await wordsOf(on('/', 'Nowhere', 0, 1))), ['data', []]);
  assert.deepEqual(where(await wordsOf(on('/%E0%A4%A', 'Work', 0, 1))), ['data', []]);

  const { places } = await wordsOf(on('/', 'Fish & chips', 0, 1));
  const { undo } = await saveAll([places[0].spot, 'Fish < {rice} & chips']);
  assert.equal(fs.readFileSync(home, 'utf8'), pages[home].replace('Fish &amp; chips', 'Fish &lt; {rice} &amp; chips'));
  await run('undo', { undo });
  assert.equal(fs.readFileSync(home, 'utf8'), pages[home]);
  pages = {};
});
