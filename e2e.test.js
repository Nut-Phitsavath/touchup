// End to end: the playground in headless Chrome, through the real proxy, picker and pick handler.
// Only the editor is left out: run() records each pick instead of mentioning it.
// Needs Chrome (or CHROME_PATH) and `npm install` in playground/. Run with: npm run test:e2e
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const net = require('net');
const { pathToFileURL } = require('url');
const { startProxy } = require('./proxy');
const { findRuleLine, findText, ruleDeclarations } = require('./core');
const { createHandler } = require('./server');
const { readStrings, elementCode, lookupTranslation } = require('./translations');
const { positionFromStack, stylesheetSource } = require('./sourcemap');
const { applyEdits } = require('./edits');
const { createHistory } = require('./history');

const PLAYGROUND = path.join(__dirname, 'playground');
const VITE = path.join(PLAYGROUND, 'node_modules/vite/dist/node/index.js');
const CHROME = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && fs.existsSync(p));
const skip = !CHROME ? 'Chrome not found, set CHROME_PATH' : !fs.existsSync(VITE) ? 'run npm install in playground/' : false;
const NEXT_APP = path.join(__dirname, 'playground-next');
const NEXT_BIN = path.join(NEXT_APP, 'node_modules/next/dist/bin/next');
const skipNext = !CHROME ? 'Chrome not found, set CHROME_PATH' : !fs.existsSync(NEXT_BIN) ? 'run npm install in playground-next/' : false;

// CDP modifier bits.
const ALT = 1;
const SHIFT = 8;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The line and 1-based column where `needle` starts in a playground source file.
function lineOf(file, needle, root = PLAYGROUND) {
  const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
  const line = lines.findIndex((l) => l.includes(needle));
  return { line: line + 1, column: lines[line].indexOf(needle) + 1 };
}

// The same lookup the extension does: creation stack -> source map (over http, or on disk for Server Components) -> source line.
async function sourceOf({ stack }) {
  const io = { fetchText: async (u) => (await fetch(u)).text(), readFile: (f) => fs.promises.readFile(f, 'utf8'), canRead: (f) => /[\\/]\.next[\\/]/.test(f) };
  const pos = await positionFromStack(stack, io);
  return pos && { file: pos.rel, line: pos.line, column: pos.column };
}

// The extension endpoint, the proxy in front of devPort, and headless Chrome on the proxied page, with helpers to drive it.
async function harness(t, devPort, { ports = [] } = {}) {
  // The extension's endpoint, recording picks.
  const picks = [];
  // Whole sends, with their note.
  const sent = [];
  let failNext = false;
  // What the box asks about an element and saves: [kind, body], and what each test wants answered.
  const asked = [];
  const answers = {};
  const fail = () => (failNext = true);
  const handle = createHandler({
    pickerJs: require('./pickerSource'),
    ports,
    ownPort: () => ownPort,
    lastFocused: () => Date.now(),
    log() {},
    run: async (kind, pick) => {
      if (kind === 'peek') return { translation: `key of ${pick.text}` };
      // Asked on every page load, so not recorded.
      if (kind === 'notes') return answers.notes ? answers.notes() : { notes: [] };
      if (kind === 'changes') return answers.changes ? answers.changes() : { changes: [], redo: false, git: false };
      if (['inspect', 'save', 'undo', 'redo', 'review', 'tell', 'goto', 'keep', 'tick', 'send-notes'].includes(kind)) {
        asked.push([kind, pick]);
        return answers[kind] ? answers[kind](pick) : { words: { state: 'none', places: [] } };
      }
      if (failNext) throw new Error((failNext = false) || 'no luck');
      if (kind === 'pick') sent.push(pick);
      for (const p of kind === 'pick' ? pick.picks : [pick]) picks.push({ kind, pick: p });
    },
    onError() {},
  });
  const endpoint = http.createServer(handle);
  await new Promise((r) => endpoint.listen(0, '127.0.0.1', r));
  t.after(() => endpoint.close());
  // Not 5199, so the test also proves the page is told the extension's real port.
  const ownPort = endpoint.address().port;

  const proxy = await startProxy({ targetPort: devPort, scriptUrl: () => `http://127.0.0.1:${ownPort}/picker.js?auto=1&port=${ownPort}`, port: 0 });
  t.after(() => proxy.server.close());
  const pageUrl = `http://localhost:${proxy.port}/`;

  // Headless Chrome, driven over the DevTools protocol.
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'e2c-chrome-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1280,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  t.after(() => {
    chrome.kill();
    // What Chrome started in the background can keep this open, and the tests would never end.
    chrome.stderr.destroy();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const wsUrl = await new Promise((resolve, reject) => {
    let err = '';
    chrome.stderr.on('data', (d) => {
      err += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
      if (m) resolve(m[1]);
    });
    chrome.on('exit', () => reject(new Error(`Chrome exited: ${err}`)));
  });
  const browser = new WebSocket(wsUrl);
  await new Promise((r) => (browser.onopen = r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  browser.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) pending.get(msg.id)(msg);
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text);
  };
  t.after(() => browser.close());
  let sessionId;
  const cdp = (method, params = {}) =>
    new Promise((resolve, reject) => {
      pending.set(++id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
      browser.send(JSON.stringify({ id, method, params, sessionId }));
    });
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true }));
  await cdp('Runtime.enable');
  await cdp('Page.enable');

  const evaluate = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  const until = async (check, what, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
      const v = await check();
      if (v) return v;
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  const ui = (expr) => evaluate(`(() => { const r = document.querySelector('[data-element-to-claude]')?.shadowRoot; return r && ${expr}; })()`);
  const picking = () => ui(`r.getElementById('toggle').getAttribute('aria-pressed') === 'true'`);
  // Each test starts clean, so one test's late pick can't shift the next test's count.
  const open = async ({ fresh = true } = {}) => {
    picks.length = 0;
    sent.length = 0;
    asked.length = 0;
    // Cleared as each new page starts: a cold Vite can still reload the old one, which would mark the visit as begun again.
    const { identifier } = fresh ? await cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'try { sessionStorage.clear(); } catch {}' }) : {};
    await cdp('Page.navigate', { url: pageUrl });
    await until(() => ui('true'), 'the picker to load');
    // Server-rendered HTML (Next) shows before React hydrates it, and the picker needs React's data on the element.
    await until(() => evaluate("(() => { const c = document.querySelector('.card'); return !!c && Object.keys(c).some((k) => k.startsWith('__reactFiber$')); })()"), 'React to render', 20000);
    if (identifier) await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  };
  // Scrolls the element into view and clicks its middle like a mouse would.
  const press = async (selector, modifiers = 0) =>
    clickAt(await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`), modifiers);
  const noteOpen = () => ui(`getComputedStyle(r.getElementById('note')).display !== 'none'`);
  // A plain click opens the note box, and Enter there sends it as it is.
  const click = async (selector, modifiers = 0) => {
    await press(selector, modifiers);
    if (!modifiers && (await noteOpen())) await key('Enter', 'Enter', 13);
  };
  const clickAt = async (at, modifiers = 0) => {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button: 'left', clickCount: 1, modifiers });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'left', clickCount: 1, modifiers });
  };
  const doubleClick = async (at) => {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount });
  };
  const key = (k, code, keyCode, modifiers = 0) => cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: keyCode, modifiers });
  // Moves the mouse onto an element; wheel() then scrolls where the mouse is.
  let mouse = { x: 0, y: 0 };
  const hover = async (selector) => {
    mouse = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...mouse });
  };
  const width = (w) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 640, deviceScaleFactor: 1, mobile: false });
  const type = (text) => cdp('Input.insertText', { text });
  const wheel = (deltaY, modifiers = 0) => cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', ...mouse, deltaX: 0, deltaY, modifiers });
  const label = () => ui(`r.getElementById('label').textContent`);
  // The element as painted on screen, as PNG data.
  const shot = async (selector) => {
    const clip = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height, scale: 1 }; })()`);
    return (await cdp('Page.captureScreenshot', { clip })).data;
  };
  const nextPicks = (n) => until(() => picks.length >= n && picks.splice(0, n), `${n} pick(s)`);

  // A cold Vite server optimizes dependencies on the first visit and then reloads the page,
  // which would swallow a click mid-test. One visit up front gets that out of the way.
  await cdp('Page.navigate', { url: pageUrl });
  await until(() => evaluate("!!document.querySelector('.card')"), 'the first load');
  await sleep(2000);
  return { picks, errors, evaluate, until, ui, picking, open, click, key, nextPicks, hover, wheel, label, clickAt, shot, press, noteOpen, sent, fail, asked, answers, doubleClick, cdp, type, width };
}

test('picking in a real browser', { skip, timeout: 120000 }, async (t) => {
  // Dev server, in-process so Vite's one-server-per-project lock doesn't trip over a running `npm run dev`.
  const { createServer } = await import(pathToFileURL(VITE).href);
  const vite = await createServer({ root: PLAYGROUND, configFile: path.join(PLAYGROUND, 'vite.config.js'), logLevel: 'silent', server: { port: 0, strictPort: false } });
  await vite.listen();
  t.after(() => vite.close());
  const devPort = vite.httpServer.address().port;
  // Vite hears of a write a moment later, and until then a page that opens gets the old text.
  const putFile = (file, text) => {
    fs.writeFileSync(file, text);
    vite.moduleGraph.onFileChange(file);
  };
  const { picks, errors, evaluate, until, ui, picking, open, click, key, nextPicks, hover, wheel, label, clickAt, shot, press, noteOpen, sent, fail, asked, answers, doubleClick, cdp, type, width } = await harness(t, devPort);

  await t.test('the picker is on when the page first opens', async () => {
    await open();
    assert.equal(await picking(), true);
  });

  await t.test('a click mentions the element with its component and exact JSX line', async () => {
    await open();
    await click('.card .price');
    const [{ kind, pick }] = await nextPicks(1);
    assert.equal(kind, 'pick');
    assert.equal(pick.tag, 'p');
    assert.match(pick.selector, /article:nth-of-type\(1\) > p$/);
    assert.deepEqual(pick.components.slice(0, 2), ['ProductCard', 'App']);
    // No HTML or styles leave the page; the text only helps find the code (the price is passed in by App, so its call site is marked).
    assert.equal(pick.html, undefined);
    assert.equal(pick.text, '$3.50');
    assert.deepEqual(pick.owners.map((o) => o.hasText), [true]);
    const want = lineOf('src/components/ProductCard.jsx', '<p className="price">');
    assert.deepEqual(await sourceOf(pick), { file: 'src/components/ProductCard.jsx', ...want });
    assert.equal(await picking(), false, 'a plain click stops picking');
    assert.match(await ui(`r.getElementById('toast').textContent`), /Mentioned in Claude/);
  });

  await t.test('alt+click asks for the code, down to the column in a long line', async () => {
    await open();
    await click('.stack .over', ALT);
    const [{ kind, pick }] = await nextPicks(1);
    assert.equal(kind, 'open');
    const want = lineOf('src/App.jsx', '<div className="over">');
    assert.deepEqual(await sourceOf(pick), { file: 'src/App.jsx', ...want });
  });

  await t.test('a pick names the stylesheet rule that styles the element, down to its line', async () => {
    await open();
    await click('.stack .over');
    const [{ pick }] = await nextPicks(1);
    // .over is the rule for this box; ".under, .over" also matches but comes earlier in the file.
    assert.equal(pick.rules[0].selector, '.over');
    assert.match(pick.rules[0].file, /playground\/src\/index\.css$/);
    assert.ok(pick.rules.some((r) => r.selector === '.under, .over'));
    const css = fs.readFileSync(path.join(PLAYGROUND, 'src/index.css'), 'utf8');
    assert.equal(findRuleLine(css, pick.rules[0].selector), lineOf('src/index.css', '.over { inset').line);
    assert.equal(pick.rules[0].shared, false);
  });

  await t.test('a rule that does not name the element, like input, select, button, is marked shared', async () => {
    await open();
    await click('.grid > :nth-child(1) button');
    const [{ pick }] = await nextPicks(1);
    assert.equal(pick.rules[0].selector, 'input, select, button');
    assert.equal(pick.rules[0].shared, true);
    // "Add to cart" is written in ProductCard itself: no call site passed it in, and Alt+click lands on the element's own line.
    assert.equal(pick.text, 'Add to cart');
    assert.deepEqual(pick.owners.map((o) => o.hasText), [false]);
    const el = await sourceOf(pick);
    const src = fs.readFileSync(path.join(PLAYGROUND, el.file), 'utf8');
    assert.deepEqual(findText(src, el.line, pick.text), { ...lineOf(el.file, 'Add to cart'), length: 11 });
  });

  await t.test('Alt+Shift+click values: the .badge rule lists its declarations with each value located', async () => {
    const css = fs.readFileSync(path.join(PLAYGROUND, 'src/index.css'), 'utf8');
    const decls = ruleDeclarations(css, findRuleLine(css, '.badge'));
    // The colour itself is whatever the playground has now; what matters is that the located range is exactly the value.
    const bg = decls.find((d) => d.prop === 'background');
    assert.match(bg.value, /^#[0-9a-f]{3,8}$/i);
    assert.equal(css.split('\n')[bg.line - 1].slice(bg.column - 1, bg.column - 1 + bg.length), bg.value);
  });

  await t.test('a badge knows where <Badge> and <ProductCard tag="New"> are used, so its text can be traced', async () => {
    await open();
    await click('.grid > :nth-child(1) .badge');
    const [{ pick }] = await nextPicks(1);
    assert.deepEqual(await sourceOf(pick), { file: 'src/components/Badge.jsx', ...lineOf('src/components/Badge.jsx', '<span') });
    assert.deepEqual(pick.owners.map((o) => o.name), ['Badge', 'ProductCard']);
    assert.deepEqual(await sourceOf(pick.owners[0]), { file: 'src/components/ProductCard.jsx', ...lineOf('src/components/ProductCard.jsx', '<Badge>') });
    assert.deepEqual(await sourceOf(pick.owners[1]), { file: 'src/App.jsx', ...lineOf('src/App.jsx', '<ProductCard name="Iced latte"') });
    // Both got "New" as a prop; the outermost call site is where it is written, so Alt+click selects it there.
    assert.equal(pick.text, 'New');
    assert.deepEqual(pick.owners.map((o) => o.hasText), [true, true]);
    const call = await sourceOf(pick.owners[1]);
    const app = fs.readFileSync(path.join(PLAYGROUND, 'src/App.jsx'), 'utf8');
    const want = lineOf('src/App.jsx', '<ProductCard name="Iced latte"');
    assert.deepEqual(findText(app, call.line, 'New'), { line: want.line, column: app.split('\n')[want.line - 1].indexOf('"New"') + 2, length: 3 });
  });

  await t.test('an element written in the root component has no call sites to offer', async () => {
    await open();
    await click('.stack .over');
    const [{ pick }] = await nextPicks(1);
    assert.deepEqual(pick.owners, []);
  });

  await t.test('alt+shift+click asks for the CSS and stops picking', async () => {
    await open();
    await click('.stack .over', ALT | SHIFT);
    const [{ kind }] = await nextPicks(1);
    assert.equal(kind, 'css');
    assert.equal(await picking(), false);
  });

  await t.test('shift+click keeps picking on until the marked elements are sent', async () => {
    await open();
    await click('.grid > :nth-child(1) h3', SHIFT);
    await click('.grid > :nth-child(3) h3', SHIFT);
    assert.equal(await picking(), true);
    await key('Enter', 'Enter', 13);
    const got = await nextPicks(2);
    assert.deepEqual(got.map((g) => g.pick.selector.match(/article:nth-of-type\((\d)\) > h3$/)?.[1]), ['1', '3']);
    assert.equal(await picking(), false);
  });

  await t.test('while picking, a click does not reach the app', async () => {
    await open();
    await click('.form button[type=submit]');
    const [{ pick }] = await nextPicks(1);
    assert.equal(pick.tag, 'button');
    await sleep(300);
    assert.equal(await evaluate("!!document.querySelector('.form [role=status]')"), false, 'the form was not submitted');
  });

  await t.test('Esc stops picking: clicks reach the app again and send nothing', async () => {
    await open();
    await key('Escape', 'Escape', 27);
    assert.equal(await picking(), false);
    await click('.form button[type=submit]');
    await until(() => evaluate("!!document.querySelector('.form [role=status]')"), 'the form to submit');
    await sleep(500);
    assert.equal(picks.length, 0);
  });

  await t.test('Alt+Shift+X turns picking back on, and it survives a re-render', async () => {
    await open();
    await key('Escape', 'Escape', 27);
    await click('.form button[type=submit]');
    await until(() => evaluate("!!document.querySelector('.form [role=status]')"), 'the form to submit');
    await key('X', 'KeyX', 88, ALT | SHIFT);
    assert.equal(await picking(), true);
    await click('.form [role=status]');
    const [{ pick }] = await nextPicks(1);
    assert.equal(pick.components[0], 'SignupForm');
  });

  await t.test('a refresh does not turn picking back on by itself', async () => {
    await open();
    await key('Escape', 'Escape', 27);
    await open({ fresh: false });
    assert.equal(await picking(), false);
  });

  await t.test('↑ picks the parent and ↓ goes back, then a click picks that level', async () => {
    await open();
    await hover('.grid > :nth-child(1) .price');
    assert.match(await label(), /^p\.price/);
    await key('ArrowUp', 'ArrowUp', 38);
    assert.match(await label(), /^article\.card/);
    await key('ArrowDown', 'ArrowDown', 40);
    assert.match(await label(), /^p\.price/);
    await key('ArrowUp', 'ArrowUp', 38);
    await click('.grid > :nth-child(1) .price');
    const [{ pick }] = await nextPicks(1);
    assert.equal(pick.tag, 'article');
    assert.equal(pick.components[0], 'ProductCard');
  });

  await t.test('Alt+scroll climbs one level per notch; a plain scroll leaves the level alone', async () => {
    await open();
    await hover('.grid > :nth-child(1) .price');
    await wheel(-100, ALT);
    await until(async () => /^article\.card/.test(await label()), 'Alt+scroll up to reach the card');
    await sleep(200);
    await wheel(-100, ALT);
    await until(async () => /^div\.grid/.test(await label()), 'a second notch to reach the grid');
    await sleep(200);
    await wheel(100, ALT);
    await until(async () => /^article\.card/.test(await label()), 'Alt+scroll down to come back to the card');
    await wheel(100);
    await sleep(300);
    assert.match(await label(), /^article\.card/);
  });

  await t.test('a disabled button can be picked, once', async () => {
    await open();
    await click('.sold-out');
    const [{ pick }] = await nextPicks(1);
    assert.match(pick.selector, /button/);
    await sleep(300);
    assert.equal(picks.length, 0);
  });

  for (const [selector, label] of [['.ref-tag', 'With a ref'], ['.memo-tag', 'Memoized']]) {
    await t.test(`${selector}: a component wrapped in forwardRef or memo is traced to where it is used`, async () => {
      await open();
      await click(selector);
      const [{ pick }] = await nextPicks(1);
      assert.deepEqual(pick.owners.map((o) => o.hasText), [true]);
      const call = await sourceOf(pick.owners[0]);
      assert.equal(call.line, lineOf('src/App.jsx', `label="${label}"`).line);
    });
  }

  await t.test('an element inside a shadow root is picked, with the component around it and no page rules', async () => {
    await open();
    await evaluate(`document.querySelector('.tiny').insertAdjacentHTML('afterend', '<style data-vite-dev-id="/src/x.css">p { color: inherit }</style>')`);
    await hover('.tricky > div');
    assert.match(await label(), /^p .*<ShadowWidget>/);
    await key('ArrowUp', 'ArrowUp', 38);
    assert.match(await label(), /^div /, '↑ leaves the shadow root');
    await key('ArrowDown', 'ArrowDown', 40);
    await click('.tricky > div');
    const [{ pick }] = await nextPicks(1);
    assert.equal(pick.text, 'Text inside a shadow root');
    assert.equal(pick.components[0], 'ShadowWidget');
    assert.deepEqual(pick.rules, []);
  });

  await t.test('a nested CSS rule is reported with its full selector', async () => {
    await open();
    await evaluate(`document.querySelector('.tiny').insertAdjacentHTML('afterend', '<style data-vite-dev-id="/src/x.css">.tricky, .other { color: inherit; .tiny { color: red; } }</style>')`);
    await click('.tiny');
    const [{ pick }] = await nextPicks(1);
    assert.equal(findRuleLine('.tricky, .other {\n  .tiny { color: red; }\n}', pick.rules[0].selector), 2);
  });

  for (const [selector, key] of [['.translated', 'bill_closed'], ['.translated-button', 'cancel'], ['.icon-direct', 'add_customer'], ['.icon-passed', 'add_customer']]) {
    await t.test(`${selector}: translated text is traced to its key in the translation file`, async () => {
      await open();
      await click(selector);
      const [{ pick }] = await nextPicks(1);
      const read = (file) => fs.readFileSync(path.join(PLAYGROUND, file), 'utf8');
      const places = await Promise.all([pick, ...pick.owners.filter((o) => o.hasText)].map(sourceOf));
      const codes = places.map((p) => elementCode(read(p.file), p.line, p.column));
      const rel = 'src/translations.js';
      const { certain, hits } = lookupTranslation([{ path: rel, rel, strings: readStrings(read(rel)) }], pick.text, codes);
      assert.equal(certain, true);
      assert.deepEqual(hits.map((h) => [h.key, h.line]), [[key, 3], [key, 2]]);
    });
  }

  await t.test('text beside an icon is sent; text beside other words is not', async () => {
    await open();
    await click('.icon-plain');
    const [{ pick }] = await nextPicks(1);
    assert.equal(pick.text, 'Print the receipt');
    const el = await sourceOf(pick);
    const src = fs.readFileSync(path.join(PLAYGROUND, el.file), 'utf8');
    assert.equal(findText(src, el.line, pick.text).line, lineOf(el.file, 'Print the receipt').line);
    await open();
    await click('.mixed');
    assert.equal((await nextPicks(1))[0].pick.text, '');
  });

  await t.test('a note goes out with every marked element, and a mark can be taken back', async () => {
    await open();
    await press('.grid > :nth-child(1) h3', SHIFT);
    await press('.grid > :nth-child(2) h3', SHIFT);
    await press('.grid > :nth-child(3) h3', SHIFT);
    assert.equal(await ui(`r.querySelectorAll('.mark').length`), 3);
    await press('.grid > :nth-child(2) h3', SHIFT);
    await type('make these ໃຫຍ່ຂຶ້ນ');
    assert.equal(picks.length, 0, 'nothing is sent before Enter');
    await key('Enter', 'Enter', 13);
    await nextPicks(2);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].note, 'make these ໃຫຍ່ຂຶ້ນ');
    assert.deepEqual(sent[0].picks.map((p) => /nth-of-type\((\d)\)/.exec(p.selector.split('article')[1])?.[1]), ['1', '3']);
    await until(async () => !(await noteOpen()), 'the box to close');
    assert.equal(await ui(`r.querySelectorAll('.mark').length`), 0);
  });

  await t.test('typing a note does not reach the app; Esc drops it and sends nothing', async () => {
    await open();
    await evaluate(`window.appKeys = 0; addEventListener('keydown', () => window.appKeys++); document.addEventListener('keydown', () => window.appKeys++)`);
    await press('.price');
    assert.equal(await picking(), false);
    await key('k', 'KeyK', 75);
    await type('k');
    assert.equal(await evaluate('window.appKeys'), 0);
    await key('Escape', 'Escape', 27);
    assert.equal(await noteOpen(), false);
    await sleep(200);
    assert.equal(picks.length, 0);
  });

  await t.test('a failed send keeps the note', async () => {
    await open();
    await press('.price');
    await type('keep me');
    fail();
    await key('Enter', 'Enter', 13);
    await until(() => ui(`r.getElementById('toast').className === 'error'`), 'the error');
    assert.equal(await ui(`r.getElementById('note-text').value`), 'keep me');
    await key('Enter', 'Enter', 13);
    await nextPicks(1);
  });

  await t.test('an icon stands for its button, and ↓ goes to the icon', async () => {
    await open();
    await hover('.icon-direct svg');
    assert.match(await label(), /^button\.icon-direct/);
    await key('ArrowDown', 'ArrowDown', 40);
    assert.match(await label(), /^svg/);
    await open();
    await click('.icon-direct svg');
    assert.equal((await nextPicks(1))[0].pick.tag, 'button');
  });

  await t.test('resting on translated text shows its key', async () => {
    await open();
    await hover('.translated');
    await until(async () => /key of ປິດບິນແລ້ວ/.test(await label()), 'the key');
  });

  await t.test('the note box never covers the picker button, and on a phone it stays at the bottom', async (t) => {
    t.after(() => width(1280));
    const rects = () => ui(`['note', 'toggle'].map((id) => { const b = r.getElementById(id).getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; })`);
    for (const w of [360, 800, 1280]) {
      await width(w);
      await open();
      await press('.grid > :nth-child(1) h3', SHIFT);
      const [first] = await rects();
      await evaluate(`scrollTo(0, 0)`);
      await press('.mixed', SHIFT);
      const [box, button] = await rects();
      assert.ok(box.left >= 0 && box.right <= w && box.top >= 0 && box.bottom <= button.top, `${w}: ${JSON.stringify([box, button])}`);
      if (w === 360) assert.equal(box.bottom, first.bottom);
      await key('Escape', 'Escape', 27);
    }
  });

  await t.test('the picker survives the app removing the dialog its box is in', async () => {
    await open();
    await evaluate(`document.body.insertAdjacentHTML('beforeend', '<dialog id="dlg"><p id="in-dialog">In a dialog</p></dialog>'); document.getElementById('dlg').showModal()`);
    await press('#in-dialog');
    await type('still here');
    await evaluate(`document.getElementById('dlg').remove()`);
    await until(() => ui(`r.getElementById('note-text').value === 'still here' && r.host.matches(':popover-open')`), 'the picker to come back');
    await key('Enter', 'Enter', 13);
    await nextPicks(1);
  });

  await t.test('the note can be typed in a dialog, also one that keeps focus inside itself', async () => {
    for (const show of ['d.showModal()', `(d.open = true, d.setAttribute('role', 'dialog'), document.addEventListener('focusin', (e) => d.contains(e.target) || d.querySelector('button').focus()))`]) {
      await open();
      await evaluate(`(() => { document.body.insertAdjacentHTML('beforeend', '<dialog id="dlg" style="top:80px;z-index:9"><button>x</button><p id="in-dialog">In a dialog</p></dialog>'); const d = document.getElementById('dlg'); ${show}; })()`);
      await press('#in-dialog');
      await sleep(100);
      await type('wider');
      await key('Enter', 'Enter', 13);
      await nextPicks(1);
      assert.equal(sent[0].note, 'wider');
      await until(() => evaluate(`document.querySelector('[data-element-to-claude]').parentElement === document.documentElement`), 'the picker to leave the dialog');
    }
  });

  await t.test('in a modal dialog the outline and the picker button stay on top and work', async () => {
    await open();
    await evaluate(`(() => {
      document.body.insertAdjacentHTML('beforeend', '<dialog id="dlg"><p id="in-dialog">In a dialog</p></dialog>');
      window.dialogClicks = 0;
      const d = document.getElementById('dlg');
      d.addEventListener('click', () => window.dialogClicks++);
      d.showModal();
    })()`);
    await hover('#in-dialog');
    const outlined = await shot('#in-dialog');
    await key('Escape', 'Escape', 27);
    await sleep(100);
    assert.notEqual(outlined, await shot('#in-dialog'), 'the outline is painted over the dialog');
    assert.equal(await evaluate(`document.getElementById('dlg').open`), true);

    const toggle = await ui(`(() => { const b = r.getElementById('toggle').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    await clickAt(toggle);
    assert.equal(await picking(), true);
    assert.equal(await evaluate('window.dialogClicks'), 0);
    await click('#in-dialog');
    assert.equal((await nextPicks(1))[0].pick.selector, '#in-dialog');
  });

  // Changing words on the page. The extension's side is tested in extension.test.js; here it answers what each test says.
  const place = (spot, value, where, lang) => ({ spot, value, where, lang, code: `code of ${value}` });
  const CANCEL = { state: 'one', key: 'cancel', places: [place('s1', 'ຍົກເລີກ', 'src/translations.js:14', 'lo'), place('s2', 'Cancel', 'src/translations.js:7', 'en')] };
  const middle = (selector, text) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({ block: 'center' }); const range = document.createRange(); range.selectNodeContents(${text ? `[...el.childNodes].find((n) => n.data === ${JSON.stringify(text)})` : 'el'}); const b = range.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  const fixText = () => ui(`r.getElementById('fix').innerText`);
  const fields = () => ui(`[...r.querySelectorAll('.field')].map((f) => f.value)`);
  const focused = () => ui(`r.activeElement?.id || r.activeElement?.className || ''`);
  const press1 = (text) => ui(`[...r.querySelectorAll('#fix button')].find((b) => b.textContent.startsWith(${JSON.stringify(text)})).click()`);
  const typing = () => until(async () => (await fields())?.length, 'the words to be ready to type');
  const answer = (words, save = () => ({ saved: ['src/translations.js:14'], unsaved: false, undo: 'u1' })) => Object.assign(answers, { inspect: () => ({ words }), save, undo: () => ({ undone: true }) });
  const text = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`);
  const saves = () => asked.filter(([kind]) => kind === 'save').map(([, body]) => body.edits);

  await t.test('words: a click still opens the note first, and Enter sends it', async () => {
    answer(CANCEL);
    await open();
    await press('.translated-button');
    await until(async () => /Edit/.test(await fixText()), 'the words row');
    assert.match(await fixText(), /Text\s+ຍົກເລີກ\s+Edit/);
    assert.equal(await focused(), 'note-text');
    await type('Bigger');
    await key('Enter', 'Enter', 13);
    await nextPicks(1);
    assert.equal(sent[0].note, 'Bigger');
    assert.equal(asked[0][1].text, 'ຍົກເລີກ');
  });

  await t.test('words: typed and not saved, they go to Claude with Send', async () => {
    answer(CANCEL);
    await open();
    await doubleClick(await middle('.translated-button'));
    await typing();
    await ui(`(r.querySelector('.field').select(), true)`);
    await type('Stop');
    await ui(`(r.getElementById('send').click(), true)`);
    await nextPicks(1);
    assert.deepEqual(sent[0].changes, [{ spot: 's1', value: 'Stop' }]);
    await until(async () => (await text('.translated-button')) === 'ຍົກເລີກ', 'the old words');
  });

  await t.test('words: Edit shows every language, and each is saved to its own place', async () => {
    answer(CANCEL);
    await open();
    await press('.translated-button');
    await until(async () => /Edit/.test(await fixText()), 'the words row');
    await press1('Edit');
    await typing();
    assert.deepEqual(await fields(), ['ຍົກເລີກ', 'Cancel']);
    await type('ຍົກເລີກບິນ');
    await ui(`r.querySelectorAll('.field')[1].select() || r.querySelectorAll('.field')[1].focus()`);
    await type('Void');
    await key('Enter', 'Enter', 13);
    await until(async () => /Saved in src\/translations.js:14/.test(await fixText()), 'the save');
    assert.deepEqual(saves(), [[{ spot: 's1', value: 'ຍົກເລີກບິນ' }, { spot: 's2', value: 'Void' }]]);
    await press1('Undo');
    await until(async () => /Undone/.test(await fixText()), 'the undo');
    // Hot reload redraws the page a moment later.
    await evaluate(`document.querySelector('.translated-button').firstChild.data = 'as before'`);
    await until(async () => /Text\s+as before/.test(await fixText()), 'the row to follow the page');
    assert.deepEqual(asked.at(-1), ['undo', { undo: 'u1' }]);
  });

  await t.test('words: a paragraph is shown whole, and typing starts at its end', async () => {
    const long = 'A junior software developer with an interest in business, design and the small details that make a page pleasant to use every day.';
    await open();
    await evaluate(`(() => { const p = document.createElement('p'); p.id = 'long'; p.style.width = '300px'; p.textContent = ${JSON.stringify(long)}; document.body.prepend(p); })()`);
    answer({ state: 'one', key: 'hero.paragraph', places: [place('s1', long, 'lib/i18n.tsx:13', 'en'), place('s2', 'ນັກພັດທະນາ', 'lib/i18n.tsx:214', 'lo')] });
    await press('#long');
    await until(async () => /Edit/.test(await fixText()), 'the words row');
    await press1('Edit');
    await typing();
    const sizes = () => ui(`[...r.querySelectorAll('.field')].map((f) => [f.clientHeight, f.scrollHeight, f.scrollWidth - f.clientWidth])`);
    const [first, second] = await sizes();
    assert.ok(first[0] > 60 && first[0] >= first[1] && first[2] === 0, `cut off: ${first}`);
    assert.ok(second[0] < 40, `too tall: ${second}`);
    await type(' And tea.');
    assert.equal(await text('#long'), `${long} And tea.`);
    await ui(`(() => { const f = r.querySelectorAll('.field')[1]; f.focus(); f.value = 'one\\n  two'; f.dispatchEvent(new Event('input')); return true; })()`);
    assert.equal((await fields())[1], 'one two');
    await key('Enter', 'Enter', 13);
    await until(async () => /Saved/.test(await fixText()), 'the save');
    assert.deepEqual(saves().at(-1), [{ spot: 's1', value: `${long} And tea.` }, { spot: 's2', value: 'one two' }]);
  });

  await t.test('words: a double-click types over them on the page without pressing the button there', async () => {
    answer(CANCEL);
    await open();
    await evaluate(`window.presses = 0; for (const type of ['click', 'dblclick', 'mousedown', 'pointerup']) document.querySelector('.translated-button').addEventListener(type, () => window.presses++)`);
    await doubleClick(await middle('.translated-button'));
    await typing();
    assert.equal(await focused(), 'over');
    await type('Stop');
    assert.equal(await text('.translated-button'), 'Stop');
    assert.deepEqual(await fields(), ['Stop', 'Cancel']);
    const [a, b] = await evaluate(`(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector('.translated-button')); const o = document.querySelector('[data-element-to-claude]').shadowRoot.getElementById('over').getBoundingClientRect(), w = range.getBoundingClientRect(); return [[o.left, o.top], [w.left, w.top]].map((p) => p.map(Math.round)); })()`);
    assert.deepEqual(a, b);
    await key('Enter', 'Enter', 13);
    await until(async () => /Saved/.test(await fixText()), 'the save');
    assert.deepEqual(saves(), [[{ spot: 's1', value: 'Stop' }]]);
    assert.equal(await text('.translated-button'), 'Stop');
    assert.equal(await evaluate('window.presses'), 0);
  });

  await t.test('words: Esc puts them back and saves nothing; a second Esc closes the box', async () => {
    answer(CANCEL);
    await open();
    await doubleClick(await middle('.translated-button'));
    await typing();
    await type('Stop');
    await key('Escape', 'Escape', 27);
    assert.equal(await text('.translated-button'), 'ຍົກເລີກ');
    assert.equal(await noteOpen(), true);
    await key('Escape', 'Escape', 27);
    assert.equal(await noteOpen(), false);
    assert.deepEqual(saves(), []);
  });

  await t.test('words: all of them can be deleted and typed anew', async () => {
    answer(CANCEL);
    await open();
    await doubleClick(await middle('.translated-button'));
    await typing();
    await key('Backspace', 'Backspace', 8);
    assert.equal(await text('.translated-button'), '');
    assert.equal(await focused(), 'over');
    await type('New');
    assert.equal(await text('.translated-button'), 'New');
  });

  await t.test('words: only the text under the pointer is taken, not the number beside it', async () => {
    answer({ state: 'one', places: [place('s1', 'in a scroll box', 'src/App.jsx:9')] });
    await open();
    await doubleClick(await middle('.scroller p', ' in a scroll box'));
    await typing();
    assert.equal(asked.at(-1)[1].text, 'in a scroll box');
    await type('of thirty');
    assert.equal(await text('.scroller p'), 'Row 1 of thirty');
  });

  await t.test('words: what is typed survives the app redrawing the element', async () => {
    answer(CANCEL);
    await open();
    await doubleClick(await middle('.translated-button'));
    await typing();
    await type('Stop');
    await evaluate(`(() => { const b = document.querySelector('.translated-button'); b.firstChild.data = 'redrawn'; b.replaceWith(b.cloneNode(true)); })()`);
    await until(async () => (await focused()) === 'field', 'the box to take over');
    assert.deepEqual(await fields(), ['Stop', 'Cancel']);
    await key('Enter', 'Enter', 13);
    await until(() => saves().length, 'the save');
    assert.deepEqual(saves(), [[{ spot: 's1', value: 'Stop' }]]);
  });

  await t.test('words in two files: the list, then both at once', async () => {
    answer({ state: 'choose', places: [place('s1', 'Iced latte', 'src/menu.js:4'), place('s2', 'Iced latte', 'src/App.jsx:43')] }, () => ({ saved: ['src/menu.js:4', 'src/App.jsx:43'], unsaved: false, undo: 'u1' }));
    await open();
    await doubleClick(await middle('.card h3'));
    await until(async () => /Which one/.test(await fixText()), 'the list');
    assert.match(await fixText(), /src\/menu.js:4\s+code of Iced latte/);
    await press1('Change both');
    await typing();
    await type('Cold latte');
    await key('Enter', 'Enter', 13);
    await until(async () => /Saved in src\/menu.js:4, src\/App.jsx:43/.test(await fixText()), 'the save');
    assert.deepEqual(saves(), [[{ spot: 's1', value: 'Cold latte' }, { spot: 's2', value: 'Cold latte' }]]);
  });

  await t.test('words worked out from data: the box says so and offers no Edit', async () => {
    answer({ state: 'data', places: [] });
    await open();
    await doubleClick(await middle('.card h3'));
    await until(async () => /weren't found in the code/.test(await fixText()), 'the reason');
    assert.doesNotMatch(await fixText(), /Edit/);
  });

  await t.test('words: in a file with unsaved typing the page shows what is saved, and the box says why', async () => {
    answer(CANCEL, () => ({ saved: ['src/translations.js:14'], unsaved: true, undo: 'u1' }));
    await open();
    await doubleClick(await middle('.translated-button'));
    await typing();
    await type('Stop');
    await key('Enter', 'Enter', 13);
    await until(async () => /unsaved typing/.test(await fixText()), 'the message');
    assert.equal(await text('.translated-button'), 'ຍົກເລີກ');
  });

  await t.test('words: when the file changed meanwhile nothing is lost, and it can be saved after another look', async () => {
    let changed = true;
    answer(CANCEL, () => (changed ? { changed: 'src/translations.js' } : { saved: ['src/translations.js:15'], unsaved: false, undo: 'u1' }));
    await open();
    await doubleClick(await middle('.translated-button'));
    await typing();
    await type('Stop');
    await key('Enter', 'Enter', 13);
    await until(async () => /nothing was written/.test(await fixText()), 'the message');
    assert.deepEqual(await fields(), ['Stop', 'Cancel']);
    changed = false;
    answers.inspect = () => ({ words: { ...CANCEL, places: [place('s8', 'ຍົກເລີກ', 'src/translations.js:15', 'lo'), place('s9', 'Cancel', 'src/translations.js:8', 'en')] } });
    await press1('Look again');
    await until(async () => /Saved in src\/translations.js:15/.test(await fixText()), 'the save');
    assert.equal(asked.filter(([kind]) => kind === 'inspect').at(-1)[1].text, 'ຍົກເລີກ');
    assert.deepEqual(saves().at(-1), [{ spot: 's8', value: 'Stop' }]);
  });

  await t.test('words: typing them never reaches the app, and an error keeps them', async () => {
    answer(CANCEL, () => { throw new Error('no luck'); });
    await open();
    await evaluate(`window.heard = []; for (const type of ['keydown', 'keyup', 'keypress']) addEventListener(type, (e) => window.heard.push(e.key), true)`);
    await doubleClick(await middle('.translated-button'));
    await typing();
    await key('s', 'KeyS', 83);
    await type('Stop');
    await key('Enter', 'Enter', 13);
    await until(async () => /Not saved: no luck/.test(await fixText()), 'the error');
    assert.deepEqual(await fields(), ['Stop', 'Cancel']);
    assert.deepEqual(await evaluate('window.heard'), []);
  });

  await t.test('words: the box stays on screen and off the element, on a phone, a tablet and a desktop', async (t) => {
    t.after(() => width(1280));
    answer(CANCEL);
    for (const w of [375, 768, 1280]) {
      await width(w);
      for (const selector of ['.translated-button', '.card h3']) {
        await open();
        await doubleClick(await middle(selector));
        await typing();
        const [box, button, el] = await ui(`[r.getElementById('note'), r.getElementById('toggle'), document.querySelector('${selector}')].map((b) => { const c = b.getBoundingClientRect(); return { top: c.top, bottom: c.bottom, left: c.left, right: c.right }; })`);
        const what = `${w} ${selector} ${JSON.stringify([box, button, el])}`;
        assert.ok(box.left >= 0 && box.right <= w && box.top >= 0 && box.bottom <= button.top, what);
        assert.ok(box.right <= el.left || box.left >= el.right || box.bottom <= el.top || box.top >= el.bottom, what);
      }
    }
    for (const kind of Object.keys(answers)) delete answers[kind];
  });

  // Undo, redo and the list of changes for one file, kept as the extension keeps them.
  const keeping = (file, where) => {
    const history = createHistory();
    const read = () => fs.readFileSync(file, 'utf8');
    const turn = (plan, done) => {
      if (plan.blocked) return { blocked: true };
      if (plan.changed) return { changed: path.basename(file) };
      fs.writeFileSync(file, applyEdits(read(), plan.files[0].edits));
      history.settle(plan, read);
      return done;
    };
    return {
      write(text, lines, name) {
        const before = read();
        let [start, end] = [0, 0];
        while (before[start] === text[start]) start++;
        while (end < Math.min(before.length, text.length) - start && before.at(-1 - end) === text.at(-1 - end)) end++;
        fs.writeFileSync(file, text);
        const edits = [{ offset: start, old: before.slice(start, before.length - end), text: text.slice(start, text.length - end) }];
        return { saved: [where], unsaved: false, undo: history.record({ files: [{ file, before, after: text, edits }], what: { lines, name } }) };
      },
      answers: {
        undo: (body) => turn(history.undo(body.undo, read), { undone: true }),
        redo: () => turn(history.redo(read), { redone: true, saved: [where] }),
        changes: () => ({ changes: history.list(read).map((c) => ({ id: c.id, lines: c.what.lines, where, at: 's1', name: c.what.name, blocked: c.blocked })), redo: history.canRedo(), git: true }),
      },
    };
  };

  // Changing styles on the page. This stands in for the extension: one rule per line, and saving really writes the file.
  const SHEET = path.join(PLAYGROUND, 'src/index.css');
  const ORIGINAL = fs.readFileSync(SHEET, 'utf8');
  const styles = (extra = '') => {
    const read = () => new Map([...`${fs.readFileSync(SHEET, 'utf8')}\n${extra}`.matchAll(/^ *([^{}@\n]+?) \{ (.*?) \}/gm)].map((m) => [m[1], m[2]]));
    const kept = keeping(SHEET, 'src/index.css:9');
    // As in the extension, the page only gets a number for each place.
    const spots = [];
    const spot = (at) => `s${spots.push(at) - 1}`;
    Object.assign(answers, {
      at: (id) => spots[id.slice(1)],
      inspect: ({ cascade }) => ({
        words: { state: 'none', places: [] },
        groups: cascade.flatMap(({ selector }, rule) => {
          const body = read().get(selector);
          if (!body) return [];
          const decls = body.split(';').filter((d) => d.trim()).map((d) => d.trim().split(/:\s*/)).map(([prop, value]) => ({ prop, value, spot: spot(`${selector}|${prop}|${value}`) }));
          return [{ rule, selector, where: 'src/index.css:9', at: spot(selector), add: spot(`${selector}|+`), decls, colours: ['#ff6363', '#e8eef7', '#555555'] }];
        }),
      }),
      ...kept.answers,
      save: ({ edits, name }) => {
        let css = fs.readFileSync(SHEET, 'utf8');
        const lines = [];
        for (const { spot: id, value } of edits) {
          const [selector, prop, old] = spots[id.slice(1)].split('|');
          const [from, to] = prop === '+' ? [`\n${selector} {`, `\n${selector} { ${value};`] : [`${prop}: ${old}`, `${prop}: ${value}`];
          const start = css.indexOf(`\n${selector} {`);
          css = css.slice(0, start) + css.slice(start).replace(from, () => to);
          lines.push(prop === '+' ? { prop: value.split(':')[0], from: '', to: value.split(': ')[1] } : { prop, from: old, to: value });
        }
        return kept.write(css, lines, name);
      },
      goto: () => ({}),
    });
  };
  const forget = () => {
    if (fs.readFileSync(SHEET, 'utf8') !== ORIGINAL) putFile(SHEET, ORIGINAL);
    for (const kind of Object.keys(answers)) delete answers[kind];
  };
  const styleSaves = () => saves().map((edits) => edits.map(({ spot, value }) => [answers.at(spot), value]));
  const computed = (selector, prop) => evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).getPropertyValue('${prop}')`);
  const rows = () => ui(`[...r.querySelectorAll('#fix .rule, #fix .decl')].map((e) => e.className === 'rule' ? e.querySelector('.name').textContent : [e.firstChild.textContent, (e.querySelector('.value') || e.querySelector('.fixed')).value ?? e.querySelector('.fixed').textContent].join(': '))`);
  const into = (label) => ui(`(() => { const i = [...r.querySelectorAll('#fix .decl')].find((e) => e.firstChild.textContent === '${label}').querySelector('.value'); i.focus(); i.select(); return true; })()`);
  const pickStyles = async (selector) => {
    // Near its left edge, where no child covers it.
    await clickAt(await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + 4, y: r.top + r.height / 2 }; })()`));
    await until(async () => (await rows())?.length, 'the style rows');
  };
  const up = (modifiers) => key('ArrowUp', 'ArrowUp', 38, modifiers);
  const enter = () => key('Enter', 'Enter', 13);
  const escape = () => key('Escape', 'Escape', 27);

  await t.test('styles: a click lists the values the element really has, strongest rule first', async (t) => {
    t.after(forget);
    const extra = `@layer low, high;
@layer high {
  .badge { opacity: 0.9; letter-spacing: 1px; }
}
@layer low {
  .badge.badge { opacity: 0.5; word-spacing: 2px !important; }
}
span.badge { font-size: 13px; color: #000; padding-left: 9px; word-spacing: 1px !important; }
.grid .badge { border-radius: 4px !important; }
.badge:hover { background: #111111; }`;
    styles();
    await open();
    await evaluate(`(() => { const s = document.createElement('style'); s.dataset.viteDevId = '/x/extra.css'; s.textContent = ${JSON.stringify(extra)}; document.head.append(s); document.querySelector('.badge').outerHTML; return true; })()`);
    answers.inspect = ({ cascade }) => ({ words: null, groups: cascade.map(({ file, selector }, rule) => {
      const css = file.endsWith('extra.css') ? extra : ORIGINAL;
      const nth = cascade.slice(0, rule).filter((c) => c.file === file && c.selector === selector).length;
      const body = [...css.matchAll(/^ *([^{}@\n]+?) \{ (.*?) \}/gm)].filter((m) => m[1] === selector)[nth]?.[2] || '';
      return { rule, selector, where: 'a.css:1', at: 'x', decls: body.split(';').filter((d) => d.trim()).map((d) => d.trim().split(/:\s*/)).map(([prop, value]) => ({ prop, value })), colours: [] };
    }) });
    await pickStyles('.badge');
    const list = await rows();
    assert.equal(await focused(), 'note-text');
    const has = (row) => assert.ok(list.includes(row), `${row} in ${list.join(' | ')}`);
    const not = (row) => assert.ok(!list.includes(row), `${row} not in ${list.join(' | ')}`);
    has('opacity: 0.9');
    not('opacity: 0.5');
    has('word-spacing: 2px !important');
    not('word-spacing: 1px !important');
    has('border-radius: 4px !important');
    not('border-radius: 99px');
    has('padding-left: 9px');
    // The mouse is still on the element, but what counts is how it looks without it. The rule for the mouse comes last.
    has('background: #ff6363');
    assert.deepEqual(list.slice(-2), ['.badge:hover', 'background: #111111']);
    assert.doesNotMatch((await fixText()).split('.badge:hover')[1], /undefined|0 on this page/);
    has('padding: 2px 8px');
    not('font-size: 12px');
    not('color: #fff');
    not('font: 15px/1.5 system-ui, sans-serif');
    assert.ok(list.indexOf('span.badge') < list.lastIndexOf('.badge'), list.join(' | '));
  });

  await t.test('styles: arrow keys try a value on the page, and Escape puts it back before it closes the box', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.card .thumb');
    await into('height');
    await up();
    assert.equal(await computed('.thumb', 'height'), '101px');
    await up(8);
    assert.equal(await computed('.thumb', 'height'), '111px');
    await key('ArrowDown', 'ArrowDown', 40, 1);
    assert.equal(await ui('r.activeElement.value'), '110.9px');
    assert.match(await fixText(), /not saved|Changes all/);
    await escape();
    assert.equal(await computed('.thumb', 'height'), '100px');
    assert.ok((await rows()).includes('height: 100px'));
    assert.equal(await noteOpen(), true);
    assert.deepEqual(styleSaves(), []);
    await escape();
    assert.equal(await noteOpen(), false);
  });

  await t.test('styles: Enter saves, the value stays after the hot reload, and Undo puts it back', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    await into('gap');
    await type('30px');
    assert.equal(await computed('.header', 'gap'), '30px');
    assert.match(await fixText(), /1 change, not saved/);
    await enter();
    await until(async () => /Saved in src\/index.css:9/.test(await fixText()), 'the save');
    assert.deepEqual(styleSaves(), [[['.header|gap|24px', '30px']]]);
    assert.ok((await rows()).includes('gap: 30px'));
    assert.equal(await ui('r.activeElement.value'), '30px');
    await until(() => evaluate(`[...document.querySelectorAll('style')].some((s) => s.textContent.includes('gap: 30px'))`), 'the hot reload');
    assert.equal(await computed('.header', 'gap'), '30px');
    // The page's rules are new objects now, and typing still reaches them.
    await up();
    assert.equal(await computed('.header', 'gap'), '31px');
    assert.match(await fixText(), /1 change, not saved/);
    await escape();
    assert.equal(await computed('.header', 'gap'), '30px');
    await up();
    await enter();
    await until(async () => /Saved/.test(await fixText()), 'the second save');
    await press1('Undo');
    await until(async () => /Undone/.test(await fixText()), 'the undo');
    assert.ok((await rows()).includes('gap: 30px'));
    await until(async () => (await computed('.header', 'gap')) === '30px', 'the old value');
  });

  await t.test('styles: a rule others share says so, outlines them and saves for all', async (t) => {
    t.after(forget);
    styles();
    await open();
    const n = await evaluate(`document.querySelectorAll('.card').length`);
    await pickStyles('.card');
    assert.match(await fixText(), new RegExp(`${n} on this page`));
    assert.equal(await ui(`r.querySelectorAll('#also div').length`), 0);
    await into('padding');
    assert.equal(await ui(`r.querySelectorAll('#also div').length`), n - 1);
    await up();
    assert.match(await fixText(), new RegExp(`Changes all ${n} on this page that use \\.card\\.`));
    await press1(`Save for all ${n}`);
    await until(async () => /Saved/.test(await fixText()), 'the save');
    assert.deepEqual(styleSaves(), [[['.card|padding|16px', '17px']]]);
  });

  await t.test('styles: Only this one goes to its own rule, or to Claude when it has none', async (t) => {
    t.after(forget);
    styles();
    await open();
    // A rule of its own, after the shared ones.
    fs.writeFileSync(SHEET, `${ORIGINAL}\n.grid > .card:first-child { outline-offset: 1px; }\n`);
    await until(() => evaluate(`[...document.querySelectorAll('style')].some((s) => s.textContent.includes('outline-offset'))`), 'the new rule');
    await pickStyles('.grid > .card:first-child');
    await into('gap');
    await up();
    await press1('Only this one');
    await until(async () => /Saved/.test(await fixText()), 'the save');
    assert.deepEqual(styleSaves(), [[['.grid > .card:first-child|+', 'gap: 9px']]]);
    await until(async () => (await computed('.grid > .card:first-child', 'gap')) === '9px', 'this one to change');
    assert.equal(await computed('.grid > .card:nth-child(2)', 'gap'), '8px');

    forget();
    styles();
    await open();
    await pickStyles('.grid > .card:nth-child(2)');
    await into('gap');
    await up();
    await press1('Only this one');
    await nextPicks(1);
    assert.match(sent[0].note, /^Change this element only, not the others that share its style\.$/);
    assert.deepEqual(sent[0].changes.map((c) => [answers.at(c.spot), c.value]), [['.card|gap|8px', '9px']]);
    await until(async () => (await computed('.grid > .card:first-child', 'gap')) === '8px', 'the old value');
    assert.deepEqual(styleSaves(), []);
  });

  await t.test('styles: colours of the project are one click away', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.card .price');
    assert.equal(await ui(`r.querySelectorAll('#fix .colours').length`), 0);
    await into('color');
    await ui(`r.querySelector('#fix .colours button[title="#ff6363"]').click()`);
    assert.equal(await computed('.price', 'color'), 'rgb(255, 99, 99)');
    assert.equal(await ui('r.activeElement.value'), '#ff6363');
    await enter();
    await until(async () => /Saved/.test(await fixText()), 'the save');
    assert.deepEqual(styleSaves()[0], [['.price|color|#555555', '#ff6363']]);
  });

  await t.test('styles: a property is added with one line, and a value the browser cannot read is not saved', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    await ui(`(r.querySelector('#fix .add').focus(), true)`);
    await type('letter-spacing: 3');
    await enter();
    await until(async () => /can't read/.test(await fixText()), 'the reason');
    assert.deepEqual(styleSaves(), []);
    await type('px');
    assert.equal(await computed('.header', 'letter-spacing'), '3px');
    await enter();
    await until(async () => /Saved/.test(await fixText()), 'the save');
    assert.deepEqual(styleSaves(), [[['.header|+', 'letter-spacing: 3px']]]);
    assert.ok((await rows()).includes('letter-spacing: 3px'));
  });

  await t.test('styles: a file that changed keeps the typed value and offers to look again', async (t) => {
    t.after(forget);
    styles();
    const { save } = answers;
    answers.save = () => ({ changed: 'index.css' });
    await open();
    await pickStyles('.header');
    await into('gap');
    await type('28px');
    await enter();
    await until(async () => /nothing was written/.test(await fixText()), 'the message');
    assert.equal(await computed('.header', 'gap'), '28px');
    answers.save = save;
    await press1('Look again');
    await until(async () => /Saved/.test(await fixText()), 'the save');
    assert.match(fs.readFileSync(SHEET, 'utf8'), /gap: 28px/);
  });

  await t.test('styles: closing the box puts back what was not saved, and the file link opens the rule', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    await ui(`(r.querySelector('#fix .link').click(), true)`);
    await until(() => asked.some(([kind]) => kind === 'goto'), 'the file to open');
    assert.equal(answers.at(asked.at(-1)[1].spot), '.header');
    await into('gap');
    await type('50px');
    assert.equal(await computed('.header', 'gap'), '50px');
    await ui(`(r.getElementById('note-text').focus(), true)`);
    await enter();
    await nextPicks(1);
    await until(async () => (await computed('.header', 'gap')) === '24px', 'the old value');
    assert.deepEqual(sent[0].changes.map((c) => [answers.at(c.spot), c.value]), [['.header|gap|24px', '50px']]);
  });

  await t.test('styles: the box stays on screen and in place while typing, on a phone, a tablet and a desktop', async (t) => {
    t.after(forget);
    t.after(() => width(1280));
    styles();
    const box = () => ui(`(() => { const b = r.getElementById('note').getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, over: r.getElementById('fix').scrollWidth - r.getElementById('fix').clientWidth, end: r.querySelector('#fix .end').getBoundingClientRect().bottom, bar: r.getElementById('toggle').getBoundingClientRect().top }; })()`);
    for (const w of [375, 768, 1280]) {
      await width(w);
      for (const selector of ['.card', '.header', '.badge']) {
        await open();
        await pickStyles(selector);
        const before = await box();
        await ui(`(() => { const i = [...r.querySelectorAll('#fix .rule ~ .decl .value')].findLast((e) => /background/.test(e.closest('.decl').firstChild.textContent)); i.focus(); i.select(); return true; })()`);
        await type('#e8eef7');
        const after = await box();
        const what = `${w} ${selector} ${JSON.stringify([before, after])}`;
        assert.ok(after.left >= 0 && after.right <= w && after.top >= 0 && after.bottom <= after.bar, what);
        assert.ok(after.over <= 0, what);
        assert.ok(after.end <= after.bottom, what);
        const [field, head, foot] = await ui(`[r.activeElement.getBoundingClientRect().bottom, r.getElementById('fix').getBoundingClientRect().top - r.activeElement.getBoundingClientRect().top, r.querySelector('#fix .end').getBoundingClientRect().top]`);
        assert.ok(field <= foot && head <= 0, `the field typed in is hidden: ${field} ${foot} ${head} ${what}`);
        if (w > 480) assert.equal(after.top, before.top, what);
        // What is being changed stays in sight, or there would be no preview.
        if (selector !== '.card') {
          const el = await evaluate(`(() => { const b = document.querySelector('${selector}').getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; })()`);
          assert.ok(after.right <= el.left || after.left >= el.right || after.bottom <= el.top || after.top >= el.bottom, `${what} ${JSON.stringify(el)}`);
        }
      }
    }
  });

  await t.test('styles: on a phone the element stays in sight wherever it stands, also at a part of a pixel', async (t) => {
    t.after(forget);
    t.after(() => width(1280));
    styles();
    await width(375);
    for (const [shift, y] of [[0.2, 320], [0.5, 320], [0.8, 320], [0.2, 420], [0.5, 420], [0.8, 420], [0.2, 180], [0.8, 180]]) {
      await open();
      await evaluate(`document.querySelector('main').style.paddingTop = '${shift}px'`);
      await evaluate(`(() => { const b = document.querySelector('.badge').getBoundingClientRect(); scrollBy(0, Math.round(b.top - ${y})); })()`);
      await clickAt(await evaluate(`(() => { const b = document.querySelector('.badge').getBoundingClientRect(); return { x: b.left + 4, y: b.top + b.height / 2 }; })()`));
      await until(async () => (await rows())?.length, 'the style rows');
      const [box, el] = await ui(`[r.getElementById('note'), document.querySelector('.badge')].map((e) => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; })`);
      assert.ok(box.bottom <= el.top || box.top >= el.bottom, `${shift} ${y} ${JSON.stringify([box, el])}`);
    }
  });

  await t.test('sending: a tried value goes with the note, and stays in the box when Claude could not be reached', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    await into('gap');
    await type('50px');
    assert.match(await fixText(), /1 change, not saved\. Send passes it to Claude/);
    fail();
    await ui(`(r.getElementById('note-text').focus(), true)`);
    await type('Too tight');
    await enter();
    await until(() => ui(`/no luck/.test(r.getElementById('toast').textContent)`), 'the error');
    assert.equal(await computed('.header', 'gap'), '50px');
    await enter();
    await nextPicks(1);
    assert.equal(sent.at(-1).note, 'Too tight');
    assert.equal(sent.at(-1).changes[0].value, '50px');
    await until(async () => (await computed('.header', 'gap')) === '24px', 'the old value');
  });

  // Changing Tailwind classes. Saving really writes the component, so React's own hot reload is part of the test.
  const UTILITY = path.join(PLAYGROUND, 'src/components/Utility.jsx');
  const UTILITY_ORIGINAL = fs.readFileSync(UTILITY, 'utf8');
  const tailwind = () => {
    const spots = [];
    const spot = (at) => `s${spots.push(at) - 1}`;
    const string = () => /className="(utility[^"]*)"/.exec(fs.readFileSync(UTILITY, 'utf8'))[1];
    const kept = keeping(UTILITY, 'src/components/Utility.jsx:7');
    Object.assign(answers, {
      ...kept.answers,
      at: (id) => spots[id.slice(1)],
      inspect: () => ({ words: null, groups: [], classes: [{ where: 'src/components/Utility.jsx:7', at: spot('at'), add: spot('+'), classes: string().split(' ').map((value) => ({ value, spot: spot(value) })) }] }),
      save: ({ edits, name }) => {
        const source = fs.readFileSync(UTILITY, 'utf8');
        let names = string().split(' ');
        for (const { spot: id, value } of edits) names = spots[id.slice(1)] === '+' ? [...names, value] : names.map((n) => (n === spots[id.slice(1)] ? value : n));
        const lines = edits.map(({ spot: id, value }) => ({ from: spots[id.slice(1)] === '+' ? '' : spots[id.slice(1)], to: value }));
        return kept.write(source.replace(string(), names.join(' ')), lines, name);
      },
    });
  };
  const forgetClasses = () => {
    if (fs.readFileSync(UTILITY, 'utf8') !== UTILITY_ORIGINAL) putFile(UTILITY, UTILITY_ORIGINAL);
    for (const kind of Object.keys(answers)) delete answers[kind];
  };
  const each = (prop) => evaluate(`[...document.querySelectorAll('.utility')].map((e) => getComputedStyle(e).getPropertyValue('${prop}'))`);
  const clickless = () => cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
  const thrice = (v) => [v, v, v];

  await t.test('classes: a row for each class with a size or a colour that counts, and the others below', async (t) => {
    t.after(forgetClasses);
    tailwind();
    await open();
    await pickStyles('.utility');
    assert.deepEqual(await rows(), ['Classes', 'border-width: border-2', 'min-height: min-h-[52px]', 'padding-block: py-2', 'font-size: text-lg', 'color: text-amber-100', 'background-color: bg-emerald-800', 'padding-inline: md:px-6']);
    assert.deepEqual(await ui(`[...r.querySelectorAll('#fix .plain')].map((b) => b.textContent)`), ['utility', 'flex', 'transition-all', 'px-4', 'hover:text-emerald-700', 'hover:opacity-50']);
    assert.match(await fixText(), /3 on this page/);
    // Once the mouse has left, the swatch is that of the element at rest.
    await clickless();
    await until(async () => (await ui(`[...r.querySelectorAll('#fix .decl')].find((e) => e.firstChild.textContent === 'color').querySelector('.swatch').style.background`)) === 'rgb(254, 243, 199)', 'the swatch at rest');
    assert.ok(await ui(`[...r.querySelectorAll('#fix .is')].every((e) => e.getBoundingClientRect().right <= r.getElementById('fix').getBoundingClientRect().right - 8)`), 'room for the scrollbar');
    await press1('px-4');
    assert.equal(await ui('r.activeElement.value'), 'px-4');
  });

  await t.test('classes: names that only a stylesheet knows come after its rules', async (t) => {
    t.after(forget);
    styles();
    const { inspect } = answers;
    answers.inspect = (body) => ({ ...inspect(body), classes: [{ where: 'src/App.jsx:26', at: 's0', add: 's1', classes: [{ value: 'header', spot: 's2' }] }] });
    await open();
    await pickStyles('.header');
    const names = (await rows()).filter((r) => !r.includes(': '));
    assert.equal(names[0], '.header');
    assert.equal(names.at(-1), 'Classes');
  });

  await t.test('classes: a hot reload while the place is looked up does not make them values', async (t) => {
    t.after(forget);
    styles();
    const { inspect } = answers;
    answers.inspect = async (body) => {
      await evaluate(`(() => { for (const s of document.querySelectorAll('style')) if (s.textContent.includes('.header')) s.textContent += ' '; })()`);
      return { ...inspect(body), classes: [{ where: 'src/App.jsx:26', at: 's0', add: 's1', classes: [{ value: 'header', spot: 's2' }] }] };
    };
    await open();
    await pickStyles('.header');
    const names = (await rows()).filter((r) => !r.includes(': '));
    assert.equal(names[0], '.header');
    assert.equal(names.at(-1), 'Classes');
  });

  await t.test('classes: arrows preview the next step on every element from that line, also without CSS for it, and Escape puts it back', async (t) => {
    t.after(forgetClasses);
    tailwind();
    await open();
    await pickStyles('.utility');
    const before = await evaluate(`document.querySelector('.utility').className`);
    await into('padding-inline');
    await up();
    assert.equal(await ui('r.activeElement.value'), 'md:px-7');
    assert.deepEqual(await each('padding-left'), thrice('28px'));
    assert.match(await ui(`r.activeElement.parentElement.innerText`), /28px/);
    await into('min-height');
    await up();
    assert.deepEqual(await each('min-height'), thrice('53px'));
    await into('background-color');
    await key('ArrowDown', 'ArrowDown', 40);
    assert.deepEqual(await each('background-color'), thrice('rgb(4, 120, 87)'));
    assert.match(await fixText(), /Changes all 3 on this page made by this line/);
    assert.doesNotMatch(await fixText(), /after saving/);
    await into('font-size');
    await up();
    assert.match(await fixText(), /text-xl isn't in the page's CSS yet, so it shows after saving/);
    await escape();
    assert.equal(await evaluate(`document.querySelector('.utility').className`), before);
    assert.deepEqual(await each('padding-left'), thrice('24px'));
    assert.deepEqual(saves(), []);
  });

  await t.test('classes: Enter saves for all, it stays after the hot reload, and Undo puts it back', async (t) => {
    t.after(forgetClasses);
    tailwind();
    await open();
    await pickStyles('.utility');
    await into('padding-block');
    await up();
    await enter();
    await until(async () => /Saved in src\/components\/Utility.jsx:7/.test(await fixText()), 'the save');
    assert.deepEqual(styleSaves(), [[['py-2', 'py-3']]]);
    assert.match(fs.readFileSync(UTILITY, 'utf8'), / py-3 /);
    await new Promise((r) => setTimeout(r, 600));
    assert.deepEqual(await each('padding-top'), thrice('12px'));
    assert.equal(await ui('r.activeElement.value'), 'py-3');
    await up();
    assert.deepEqual(await each('padding-top'), thrice('16px'));
    await escape();
    assert.deepEqual(await each('padding-top'), thrice('12px'));
    await up();
    await enter();
    await until(async () => styleSaves().length === 2 && /Saved/.test(await fixText()), 'the second save');
    await press1('Undo');
    await until(async () => /Undone/.test(await fixText()), 'the undo');
    await new Promise((r) => setTimeout(r, 600));
    assert.deepEqual(await each('padding-top'), thrice('12px'));
  });

  await t.test('classes: a colour of the project is one click away, a class can be added, and one with a space is not saved', async (t) => {
    t.after(forgetClasses);
    tailwind();
    await open();
    await pickStyles('.utility');
    await into('background-color');
    await ui(`(r.querySelector('#fix .colours button[title="amber-100"]').click(), true)`);
    assert.equal(await ui('r.activeElement.value'), 'bg-amber-100');
    assert.deepEqual(await each('background-color'), thrice('rgb(254, 243, 199)'));
    await ui(`(r.querySelector('#fix .add').focus(), true)`);
    await type('gap-2 x');
    await enter();
    await until(async () => /one class/.test(await fixText()), 'the reason');
    assert.deepEqual(saves(), []);
    await ui(`(r.activeElement.select(), true)`);
    await type('gap-2');
    await enter();
    await until(async () => /Saved/.test(await fixText()), 'the save');
    assert.deepEqual(styleSaves(), [[['bg-emerald-800', 'bg-amber-100'], ['+', 'gap-2']]]);
  });

  await t.test('classes: Only this one goes to Claude, since the line of code makes them all', async (t) => {
    t.after(forgetClasses);
    tailwind();
    await open();
    await pickStyles('.utility');
    await into('padding-block');
    await up();
    await press1('Only this one');
    await nextPicks(1);
    assert.match(sent[0].note, /^Change this element only, not the others that share its style\.$/);
    assert.deepEqual(sent[0].changes.map((c) => [answers.at(c.spot), c.value]), [['py-2', 'py-3']]);
    await until(async () => (await each('padding-top'))[0] === '8px', 'the old value');
    assert.deepEqual(saves(), []);
  });

  // Kept notes. The file itself is tested in edits.test.js and extension.test.js; here it is a list.
  const notebook = (...list) => {
    const notes = list.map(([note, selector, path = '/'], i) => ({ n: i + 1, done: false, note, selector, path, name: 'p.price', where: `src/A.jsx:${i + 1}`, raw: `raw ${i + 1}` }));
    Object.assign(answers, {
      notes: () => ({ notes: notes.map((n) => ({ ...n })), at: 's9' }),
      keep: ({ note, picks, raw }) => {
        const old = notes.find((n) => n.raw === raw);
        if (old) old.note = note;
        else notes.push({ n: notes.length + 1, done: false, note, path: '/', selector: picks[0].selector, name: 'x', where: 'src/A.jsx:9', raw: `raw ${notes.length + 1}` });
        return { saved: 'ui-notes.md', unsaved: false };
      },
      tick: ({ raw }) => ((notes.find((n) => n.raw === raw).done = true), {}),
      'send-notes': () => ({}),
    });
    return notes;
  };
  const noNotes = () => Object.keys(answers).forEach((kind) => delete answers[kind]);
  const pins = () => ui(`[...r.querySelectorAll('.pin')].map((p) => p.textContent)`);
  const notesButton = () => ui(`r.getElementById('notes-open').getAttribute('aria-label')`);
  const listOpen = (id) => ui(`r.getElementById('${id}').classList.contains('on')`);
  const only = (kind) => asked.filter(([k]) => k === kind).map(([, body]) => body);
  const tap = (sel) => ui(`(r.querySelector(${JSON.stringify(sel)}).click(), true)`);

  await t.test('notes: Shift+Enter keeps the note with what was tried, and picking goes on', async (t) => {
    t.after(forget);
    styles();
    notebook();
    await open();
    assert.equal(await notesButton(), 'Notes, 0');
    await pickStyles('.header');
    await into('gap');
    await type('50px');
    await ui(`(r.getElementById('note-text').focus(), true)`);
    await type('Too tight');
    await key('Enter', 'Enter', 13, 8);
    await until(async () => (await notesButton()) === 'Notes, 1', 'the count');
    const [body] = only('keep');
    assert.equal(body.note, 'Too tight');
    assert.deepEqual(body.changes.map((c) => c.value), ['50px']);
    assert.equal(sent.length, 0);
    assert.equal(await noteOpen(), false);
    assert.equal(await picking(), true);
    assert.deepEqual(await pins(), ['1']);
    assert.equal(await computed('.header', 'gap'), '24px');
  });

  await t.test('notes: pins stand on their elements while picking, only for open notes of this page', async (t) => {
    t.after(noNotes);
    notebook(['a', '.card .price'], ['other page', '.card .price', '/orders'], ['gone', '.nowhere'], ['b', '.header'], ['bad selector', '((']);
    await open();
    await until(async () => (await pins()).length, 'the pins');
    assert.deepEqual(await pins(), ['1', '4']);
    const near = () => evaluate(`(() => { const p = document.querySelector('[data-element-to-claude]').shadowRoot.querySelector('.pin').getBoundingClientRect(); const e = document.querySelector('.card .price').getBoundingClientRect(); return [Math.abs(p.left - e.left), Math.abs(p.bottom - e.top)]; })()`);
    assert.ok((await near()).every((d) => d <= 6), String(await near()));
    assert.ok(await ui(`[...r.querySelectorAll('.pin')].at(-1).getBoundingClientRect().top >= 0`), 'the pin of the header, at the top edge');
    await evaluate('scrollBy(0, 80)');
    await until(async () => (await near()).every((d) => d <= 6), 'the pin to follow');
    await escape();
    assert.deepEqual(await pins(), []);
    assert.equal(await notesButton(), 'Notes, 5');
  });

  await t.test('notes: a pin opens its note, and keeping it again changes that note', async (t) => {
    t.after(noNotes);
    const notes = notebook(['Bigger', '.card .price']);
    await open();
    await until(async () => (await pins()).length, 'the pin');
    await tap('.pin');
    await until(noteOpen, 'the box');
    assert.equal(await ui(`r.getElementById('note-text').value`), 'Bigger');
    assert.equal(picks.length, 0);
    await type(' and red');
    await tap('#keep');
    await until(() => only('keep').length, 'the keep');
    assert.equal(only('keep')[0].raw, 'raw 1');
    await until(() => notes[0].note === 'Bigger and red', 'the change');
    // Another element is a new note.
    await press('.card h3');
    await type('New');
    await tap('#keep');
    await until(() => only('keep').length === 2, 'the second');
    assert.equal(only('keep')[1].raw, undefined);
  });

  await t.test('notes: the list ticks one off, tells when its element is not here, and sends all', async (t) => {
    t.after(noNotes);
    notebook(['Bigger', '.card .price'], ['Gone', '.nowhere']);
    await open();
    await until(async () => (await notesButton()) === 'Notes, 2', 'the count');
    await tap('#notes-open');
    assert.deepEqual(await ui(`[...r.querySelectorAll('#notes li strong')].map((e) => e.textContent)`), ['Bigger', 'Gone']);
    await tap('#notes li:nth-child(2) .open');
    await until(() => ui(`/not on the page/.test(r.getElementById('toast').textContent)`), 'the reason');
    await tap('#notes li:nth-child(1) .tick');
    await until(async () => (await notesButton()) === 'Notes, 1', 'the count');
    assert.deepEqual(only('tick'), [{ raw: 'raw 1' }]);
    assert.deepEqual(await pins(), []);
    assert.match(await focused(), /tick/);
    await tap('#notes-send');
    await until(() => only('send-notes').length, 'the send');
    await until(async () => !(await listOpen('notes')), 'the list to close');
    await tap('#notes-open');
    await escape();
    assert.equal(await listOpen('notes'), false);
    assert.equal(await focused(), 'notes-open');
    await tap('#notes-open');
    await tap('#notes li .tick');
    await until(async () => (await notesButton()) === 'Notes, 0', 'no notes left');
    assert.match(await ui(`r.getElementById('notes').textContent`), /None\. Pick an element, type a note and press Keep/);
  });

  await t.test('notes: a note that could not be kept stays in the box', async (t) => {
    t.after(noNotes);
    notebook();
    answers.keep = () => ({ changed: 'ui-notes.md' });
    await open();
    await press('.card .price');
    await type('Hello');
    await tap('#keep');
    await until(() => ui(`/changed/.test(r.getElementById('toast').textContent)`), 'the reason');
    assert.equal(await noteOpen(), true);
    assert.equal(await ui(`r.getElementById('note-text').value`), 'Hello');
  });

  await t.test('notes: the buttons and the list fit on a phone, a tablet and a desktop', async (t) => {
    t.after(noNotes);
    t.after(() => width(1280));
    notebook(...Array.from({ length: 14 }, (_, i) => [`A longer note about what should change here, number ${i}`, '.card .price']));
    for (const w of [375, 768, 1280]) {
      await width(w);
      await open();
      await until(async () => (await notesButton()) === 'Notes, 14', 'the count');
      await tap('#notes-open');
      const [list, count, toggle] = await ui(`['notes', 'notes-open', 'toggle'].map((id) => { const b = r.getElementById(id).getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; })`);
      const what = `${w} ${JSON.stringify([list, count, toggle])}`;
      for (const b of [list, count, toggle]) assert.ok(b.left >= 0 && b.right <= w && b.top >= 0 && b.bottom <= 640, what);
      assert.ok(toggle.right <= count.left && list.bottom <= toggle.top && count.top === toggle.top, what);
    }
  });

  // The bar.
  const has = (selector) => ui(`!!r.querySelector(${JSON.stringify(selector)})`);
  const changed = () => ui(`[...r.querySelectorAll('#changes li')].map((li) => [...li.querySelectorAll('code')].map((c) => c.textContent).join(' & ') + (li.classList.contains('off') ? ' (later)' : ''))`);
  const changesCount = () => ui(`+r.querySelector('#changes-open .count').textContent`);
  const toastText = () => ui(`r.getElementById('toast').textContent`);
  const css = () => fs.readFileSync(SHEET, 'utf8');
  const change = async (prop, value) => {
    const n = await changesCount();
    await into(prop);
    await type(value);
    await enter();
    await until(async () => (await changesCount()) === n + 1, 'the change to be listed');
  };

  await t.test('bar: every change is listed, the middle one can be undone, and brought back, also after a reload', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    await change('gap', '50px');
    await change('padding', '20px 24px');
    await change('border-bottom', '3px solid #ddd');
    assert.equal(asked.filter(([k]) => k === 'save')[0][1].name, 'header.header');
    const all = css();
    await tap('#changes-open');
    assert.deepEqual(await changed(), ['border-bottom 1px solid #ddd → 3px solid #ddd', 'padding 12px 24px → 20px 24px', 'gap 24px → 50px']);
    assert.match(await ui(`r.querySelector('#changes li').textContent`), /src\/index\.css:9 header\.header/);
    await tap('#changes li:nth-child(2) .undo');
    await until(async () => (await computed('.header', 'padding-top')) === '12px', 'the page to follow');
    assert.equal(css(), all.replace('padding: 20px 24px', 'padding: 12px 24px'));
    assert.deepEqual([await computed('.header', 'gap'), await computed('.header', 'border-bottom-width')], ['50px', '3px']);
    await until(async () => (await changed()).length === 2, 'the list to follow');
    // The box shows what is there now.
    await until(async () => (await rows()).includes('padding: 12px 24px'), 'the box to follow');
    await open({ fresh: false });
    await until(async () => (await changesCount()) === 2, 'the list after a reload');
    await tap('#redo');
    await until(async () => (await computed('.header', 'padding-top')) === '20px', 'the redo');
    assert.equal(css(), all);
    for (const left of [2, 1, 0]) {
      await tap('#undo');
      await until(async () => (await changesCount()) === left, `${left} left`);
    }
    assert.equal(css(), ORIGINAL);
    assert.deepEqual(await ui(`['undo', 'redo'].map((id) => r.getElementById(id).getAttribute('aria-disabled'))`), ['true', 'false']);
    await tap('#changes-open');
    assert.match(await ui(`r.getElementById('changes').textContent`), /Nothing yet/);
  });

  await t.test('bar: a value changed twice goes back step by step, and a refused undo says why in red', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    await change('gap', '50px');
    await change('gap', '60px');
    await tap('#changes-open');
    assert.deepEqual(await changed(), ['gap 50px → 60px', 'gap 24px → 50px (later)']);
    assert.equal(await ui(`r.querySelector('#changes li:nth-child(2) .undo').disabled`), true);
    fs.writeFileSync(SHEET, css().replace('gap: 60px', 'gap: 61px'));
    await tap('#changes li .undo');
    await until(async () => /index\.css was changed there after that\. Use Cmd\+Z in the file\./.test(await toastText()), 'the reason');
    assert.equal(await ui(`r.getElementById('toast').className`), 'error');
    assert.match(css(), /gap: 61px/);
  });

  await t.test('bar: Review opens Source Control and says whose message is there', async (t) => {
    t.after(forget);
    styles();
    let kept = false;
    answers.review = () => ({ git: true, kept });
    await open();
    await pickStyles('.header');
    await change('gap', '50px');
    await tap('#changes-open');
    assert.match(await ui(`r.querySelector('#changes .foot').textContent`), /Not committed yet/);
    await tap('#review');
    await until(async () => /with the commit message filled in/.test(await toastText()), 'the answer');
    kept = true;
    await tap('#review');
    await until(async () => /Your own commit message was left as it is/.test(await toastText()), 'the other answer');
  });

  await t.test('bar: a word about the page goes to Claude with its address, and the app hears nothing of the typing', async (t) => {
    t.after(noNotes);
    answers.tell = () => ({ pasted: true });
    await open();
    await escape();
    await evaluate(`(window.heard = [], addEventListener('keydown', (e) => window.heard.push(e.key)), document.addEventListener('keyup', (e) => window.heard.push(e.key)), true)`);
    await clickAt(await ui(`(() => { const b = r.getElementById('say-text').getBoundingClientRect(); return { x: b.left + 20, y: b.top + 10 }; })()`));
    await key('a', 'KeyA', 65);
    await type('The page is too wide');
    await key('Enter', 'Enter', 13);
    await cdp('Input.dispatchKeyEvent', { type: 'char', key: 'Enter', text: '\r' });
    await until(() => only('tell').length, 'the note');
    assert.match(only('tell')[0].note, /The page is too wide$/);
    assert.match(only('tell')[0].url, /^http:\/\/localhost:\d+\/$/);
    await until(async () => /Added to Claude’s input/.test(await toastText()), 'the answer');
    assert.equal(await ui(`r.getElementById('say-text').value`), '');
    assert.deepEqual(await evaluate('window.heard'), []);
    answers.tell = () => { throw new Error('no Claude here'); };
    await type('Again');
    await ui(`(r.getElementById('say').requestSubmit(), true)`);
    await until(async () => /no Claude here/.test(await toastText()), 'the error');
    assert.equal(await ui(`r.getElementById('say-text').value`), 'Again');
  });

  await t.test('bar: nothing on it moves when an element is picked, tried or saved, and lists leave the page where it was', async (t) => {
    t.after(forget);
    styles();
    await open();
    const places = () => ui(`JSON.stringify([...r.querySelectorAll('#main > button')].filter((b) => b.offsetWidth).map((b) => { const { left, top, width } = b.getBoundingClientRect(); return [b.id, left, top, width]; }))`);
    const start = await places();
    await pickStyles('.header');
    assert.equal(await places(), start, 'picked');
    await into('gap');
    await type('50px');
    assert.equal(await places(), start, 'tried');
    await enter();
    await until(async () => (await changesCount()) === 1, 'the save');
    assert.equal(await places(), start, 'saved');
    await escape();
    await evaluate('scrollTo(0, 200)');
    for (const id of ['changes', 'notes', 'more']) {
      await tap(`#${id}-open`);
      assert.equal(await listOpen(id), true);
      await tap(`#${id}-open`);
      assert.equal(await listOpen(id), false);
      await tap(`#${id}-open`);
      await escape();
      assert.equal(await listOpen(id), false);
      assert.equal(await focused(), `${id}-open`);
      assert.equal(await evaluate('scrollY'), 200, id);
    }
  });

  await t.test('bar: it hides and comes back, and the handles can be switched off', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    const handles = () => ui(`[...r.querySelectorAll('.handle')].filter((h) => h.offsetWidth).length`);
    assert.ok((await handles()) > 0);
    await tap('#more-open');
    await tap('#handles-on');
    assert.equal(await handles(), 0);
    await tap('#handles-on');
    assert.ok((await handles()) > 0);
    const visible = () => ui(`[...r.querySelectorAll('#bar, #note, .mark, .handle, #back')].filter((e) => e.getClientRects().length).map((e) => e.id || e.className)`);
    await tap('#hide');
    assert.deepEqual(await visible(), ['back']);
    await tap('#back');
    assert.ok((await visible()).includes('note'), 'what was picked is still there');
    await key('H', 'KeyH', 72, ALT | SHIFT);
    assert.deepEqual(await visible(), ['back']);
    await key('H', 'KeyH', 72, ALT | SHIFT);
    assert.ok((await visible()).includes('bar'));
    await key('H', 'KeyH', 72, ALT | SHIFT);
    await key('X', 'KeyX', 88, ALT | SHIFT);
    assert.ok((await visible()).includes('bar'));
    assert.equal(await picking(), true);
  });

  await t.test('bar: its lists work while the app has a modal dialog open', async (t) => {
    t.after(noNotes);
    await open();
    await escape();
    await evaluate(`(document.body.insertAdjacentHTML('beforeend', '<dialog id="dlg"><p>In a dialog</p></dialog>'), document.getElementById('dlg').showModal(), true)`);
    const at = (id) => ui(`(() => { const b = r.getElementById('${id}').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    await clickAt(await at('more-open'));
    assert.equal(await listOpen('more'), true);
    await clickAt(await at('more-open'));
    assert.equal(await listOpen('more'), false);
    assert.equal(await evaluate(`document.getElementById('dlg').open`), true);
    await evaluate(`(document.getElementById('dlg').remove(), true)`);
    await until(() => has('#toggle'), 'the bar after the dialog is gone');
  });

  await t.test('bar: it fits a phone, a tablet and a desktop, and the box keeps clear of it', async (t) => {
    t.after(forget);
    t.after(() => width(1280));
    for (const w of [320, 375, 768, 1280]) {
      styles();
      await width(w);
      await open();
      await pickStyles('.header');
      await change('gap', '50px');
      const boxOf = (sel) => ui(`(() => { const b = r.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; })()`);
      const [box, shell] = [await boxOf('#note'), await boxOf('#shell')];
      assert.ok(shell.left >= 0 && shell.right <= w && shell.bottom <= 640, `${w} ${JSON.stringify(shell)}`);
      assert.ok(box.bottom <= shell.top && box.top >= 0, `${w} ${JSON.stringify([box, shell])}`);
      const cut = await ui(`[...r.querySelectorAll('#main > *')].filter((b) => b.offsetWidth && (b.getBoundingClientRect().right > ${shell.right} || b.scrollWidth > b.clientWidth + 1)).map((b) => b.id)`);
      assert.deepEqual(cut, [], `${w}`);
      for (const id of ['changes', 'notes', 'more']) {
        await tap(`#${id}-open`);
        const list = await boxOf(`#${id}`);
        assert.ok(list.left >= 0 && list.right <= w && list.top >= 0 && list.bottom <= shell.top, `${w} ${id} ${JSON.stringify(list)}`);
        if (w < 480) {
          const small = await ui(`[...r.querySelectorAll('#main > button, #${id} button')].filter((b) => b.offsetWidth && (b.offsetHeight < 44 || b.offsetWidth < (${w} < 360 ? 38 : 44))).map((b) => b.id || b.className)`);
          assert.deepEqual(small, [], id);
          assert.equal(await ui(`getComputedStyle(r.getElementById('note')).visibility`), 'hidden');
        }
        await tap(`#${id}-open`);
      }
      if (w < 480) {
        await tap('#say-open');
        const say = await boxOf('#say');
        assert.ok(say.left >= 0 && say.right <= w && say.bottom <= shell.top, JSON.stringify(say));
        assert.equal(await focused(), 'say-text');
      }
      forget();
      await sleep(300);
    }
  });

  // Dragging spacing and size.
  const HANDLE = (id) => `r.querySelector('.handle[data-id="${id}"]')`;
  const handleAt = (id) => ui(`(() => { const b = ${HANDLE(id)}; if (!b) return null; const { left, top, width, height } = b.getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; })()`);
  const ids = () => ui(`[...r.querySelectorAll('.handle')].map((b) => b.dataset.id)`);
  // Moves name the held button too, or Chrome takes the handle's hold on the mouse away.
  const mouseTo = (type, at, modifiers = 0) => cdp('Input.dispatchMouseEvent', { type, ...at, modifiers, button: 'left', ...(type === 'mouseMoved' ? {} : { clickCount: 1 }), buttons: type === 'mouseReleased' ? 0 : 1 });
  const frame = () => evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
  const drag = async (id, dx, dy, { modifiers = 0, drop = true } = {}) => {
    await until(() => handleAt(id), `the handle ${id}`);
    const from = await handleAt(id);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...from });
    await mouseTo('mousePressed', from, modifiers);
    for (const k of [0.5, 1]) {
      await mouseTo('mouseMoved', { x: from.x + dx * k, y: from.y + dy * k }, modifiers);
      await frame();
    }
    if (drop) await mouseTo('mouseReleased', { x: from.x + dx, y: from.y + dy }, modifiers);
    await frame();
  };
  const pressIn = (text) => ui(`([...r.querySelectorAll('#fix button')].find((b) => b.textContent.startsWith(${JSON.stringify(text)})).click(), true)`);

  // The blocks around the element, and aligning. The elements are put in the page, and the answers say what stands in the code.
  const crumbs = () => ui(`[...r.querySelectorAll('.crumb')].map((b) => b.textContent + (b.getAttribute('aria-current') ? '*' : '') + (b.classList.contains('in') ? '~' : ''))`);
  const crumb = (n, what = 'click()') => ui(`(r.querySelectorAll('.crumb')[${n}].${what}, true)`);
  const UTILITIES = `.p-2 { padding: 8px; } .flex { display: flex; } .flex-col { flex-direction: column; } .grid { display: grid; } .justify-self-center { justify-self: center; } .mx-auto { margin-left: auto; margin-right: auto; } .w-fit { width: fit-content; } .justify-between { justify-content: space-between; }`;
  // html: the block to align has the id t. rules: plain CSS, one rule per line; without them it has Tailwind's classes.
  const stage = async (t, html, rules) => {
    t.after(noNotes);
    const spots = [];
    const spot = (at) => `s${spots.push(at) - 1}`;
    Object.assign(answers, {
      at: (id) => spots[id.slice(1)],
      inspect: ({ classes, cascade }) => (rules
        ? { words: null, groups: cascade.flatMap(({ selector }, rule) => {
          const body = new RegExp(`^${selector.replace(/[.*]/g, '\\$&')} \\{ (.*) \\}$`, 'm').exec(rules)?.[1];
          return body === undefined ? [] : [{ rule, selector, where: 'src/a.css:1', at: spot(selector), add: spot(`${selector}|+`), decls: body.split(';').filter((d) => d.trim()).map((d) => d.trim().split(/:\s*/)).map(([prop, value]) => ({ prop, value, spot: spot(`${selector}|${prop}`) })) }];
        }) }
        : { words: null, groups: [], classes: [{ where: 'src/A.jsx:3', at: spot('at'), add: spot('+'), classes: classes.split(/\s+/).filter(Boolean).map((value) => ({ value, spot: spot(value) })) }] }),
      save: () => ({ saved: ['src/A.jsx:3'], unsaved: false, undo: 'u1' }),
    });
    await open();
    await evaluate(`(() => {
      document.getElementById('stage')?.remove();
      document.body.insertAdjacentHTML('afterbegin', ${JSON.stringify(`<div id="stage" style="position:relative;z-index:9;background:#fff;color:#000;width:600px">${html}</div>`)});
      const s = document.createElement('style');
      s.dataset.viteDevId = '/x/a.css';
      s.textContent = ${JSON.stringify(rules || UTILITIES)};
      document.head.append(s);
      scrollTo(0, 0);
      return true;
    })()`);
    // Over the block itself: ↑ leaves what is inside it.
    await clickAt(await evaluate(`(() => { const r = document.getElementById('t').getBoundingClientRect(); return { x: r.left + 2, y: r.top + 2 }; })()`));
    await until(async () => (await rows())?.length, 'the rows');
    assert.match((await crumbs()).at(-1), /\*$/);
  };
  const alignTo = async (which) => {
    await tap(`[data-al="${which}"]`);
    await frame();
  };
  const alignSaves = () => asked.filter(([k]) => k === 'save').map(([, { edits }]) => edits.map(({ spot, value, off }) => [answers.at(spot), off ? 'off' : value]));
  const alignState = () => ui(`[...r.querySelectorAll('[data-al]')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.al)`);
  const ROWS = '<p style="margin:0;width:90px">One</p><p style="margin:0;width:140px">Two</p><p style="margin:0;width:60px">Three</p>';
  const ALIGN = [
    // what, around it, its classes, what is in it, button, new classes, new CSS
    ['text', '', 'p-2', 'Some words', 'x-center', ['text-center'], ['text-align: center']],
    ['a column with room, up and down', '', 'p-2 flex flex-col" style="height:180px', ROWS, 'y-center', ['justify-center'], ['justify-content: center']],
    ['a row with room, sideways', '', 'p-2 flex', ROWS, 'x-end', ['justify-end'], ['justify-content: flex-end']],
    ['in a grid, sideways', 'display:grid', 'p-2', ROWS, 'x-center', ['justify-self-center'], ['justify-self: center']],
    ['in a grid, up and down', 'display:grid;height:200px', 'p-2', ROWS, 'y-end', ['self-end'], ['align-self: end']],
    ['in a row, sideways', 'display:flex', 'p-2', ROWS, 'x-end', ['ml-auto'], ['margin-left: auto']],
    ['in a row, up and down', 'display:flex;height:200px', 'p-2', ROWS, 'y-center', ['self-center'], ['align-self: center']],
    ['in a column, sideways', 'display:flex;flex-direction:column', 'p-2', ROWS, 'x-center', ['self-center'], ['align-self: center']],
    ['in a column, up and down', 'display:flex;flex-direction:column;height:300px', 'p-2', ROWS, 'y-end', ['mt-auto'], ['margin-top: auto']],
    ['in a plain block', '', 'p-2', ROWS, 'x-center', ['w-fit', 'mx-auto'], ['width: fit-content', 'margin-left: auto', 'margin-right: auto']],
  ];
  for (const plainCss of [false, true]) {
    await t.test(`align: every layout has its own way, in ${plainCss ? 'plain CSS' : 'Tailwind'}`, async (t) => {
      for (const [what, around, classes, inside, which, names, decls] of ALIGN) {
        const own = plainCss ? `.t { padding: 8px;${/flex/.test(classes) ? ' display: flex;' : ''}${/flex-col/.test(classes) ? ' flex-direction: column;' : ''} }` : undefined;
        const style = classes.split('" ')[1];
        await stage(t, `<div style="${around}"><div id="t" class="${plainCss ? `t${style ? `" ${style}` : ''}` : classes}">${inside}</div></div>`, own);
        const box = (sel) => evaluate(`(() => { const e = document.querySelector('${sel}'); const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return [r.left, r.top]; })()`);
        const lefts = () => evaluate(`[...document.querySelectorAll('#t > p')].map((e) => e.getBoundingClientRect().left)`);
        const before = await box('#t');
        await alignTo(which);
        await until(() => alignSaves().length, `${what}: the save. ${await toastText()}`);
        assert.deepEqual(alignSaves(), [(plainCss ? decls : names).map((v) => [plainCss ? '.t|+' : '+', v])], what);
        await until(async () => /Saved in/.test(await fixText()), `${what}: the answer`);
        const after = await box('#t');
        assert.ok(after[which[0] === 'x' ? 0 : 1] > before[which[0] === 'x' ? 0 : 1] + 5, `${what}: ${before} to ${after}`);
        if (!/a row with room/.test(what) && inside === ROWS) assert.equal(new Set(await lefts()).size, 1, `${what}: the rows stay in line`);
      }
    });
  }

  await t.test('align: the button in force is lit, moves to the other side in place, and pressed again it is taken off', async (t) => {
    await stage(t, `<div style="display:grid"><div id="t" class="p-2 justify-self-center">${ROWS}</div></div>`);
    assert.deepEqual(await alignState(), ['x-center']);
    await alignTo('x-end');
    await until(() => alignSaves().length === 1, 'the save');
    assert.deepEqual(alignSaves()[0], [['justify-self-center', 'justify-self-end']]);
    await stage(t, `<div style="display:grid"><div id="t" class="p-2 justify-self-center">${ROWS}</div></div>`);
    await alignTo('x-center');
    await until(() => alignSaves().length === 1, 'the save');
    assert.deepEqual(alignSaves()[0], [['justify-self-center', 'off']]);
    await until(async () => !(await alignState()).length, 'no button lit');
    await stage(t, `<div><div id="t" class="t">${ROWS}</div></div>`, '.t { padding: 8px; width: fit-content; margin: 4px auto; }');
    assert.deepEqual(await alignState(), ['x-center']);
    await alignTo('x-end');
    await until(() => alignSaves().length === 1, 'the save');
    assert.deepEqual(alignSaves()[0], [['.t|margin', '4px 0 4px auto']]);
  });

  await t.test('align: nothing is saved when nothing would move, or rows would get out of line', async (t) => {
    await stage(t, `<div style="display:flex"><div id="t" class="p-2" style="flex:1">${ROWS}</div></div>`);
    await alignTo('x-center');
    await until(async () => /Nothing to move: it already fills this space, or is already there\./.test(await toastText()), 'the reason');
    const row = (w) => `<div class="p-2"${w === 90 ? ' id="t"' : ''}><p style="margin:0;width:${w}px">Row</p></div>`;
    await stage(t, `<div>${[90, 140, 60].map(row).join('')}</div>`);
    const html = () => evaluate(`document.getElementById('stage').innerHTML`);
    const before = await html();
    await alignTo('x-center');
    await until(async () => /out of line/.test(await toastText()), 'the other reason');
    assert.deepEqual(alignSaves(), []);
    assert.equal(await html(), before, 'measuring leaves no trace');
  });

  await t.test('align: what others share is shown first, and the box asks', async (t) => {
    const card = (id) => `<div class="p-2"${id}><p style="margin:0;width:60px">Card</p></div>`;
    await stage(t, `<div style="display:grid;grid-template-columns:1fr 1fr 1fr">${card(' id="t"')}${card('')}${card('')}</div>`);
    await alignTo('x-center');
    await until(async () => /Changes all 3 on this page/.test(await fixText()), 'the question');
    assert.deepEqual(alignSaves(), []);
    assert.deepEqual(await alignState(), ['x-center']);
    assert.equal(await evaluate(`[...document.querySelectorAll('#stage .p-2')].every((e) => getComputedStyle(e).justifySelf === 'center')`), true);
    await pressIn('Save for all 3');
    await until(() => alignSaves().length, 'the save');
    assert.deepEqual(alignSaves(), [[['+', 'justify-self-center']]]);
  });

  await t.test('align: with only a rule for the whole page the buttons are off and say why', async (t) => {
    await stage(t, `<div style="display:grid"><div id="t" style="padding:8px">${ROWS}</div></div>`, '* { margin: 0; }');
    const lefts = () => evaluate(`JSON.stringify([...document.querySelectorAll('body *')].slice(0, 80).map((e) => e.getBoundingClientRect().left))`);
    const before = await lefts();
    assert.equal(await ui(`[...r.querySelectorAll('[data-al]')].every((b) => b.getAttribute('aria-disabled') === 'true')`), true);
    await alignTo('x-center');
    await until(async () => /no class or rule of its own/i.test(await toastText()), 'the reason');
    assert.equal(await lefts(), before);
    assert.deepEqual(alignSaves(), []);
  });

  await t.test('align: the path names the blocks around, and steps out and back in', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.card .price');
    assert.deepEqual((await crumbs()).slice(-3).map((c) => c.replace(/×\d+/, '')), ['div.grid', 'article.card', 'p.price*']);
    await until(async () => (await crumbs()).slice(-2).every((c) => /×\d/.test(c)), 'how many come from the line');
    const n = (await crumbs()).length;
    // Resting on one outlines it.
    await crumb(n - 2, `dispatchEvent(new PointerEvent('pointerenter'))`);
    assert.equal(await ui(`getComputedStyle(r.getElementById('box')).display`), 'block');
    assert.match(await label(), /^article\.card/);
    await crumb(n - 2, `dispatchEvent(new PointerEvent('pointerleave'))`);
    assert.equal(await ui(`getComputedStyle(r.getElementById('box')).display`), 'none');
    await crumb(n - 2);
    await until(async () => /article/.test(await ui(`r.getElementById('chips').textContent`)), 'the block');
    assert.match((await crumbs()).at(-1), /^p\.price.*~$/);
    assert.match((await crumbs()).at(-2), /^article\.card.*\*$/);
    await crumb(n - 1);
    await until(async () => /p\.price/.test(await ui(`r.getElementById('chips').textContent`)), 'back in');
  });

  await t.test('align: on a phone the six buttons open above the bar, and the picked block stays in view in a long path', async (t) => {
    t.after(() => width(1280));
    await width(375);
    await stage(t, `<div class="one"><div class="two"><div class="three"><div class="four"><div style="display:grid"><div id="t" class="p-2">${ROWS}</div></div></div></div></div></div>`);
    const inView = () => ui(`(() => { const t = r.querySelector('.trail').getBoundingClientRect(); const c = r.querySelector('.crumb[aria-current]').getBoundingClientRect(); return c.left >= t.left - 1 && c.right <= t.right + 1; })()`);
    assert.equal(await inView(), true);
    assert.equal(await ui(`r.getElementById('aligns').getClientRects().length`), 0);
    await tap('#align-open');
    const size = await ui(`[...r.querySelectorAll('[data-al]')].map((b) => { const c = b.getBoundingClientRect(); return [c.width >= 44 && c.height >= 44 && c.left >= 0 && c.right <= 375, c.bottom <= r.getElementById('shell').getBoundingClientRect().top]; })`);
    assert.deepEqual(size.flat().filter((ok) => !ok), []);
    await alignTo('x-center');
    await until(() => alignSaves().length, 'the save');
  });

  await t.test('spacing: dragging a padding moves the sides that share its number, and Enter saves it', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    assert.equal(await ui('r.activeElement.id'), 'note-text');
    await drag('padding-left', 6, 0);
    assert.equal(await computed('.header', 'padding'), '12px 30px');
    assert.ok((await rows()).includes('padding: 12px 30px'));
    assert.match(await fixText(), /1 change, not saved/);
    assert.deepEqual(styleSaves(), []);
    await enter();
    await until(async () => /Saved in/.test(await fixText()), 'the save');
    assert.deepEqual(styleSaves(), [[['.header|padding|12px 24px', '12px 30px']]]);
    // The page's rules are new objects now, and the next drag goes on from the new value.
    await until(() => evaluate(`[...document.querySelectorAll('style')].some((s) => s.textContent.includes('12px 30px'))`), 'the hot reload');
    await drag('padding-left', 5, 0);
    assert.equal(await computed('.header', 'padding'), '12px 35px');
    await escape();
    assert.equal(await computed('.header', 'padding'), '12px 30px');
  });

  await t.test('spacing: the outline and the handles follow what the app does to the element, and the box stays', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    const outlined = () => ui(`(() => { const a = r.querySelector('#marks > *').getBoundingClientRect(), b = document.querySelector('.header').getBoundingClientRect(); return [a.x - b.x, a.y - b.y, a.width - b.width, a.height - b.height].map(Math.round).join(); })()`);
    const boxAt = () => ui(`(() => { const { x, y } = r.getElementById('note').getBoundingClientRect(); return [x, y].join(); })()`);
    const [box, handle] = [await boxAt(), await handleAt('padding-bottom')];
    for (const style of ['margin-top: 30px', 'margin-top: 30px; height: 140px', '']) {
      await evaluate(`document.querySelector('.header').style.cssText = '${style}'`);
      await frame();
      await frame();
      assert.equal(await outlined(), '0,0,0,0', style);
      assert.equal(await boxAt(), box);
      if (style.includes('height')) assert.notEqual((await handleAt('padding-bottom')).y, handle.y);
    }
    assert.deepEqual(await handleAt('padding-bottom'), handle);
  });

  await t.test('spacing: the box stays where it is through a drag, a save and an undo', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    const boxAt = () => ui(`(() => { const { x, y } = r.getElementById('note').getBoundingClientRect(); return [x, y].join(); })()`);
    const box = await boxAt();
    await drag('padding-bottom', 0, 14);
    assert.equal(await boxAt(), box);
    await enter();
    await until(async () => /Saved in/.test(await fixText()), 'the save');
    const [[[, value]]] = styleSaves();
    await until(() => evaluate(`[...document.querySelectorAll('style')].some((s) => s.textContent.includes('padding: ${value}'))`), `the hot reload with ${value}`);
    await frame();
    assert.equal(await boxAt(), box);
    await pressIn('Undo');
    await until(async () => /Undone/.test(await fixText()), 'the undo');
    await frame();
    assert.equal(await boxAt(), box);
  });

  await t.test('spacing: without room around the element the box covers less than half of the screen', async (t) => {
    t.after(forget);
    styles();
    t.after(() => width(1280));
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1000, height: 480, deviceScaleFactor: 1, mobile: false });
    await open();
    await evaluate(`document.querySelector('.header').style.height = '360px'`);
    await pickStyles('.header');
    await until(async () => (await rows()).length > 3, 'the rows');
    const high = await ui(`r.getElementById('note').offsetHeight / innerHeight`);
    assert.ok(high < 0.5, `${high}`);
  });

  await t.test('spacing: Alt, or a button after the drag, moves one side alone', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    await drag('padding-left', 6, 0, { modifiers: 1 });
    assert.equal(await computed('.header', 'padding'), '12px 24px 12px 30px');
    assert.doesNotMatch(await fixText(), /Only left/);
    await escape();
    await drag('padding-left', 6, 0);
    await pressIn('Only left');
    assert.equal(await computed('.header', 'padding'), '12px 24px 12px 30px');
    assert.ok((await rows()).includes('padding: 12px 24px 12px 30px'));
  });

  await t.test('spacing: a gap is dragged between two children, by tens with Shift, also when one is only words', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    await drag('gap-column', 12, 0, { modifiers: 8 });
    assert.equal(await computed('.header', 'gap'), '34px');
    await escape();
    await evaluate(`(() => { const e = document.querySelector('.header'); e.innerHTML = '<svg width="20" height="20"></svg> Words'; return true; })()`);
    await evaluate('dispatchEvent(new Event("resize"))');
    await drag('gap-column', 4, 0);
    assert.equal(await computed('.header', 'gap'), '28px');
  });

  await t.test('spacing: a rule others share outlines them and saves for all', async (t) => {
    t.after(forget);
    styles();
    await open();
    const n = await evaluate(`document.querySelectorAll('.card').length`);
    await pickStyles('.card');
    await drag('padding-top', 0, 4);
    assert.equal(await evaluate(`[...document.querySelectorAll('.card')].every((e) => getComputedStyle(e).padding === '20px')`), true);
    assert.equal(await ui(`r.querySelectorAll('#also div').length`), n - 1);
    await press1(`Save for all ${n}`);
    await until(async () => /Saved/.test(await fixText()), 'the save');
    assert.deepEqual(styleSaves(), [[['.card|padding|16px', '20px']]]);
  });

  await t.test('spacing: Escape while dragging puts back that drag only, and a cancelled one leaves nothing running', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    await drag('gap-column', 5, 0);
    await drag('padding-left', 9, 0, { drop: false });
    await until(async () => (await computed('.header', 'padding')) === '12px 33px', 'the drag');
    await escape();
    assert.equal(await computed('.header', 'padding'), '12px 24px');
    assert.equal(await computed('.header', 'gap'), '29px');
    assert.equal(await noteOpen(), true);
    await mouseTo('mouseMoved', { x: 300, y: 200 });
    await frame();
    assert.equal(await computed('.header', 'padding'), '12px 24px');
    await mouseTo('mouseReleased', { x: 300, y: 200 });
    await drag('padding-left', 9, 0, { drop: false });
    await until(async () => (await computed('.header', 'padding')) === '12px 33px', 'the drag');
    await ui(`(${HANDLE('padding-left')}.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true })), true)`);
    await mouseTo('mouseMoved', { x: 300, y: 200 });
    await frame();
    assert.equal(await computed('.header', 'padding'), '12px 33px');
    await mouseTo('mouseReleased', { x: 300, y: 200 });
  });

  await t.test('spacing: arrow keys on a handle change it, and Enter saves', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    await until(() => handleAt('padding-right'), 'the handles');
    await ui(`(${HANDLE('padding-right')}.focus(), true)`);
    // Towards the middle is more.
    await key('ArrowLeft', 'ArrowLeft', 37);
    await key('ArrowLeft', 'ArrowLeft', 37, 8);
    assert.equal(await computed('.header', 'padding'), '12px 35px');
    assert.equal(await ui('r.activeElement.dataset.id'), 'padding-right');
    await enter();
    await until(async () => /Saved in/.test(await fixText()), 'the save');
    assert.deepEqual(styleSaves(), [[['.header|padding|12px 24px', '12px 35px']]]);
  });

  await t.test('spacing: a drag never reaches the app, scrolls or moves the box', async (t) => {
    t.after(forget);
    styles();
    await open();
    await evaluate(`(() => { window.seen = []; for (const type of ['click', 'pointerdown', 'mousedown', 'pointermove', 'mouseup']) document.addEventListener(type, () => seen.push(type)); return true; })()`);
    await pickStyles('.card');
    await until(() => handleAt('padding-left'), 'the handles');
    await evaluate('(seen.length = 0, true)');
    const state = () => evaluate(`(() => { const b = document.querySelector('[data-element-to-claude]').shadowRoot.getElementById('note').getBoundingClientRect(); return [scrollX, scrollY, b.left, b.top, String(getSelection()), location.href].join(); })()`);
    const before = await state();
    await drag('padding-left', 14, 0);
    assert.equal(await state(), before);
    assert.deepEqual(await evaluate(`seen.filter((s) => !s.startsWith('pointermove'))`), []);
  });

  await t.test('spacing: no handle lies on the words or off the screen, on a phone, a tablet and a desktop', async (t) => {
    t.after(async () => (forget(), cdp('Emulation.clearDeviceMetricsOverride')));
    styles();
    for (const w of [390, 820, 1280]) {
      await width(w);
      await open();
      for (const selector of ['.badge', '.header', '.card']) {
        await pickStyles(selector);
        await until(async () => (await ids()).length > 4, `the handles of ${selector} at ${w}`);
        const wrong = await ui(`(() => {
          const el = document.querySelector('${selector}');
          const words = [];
          for (const walk = document.createTreeWalker(el, 4); walk.nextNode();) { const g = document.createRange(); g.selectNodeContents(walk.currentNode); words.push(...g.getClientRects()); }
          const note = r.getElementById('note').getBoundingClientRect();
          const hit = (a, b, by) => a.left < b.right - by && a.right > b.left + by && a.top < b.bottom - by && a.bottom > b.top + by;
          return [...r.querySelectorAll('.handle')].flatMap((b) => {
            const bar = b.firstChild.getBoundingClientRect();
            const why = b.dataset.kind !== 'gap' && words.some((x) => hit(bar, x, 3)) ? 'on words' : hit(bar, note, 0) ? 'under the box' : bar.left < 0 || bar.right > innerWidth || bar.top < 0 || bar.bottom > innerHeight ? 'off screen' : '';
            return why ? [b.dataset.id + ' ' + why] : [];
          });
        })()`);
        assert.deepEqual(wrong, [], `${selector} at ${w}`);
        assert.ok((await ids()).includes('size-corner'), `the corner of ${selector} at ${w}`);
        await escape();
        await ui(`(r.getElementById('toggle').click(), true)`);
      }
    }
  });

  await t.test('spacing: after a change the handles step aside while the mouse is elsewhere', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    const shown = () => ui(`getComputedStyle(${HANDLE('padding-left')}).opacity !== '0'`);
    await until(() => handleAt('padding-left'), 'the handles');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 600 });
    assert.equal(await shown(), true);
    await drag('padding-left', 6, 0);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 600 });
    await until(async () => !(await shown()), 'the handles to go');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...(await handleAt('padding-left')) });
    await until(shown, 'the handles to come back');
  });

  await t.test('spacing: sides without a value become new lines, saved and undone together', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    await until(() => handleAt('margin-bottom'), 'the handles');
    assert.equal(await ui(`${HANDLE('margin-bottom')}.classList.contains('missing')`), true);
    // It stands at the top of the screen, and still has the handle for the margin there.
    await drag('margin-top', 0, 12);
    await drag('margin-bottom', 0, 9);
    assert.equal(await computed('.header', 'margin'), '12px 0px 9px');
    assert.ok((await rows()).includes('margin-top: 12px') && (await rows()).includes('margin-bottom: 9px'));
    assert.match(await fixText(), /2 changes, not saved/);
    await enter();
    await until(async () => /Saved/.test(await fixText()), 'the save');
    assert.deepEqual(styleSaves(), [[['.header|+', 'margin-top: 12px'], ['.header|+', 'margin-bottom: 9px']]]);
    await press1('Undo');
    await until(async () => /Undone/.test(await fixText()), 'the undo');
    await until(async () => (await computed('.header', 'margin')) === '0px', 'the old value');
  });

  await t.test('spacing: a margin the browser gives goes on from where it is', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.tiny');
    const start = parseFloat(await computed('.tiny', 'margin-top'));
    assert.ok(start > 0);
    await drag('margin-top', 0, 4);
    assert.ok((await rows()).includes(`margin-top: ${Math.round(start + 4)}px`));
  });

  await t.test('spacing: values that are not a plain length are shown and stay', async (t) => {
    t.after(forget);
    styles();
    await width(1280);
    t.after(() => cdp('Emulation.clearDeviceMetricsOverride'));
    await open();
    await pickStyles('main');
    await until(() => handleAt('margin-left'), 'the handles');
    assert.match(await ui(`${HANDLE('margin-left')}.getAttribute('aria-label')`), /auto/);
    await drag('margin-left', 12, 0);
    assert.doesNotMatch(await fixText(), /not saved/);
    await escape();
    await evaluate(`(document.querySelector('.card').style.padding = '8px', true)`);
    await ui(`(r.getElementById('toggle').click(), true)`);
    await pickStyles('.card');
    await until(() => handleAt('padding-left'), 'the handles');
    assert.match(await ui(`${HANDLE('padding-left')}.getAttribute('aria-label')`), /set in the code of this element/);
    await drag('padding-left', 12, 0);
    assert.doesNotMatch(await fixText(), /not saved/);
  });

  await t.test('spacing: says when a change has no effect, and still offers to save', async (t) => {
    t.after(forget);
    styles();
    await open();
    await pickStyles('.header');
    await evaluate(`(() => { const e = document.querySelector('.header'); e.style.maxHeight = e.style.minHeight = e.offsetHeight + 'px'; return true; })()`);
    await drag('padding-bottom', 0, 3);
    assert.match(await fixText(), /This has no effect here/);
    assert.match(await fixText(), /Save/);
  });

  await t.test('spacing: the corner changes width and height, and the edge stays under the mouse', async (t) => {
    t.after(forget);
    styles();
    await width(1280);
    t.after(() => cdp('Emulation.clearDeviceMetricsOverride'));
    await open();
    // Centred with a max-width of 960px.
    await pickStyles('main');
    await until(() => handleAt('size-corner'), 'the corner');
    await drag('size-corner', -30, 0);
    assert.equal(await computed('main', 'max-width'), '900px');
    await escape();
    await escape();
    await ui(`(r.getElementById('toggle').click(), true)`);
    await pickStyles('.badge');
    const was = await evaluate(`(() => { const r = document.querySelector('.badge').getBoundingClientRect(); return [r.width, r.height]; })()`);
    await drag('size-corner', 20, 12);
    const is = await evaluate(`(() => { const r = document.querySelector('.badge').getBoundingClientRect(); return [r.width, r.height]; })()`);
    assert.ok(Math.abs(is[0] - was[0] - 20) <= 1 && Math.abs(is[1] - was[1] - 12) <= 1, `${was} to ${is}`);
    assert.ok((await rows()).some((x) => x.startsWith('min-width: ')) && (await rows()).some((x) => x.startsWith('min-height: ')));
    await drag('size-corner', -45, 0);
    assert.ok((await rows()).some((x) => x.startsWith('max-width: ')) && !(await rows()).some((x) => x.startsWith('min-width: ')));
  });

  // A reset sets the margin of every element, and pulling at one must not move the page.
  const reset = () => putFile(SHEET, ORIGINAL.replace('* { box-sizing: border-box; }', '* { box-sizing: border-box; margin: 0; padding: 0; }'));
  await t.test('spacing: a reset for the whole page is not what a drag changes', async (t) => {
    t.after(forget);
    reset();
    styles();
    await open();
    await pickStyles('.header');
    const others = [await computed('h2', 'margin-bottom'), await computed('.footer', 'margin-bottom')];
    await drag('margin-bottom', 0, 12);
    assert.equal(await computed('.header', 'margin-bottom'), '12px');
    assert.deepEqual([await computed('h2', 'margin-bottom'), await computed('.footer', 'margin-bottom')], others);
    assert.doesNotMatch(await fixText(), /Changes all/);
    await enter();
    await until(async () => /Saved in/.test(await fixText()), 'the save');
    assert.deepEqual(styleSaves(), [[['.header|+', 'margin-bottom: 12px']]]);
  });

  await t.test('spacing: with nothing but a reset, an element without a class can not be pulled', async (t) => {
    t.after(forget);
    reset();
    styles();
    await open();
    await pickStyles('h2');
    assert.ok(await ui(`${HANDLE('margin-bottom')}.classList.contains('locked')`));
    await drag('margin-bottom', 0, 12);
    assert.equal(await computed('h2', 'margin-bottom'), '0px');
    assert.equal(await computed('.footer', 'margin-bottom'), '0px');
  });

  await t.test('spacing: beside a reset, a new Tailwind class goes on the element, also when it only has classes like flex', async (t) => {
    t.after(forget);
    reset();
    styles();
    const { inspect } = answers;
    answers.inspect = (body) => {
      const { words, groups } = inspect(body);
      return { words, groups: groups.filter((g) => g.selector === '*'), classes: [{ where: 'src/App.jsx:26', at: 's0', add: 'new', classes: [{ value: 'flex', spot: 'flex' }] }] };
    };
    await open();
    await evaluate(`(document.head.append(Object.assign(document.createElement('style'), { textContent: '.flex { display: flex }' })), document.querySelector('.header').classList.add('flex'))`);
    await pickStyles('.header');
    await drag('margin-bottom', 0, 12);
    assert.match(await evaluate(`document.querySelector('.header').className`), /mb-3/);
    assert.equal(await computed('.header', 'margin-bottom'), '12px');
    assert.equal(await computed('.footer', 'margin-bottom'), '0px');
  });

  await t.test('spacing: Tailwind goes by its own steps, and a new class shows before it is saved', async (t) => {
    t.after(forgetClasses);
    tailwind();
    await open();
    await pickStyles('.utility');
    await drag('padding-top', 0, 5);
    assert.deepEqual(await each('padding-top'), thrice('12px'));
    assert.ok((await rows()).includes('padding-block: py-3'));
    await escape();
    await drag('padding-top', 0, 5, { modifiers: 1 });
    assert.deepEqual([await each('padding-top'), await each('padding-bottom')], [thrice('12px'), thrice('8px')]);
    await escape();
    await drag('margin-top', 0, 12);
    assert.deepEqual(await each('margin-top'), thrice('12px'));
    await enter();
    await until(async () => /Saved/.test(await fixText()), 'the save');
    assert.match(fs.readFileSync(UTILITY, 'utf8'), / mt-3"/);
    await until(async () => (await evaluate(`document.querySelector('.utility')?.className`))?.includes('mt-3') && (await each('margin-top')).every((v) => v === '12px'), 'the hot reload');
    await press1('Undo');
    await until(async () => /Undone/.test(await fixText()), 'the undo');
    await until(async () => (await each('margin-top')).every((v) => v === '0px'), 'the old value');
  });

  await t.test('the page throws no errors', () => {
    assert.deepEqual(errors, []);
  });
});

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

// next dev starts worker processes, so the whole tree has to go.
function killTree(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  else process.kill(-child.pid, 'SIGKILL');
}

// Next renders Server Components from compiled chunks on disk, bundles React under other chunk names,
// and serves CSS as built files: each of those has its own check here.
// No framework and no hot reload: a folder with an HTML file, served as it is.
test('a plain HTML page', { skip, timeout: 60000 }, async (t) => {
  let css = '.card { padding: 30px; }\n';
  const PAGE = `<!doctype html><meta charset="utf-8"><title>Hello there</title><link rel="stylesheet" href="style.css"><h1 class="card">Hello there</h1><p id="again">Hello <b>you</b></p><h2 id="second">Hello there</h2><p id="long">${'Long words. '.repeat(20)}</p>`;
  let page = PAGE;
  const files = http.createServer((req, res) => {
    const sheet = req.url.startsWith('/style.css');
    res.writeHead(200, { 'Content-Type': sheet ? 'text/css' : 'text/html; charset=utf-8', 'Last-Modified': 'Sat, 26 Dec 2020 00:00:00 GMT' });
    res.end(sheet ? css : page);
  });
  await new Promise((r) => files.listen(0, 'localhost', r));
  t.after(() => (files.close(), files.closeAllConnections()));
  // Another VS Code window, with another project, that was used later.
  const strayed = [];
  let otherPort;
  const other = http.createServer(createHandler({ pickerJs: '', ports: [], ownPort: () => otherPort, lastFocused: () => Date.now() + 1e6, log() {}, onError() {}, run: async (kind) => (strayed.push(kind), { words: { state: 'data', places: [] }, groups: [], classes: [] }) }));
  await new Promise((r) => other.listen(0, '127.0.0.1', r));
  t.after(() => (other.close(), other.closeAllConnections()));
  otherPort = other.address().port;
  const { evaluate, until, ui, press, answers, errors, cdp, type, key } = await harness(t, files.address().port, { ports: [otherPort] });
  const url = await evaluate('location.href');
  const open = async () => {
    await cdp('Page.navigate', { url: 'about:blank' });
    await cdp('Page.navigate', { url });
    await until(() => ui("!!r.getElementById('bar')").catch(() => false), 'the bar');
    await until(() => evaluate("document.readyState === 'complete'"), 'the page');
  };
  const padding = () => evaluate("getComputedStyle(document.querySelector('.card')).paddingTop");
  let undone = false;
  answers.changes = () => ({ changes: undone ? [] : [{ id: 'u1', lines: [{ prop: 'padding', from: '10px', to: '30px' }], where: 'style.css:1', at: 's1', name: 'h1.card' }], redo: undone, git: false });
  answers.undo = () => ((undone = true), (css = '.card { padding: 10px; }\n'), { undone: true });
  answers.redo = () => ((undone = false), (css = '.card { padding: 30px; }\n'), { redone: true, saved: ['style.css:1'] });
  answers.inspect = () => ({ words: { state: 'data', places: [] }, groups: [], classes: [] });

  await t.test('an undo and a redo show on the page without a refresh, once each', async () => {
    await open();
    await until(() => ui(`r.getElementById('undo').getAttribute('aria-disabled') === 'false'`), 'the change');
    assert.equal(await padding(), '30px');
    await ui(`r.getElementById('undo').click()`);
    await until(async () => (await padding()) === '10px', 'the undo on the page');
    await until(() => ui(`r.getElementById('redo').getAttribute('aria-disabled') === 'false'`), 'the redo button');
    await ui(`r.getElementById('redo').click()`);
    await until(async () => (await padding()) === '30px', 'the redo on the page');
    assert.equal(await evaluate("document.querySelectorAll('link[rel=stylesheet]').length"), 1);
  });

  await t.test('a refresh shows what is in the file, not what the browser kept', async () => {
    css = '.card { padding: 50px; }\n';
    await open();
    assert.equal(await padding(), '50px');
  });

  await t.test('the page asks the window that opened it, not the one used last', () => assert.deepEqual(strayed, []));

  await t.test('words: the page says which of the same texts it is, and follows a save and an undo', async () => {
    const { findHtmlTexts } = require('./core');
    let spots;
    answers.inspect = ({ text, place }) => {
      spots = findHtmlTexts(page, text);
      const places = spots.map((h, i) => ({ spot: `s${i}`, where: `index.html:${i}`, value: text, code: text }));
      return { words: places.length === place.total ? { state: 'one', places: [places[place.nth]] } : { state: 'choose', places }, groups: [], classes: [] };
    };
    let before;
    answers.save = ({ edits: [{ spot, value }] }) => {
      const { offset, length } = spots[+spot.slice(1)];
      before = page;
      page = page.slice(0, offset) + value + page.slice(offset + length);
      undone = false;
      return { saved: ['index.html:1'], unsaved: false, undo: 'u1' };
    };
    answers.undo = () => ((page = before), (undone = true), { undone: true });
    const text = (s) => evaluate(`document.querySelector('${s}').textContent`);
    const edit = async (selector, words) => {
      // Two presses at one place within 0.7 seconds are a double-click.
      await sleep(750);
      // An open box would take the next element along in its note.
      while (await ui(`getComputedStyle(r.getElementById('note')).display !== 'none'`)) await key('Escape', 'Escape', 27);
      if (await ui(`r.getElementById('toggle').getAttribute('aria-pressed') !== 'true'`)) await ui(`r.getElementById('toggle').click()`);
      await press(selector);
      await until(() => ui(`[...r.querySelectorAll('#fix button')].some((b) => b.textContent === 'Edit')`), 'Edit');
      await ui(`[...r.querySelectorAll('#fix button')].find((b) => b.textContent === 'Edit').click()`);
      if (!words) return;
      await until(() => ui(`!!r.querySelector('#fix .field')`), 'the field');
      await ui(`r.querySelector('#fix .field').select()`);
      await type(words);
      await key('Enter', 'Enter', 13);
      await until(() => ui(`/Saved in/.test(r.getElementById('fix').textContent)`), 'the save');
    };
    await edit('#second', 'Goodbye');
    assert.equal(page, PAGE.replace('id="second">Hello there', 'id="second">Goodbye'));
    assert.deepEqual([await text('.card'), await text('#second')], ['Hello there', 'Goodbye']);
    await ui(`r.getElementById('undo').click()`);
    await until(async () => (await text('#second')) === 'Hello there', 'the undo on the page');
    assert.equal(await text('.card'), 'Hello there');
    assert.equal(page, PAGE);

    // A script added one, so the user chooses, and the page shows the one that was chosen.
    await evaluate("document.body.append(Object.assign(document.createElement('i'), { textContent: 'Hello you all' }))");
    await evaluate("document.querySelector('#second').after(Object.assign(document.createElement('h3'), { id: 'made', textContent: 'Hello there' }))");
    await edit('#second');
    await until(() => ui(`r.querySelectorAll('#fix .place').length`), 'the places');
    await evaluate("document.querySelector('#made').remove()");
    await ui(`r.querySelectorAll('#fix .place')[0].click()`);
    await ui(`r.querySelector('#fix .field').select()`);
    await type('Welcome');
    await key('Enter', 'Enter', 13);
    await until(async () => (await text('.card')) === 'Welcome', 'the chosen one');
    assert.equal(await text('#second'), 'Hello there');

    // A whole paragraph.
    await edit('#long', 'Short now');
    assert.ok(page.includes('<p id="long">Short now </p>'));
    assert.deepEqual(errors, []);
    page = PAGE;
    answers.inspect = () => ({ words: { state: 'data', places: [] }, groups: [], classes: [] });
    await open();
  });

  await t.test('words that were not found are not said to be worked out by the app', async () => {
    await ui(`r.getElementById('toggle').click()`);
    await press('.card');
    await until(() => ui(`/weren't found in the code/.test(r.getElementById('fix').textContent)`), 'the sentence');
    assert.deepEqual(errors, []);
  });
});

test('picking in a real Next.js app', { skip: skipNext, timeout: 240000 }, async (t) => {
  let devPort = await freePort();
  const next = spawn(process.execPath, [NEXT_BIN, 'dev', '-p', String(devPort)], { cwd: NEXT_APP, detached: process.platform !== 'win32' });
  let out = '';
  next.stdout.on('data', (d) => (out += d));
  next.stderr.on('data', (d) => (out += d));
  t.after(() => killTree(next));
  // The first compile can take a while.
  for (const end = Date.now() + 120000; ; await sleep(500)) {
    if (next.exitCode !== null) {
      // Next allows one dev server per project: reuse the one the user already has running.
      const running = /already running[\s\S]*?localhost:(\d+)/.exec(out);
      if (!running) throw new Error(`next dev exited:\n${out}`);
      devPort = Number(running[1]);
    }
    if (await fetch(`http://localhost:${devPort}/`).then((r) => r.ok, () => false)) break;
    if (Date.now() > end) throw new Error(`next dev did not answer:\n${out}`);
  }

  const { errors, open, click, nextPicks } = await harness(t, devPort);
  const at = (pos, file, needle) => {
    assert.ok(pos, `no position for ${file}`);
    assert.ok(pos.file.replace(/\\/g, '/').endsWith(file), `${pos.file} is not ${file}`);
    assert.equal(pos.line, lineOf(file, needle, NEXT_APP).line, `${file} line`);
  };

  await t.test('a Server Component element and its call sites map to the project, not into React', async () => {
    await open();
    await click('.grid > :nth-child(1) .badge');
    const [{ pick }] = await nextPicks(1);
    at(await sourceOf(pick), 'src/components/Badge.tsx', '<span');
    assert.deepEqual(pick.owners.map((o) => o.name), ['Badge', 'ProductCard']);
    at(await sourceOf(pick.owners[0]), 'src/components/ProductCard.tsx', '<Badge>');
    at(await sourceOf(pick.owners[1]), 'src/app/page.tsx', '<ProductCard name="Iced latte"');
  });

  await t.test('a Client Component element maps past the React runtime Next bundles with it', async () => {
    await open();
    await click('.cart');
    const [{ pick }] = await nextPicks(1);
    at(await sourceOf(pick), 'src/components/CartButton.tsx', '<button');
    assert.equal(pick.owners[0].name, 'CartButton');
    at(await sourceOf(pick.owners[0]), 'src/app/page.tsx', '<CartButton');
  });

  await t.test("a rule in Next's built CSS maps back to globals.css", async () => {
    await open();
    await click('.over');
    const [{ pick }] = await nextPicks(1);
    assert.equal(pick.rules[0].selector, '.over');
    const rel = await stylesheetSource(pick.rules[0].file, '.over', { fetchText: async (u) => (await fetch(u)).text() });
    assert.ok(rel && rel.endsWith('src/app/globals.css'), `${rel} is not globals.css`);
    const css = fs.readFileSync(path.join(NEXT_APP, 'src/app/globals.css'), 'utf8');
    assert.equal(findRuleLine(css, '.over'), lineOf('src/app/globals.css', '.over { background', NEXT_APP).line);
  });

  await t.test('the page throws no errors', () => {
    assert.deepEqual(errors, []);
  });
});
