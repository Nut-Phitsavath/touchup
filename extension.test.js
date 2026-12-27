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
// path -> text typed in the editor and not saved.
const unsaved = new Map();

const uri = (fsPath) => ({ fsPath });
const document = (fsPath) => {
  const text = unsaved.get(fsPath) ?? fs.readFileSync(fsPath, 'utf8');
  const lines = text.split('\n');
  const offsetAt = (p) => lines.slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.character;
  const positionAt = (o) => ({ line: text.slice(0, o).split('\n').length - 1, character: o - (text.lastIndexOf('\n', o - 1) + 1) });
  return { fsPath, uri: uri(fsPath), isDirty: unsaved.has(fsPath), lineCount: lines.length, getText: () => text, lineAt: (n) => ({ text: lines[n], range: n }), offsetAt, positionAt, validatePosition: (p) => p, validateRange: (r) => r };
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
const vscode = {
  Uri: { file: uri, parse: (s) => s },
  Position: class { constructor(line, character) { Object.assign(this, { line, character }); } translate(l, c) { return new vscode.Position(this.line + l, this.character + c); } },
  Range: class { constructor(start, end) { Object.assign(this, { start, end }); } },
  ViewColumn: { Active: -1, Beside: -2 },
  TabInputText: class {},
  TextEditorRevealType: {},
  OverviewRulerLane: {},
  StatusBarAlignment: {},
  QuickPickItemKind: { Separator: -1 },
  ThemeColor: class {},
  workspace: {
    asRelativePath: (p) => path.relative(dir, p.fsPath || p),
    findFiles: async () => [file, dictionary, button].map(uri),
    get textDocuments() { return [...unsaved.keys()].map(document); },
    openTextDocument: async (u) => document(u.fsPath),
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
      mentioned.push(`${path.basename(doc.fsPath)}:${(selection.start?.line ?? selection) + 1}`);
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
    createStatusBarItem: () => ({ show() {}, dispose() {} }),
    onDidChangeWindowState: disposable,
  },
  commands: { executeCommand: async (name) => executed(name), registerCommand: (name, fn) => ((commands[name] = fn), { dispose() {} }) },
  env: { clipboard: { readText: async () => clipboard, writeText: async (t) => void (clipboard = t) } },
};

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

const pick = { selector: '#x', text: 'Add to cart', components: ['Card'], source: `${file}:2`, stack: '', owners: [], rules: [] };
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
const sendNote = async (note, picks, focusClaude) => {
  groups.splice(0, 9, { viewColumn: 1, tabs: [], activeTab: undefined });
  [mentioned, messages, clipboard] = [[], [], 'mine'];
  const pasted = [];
  executed = (name) => {
    if (name === 'claude-vscode.focus' && focusClaude) groups[0].activeTab = claudeTab;
    if (name === 'editor.action.clipboardPasteAction') pasted.push(clipboard);
  };
  const result = await run('pick', { note, picks });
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
