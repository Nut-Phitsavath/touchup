const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createHandler } = require('./server');

const ONE = { url: 'http://localhost:3000/', selector: 'button', tag: 'button' };
// A click sends a list with a note; Alt+click and hovering send one element.
const BODIES = { '/pick': { note: 'bigger', picks: [ONE] }, '/save': { edits: [{ spot: 's1', value: 'x' }] }, '/undo': { undo: 'u1' }, '/goto': { spot: 's1' }, '/keep': { note: 'later', picks: [ONE] }, '/tick': { raw: '- [ ] x' } };
const bodyFor = (path) => JSON.stringify(BODIES[path] || ONE);

async function setup(t, run = async () => {}) {
  const runs = [];
  const handle = createHandler({ pickerJs: 'console.log(1)', ports: [], ownPort: () => 0, lastFocused: () => 0, log() {}, run: async (kind, pick) => (runs.push({ kind, pick }), run(kind)), onError() {} });
  const server = http.createServer(handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const post = (path, headers) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: bodyFor(path) });
  return { runs, post, port: server.address().port };
}

test('a pick from another website is refused and never reaches the editor', async (t) => {
  const { runs, post } = await setup(t);
  const res = await post('/pick', { Origin: 'https://evil.example' });
  assert.equal(res.status, 403);
  assert.equal(runs.length, 0);
});

test('a pick with no Origin is refused', async (t) => {
  const { runs, post } = await setup(t);
  assert.equal((await post('/pick', {})).status, 403);
  assert.equal(runs.length, 0);
});

test('a pick from a localhost page reaches the editor', async (t) => {
  const { runs, post } = await setup(t);
  const res = await post('/pick', { Origin: 'http://localhost:5300' });
  assert.equal(res.status, 200);
  assert.equal(runs[0].kind, 'pick');
  assert.equal(runs[0].pick.note, 'bigger');
  assert.equal(runs[0].pick.picks[0].selector, 'button');
});

test('alt+click asks for the code instead of a mention', async (t) => {
  const { runs, post } = await setup(t);
  await post('/open', { Origin: 'http://localhost:5300' });
  assert.equal(runs[0].kind, 'open');
});

test('the picker script is served to any page, since a script tag sends no Origin', async (t) => {
  const { port } = await setup(t);
  const res = await fetch(`http://127.0.0.1:${port}/picker.js?auto=1`);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'console.log(1)');
});

test('alt+shift+click asks for the stylesheet rule', async (t) => {
  const { runs, post } = await setup(t);
  await post('/css', { Origin: 'http://localhost:5300' });
  assert.equal(runs[0].kind, 'css');
});

test('what the editor answers goes back to the page', async (t) => {
  const { post } = await setup(t, async () => ({ missed: 1 }));
  assert.deepEqual(await (await post('/pick', { Origin: 'http://localhost:5300' })).json(), { ok: true, missed: 1 });
});

test('a hover lookup does not wait for a list that is open in the editor', async (t) => {
  let close;
  t.after(() => close?.());
  const { post } = await setup(t, (kind) => (kind === 'open' ? new Promise((r) => (close = r)) : Promise.resolve({ translation: 'x' })));
  const list = post('/open', { Origin: 'http://localhost:5300' });
  assert.equal((await (await post('/peek', { Origin: 'http://localhost:5300' })).json()).translation, 'x');
  close();
  await list;
});

test('a window still running an older version of the extension is never the target', async (t) => {
  const listen = async (handler) => {
    const server = http.createServer(handler);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    t.after(() => server.close());
    return server.address().port;
  };
  const make = (own, ports, focusedAt) => createHandler({ pickerJs: '', ports, ownPort: () => own(), lastFocused: () => focusedAt, log() {}, run: async () => {}, onError() {} });
  const old = await listen((req, res) => res.end('{"focusedAt":300}'));
  const same = await listen(make(() => same, [], 200));
  const own = await listen(make(() => own, [old, same], 100));
  const res = await fetch(`http://127.0.0.1:${own}/target`, { headers: { Origin: 'http://localhost:5300' } });
  assert.deepEqual(await res.json(), { port: same });
});

test('saving and undoing from another website never reach the editor', async (t) => {
  const { runs, post } = await setup(t);
  for (const path of ['/inspect', '/save', '/undo', '/redo', '/changes', '/review', '/tell', '/goto']) assert.equal((await post(path, { Origin: 'https://evil.example' })).status, 403);
  assert.equal(runs.length, 0);
});

test('a save may name its element and property, an undo only a change', async (t) => {
  const { runs, port } = await setup(t);
  const send = (path, body) => fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { Origin: 'http://localhost:5300' }, body: JSON.stringify(body) });
  const edits = [{ spot: 's1', value: 'px-6', prop: 'padding-left' }];
  assert.equal((await send('/save', { edits, name: 'button "Pay"' })).status, 200);
  assert.deepEqual(runs[0].pick, { edits, name: 'button "Pay"' });
  await send('/save', { edits: [{ spot: 's1', value: 'x', off: true }, { spot: 's2', value: 'x', off: 'yes' }] });
  assert.deepEqual(runs.pop().pick, { edits: [{ spot: 's1', value: '', off: true }, { spot: 's2', value: 'x' }] });
  for (const bad of [{ edits, name: 'x'.repeat(81) }, { edits, name: 'a\nb' }, { edits, name: 5 }, { edits: [{ ...edits[0], prop: 'a;b' }] }]) assert.equal((await send('/save', bad)).status, 400);
  for (const bad of [{}, { undo: 5 }, { undo: '__proto__' }]) assert.equal((await send('/undo', bad)).status, 400);
  assert.equal(runs.length, 1);
});

test('a note about the page has words and the address of a local page', async (t) => {
  const { runs, port } = await setup(t);
  const tell = (body) => fetch(`http://127.0.0.1:${port}/tell`, { method: 'POST', headers: { Origin: 'http://localhost:5300' }, body: JSON.stringify(body) });
  assert.equal((await tell({ note: ' the menu\nis too wide ', url: 'http://localhost:7473/menu?x=1' })).status, 200);
  assert.deepEqual(runs[0].pick, { note: 'the menu is too wide', url: 'http://localhost:7473/menu?x=1' });
  for (const bad of [{}, { note: '  ', url: 'http://localhost:1/' }, { note: 'x', url: 'https://evil.example/' }, { note: 'x', url: 'file:///etc/hosts' }, { note: 'x' }]) assert.equal((await tell(bad)).status, 400);
  assert.equal(runs.length, 1);
});

test('a page saves by id and never gets to name a file', async (t) => {
  const { runs, port } = await setup(t);
  const save = (body) => fetch(`http://127.0.0.1:${port}/save`, { method: 'POST', headers: { Origin: 'http://localhost:5300' }, body: JSON.stringify(body) });
  assert.equal((await save({ edits: [{ spot: 's1', value: 'x', file: '/etc/hosts', offset: 0 }] })).status, 200);
  assert.deepEqual(runs[0].pick, { edits: [{ spot: 's1', value: 'x' }] });
  for (const bad of [{}, { edits: [] }, { edits: [{ spot: '/etc/hosts', value: 'x' }] }, { edits: [{ spot: 's1' }] }, { edits: [{ spot: 's1', value: 'x'.repeat(2001) }] }, { edits: Array(41).fill({ spot: 's1', value: 'x' }) }]) assert.equal((await save(bad)).status, 400);
  assert.equal(runs.length, 1);
});
