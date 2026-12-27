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

const uri = (fsPath) => ({ fsPath });
const document = (fsPath) => {
  const text = fs.readFileSync(fsPath, 'utf8');
  const lines = text.split('\n');
  const offsetAt = (p) => lines.slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.character;
  const positionAt = (o) => ({ line: text.slice(0, o).split('\n').length - 1, character: o - (text.lastIndexOf('\n', o - 1) + 1) });
  return { fsPath, lineCount: lines.length, getText: () => text, lineAt: (n) => ({ text: lines[n], range: n }), offsetAt, positionAt, validatePosition: (p) => p, validateRange: (r) => r };
};

const disposable = () => ({ dispose() {} });
const groups = [];
const commands = {};
let quickPick;
let shown;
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
    findFiles: async () => [uri(file)],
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
    createOutputChannel: () => ({ appendLine() {}, dispose() {} }),
    createTextEditorDecorationType: disposable,
    createStatusBarItem: () => ({ show() {}, dispose() {} }),
    onDidChangeWindowState: disposable,
  },
  commands: { executeCommand: async () => {}, registerCommand: (name, fn) => ((commands[name] = fn), { dispose() {} }) },
  env: {},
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
  await run('pick', pick);
  assert.deepEqual(open(), [['Reading.md']]);
});

test('a pick of a file open in another group uses that tab', async () => {
  groups.splice(0, 9, { viewColumn: 1, tabs: [tab('Reading.md', true)] }, { viewColumn: 2, tabs: [tab('Card.jsx', false)] });
  await run('pick', pick);
  assert.deepEqual(open(), [['Reading.md'], ['Card.jsx']]);
});

test('Alt+click selects text wrapped over two lines', async () => {
  groups.splice(0, 9, { viewColumn: 1, tabs: [] });
  quickPick = async (items) => items.find((i) => i.label === '"Add to cart"');
  await run('open', pick);
  assert.deepEqual([shown.start.line, shown.start.character, shown.end.line, shown.end.character], [2, 4, 3, 8]);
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
