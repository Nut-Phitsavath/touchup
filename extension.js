const vscode = require('vscode');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { findComponent, isProjectSource, parseSource, findRuleLine, findRuleLines, findText, findTexts, findHtmlTexts, findClasses, ruleDeclarations } = require('./core');
const { startProxy, findOpenPorts, isHttps } = require('./proxy');
const { matchWorkspaceFile, positionFromStack, stylesheetSource } = require('./sourcemap');
const { createHandler } = require('./server');
const { encode, addDeclaration, applyEdits, removal, offsetOf, readNotes, noteEntry, addNote: addNoteTo, changeNote, tickNote } = require('./edits');
const { createHistory, commitMessage } = require('./history');
const { readStrings, elementCode, lookupTranslation } = require('./translations');

const BASE_PORT = 5199;
const PORT_COUNT = 10;
const PORTS = Array.from({ length: PORT_COUNT }, (_, i) => BASE_PORT + i);
const PICKER_JS = require('./pickerSource');
const SOURCE_GLOB = '**/*.{tsx,jsx,ts,js,json}';
const CONFIG_JSON = /(?:^|[\\/])(?:package|tsconfig[^\\/]*|[^\\/]*lock)\.json$/;

let server = null;
let port = null;
let focusedAt = 0;
let log = { appendLine() {} };

// path -> text, so a pick doesn't re-read every source file. The watcher in activate() drops stale entries.
// shortcut: keeps the project's source text in memory, fine for apps up to tens of MB of code; bound it if users report memory use.
let sources = null;

async function projectSources() {
  if (!sources) {
    const uris = await vscode.workspace.findFiles(SOURCE_GLOB, '**/node_modules/**');
    sources = new Map(uris.map((u) => u.fsPath).filter((p) => isProjectSource(vscode.workspace.asRelativePath(p)) && !CONFIG_JSON.test(p)).map((p) => [p, null]));
  }
  const cache = sources;
  const missing = [...cache].filter(([, text]) => text === null).map(([p]) => p);
  await Promise.all(missing.map(async (p) => cache.set(p, await fs.promises.readFile(p, 'utf8').catch(() => ''))));
  return [...cache].map(([p, text]) => ({ path: p, text }));
}

// The same with what is typed in the editor and not saved yet.
async function currentSources() {
  const unsaved = new Map(vscode.workspace.textDocuments.filter((d) => d.isDirty).map((d) => [d.uri.fsPath, d.getText()]));
  return (await projectSources()).map((f) => ({ path: f.path, text: unsaved.get(f.path) ?? f.text }));
}

async function locate(components) {
  if (!components.length) return null;
  return findComponent(components, await projectSources());
}

async function fetchText(url) {
  // No redirects: a localhost URL must not lead the extension to another host.
  const res = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: 'error' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

const CANCELLED = Symbol('cancelled');

async function workspaceFiles(rel) {
  const glob = `**/${path.posix.basename(rel).replace(/[[\]{}*?]/g, '[$&]')}`;
  const uris = await vscode.workspace.findFiles(glob, '**/node_modules/**');
  return matchWorkspaceFile(rel, uris.map((u) => u.fsPath));
}

// The workspace file a path from the page or a source map points at. Only asks which file when `ask` is set.
async function findWorkspaceFile(rel, ask) {
  const files = await workspaceFiles(rel);
  if (files.length < 2) return files[0] || null;
  if (!ask) return null;
  const labels = files.map((f) => vscode.workspace.asRelativePath(f));
  const chosen = await vscode.window.showQuickPick(labels, { placeHolder: `${rel} matches several files` });
  return chosen ? files[labels.indexOf(chosen)] : CANCELLED;
}

// One pick maps several stacks through the same modules, so each URL is fetched once per pick.
function cachedFetch() {
  const seen = new Map();
  return (url) => {
    if (!seen.has(url)) seen.set(url, fetchText(url));
    return seen.get(url);
  };
}

// Server Component frames name a file on disk, and the page chooses that name: only Next's build output inside an open folder is read.
function canRead(file) {
  const full = path.resolve(file);
  return /[\\/]\.next[\\/]/.test(full) && /\.(js|map)$/.test(full) && !!vscode.workspace.getWorkspaceFolder(vscode.Uri.file(full));
}
const io = (get = fetchText) => ({ fetchText: get, readFile: (f) => fs.promises.readFile(path.resolve(f), 'utf8'), canRead });

// The picked element's file and line in the workspace. null means fall back to the component-name search.
// A file without a line (Vue) comes back with line null.
async function resolveSource(pick, ask) {
  const own = await ownSource(pick, ask);
  if (own) return own;
  // An element that a library makes, like <motion.div>: the nearest place in the project that uses it.
  const [use] = await resolveChain(pick);
  return use ? { file: use.file, line: use.line, column: use.column, owner: use.owner } : null;
}
async function ownSource(pick, ask) {
  try {
    let pos = await positionFromStack(pick.stack, io());
    if (!pos) {
      // React 18, Vue and Svelte say where the element came from directly.
      const s = parseSource(pick.source);
      if (s) pos = { rel: s.path.replace(/\\/g, '/'), line: s.line, column: s.column };
    }
    if (!pos) return null;
    const file = await findWorkspaceFile(pos.rel, ask);
    if (!file || file === CANCELLED) return file;
    return { file, line: pos.line, column: pos.column };
  } catch (err) {
    log.appendLine(`source lookup failed, using the component name instead: ${err.message}`);
    return null;
  }
}

// Where the components around the element are used, nearest first, as workspace lines: for a badge's text,
// <Badge> in ProductCard.jsx, then <ProductCard tag="New"> in App.jsx. React 19 only; others send no owners.
async function resolveChain(pick) {
  const get = cachedFetch();
  const chain = [];
  for (const [i, owner] of pick.owners.entries()) {
    try {
      const pos = await positionFromStack(owner.stack, io(get));
      const file = pos && (await findWorkspaceFile(pos.rel, false));
      if (file && file !== CANCELLED) chain.push({ file, line: pos.line, column: pos.column, name: owner.name, hasText: owner.hasText, owner: i });
    } catch (err) {
      log.appendLine(`call site lookup failed for <${owner.name || 'unnamed component'}>: ${err.message}`);
    }
  }
  return chain;
}

// The stylesheet line of the first rule the page says styles this element, if it is in the project as written.
// Tailwind, CSS modules and CSS-in-JS produce selectors the source doesn't contain, so they find nothing here.
// A rule's file is Vite's path for the stylesheet, or the URL of a built CSS file (Next), mapped back through its source map.
// The stylesheet in the workspace that a rule on the page comes from.
async function ruleFile(rule, get, ask) {
  const built = /^https?:/i.test(rule.file);
  const rel = built ? (await stylesheetSource(rule.file, rule.selector, io(get))) || new URL(rule.file).pathname : rule.file;
  return findWorkspaceFile(rel.replace(/\\/g, '/').replace(/\?.*$/, ''), ask);
}

async function resolveRule(pick, ask) {
  const get = cachedFetch();
  for (const rule of pick.rules) {
    try {
      const file = await ruleFile(rule, get, ask);
      if (file === CANCELLED) return CANCELLED;
      if (!file) continue;
      const line = findRuleLine(await fs.promises.readFile(file, 'utf8'), rule.selector);
      if (line) return { file, line, column: 1, selector: rule.selector, shared: rule.shared };
    } catch (err) {
      log.appendLine(`stylesheet lookup failed for ${rule.file}: ${err.message}`);
    }
  }
  return null;
}

// With a length, that much is selected, so typing replaces it.
// A short flash in the theme's find-match colours, so the spot stands out more than a plain selection.
let flash = null;
let flashTimer;

async function openAt(file, line, column, length = 0) {
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  // A stale build can point past the end of an edited file: the position is kept inside it.
  const at = doc.validatePosition(new vscode.Position(Math.max(0, line - 1), Math.max(0, column - 1)));
  const selection = doc.validateRange(new vscode.Range(at, doc.positionAt(doc.offsetAt(at) + length)));
  // A browser or Claude tab stays visible: the code opens beside it, not over it.
  const inEditor = vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof vscode.TabInputText;
  const editor = await vscode.window.showTextDocument(doc, { preview: true, selection, viewColumn: inEditor ? vscode.ViewColumn.Active : vscode.ViewColumn.Beside });
  // Centred, so a value far along a long one-line rule is on screen too.
  editor.revealRange(selection, vscode.TextEditorRevealType.InCenter);
  if (!flash) return editor;
  clearTimeout(flashTimer);
  editor.setDecorations(flash, [length ? selection : editor.document.lineAt(at.line).range]);
  flashTimer = setTimeout(() => editor.setDecorations(flash, []), 1500);
  return editor;
}

// The editor's copy, so unsaved changes count.
const docText = async (file) => (await vscode.workspace.openTextDocument(vscode.Uri.file(file))).getText();

// Where the clicked text is written: at the call site that passed it in as a prop (outermost first), else in the element's own JSX.
async function textSpot(pick, exact, chain) {
  if (!pick.text) return null;
  for (const place of [...chain.filter((c) => c.hasText).reverse(), exact]) {
    const hit = findText(await docText(place.file), place.line || 1, pick.text);
    if (hit) return { file: place.file, ...hit };
  }
  return null;
}

// path -> the strings read from it, kept until its text changes.
const stringsOf = new Map();

// The strings in the project's translation files that can be the clicked text, for text that isn't written in the JSX.
async function translationSpots(pick, exact, chain) {
  if (!pick.text) return { certain: false, hits: [] };
  try {
    const read = (await currentSources()).map(({ path: file, text }) => {
      if (stringsOf.get(file)?.text !== text) {
        // Over 1 MB it is data or a bundle, not a translation file.
        stringsOf.set(file, { text, path: file, rel: vscode.workspace.asRelativePath(file), strings: text.length > 1e6 ? [] : readStrings(text) });
      }
      return stringsOf.get(file);
    });
    const places = [exact, ...chain.filter((c) => c.hasText)];
    const codes = await Promise.all(places.map(async (c) => (c.line ? elementCode(await docText(c.file), c.line, c.column) : docText(c.file))));
    return lookupTranslation(read, pick.text, codes);
  } catch (err) {
    log.appendLine(`translation lookup failed: ${err.message}`);
    return { certain: false, hits: [] };
  }
}

// The class strings in the code that end up on the element: in its own JSX, or where its component is used (<Button className="h-12">).
async function classSpots(pick, exact, chain) {
  if (!pick.classes) return [];
  const places = [exact, ...chain].filter((c) => c.line);
  const found = await Promise.all(places.map(async (c) => findClasses(await docText(c.file), c.line, c.column, pick.classes).map((hit) => ({ file: c.file, owner: c.owner, ...hit }))));
  // One place can be found twice: as the element's own line and as a call site.
  return found.flat().filter((f, i, all) => all.findIndex((o) => o.file === f.file && o.line === f.line && o.column === f.column) === i);
}

// Offers the rule's declarations and selects the chosen value, ready to type over. One declaration opens straight away.
async function openRule(rule) {
  const decls = ruleDeclarations(await docText(rule.file), rule.line);
  if (decls.length < 2) return decls.length ? openAt(rule.file, decls[0].line, decls[0].column, decls[0].length) : openAt(rule.file, rule.line, 1);
  const where = vscode.workspace.asRelativePath(rule.file);
  const items = decls.map((d) => ({ label: `${d.prop}: ${d.value}`, description: `${where}:${d.line}`, d }));
  const placeHolder = rule.shared ? `Change which value? ${rule.selector} is shared: it restyles other elements too` : `Change which value of ${rule.selector}?`;
  const chosen = await vscode.window.showQuickPick(items, { placeHolder });
  if (chosen) await openAt(rule.file, chosen.d.line, chosen.d.column, chosen.d.length);
}

async function openCode(pick) {
  const exact = await resolveSource(pick, true);
  if (exact === CANCELLED) return;
  if (exact) {
    const [allChain, rule] = await Promise.all([resolveChain(pick), resolveRule(pick, false)]);
    const chain = allChain.filter((c) => !(samePath(c.file, exact.file) && c.line === exact.line));
    const spot = await textSpot(pick, exact, chain);
    const translations = spot ? [] : (await translationSpots(pick, exact, chain)).hits;
    const decls = rule ? ruleDeclarations(await docText(rule.file), rule.line) : [];
    // A rule of its own is where its look is set. Without one (Tailwind) it is the class names.
    const classes = rule && !rule.shared ? [] : await classSpots(pick, exact, chain);
    const missing = pick.text && !spot && !translations.length ? `"${pick.text}" isn't written in this project: it may be data, or put together in code` : '';
    const where = (file, line) => `${vscode.workspace.asRelativePath(file)}:${line}`;
    const lineText = (file, line) => vscode.workspace.openTextDocument(vscode.Uri.file(file)).then((d) => d.lineAt(line - 1).text.trim(), () => '');
    const group = (label) => ({ label, kind: vscode.QuickPickItemKind.Separator });
    // One list for every small change: the text (first, so Enter edits it), each style value, then the code around it.
    const targets = [
      ...(spot ? [group('Text'), { label: `"${pick.text}"`, description: where(spot.file, spot.line), go: () => openAt(spot.file, spot.line, spot.column, spot.length) }] : []),
      ...(translations.length ? [group('Text')] : []),
      ...translations.map((h) => ({ label: `"${h.value.replace(/\s+/g, ' ')}"`, description: `${h.key} · ${where(h.file, h.line)}`, go: () => openAt(h.file, h.line, h.column, h.length) })),
      ...(missing ? [group('Text'), { label: `$(info) ${missing}` }] : []),
      ...(classes.length ? [group('Class names')] : []),
      ...classes.map((c) => ({ label: c.value, description: where(c.file, c.line), go: () => openAt(c.file, c.line, c.column, c.length) })),
      ...(decls.length ? [group(`Style · ${rule.selector}${rule.shared ? ' (shared: restyles other elements too)' : ''}`)] : []),
      ...decls.map((d) => ({ label: `${d.prop}: ${d.value}`, description: where(rule.file, d.line), go: () => openAt(rule.file, d.line, d.column, d.length) })),
      ...(rule && !decls.length ? [group('Style'), { label: rule.selector, description: where(rule.file, rule.line), go: () => openAt(rule.file, rule.line, 1) }] : []),
      group('Code'),
      { label: 'the element itself', description: where(exact.file, exact.line || 1), detail: exact.line ? await lineText(exact.file, exact.line) : '', go: () => openAt(exact.file, exact.line || 1, exact.column) },
      ...(await Promise.all(chain.map(async (c) => ({ label: c.name ? `where <${c.name}> is used` : 'where this component is used', description: where(c.file, c.line), detail: await lineText(c.file, c.line), go: () => openAt(c.file, c.line, c.column) })))),
    ];
    const choices = targets.filter((t) => t.go);
    if (choices.length === 1) {
      if (missing) vscode.window.setStatusBarMessage(missing, 6000);
      return choices[0].go();
    }
    const chosen = await vscode.window.showQuickPick(targets, { placeHolder: 'Change the text, a style value, or open the code' });
    await chosen?.go?.();
    return;
  }
  const found = await locate(pick.components);
  // Names come from the page: only plain identifiers go into the message.
  const names = pick.components.filter((c) => /^[A-Za-z_]\w*$/.test(c));
  if (!found) throw new Error(names.length ? `${names.join(', ')} not found in this project` : 'no component found here');
  let { path: file, line } = found.matches[0];
  if (found.matches.length > 1) {
    const items = found.matches.map((m) => ({ label: vscode.workspace.asRelativePath(m.path), description: `line ${m.line}`, match: m }));
    const chosen = await vscode.window.showQuickPick(items, { placeHolder: `${found.name} is declared in several files` });
    if (!chosen) return;
    ({ path: file, line } = chosen.match);
  }
  await openAt(file, line, 1);
}

async function openCss(pick) {
  const rule = await resolveRule(pick, true);
  if (rule === CANCELLED) return;
  if (!rule) throw new Error('no stylesheet rule in this project styles it. Tailwind, inline and CSS-in-JS styles live in the JSX: use Alt+click');
  await openRule(rule);
}

const samePath = (a, b) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();

// insertAtMention only reads the active editor, so the file is shown for a moment, and closed again if we opened it.
async function mentionFile(file, line) {
  const openIn = vscode.window.tabGroups.all.find((g) => g.tabs.some((t) => samePath(t.input?.uri?.fsPath, file)));
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  const selection = line ? doc.lineAt(Math.min(line, doc.lineCount) - 1).range : undefined;
  // Not as a preview when it is new: that would replace the user's own preview tab, and closing it would lose both.
  await vscode.window.showTextDocument(doc, { preview: !!openIn, preserveFocus: false, selection, viewColumn: openIn?.viewColumn });
  try {
    await vscode.commands.executeCommand('claude-vscode.insertAtMention');
  } finally {
    if (!openIn) {
      // By path, never "close active": the Claude panel can itself be the active tab.
      for (const group of vscode.window.tabGroups.all) {
        for (const tab of group.tabs) {
          if (samePath(tab.input?.uri?.fsPath, file)) await vscode.window.tabGroups.close(tab);
        }
      }
    }
  }
}

// Only files the project already has: the element's source line, where its component is used, its translation and the CSS rule.
async function mentionsFor(pick) {
  const mentions = [];
  const exact = await resolveSource(pick, false);
  if (exact) {
    mentions.push(exact);
    // The call site that passed the clicked text in as a prop (tag="New"), outermost first. Text written in the element itself needs no extra mention.
    const chain = await resolveChain(pick);
    const top = chain.filter((c) => c.hasText).pop();
    if (top && !(samePath(top.file, exact.file) && top.line === exact.line)) mentions.push(top);
    if (!(await textSpot(pick, exact, chain))) {
      const { certain, hits } = await translationSpots(pick, exact, chain);
      const lines = hits.filter((h) => h.matches);
      if (certain && lines.length === 1) mentions.push(lines[0]);
    }
  } else {
    const found = await locate(pick.components).catch(() => null);
    // Several files declaring the name are all mentioned: Claude can tell which one the page uses.
    if (found) mentions.push(...found.matches.slice(0, 3).map((m) => ({ file: m.path, line: m.line })));
  }
  const rule = await resolveRule(pick, false);
  if (rule) mentions.push(rule);
  return mentions;
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Claude Code takes only file mentions from other extensions, so the note is pasted, and only once a Claude tab is
// the active one: anywhere else it could land in a source file.
async function addNote(note) {
  const inClaude = () => /claudeVSCodePanel/.test(vscode.window.tabGroups.activeTabGroup.activeTab?.input?.viewType || '');
  for (let i = 0; i < 10 && !inClaude(); i++) await pause(100);
  const before = await vscode.env.clipboard.readText();
  if (!inClaude()) {
    await vscode.env.clipboard.writeText(note);
    vscode.window.showInformationMessage('Touchup: your note is on the clipboard. Paste it into Claude after the mentions.');
    return false;
  }
  await vscode.env.clipboard.writeText(` ${note}`);
  await vscode.commands.executeCommand('editor.action.clipboardPasteAction');
  // The panel reads the clipboard after the command has returned.
  await pause(300);
  await vscode.env.clipboard.writeText(before);
  return true;
}

// A note about the page, not about an element. The dev server's own address, since Touchup's is gone once VS Code closes.
async function tell({ note, url }) {
  const page = new URL(url);
  for (const [port, proxy] of proxies) if (String(proxy.port) === page.port) page.port = port;
  await vscode.commands.executeCommand('claude-vscode.focus').then(undefined, () => {}); // without Claude Code the note waits on the clipboard
  return { pasted: await addNote(`On ${page.href}: ${note}`) };
}

// The values tried on the page, as Claude gets to read them.
function triedParts(changes) {
  return changes.map(({ spot, value }) => ({ ...spots.get(spot), value })).filter((s) => s.file && s.kind !== 'place').map((s) => {
    const change = `${s.old} → ${s.value}`;
    const what = s.kind === 'css' ? `${s.prop} ${change}`
      : s.kind === 'add' ? `new line ${s.value}`
      : s.kind === 'class' ? (s.old ? change : `new class ${s.value}`)
      : `"${s.old.replace(/\s+/g, ' ')}" → "${s.value}"`;
    return `${what} (${relative(s.file)}:${s.line})`;
  });
}

const label = (m) => vscode.workspace.asRelativePath(m.file) + (m.line ? `:${m.line}` : '');

async function mention({ note: typed, picks, changes = [] }) {
  const parts = triedParts(changes);
  const tried = parts.length ? `Tried on the page, not saved: ${parts.join('; ')}` : '';
  const note = typed && tried ? `${typed}${/[.!?:;,]$/.test(typed) ? '' : '.'} ${tried}` : typed || tried;
  const perPick = [];
  for (const pick of picks) perPick.push(await mentionsFor(pick));
  const mentions = [...new Map(perPick.flat().map((m) => [label(m), m])).values()];
  if (!mentions.length) throw new Error('no source file or stylesheet in this project matches it');
  await mentionAll(mentions, note);
  const missed = perPick.filter((m) => !m.length).length;
  return missed ? { missed } : {};
}

async function mentionAll(mentions, note) {
  try {
    for (const m of mentions) await mentionFile(m.file, m.line);
    await vscode.commands.executeCommand('claude-vscode.focus');
  } catch (err) {
    // These Claude Code commands are internal and could be renamed, so say what to mention by hand.
    log.appendLine(`mention failed: ${err.message}`);
    const text = mentions.map((m) => `@${label(m)}`).join(' ');
    await vscode.env.clipboard.writeText(note ? `${text} ${note}` : text);
    throw new Error(`couldn't reach the Claude panel. Paste ${text} from your clipboard into Claude.`);
  }
  if (note) await addNote(note);
}

// The key and other languages of translated text, for the label while hovering.
async function peek(pick) {
  const exact = pick.text && (await resolveSource(pick, false));
  if (!exact) return {};
  const chain = await resolveChain(pick);
  if (await textSpot(pick, exact, chain)) return {};
  const { certain, hits } = await translationSpots(pick, exact, chain);
  if (!certain) return {};
  return { translation: [hits[0].key, ...hits.filter((h) => !h.matches).map((h) => `"${h.value}"`)].join(' · ') };
}

const lastFocused = () => (vscode.window.state.focused ? Date.now() : focusedAt);

const DEV_PORTS = [3000, 3001, 3002, 4200, 4321, 5173, 5174, 8000, 8080];
const OTHER_PORT = 'Other port…';
const proxies = new Map();

async function chooseDevPort() {
  const open = await findOpenPorts(DEV_PORTS);
  if (open.length) {
    // Asked even for one: it can be another project's server while yours is on a port not checked here.
    const picked = await vscode.window.showQuickPick([...open.map(String), OTHER_PORT], { placeHolder: 'Which dev server should the picker open?' });
    if (picked !== OTHER_PORT) return picked && Number(picked);
  }
  const typed = await vscode.window.showInputBox({
    prompt: open.length ? 'Which port is your dev server on?' : 'No dev server found on the usual ports. Which port is yours on?',
    validateInput: (v) => (/^\d{1,5}$/.test(v) && Number(v) >= 1 && Number(v) <= 65535 ? null : 'Enter a port number'),
  });
  return typed && Number(typed);
}

// ponytail: the Cursor browser command is internal and could change, so it falls back to Simple Browser, then Chrome.
async function openInBrowser(url) {
  const claudeHere = vscode.window.tabGroups.activeTabGroup.tabs.some((t) => String(t.input?.viewType || '').includes('claudeVSCodePanel'));
  if (claudeHere) await vscode.commands.executeCommand('workbench.action.newGroupRight');
  for (const [command, arg] of [['workbench.action.openBrowserEditor', { url }], ['simpleBrowser.api.open', vscode.Uri.parse(url)]]) {
    try {
      await vscode.commands.executeCommand(command, arg);
      return;
    } catch {
      // Try the next one.
    }
  }
  await vscode.env.openExternal(vscode.Uri.parse(url));
}

async function openWithPicker() {
  const targetPort = await chooseDevPort();
  if (!targetPort) return;
  const secure = await isHttps(targetPort);
  // A dev server restarted with https switched on or off needs a new proxy.
  if (proxies.has(targetPort) && proxies.get(targetPort).secure !== secure) {
    proxies.get(targetPort).server.close();
    proxies.delete(targetPort);
  }
  if (!proxies.has(targetPort)) {
    // The page is told this window's port, so a foreign app holding BASE_PORT doesn't hide the picker.
    const scriptUrl = () => `http://127.0.0.1:${port || BASE_PORT}/picker.js?auto=1&port=${port || BASE_PORT}`;
    // Same dev port, same picker address, so saved browser data survives between uses.
    const proxy = await startProxy({ targetPort, scriptUrl, port: targetPort + 2300, secure });
    proxies.set(targetPort, { ...proxy, secure });
    log.appendLine(`picker address localhost:${proxy.port} in front of ${secure ? 'https' : 'http'}://localhost:${targetPort}`);
  }
  await openInBrowser(`http://localhost:${proxies.get(targetPort).port}/`);
}

// id -> a place the box may write to. Pages only ever see the id.
const spots = new Map();
let lastSpot = 0;

// before: what stands in front of the value, so the same "0" further down after an edit isn't taken for it.
// prop: the CSS property it is the value of.
function offer({ file, source, offset, length = 0, kind, quote, around, prop }) {
  const id = `s${++lastSpot}`;
  spots.set(id, { file, offset, old: source.slice(offset, offset + length), before: source.slice(Math.max(0, offset - 30), offset), kind, quote, around, prop, line: source.slice(0, offset).split('\n').length });
  if (spots.size > 2000) spots.delete(spots.keys().next().value);
  return id;
}

const GONE = 'this element was picked before the extension restarted. Pick it again';

const relative = (file) => vscode.workspace.asRelativePath(file);
// Outside the workspace the "relative" path stays absolute.
const mayWrite = (file) => !path.isAbsolute(relative(file)) && isProjectSource(relative(file));

// How the words at an offset are written, which decides how new ones are escaped.
function writtenAs(source, offset) {
  const before = source.slice(0, offset).trimEnd();
  const quote = before.at(-1);
  if (quote === '{') return { kind: 'number' };
  if (!/["'`]/.test(quote)) return { kind: 'jsx' };
  return { kind: before.at(-2) === '=' ? 'attr' : 'string', quote };
}

function wordPlace(file, source, { offset, length, lang, value }) {
  const line = source.slice(0, offset).split('\n').length;
  return { spot: offer({ file, source, offset, length, ...(/\.html?$/i.test(file) ? { kind: 'html' } : writtenAs(source, offset)) }), where: `${relative(file)}:${line}`, lang, value, code: source.split('\n')[line - 1].trim().slice(0, 200) };
}

// Where the element's words can be changed. 'one': certain, with all its languages. 'choose': the user has to say which.
// 'data': worked out while the app runs, so there is nothing to change in the code.
async function findWords(pick) {
  if (!pick.text) return { state: 'none', places: [] };
  const exact = await resolveSource(pick, false);
  if (!exact) return pick.place ? findHtmlWords(pick) : { state: 'data', places: [] };
  const chain = await resolveChain(pick);
  // The element's own JSX, or that of a component that got the words as a prop, outermost first. Not what stands beside it.
  for (const place of [...chain.filter((c) => c.hasText).reverse(), exact]) {
    if (!place.line || !mayWrite(place.file)) continue;
    const source = await docText(place.file);
    const code = elementCode(source, place.line, place.column);
    const start = source.indexOf(code, offsetOf(source, place.line, 1));
    const hits = findTexts(source, pick.text).filter((h) => h.offset >= start && h.offset + h.length <= start + code.length);
    if (hits.length) return { state: hits.length === 1 ? 'one' : 'choose', places: hits.map((h) => wordPlace(place.file, source, { ...h, value: pick.text })) };
  }
  const { certain, hits } = await translationSpots(pick, exact, chain);
  const texts = new Map();
  for (const h of hits) if (!texts.has(h.file)) texts.set(h.file, await docText(h.file));
  const translated = hits.filter((h) => mayWrite(h.file)).map((h) => ({ file: h.file, source: texts.get(h.file), offset: offsetOf(texts.get(h.file), h.line, h.column), length: h.length, lang: h.language, value: h.value }));
  if (certain) return { state: 'one', key: hits[0].key, places: translated.map((h) => wordPlace(h.file, h.source, h)) };
  // Not tied to the element by its code, so the user decides, even when there is only one. A bare number would match anything.
  return toChoose([...translated], pick.text);
}

// These places and every other one in the code that reads the same, for the user to choose from.
async function toChoose(all, words) {
  if (/\p{L}/u.test(words)) {
    for (const { path: file, text: source } of await currentSources()) {
      // The first word tells quickly that a file can't have it.
      if (source.length > 1e6 || !source.includes(words.split(/[\s&<>"'’]/)[0])) continue;
      for (const h of findTexts(source, words)) if (!all.some((a) => a.file === file && a.offset === h.offset)) all.push({ file, source, ...h, value: words });
    }
  }
  return all.length ? { state: 'choose', places: all.slice(0, 20).map((h) => wordPlace(h.file, h.source, h)) } : { state: 'data', places: [] };
}

// The HTML files that a page address can come from: the ones nearest to the root of the project.
async function htmlFiles(url) {
  if (!URL.canParse(url)) return [];
  let page;
  try {
    page = decodeURIComponent(new URL(url).pathname);
  } catch {
    return [];
  }
  const names = /\.html?$/i.test(page) ? [page] : page.endsWith('/') ? [`${page}index.html`] : [`${page}.html`, `${page}/index.html`];
  for (const name of names) {
    const files = (await workspaceFiles(name)).filter(mayWrite);
    const depth = (f) => relative(f).split(/[\\/]/).length;
    const nearest = Math.min(...files.map(depth));
    if (files.length) return files.filter((f) => depth(f) === nearest);
  }
  return [];
}

// Without a framework the words are in the HTML file of the page, or a script put them there.
async function findHtmlWords(pick) {
  const files = await htmlFiles(pick.url);
  const hits = [];
  for (const file of files) {
    const source = await docText(file);
    hits.push(...findHtmlTexts(source, pick.text).map((h) => ({ file, source, ...h, value: pick.text })));
  }
  // A script can add or take away texts. Which one this is, is only certain when page and file have equally many.
  const { nth, total } = pick.place;
  if (files.length === 1 && hits.length === total && hits[nth]) return { state: 'one', places: [wordPlace(hits[nth].file, hits[nth].source, hits[nth])] };
  return hits.length ? { state: 'choose', places: hits.slice(0, 20).map((h) => wordPlace(h.file, h.source, h)) } : toChoose([], pick.text);
}

// The colours a stylesheet already uses, its variables first, to choose from.
function coloursIn(source) {
  const names = [...source.matchAll(/(--[\w-]+)\s*:\s*#[\da-f]{3,8}\b/gi)].map((m) => `var(${m[1]})`);
  const hexes = [...source.matchAll(/:[^;{}]*?(#[\da-f]{3,8})\b/gi)].map((m) => m[1].toLowerCase());
  return [...new Set([...names, ...hexes])].slice(0, 24);
}

// The rules the page named, with their values in the project's stylesheets. `rule` is the number of the rule in the page's list.
// Left out: rules that aren't written in the project, such as a library's or Tailwind's own classes.
async function findStyles({ cascade }) {
  const get = cachedFetch();
  const found = await Promise.all(cascade.map(async (r, rule) => {
    try {
      const file = await ruleFile(r, get, false);
      if (!file || file === CANCELLED || !mayWrite(file)) return null;
      const source = await docText(file);
      const lines = findRuleLines(source, r.selector);
      if (!lines.length) return null;
      // The same selector can come again, as inside @media. Which one this is, is only certain when page and file have equally many.
      const certain = lines.length === r.total && r.nth < lines.length;
      const line = certain ? lines[r.nth] : lines[0];
      const spot = (d) => offer({ file, source, offset: offsetOf(source, d.line, d.column), length: d.length, kind: 'css', prop: d.prop });
      const { offset, text } = addDeclaration(source, line, '\0');
      return {
        rule,
        selector: r.selector,
        where: `${relative(file)}:${line}`,
        at: offer({ file, source, offset: offsetOf(source, line, 1), kind: 'place' }),
        add: certain ? offer({ file, source, offset, kind: 'add', around: text.split('\0') }) : undefined,
        // Sass and Less work these out while building, so the page can't show them before a save.
        decls: ruleDeclarations(source, line).map((d) => ({ prop: d.prop, value: d.value, spot: certain && !/[$@]|#\{/.test(d.prop + d.value) ? spot(d) : undefined })),
        colours: coloursIn(source),
      };
    } catch (err) {
      log.appendLine(`style lookup failed for ${r.file}: ${err.message}`);
      return null;
    }
  }));
  return found.filter(Boolean);
}

// The element's classes, by the string in the code each is written in. owner: which of pick.owners passed that string, or none for the
// element's own JSX. In cn('a b', on ? 'a c' : 'a d') a class counts for the string that is on the element most completely.
async function findClassNames(pick) {
  const exact = pick.classes && (await resolveSource(pick, false));
  if (!exact) return [];
  const on = new Set(pick.classes.split(/\s+/).filter(Boolean));
  const share = ({ value }) => {
    const names = value.split(/\s+/).filter(Boolean);
    return names.filter((n) => on.has(n)).length / names.length;
  };
  const hits = (await classSpots(pick, exact, await resolveChain(pick))).filter((h) => mayWrite(h.file));
  const taken = new Map();
  for (const hit of [...hits].sort((a, b) => share(b) - share(a))) {
    for (const name of hit.value.split(/\s+/)) if (on.has(name) && !taken.has(name)) taken.set(name, hit);
  }
  const found = await Promise.all(hits.map(async (hit) => {
    const source = await docText(hit.file);
    const start = offsetOf(source, hit.line, hit.column);
    const spot = (offset, length, more) => offer({ file: hit.file, source, offset, length, kind: 'class', ...more });
    const classes = [...hit.value.matchAll(/\S+/g)].filter((m) => taken.get(m[0]) === hit).map((m) => ({ value: m[0], spot: spot(start + m.index, m[0].length) }));
    return {
      owner: hit.owner,
      where: `${relative(hit.file)}:${hit.line}`,
      at: offer({ file: hit.file, source, offset: start, kind: 'place' }),
      add: spot(start + hit.value.trimEnd().length, 0, { around: [' ', ''] }),
      classes,
    };
  }));
  return found.filter((g) => g.classes.length);
}

async function inspect(pick) {
  const [words, groups, classes] = await Promise.all([findWords(pick), findStyles(pick), findClassNames(pick)]);
  return { words, groups, classes };
}

// ---- kept notes: ui-notes.md at the root of the project ----

const NOTES = 'ui-notes.md';
const notesFiles = () => (vscode.workspace.workspaceFolders || []).map((f) => path.join(f.uri.fsPath, NOTES)).filter((f) => fs.existsSync(f));

async function notes() {
  const files = await Promise.all(notesFiles().map(async (file) => ({ file, source: await docText(file) })));
  const found = files.flatMap(({ source }) => readNotes(source)).map((n, i) => ({ ...n, n: i + 1 }));
  return { notes: found, ...(files.length ? { at: offer({ ...files[0], offset: 0, kind: 'place' }) } : {}) };
}

// Changes the notes file that `change` has an answer for. It says null when the line isn't there any more.
async function changeNotes(change) {
  for (const file of notesFiles()) {
    const doc = await openDoc(file);
    const before = doc.getText();
    const after = change(before);
    if (after !== null) return writeFiles([{ file, doc, list: [{ offset: 0, old: before, text: after }] }]);
  }
  return null;
}

async function keep({ note, picks, changes, raw }) {
  const entries = [];
  let folder;
  for (const pick of picks) {
    const [place] = await mentionsFor(pick);
    if (place) folder ??= vscode.workspace.getWorkspaceFolder(vscode.Uri.file(place.file));
    const name = [pick.tag, ...pick.classes.split(' ').filter(Boolean).slice(0, 2)].join('.');
    const page = URL.canParse(pick.url) ? new URL(pick.url).pathname : '/';
    entries.push(noteEntry({ note, name, where: place && label(place), path: page, selector: pick.selector, tried: triedParts(changes) }));
  }
  const entry = entries.join('\n');
  if (raw) {
    const written = await changeNotes((text) => changeNote(text, raw, entry));
    return written ? { saved: NOTES, ...written } : { changed: NOTES };
  }
  folder ??= vscode.workspace.workspaceFolders?.[0];
  if (!folder) throw new Error('open a folder in VS Code first, so the notes have a place');
  const file = path.join(folder.uri.fsPath, NOTES);
  if (!fs.existsSync(file)) {
    await fs.promises.writeFile(file, addNoteTo('', entry));
    return { saved: NOTES, unsaved: false };
  }
  const doc = await openDoc(file);
  const before = doc.getText();
  return { saved: NOTES, ...(await writeFiles([{ file, doc, list: [{ offset: 0, old: before, text: addNoteTo(before, entry) }] }])) };
}

async function tick({ raw }) {
  return (await changeNotes((text) => tickNote(text, raw))) ? {} : { changed: NOTES };
}

async function sendNotes() {
  const open = [];
  for (const file of notesFiles()) if (readNotes(await docText(file)).some((n) => !n.done)) open.push({ file });
  if (!open.length) throw new Error('there are no notes to send');
  await mentionAll(open, 'Work through the open notes and tick each one off when it is done.');
}

async function goTo({ spot }) {
  const s = spots.get(spot);
  if (!s) throw new Error(GONE);
  await openAt(s.file, lineOf(await docText(s.file), s.offset), 1);
}

const history = createHistory();

// changes: [{ file, doc, list: [{ offset, old, text }] }]. Each file saved before stays saved; one with unsaved typing is left for the user to save.
async function writeFiles(changes) {
  const edit = new vscode.WorkspaceEdit();
  for (const { doc, list } of changes) {
    for (const e of list) edit.replace(doc.uri, new vscode.Range(doc.positionAt(e.offset), doc.positionAt(e.offset + e.old.length)), e.text);
  }
  const clean = changes.filter(({ doc }) => !doc.isDirty);
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error('VS Code did not accept the change');
  for (const { file } of clean) {
    const saved = await (await vscode.workspace.openTextDocument(vscode.Uri.file(file))).save();
    if (saved === false) throw new Error(`${relative(file)} is changed in the editor but could not be saved`);
  }
  // The watcher that drops old text comes too late for the next look.
  for (const { file } of changes) if (sources?.has(file)) sources.set(file, null);
  return { unsaved: clean.length < changes.length };
}

const openDoc = (file) => vscode.workspace.openTextDocument(vscode.Uri.file(file));

// What one edit did, for the list of changes and the commit message.
function describe({ kind, old, prop }, value, sent) {
  if (kind === 'css') return { kind: 'value', prop, from: old, to: value };
  if (kind === 'add') return { kind, prop: value.split(':')[0].trim(), from: '', to: value.slice(value.indexOf(':') + 1).trim() };
  if (kind === 'class') return { kind, prop: sent, from: old, to: value };
  return { kind: 'words', from: old, to: value };
}

// file -> its text of now, for the history, which doesn't wait. A file that is gone has none.
async function textsOf(files) {
  const texts = new Map(await Promise.all([...new Set(files)].map(async (file) => [file, await docText(file).catch(() => undefined)])));
  return (file) => texts.get(file);
}

const lineOf = (text, offset) => text.slice(0, offset).split('\n').length;

async function save({ edits, name }) {
  const files = new Map();
  const what = [];
  for (const { spot, value, prop, off } of edits) {
    const s = spots.get(spot);
    if (!s || s.kind === 'place') throw new Error(GONE);
    if (off && !['css', 'class'].includes(s.kind)) throw new Error('only a class or a value can be taken off');
    const text = off ? '' : encode(s.kind, value, s.quote);
    if (!files.has(s.file)) files.set(s.file, []);
    what.push({ file: s.file, name, ...describe(s, value, prop) });
    // A second new line for the same rule goes after the first, which has already closed the line before it.
    const first = s.around && files.get(s.file).find((e) => e.around && e.offset === s.offset);
    if (first) first.text += s.around.join(text).replace(/^;/, '');
    else files.get(s.file).push({ ...s, off, text: s.around ? s.around.join(text) : text });
  }
  const changes = [];
  for (const [file, asked] of files) {
    const doc = await openDoc(file);
    const before = doc.getText();
    // All or nothing: half of a rename is worse than none.
    if (applyEdits(before, asked) === null) return { changed: relative(file) };
    const list = asked.map((e) => (e.off ? removal(before, e) : e));
    const after = applyEdits(before, list);
    changes.push({ file, doc, list, before, after });
  }
  const { unsaved } = await writeFiles(changes);
  // Read back, since saving can also format the file.
  const now = await textsOf([...files.keys()]);
  const undo = history.record({ files: changes.map(({ file, before, list }) => ({ file, before, after: now(file), edits: list.map(({ offset, old, text }) => ({ offset, old, text })) })), what });
  const where = ({ file, list, after }) => list.map((e) => {
    const shift = list.reduce((n, o) => (o.offset < e.offset ? n + o.text.length - o.old.length : n), 0);
    // An added line starts with the end of the one before it.
    return `${relative(file)}:${after.slice(0, e.offset + shift + e.text.search(/[^;\s]/)).split('\n').length}`;
  });
  return { saved: [...new Set(changes.flatMap(where))], unsaved, undo };
}

// Undo or redo, as the history worked it out.
async function turn(plan) {
  if (plan.changed) return { changed: relative(plan.changed) };
  await writeFiles(await Promise.all(plan.files.map(async ({ file, edits }) => ({ file, doc: await openDoc(file), list: edits }))));
  history.settle(plan, await textsOf(plan.files.map((f) => f.file)));
}

async function undo({ undo: id }) {
  const read = await textsOf(history.files());
  const plan = history.undo(id, read);
  if (plan.blocked) return { blocked: true };
  if (!plan.files && !plan.changed) throw new Error('this is too long ago to undo here. Use Cmd+Z in the file');
  return (await turn(plan)) || { undone: true };
}

async function redo() {
  const plan = history.redo(await textsOf(history.files()));
  if (!plan.files && !plan.changed) throw new Error('there is nothing to redo');
  return (await turn(plan)) || { redone: true, saved: (await changes()).changes.find((c) => c.id === plan.id).where.split(', ') };
}

// Git hands out a new object for a repository each time, so they are told apart by folder.
// folder -> the commit it was on when last seen.
const repositories = new Map();
// folder -> the message Touchup put in its commit field.
const messages = new Map();

// The Git repository a file is in, or undefined, also when Git is switched off in VS Code.
async function repositoryOf(file) {
  const extension = vscode.extensions.getExtension('vscode.git');
  if (!extension) return undefined;
  const git = extension.isActive ? extension.exports : await extension.activate();
  const repo = git?.enabled ? git.getAPI(1).getRepository(vscode.Uri.file(file)) : null;
  if (!repo) return undefined;
  const root = repo.rootUri.fsPath;
  if (!repositories.has(root)) {
    repositories.set(root, repo.state.HEAD?.commit);
    repo.state.onDidChange(() => committed(repo));
  }
  return repo;
}

// After a commit, the changes in files that have nothing left to commit are done.
async function committed(repo) {
  const now = repo.state.HEAD?.commit;
  const root = repo.rootUri.fsPath;
  if (now === repositories.get(root)) return;
  repositories.set(root, now);
  const { workingTreeChanges, indexChanges, mergeChanges, untrackedChanges = [] } = repo.state;
  const left = new Set([...workingTreeChanges, ...indexChanges, ...mergeChanges, ...untrackedChanges].map((c) => c.uri.fsPath));
  for (const file of history.files()) {
    const typing = vscode.workspace.textDocuments.some((d) => d.isDirty && d.uri.fsPath === file);
    if (!left.has(file) && !typing && (await repositoryOf(file))?.rootUri.fsPath === root) history.forget(file);
  }
}

// Opens Source Control with the commit message filled in. Never stages, commits or replaces what someone typed.
async function review() {
  const byRepo = new Map();
  for (const change of history.list().reverse()) {
    for (const { file } of change.files) {
      const repo = await repositoryOf(file);
      if (!repo) continue;
      const root = repo.rootUri.fsPath;
      byRepo.set(root, { repo, list: [...(byRepo.get(root)?.list || []), ...change.what.filter((w) => w.file === file)] });
    }
  }
  if (!byRepo.size) return { git: false };
  let kept = false;
  for (const [root, { repo, list }] of byRepo) {
    const typed = repo.inputBox.value;
    if (typed.trim() && typed !== messages.get(root)) kept = true;
    else messages.set(root, (repo.inputBox.value = commitMessage(list)));
  }
  await vscode.commands.executeCommand('workbench.view.scm');
  return { git: true, kept };
}

// Every change that can still be undone, newest first.
async function changes() {
  const read = await textsOf(history.files());
  const line = ({ kind, prop, from, to }) => ({ ...(kind === 'value' || kind === 'add' ? { prop } : {}), from, to });
  return {
    changes: history.list(read).filter((c) => read(c.files[0].file) !== undefined).map((c) => {
      const places = c.files.map(({ file, offset }) => ({ file, offset, source: read(file) || '' }));
      return {
        id: c.id,
        lines: c.what.filter((w) => c.files.some((f) => f.file === w.file)).map(line),
        where: places.map((p) => `${relative(p.file)}:${lineOf(p.source, p.offset)}`).join(', '),
        at: offer({ ...places[0], kind: 'place' }),
        name: c.what[0].name,
        blocked: c.blocked,
      };
    }),
    redo: history.canRedo(),
    git: (await Promise.all(history.files().map(repositoryOf))).some(Boolean),
  };
}

const RUN = { pick: mention, open: openCode, css: openCss, peek, inspect, save, undo, redo, changes, review, tell, goto: goTo, keep, notes, tick, 'send-notes': sendNotes };

const handle = createHandler({
  pickerJs: PICKER_JS,
  ports: PORTS,
  ownPort: () => port,
  lastFocused,
  log: (line) => log.appendLine(line),
  run: (kind, pick) => RUN[kind](pick),
  onError: (err) => vscode.window.showErrorMessage(`Touchup: ${err.message}`),
});

function listen(wanted) {
  return new Promise((resolve) => {
    const next = http.createServer(handle);
    next.once('error', () => resolve(false));
    next.listen(wanted, '127.0.0.1', () => {
      server?.close();
      server = next;
      port = wanted;
      resolve(true);
    });
  });
}

function activate(context) {
  focusedAt = vscode.window.state.focused ? Date.now() : 0;
  log = vscode.window.createOutputChannel('Touchup');
  flash = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
    border: '2px solid',
    borderColor: new vscode.ThemeColor('editor.findMatchBorder'),
    borderRadius: '2px',
    overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.findMatchForeground'),
    overviewRulerLane: vscode.OverviewRulerLane.Center,
  });
  const watcher = vscode.workspace.createFileSystemWatcher(SOURCE_GLOB);
  context.subscriptions.push(
    log,
    flash,
    watcher,
    watcher.onDidChange((uri) => sources?.has(uri.fsPath) && sources.set(uri.fsPath, null)),
    watcher.onDidCreate(() => (sources = null)),
    watcher.onDidDelete(() => (sources = null)),
    vscode.window.onDidChangeWindowState((s) => {
      if (s.focused) focusedAt = Date.now();
    }),
    vscode.commands.registerCommand('elementToClaude.copyScriptTag', async () => {
      await vscode.env.clipboard.writeText(`<script src="http://127.0.0.1:${BASE_PORT}/picker.js" async></script>`);
      vscode.window.showInformationMessage('Script tag copied. Add it to your app in dev only.');
    }),
    vscode.commands.registerCommand('elementToClaude.open', () =>
      openWithPicker().catch((err) => vscode.window.showErrorMessage(`Touchup: ${err.message}`)),
    ),
  );

  const button = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  button.text = '$(inspect) Touchup';
  button.tooltip = 'Open your dev server with the element picker';
  button.command = 'elementToClaude.open';
  context.subscriptions.push(button);
  // Only web projects get the button, plain HTML ones included; the command palette entry works everywhere.
  vscode.workspace.findFiles('**/{package.json,*.html}', '**/node_modules/**', 1).then((found) => found.length && button.show());

  // Each Cursor window takes its own port. /target routes a pick to the one focused last.
  (async () => {
    for (const p of PORTS) {
      if (await listen(p)) break;
    }
  })();
  // The script tag always loads from BASE_PORT, so someone has to move down if that window closes.
  const timer = setInterval(() => {
    if (port !== BASE_PORT) listen(BASE_PORT);
  }, 5000);
  context.subscriptions.push({
    dispose() {
      clearInterval(timer);
      server?.close();
      for (const proxy of proxies.values()) proxy.server.close();
    },
  });
}

module.exports = { activate, deactivate() {} };
