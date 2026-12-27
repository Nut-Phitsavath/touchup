// The extension's own HTTP endpoint that pages send picks to. No vscode import, so server.test.js runs under plain node.
const { isAllowedOrigin, isAllowedHost, parsePick, parsePicks, parseSave, parseUndo, parseTell, chooseTarget, cleanLogLine } = require('./core');

// Ten elements with their React stacks.
const MAX_BODY = 1024 * 1024;

// What each route takes from the page.
const PARSERS = {
  '/pick': parsePicks,
  '/open': parsePick,
  '/css': parsePick,
  '/peek': parsePick,
  '/inspect': parsePick,
  '/save': parseSave,
  '/undo': parseUndo,
  '/redo': () => ({}),
  '/changes': () => ({}),
  '/review': () => ({}),
  '/tell': parseTell,
  '/goto': (raw) => ({ spot: String(raw?.spot) }),
  // raw: the line of the note it takes the place of.
  '/keep': (body) => ({ ...parsePicks(body), raw: typeof body.raw === 'string' ? body.raw : undefined }),
  '/notes': () => ({}),
  '/tick': (body) => ({ raw: String(body?.raw) }),
  '/send-notes': () => ({}),
};

// Raised when what a page sends changes. After an update, windows that haven't reloaded still run the old version and would refuse it.
const PROTOCOL = 5;

// run(kind, pick) does the editor work for a 'pick' (a note and several elements), 'open', 'css', 'peek', 'inspect', 'save', 'undo', 'redo', 'changes', 'review', 'tell', 'goto', 'keep', 'notes', 'tick' or 'send-notes', and may return something for the page; ownPort() is this window's port right now.
function createHandler({ pickerJs, ports, ownPort, lastFocused, log, run, onError }) {
  let queue = Promise.resolve();

  return function handle(req, res) {
    const origin = req.headers.origin;
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, {
        'Content-Type': type,
        ...(isAllowedOrigin(origin) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' } : {}),
      });
      res.end(body);
    };

    if (!isAllowedHost(req.headers.host)) return send(403, '{"error":"bad host"}');
    if (req.method === 'GET' && req.url.split('?')[0] === '/picker.js') {
      return send(200, pickerJs, 'text/javascript; charset=utf-8');
    }
    // Checked before reading the body, so no other site's request ever reaches the editor.
    if (!isAllowedOrigin(origin)) return send(403, '{"error":"bad origin"}');
    if (req.method === 'OPTIONS') return send(204, '');
    if (req.method === 'GET' && req.url === '/status') {
      return send(200, JSON.stringify({ focusedAt: lastFocused(), protocol: PROTOCOL }));
    }
    if (req.method === 'GET' && req.url === '/target') {
      const probe = (p) =>
        fetch(`http://127.0.0.1:${p}/status`, { headers: { Origin: 'http://localhost' }, signal: AbortSignal.timeout(300) })
          .then((r) => r.json())
          .then((s) => (s.protocol === PROTOCOL ? s.focusedAt : -1));
      chooseTarget(ownPort(), lastFocused(), ports, probe).then((target) => send(200, JSON.stringify({ port: target })));
      return;
    }
    if (req.method !== 'POST' || !(req.url === '/log' || Object.hasOwn(PARSERS, req.url))) return send(404, '{"error":"not found"}');

    let body = '';
    let tooBig = false;
    req.on('data', (chunk) => {
      if (tooBig) return;
      body += chunk;
      if (body.length > MAX_BODY) {
        tooBig = true;
        body = '';
      }
    });
    req.on('end', () => {
      if (tooBig) return send(413, '{"error":"too large"}');
      if (req.url === '/log') {
        log(`${origin} ${cleanLogLine(body)}`);
        return send(200, '{"ok":true}');
      }
      let pick;
      try {
        pick = PARSERS[req.url](JSON.parse(body));
      } catch {
        return send(400, '{"error":"invalid pick"}');
      }
      const answer = (result) => send(200, JSON.stringify({ ok: true, ...result }));
      // A hover: it opens nothing, so it doesn't wait its turn, and its failure is nobody's concern.
      if (req.url === '/peek') return run('peek', pick).then(answer, () => answer());
      if (req.url === '/inspect' || req.url === '/notes') return run(req.url.slice(1), pick).then(answer, (err) => send(500, JSON.stringify({ error: err.message })));
      // One at a time: each mention needs the active editor to itself.
      queue = queue.then(() => run(req.url.slice(1), pick)).then(
        answer,
        (err) => {
          onError(err);
          send(500, JSON.stringify({ error: err.message }));
        },
      );
    });
  };
}

module.exports = { createHandler };
