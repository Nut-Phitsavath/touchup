# Edit on the page (Touchup 1.2.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, inline in one session. Steps use checkbox (`- [ ]`) syntax.

**Goal:** From one click on the page: change words and styles straight in the files, hand a tried change to Claude, or keep a note for later. The extension is renamed Touchup.

**Architecture:** The page asks `/inspect` what an element is made of. The extension answers with values, each with an opaque id ("spot") that only the extension can turn into a file position. `/save` takes spot ids and new values, checks the old text is still there, and writes through a VS Code edit. Text rules live in a new pure module `edits.js`, the box in a new page file `panel.js`.

**Tech Stack:** plain Node, VS Code API, node:test, headless Chrome over CDP. No build step.

**Spec:** `docs/superpowers/specs/2026-12-27-edit-on-page-design.md`. Behaviour and look: the test page, https://claude.ai/artifact/WCSPr1HqeLxxQXMyBEkeE6

## Global Constraints

- Branch `edit-on-page`. No commits unless the user asks; no push ever. Each task ends with the tests green instead.
- No new dependencies. No change needed in the user's project.
- Click, type a note, Enter still sends to Claude, exactly as in 1.1.0.
- The page never names a file or a position. It only sends spot ids.
- Write to one certain place, or show the list, or write nothing.
- Never put wrapper elements or `contenteditable` into the app's own DOM: React throws when it later removes a moved text node.
- Every file written must pass `isProjectSource`.
- Keep the ids `nut-phitsavath.element-to-claude`, `elementToClaude.*` and `data-element-to-claude`: changing them breaks updates and keybindings.
- `PROTOCOL` goes from 2 to 3, once, in Task 2.
- Unit tests: `/Users/macair/.local/bin/agent-sound test npm test`. Browser tests run in the scratch copy with `e2e.sh "<name>" <out>`, split by name and run side by side.

## Review Focus

1. **The same selector twice in a file** (`.pay` again inside `@media`): the row is shown but can't be edited; it links to the code. Task 4.
2. **Words with quotes, backticks, `${`, `{` or `<`**: saved so the file still parses and the page shows what was typed. Task 1.
3. **Unsaved typing in the same file**: the edit is made, the file is not saved, the box says so. Task 2.
4. **A redraw or hot reload while typing**: the typed value stays in the box. Task 3.
5. **Format on save moves the text after a save**: Undo in the box restores the whole file text if nobody typed since, otherwise it says to use Cmd+Z. Task 2.

## File Structure

| File | Job |
|---|---|
| `edits.js` (new) | Pure text work: check and escape a new value, add a declaration, apply edits, step values, read and write `ui-notes.md` |
| `panel.js` (new) | The box in the page: words, style rows, preview, save, notes list. Defines `createPanel(deps)` |
| `picker.js` | Picking, marks, sending. Hands the element to the panel |
| `pickerSource.js` (new) | Joins `panel.js` and `picker.js` into one script. Used by `extension.js` and `e2e.test.js` |
| `extension.js` | `inspect`, `save`, `undo`, `keep`, `notes`, `tick`, `sendNotes` |
| `server.js`, `core.js` | New routes and their input checks |

---

### Task 1: `edits.js`, the text rules

**Files:** Create `edits.js`, `edits.test.js`. Modify `package.json` (add `edits.test.js` to `test`).

**Interfaces — produces:**
- `encode(kind, value, quote) -> string`, throws `Error` with a sentence for the user. `kind`: `'css' | 'class' | 'string' | 'jsx'`; `quote`: the character before the text, for `string`.
- `addDeclaration(source, line, text) -> { offset, text }`, `line` is the rule's line, `text` is `prop: value`.
- `applyEdits(source, edits) -> string | null`, `edits: [{ offset, old, text }]`; null if any `old` is not at its `offset`.

- [ ] **Step 1: Write the failing tests**

```js
test('words are escaped for where they are written', () => {
  assert.equal(encode('string', "it's", "'"), "it\\'s");
  assert.equal(encode('string', "it's", '"'), "it's");
  assert.equal(encode('string', 'a `b` ${c}', '`'), 'a \\`b\\` \\${c}');
  assert.equal(encode('string', 'a\\b', "'"), 'a\\\\b');
  assert.equal(encode('jsx', 'a < b {c} & d'), 'a &lt; b &#123;c&#125; &amp; d');
  assert.equal(encode('string', 'ເງິນສົດ', "'"), 'ເງິນສົດ');
});
test('a value that would break out of its place is refused', () => {
  for (const v of ['red; } body { display: none', 'red /* x', 'a\nb', '']) assert.throws(() => encode('css', v));
  for (const v of ['px-4"', 'a b', 'x`', '']) assert.throws(() => encode('class', v));
  assert.throws(() => encode('string', 'a\nb', "'"));
  assert.equal(encode('css', 'url("a;b.png")'), 'url("a;b.png")');
  assert.equal(encode('class', 'min-h-[52px]'), 'min-h-[52px]');
});
test('a declaration goes on its own line, or inside a one-line rule', () => {
  const add = (s, line) => { const e = addDeclaration(s, line, 'color: red'); return s.slice(0, e.offset) + e.text + s.slice(e.offset); };
  assert.equal(add('.a {\n  top: 0;\n}\n', 1), '.a {\n  top: 0;\n  color: red;\n}\n');
  assert.equal(add('.a { top: 0; }', 1), '.a { top: 0; color: red; }');
  assert.equal(add('.a { top: 0 }', 1), '.a { top: 0; color: red; }');
  assert.equal(add('.a {\n  top: 0;\n\n  b { left: 0; }\n}\n', 1), '.a {\n  top: 0;\n  color: red;\n\n  b { left: 0; }\n}\n');
  assert.equal(add('.a {}', 1), '.a { color: red; }');
});
test('edits land only where the old text still is', () => {
  assert.equal(applyEdits('a b c', [{ offset: 0, old: 'a', text: 'xx' }, { offset: 4, old: 'c', text: 'y' }]), 'xx b y');
  assert.equal(applyEdits('a b c', [{ offset: 0, old: 'b', text: 'x' }]), null);
});
```

- [ ] **Step 2: Run, expect FAIL** (`Cannot find module './edits'`): `node --test edits.test.js`
- [ ] **Step 3: Implement.** CSS values: balanced quotes and brackets, and no `;`, `{`, `}` or `/*` outside quotes. `addDeclaration` puts the line after the rule's last own declaration, found with `ruleDeclarations`, and adds a missing `;`.
- [ ] **Step 4: Run, expect PASS**, then `npm test`.

---

### Task 2: Inspect, save, undo in the extension

**Files:** Modify `core.js`, `server.js`, `extension.js`; tests in `core.test.js`, `server.test.js`, `extension.test.js`.

**Interfaces:**
- Consumes: Task 1; existing `resolveSource`, `resolveChain`, `textSpot`, `translationSpots`.
- Produces, over HTTP POST with the existing origin and host checks:
  - `/inspect` (a pick) → `{ words: { state: 'one' | 'choose' | 'data' | 'none', key?, places: [{ spot, where, lang?, value, code }] }, groups: [] }`. `where` is `src/Pos.jsx:45`; `code` is that line, trimmed.
  - `/save` `{ edits: [{ spot, value }] }` → `{ saved: [where], unsaved: boolean, undo: id }` or `{ changed: 'src/index.css' }`
  - `/undo` `{ undo: id }` → `{ undone: true }` or `{ changed: where }`
- `core.js`: `parseSave(raw)`: 1 to 40 edits, spot matches `/^s\d+$/`, value ≤ 2000 characters.
- `extension.js`: `offer({ file, offset, old, kind, quote }) -> spot`, a Map that keeps the newest 2000.

Rules for `words.state`:
- `one`: written in the JSX or call site, or a translation confirmed by key. All languages are in `places`, the clicked one first.
- `choose`: the words match in several places without a certain key. This includes literals elsewhere in project sources, matched as whole strings; at most 20.
- `data`: the element has text, and nothing in the project matches it.
- `none`: the element has no text of its own.

- [ ] **Step 1: Write the failing tests.** The fake `vscode` in `extension.test.js` gets `WorkspaceEdit` and `applyEdit` that change `unsaved`, and `save()` that writes the file.

```js
test('saving words writes the file, and undo puts it back');                 // translations.js: ok: "OK" -> "Okay"; saved ['translations.js:2']; undo -> original text
test('both languages of a key save in one go');                              // two spots, one undo restores both
test('nothing is written when the text there has changed');                  // file edited between inspect and save -> { changed: 'translations.js' }, file untouched
test('if one of two files has changed, neither is written');
test('a file with unsaved typing is edited but not saved');                  // unsaved: true, disk text unchanged, the typing kept
test('undo refuses once something was typed after the save');                // { changed }
test('an unknown spot id is refused');                                       // rejects, /was picked before the last reload/
test('a price that is nowhere in the project is data');                      // state 'data'
test('a word written in two files offers both');                             // state 'choose', 2 places, each with its code line
```
In `server.test.js`: `/save` from `https://evil.example` gives 403 and `run` is not called; `/save` with `{"edits":[]}` gives 400; `/status` reports protocol 3.

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** All files are checked with `applyEdits` before one `workspace.applyEdit` covers them all. A document is saved only if it was not dirty before. After saving, remember each file's text; undo compares against that and restores the earlier text. `/inspect` runs outside the queue like `/peek`; `/save` and `/undo` inside it.
- [ ] **Step 4: Run `npm test`, expect PASS.**

---

### Task 3: The box, and editing words

**Files:** Create `panel.js`, `pickerSource.js`. Modify `picker.js`, `extension.js:14`, `e2e.test.js:62`, `.vscodeignore` if it would leave the new files out. Tests in `e2e.test.js`.

**Interfaces:**
- `pickerSource.js` exports one string: `(() => { <panel.js> \n <picker.js> })();`
- `panel.js`: `function createPanel({ root, post, snapshot, say, send, place }) -> { html, css, open(el, pick, textNode?), close(), changes(), busy() }`
  - `changes()` → `[{ spot, value }]` tried and not saved.
  - `busy()` is true while there are unsaved changes, so Esc drops those first.
- `picker.js` keeps the note input, chips and marks. With one element picked it opens the panel under the note; with several, the panel is closed.

Behaviour, copied from the test page: placement (beside, then above or below; under 480px a sheet at the edge away from the element), texts, keys, and only the button Enter presses is blue.

Typing on the page: a transparent `<textarea>` in the picker's own shadow root lies over the text with the same font, colour of the caret and alignment. What is typed is copied to the real text node's `nodeValue`. Cancel puts the old value back.

- [ ] **Step 1: Write the failing browser tests** (the harness answers `/inspect` and `/save`; its `run` records them)

```js
'a click still opens the note first, and Enter sends it'
'the box shows the words with an Edit button, and Edit shows every language'
'double-click types over the words on the page, and Enter saves them'     // node text changes live, /save has the spot and new value
'double-click takes only the text under the pointer'                      // `{t.table} 4` -> only "Table"
'Esc puts the old words back and saves nothing'
'the app can redraw while words are typed'                                // the playground re-renders, typed value still in the box, no page error
'words in two files show the list, and Change both saves both'
'a price says it comes from data'
'typing in the box never reaches the app\'s own shortcuts'
'the box stays inside a 375px, 768px and 1280px window and off the element'
'a changed file shows the message and keeps what was typed'
```
- [ ] **Step 2: Run them, expect FAIL.**
- [ ] **Step 3: Implement.** Move the box styles from the test page (`picker.css`), `position: absolute` becoming `fixed`.
- [ ] **Step 4: Run the new tests, then the whole Vite and Next.js sets, expect PASS.** Look at phone, tablet and desktop screenshots once.

---

### Task 4: Style rows for CSS

**Files:** Modify `picker.js` (`cssRules`), `core.js`, `extension.js`, `panel.js`; tests in `core.test.js`, `extension.test.js`, `e2e.test.js`.

**Interfaces:**
- `cascadeRules(el) -> [{ file, selector, count, props }]` in `picker.js`: at most 12 matching rules, strongest first (`!important`, layer, specificity, order). `props` holds the names that win here. Sent as `cascade` on `/inspect` only; `cssRules` and `/css` stay as they are.
- `core.js`: `findRuleLines(source, selector) -> number[]`. `findRuleLine` returns its first.
- `/inspect` `groups`: `[{ kind: 'css', selector, where, count, add?: spot, decls: [{ prop, value, spot? }] }]`. No `spot` means shown but not editable: selector found more than once, or a value with `$`, `@` or `#{`.
- `edits.js`: `stepNumber(value, caret, by) -> { value, start, end }`.
- An add spot takes `prop: value` and goes through `addDeclaration`.

- [ ] **Step 1: Write the failing tests**

```js
// core / edits
assert.deepEqual(findRuleLines('.a { top: 0 }\n@media print { .a { top: 1px } }', '.a'), [1, 2]);
assert.deepEqual(stepNumber('0 0 16px', 5, 10), { value: '0 0 26px', start: 4, end: 6 });
assert.equal(stepNumber('1.6', 0, 0.1).value, '1.7');
assert.equal(stepNumber('#fff', 1, 1), null);
// extension
'inspect lists the winning values with their lines'
'a selector written twice in the file has no spot'
'adding a property writes it into the rule'
// browser
'overridden values are left out, also with !important and @layer'
'typing a value shows on the page before it is saved, and Esc restores it'
'↑ Shift+↑ Alt+↑ step the number at the caret'
'Enter saves, and the page keeps the value after hot reload'
'a shared rule outlines the others and the button says how many'
'Only this one writes to the rule that matches just this element'
'with no such rule, Only this one goes to Claude as a note'
'colours offers the ones the stylesheet already uses'
```
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Preview sets the property on the live `CSSStyleRule`, so every element that shares it changes; discard restores the old value and priority.
- [ ] **Step 4: Run all tests, expect PASS.**

---

### Task 5: Tailwind rows

**Files:** Modify `extension.js`, `edits.js`, `panel.js`, `picker.js`; add `playground/src/components/Utility.jsx` and a small hand-written utilities stylesheet, so the playground needs no Tailwind install. Tests in the same files as Task 4.

**Interfaces:**
- `/inspect` adds `{ kind: 'class', where, add: spot, classes: [{ value, spot }] }` for each class string from `classSpots`.
- `edits.js`: `stepClass(name, by) -> string`: numbers by 1, `sm…9xl`, radius, weight and shade 50…950 by one place, prefixes such as `md:` kept; the same name back if it has no scale.
- `panel.js`: `classInfo(name) -> { prop, declarations } | null`, read from the page's own stylesheets. No built-in Tailwind table.

Two changes from the test page, both because Tailwind only ships the classes a project already uses:
- The colour strip offers the colours the project already uses, not all shades of one hue.
- A class that isn't in the page's CSS yet says "Shows after saving", unless it is on the number scale, where `--spacing` (or 0.25rem) gives the value.

- [ ] **Step 1: Write the failing tests**

```js
assert.equal(stepClass('py-2.5', 1), 'py-3.5');
assert.equal(stepClass('md:px-4', 1), 'md:px-5');
assert.equal(stepClass('text-lg', 1), 'text-xl');
assert.equal(stepClass('bg-emerald-800', -1), 'bg-emerald-700');
assert.equal(stepClass('p-0', -1), 'p-0');
assert.equal(stepClass('flex', 1), 'flex');
// extension: saving one class leaves the rest of the string as it was, also inside cn('…', x)
// browser: a row per class that sets a value, plain ones listed below; preview on every element from the same line;
//          'Save for all 5' in a list; "Shows after saving" for a class the page has no CSS for
```
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Elements from the same line are those with the same tag, class string and top app frame in `_debugStack`. The preview is an inline style, removed on discard and once the element's class changes after saving.
- [ ] **Step 4: Run all tests, expect PASS.** Then a read-only check against bar-pos-demo: how many of its class strings get spots, and that each spot's old text is right. Nothing is written there.

---

### Task 6: Send a tried change to Claude

**Files:** Modify `core.js` (`parsePicks`), `extension.js` (`mention`), `picker.js`; tests alongside.

**Interfaces:** `/pick` accepts `changes: [{ spot, value }]` (at most 40, optional). The extension writes the text itself: `Tried on the page: background #2f6b4f → #a8431f (src/index.css:43)`.

- [ ] **Step 1: Write the failing tests:** a note and one change arrive as one text; changes without a note still arrive; an unknown spot is left out and the send still works; after sending, the page shows its old values again.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement**, reusing `addNote`.
- [ ] **Step 4: Run all tests, expect PASS.**

---

### Task 7: Kept notes

**Files:** Modify `edits.js`, `core.js`, `server.js`, `extension.js`, `panel.js`, `picker.js`; tests alongside.

**Interfaces:**
- One note in `ui-notes.md`, at the workspace root:
  ```
  - [ ] Bigger, it is the main button (button.pay, src/Pos.jsx:45) <!-- /orders | main > button:nth-of-type(2) -->
        try min-height 52px → 64px
  ```
- `edits.js`: `readNotes(text) -> [{ n, done, note, path, selector, line, raw }]`, `addNoteLines(text, note) -> string`, `tickNote(text, raw) -> string | null`.
- Routes: `POST /keep` (same body as `/pick`), `POST /notes` → `{ notes }`, `POST /tick` `{ raw }`, `POST /send-notes`.
- `/send-notes` mentions the file and pastes: `Work through the open notes and tick each one off when it is done.`

- [ ] **Step 1: Write the failing tests**

```js
'a kept note reads back the same'                         // also with (brackets), Lao text and "-->" typed in the note
'lines a person wrote or reordered in the file are kept'  // free text and own tick items survive add and tick
'ticking changes only that line'
'an edited line is not ticked blindly'                    // tickNote -> null
// browser: Shift+Enter keeps; pins only while picking and only on their own page path; a ticked line removes its pin;
//          a pin opens its note; a note whose element is gone stays in the list without a pin
```
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Notes are read again when picking starts and when the page gets focus. The user's `.gitignore` is never touched.
- [ ] **Step 4: Run all tests, expect PASS.**

---

### Task 8: Rename to Touchup, docs, 1.2.0

**Files:** `package.json` (`displayName`: `Touchup: fix your UI on the page`, description naming Claude Code, command titles `Touchup: …`, version 1.2.0), `extension.js:336,443,461,486,491`, `proxy.js:83`, `picker.js` (`Pick for Claude` → `Touch up`), README, CHANGELOG, CONTRIBUTING, tests that name the old texts.

- [ ] **Step 1:** Update the tests that check the old texts; run, expect FAIL.
- [ ] **Step 2:** Change the texts. README: the three ways out, the keys, what can't be edited, that saving writes to files, `ui-notes.md`, "formerly Element to Claude", and the unofficial-extension line stays.
- [ ] **Step 3:** `git grep "Element to Claude"` finds only the "formerly" lines and history.
- [ ] **Step 4:** All unit and browser tests pass. Package the vsix and check it holds `edits.js`, `panel.js` and `pickerSource.js`.
- [ ] **Step 5:** In a separate real VS Code window on the café demo: save a word and a colour, Undo in the box, Cmd+Z in the editor, unsaved typing in the same file, send a tried change, keep two notes, send all.
