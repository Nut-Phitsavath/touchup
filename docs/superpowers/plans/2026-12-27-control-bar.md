# Control bar implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans, inline. Steps use checkboxes.

**Goal:** a bar on the page to pick, step through blocks, align, undo any change, see all changes, write to Claude about the page, and go to Source Control with the commit message filled in.

**Architecture:** the extension keeps the changes (`history.js`, pure functions, tested alone) and answers new requests. The page gets `align.js` (which property moves a block) and `bar.js` (the bar and its lists), joined into the picker script by `pickerSource.js`. Existing saving, sharing rules and the box are reused.

**Tech stack:** plain Node and browser JS, no build step, no new dependencies. `node:test`, headless Chrome over CDP.

**Spec:** `docs/superpowers/specs/2026-12-27-control-bar-design.md`

## Global constraints

- The page never names a file; change ids look like `u12`, places like `s3`.
- `PROTOCOL` in `server.js` goes from 4 to 5, because an older window can't answer the new requests.
- Never stage, commit or push. Never replace a commit message the user typed.
- Never write an align value in a rule for bare tags or `*` that other elements share (`forTags` in `panel.js`).
- Opening, closing and pressing anything in the bar keeps the page's scroll position.
- Copy exactly as in the spec. Red only for errors, muted text at least 4.5:1, touch targets at least 44px under 480px.
- Commit only when the user asks. Work on branch `control-bar`, made from `drag-spacing`.

## Review focus

1. You typed elsewhere in the file since the save: undo keeps your typing. (Task 1)
2. Save formats the file (Prettier): the change is still found. (Task 1)
3. Undoing a value that was changed twice: only the later one can go first. (Task 1)
4. A list whose rows have different lengths stays lined up when centred. (Task 5)
5. The commit field already holds your own words. (Task 3)

## Files

| File | |
| --- | --- |
| `history.js` new | changes: record, follow, undo, redo, describe, commit message |
| `align.js` new | candidates for a block and side, and measuring whether one works |
| `bar.js` new | the bar, the row for the picked element, the lists |
| `extension.js` | `save`, `undo` through `history.js`; `redo`, `changes`, `review`, `tell` |
| `core.js`, `server.js` | check the new requests; protocol 5 |
| `panel.js` | align goes through the existing tries and saving |
| `picker.js` | mounts the bar, drops `#dock` and `#notes`, keeps the box clear of the bar |
| `pickerSource.js` | joins the new page files |

---

### Task 0: Branch

- [ ] `git switch -c control-bar` from `drag-spacing`. Unit and browser tests pass before the first change. The scripts that ran the browser tests side by side were in a cleared temporary folder: write them again there first.

### Task 1: `history.js`, changes that can be undone in any order

**Files:** create `history.js`, `history.test.js`.

**Produces:**
- `createHistory({ limit = 200 }) → history`
- `history.record({ files: [{ file, before, after, edits: [{ offset, old, text }] }], what }) → id`. `offset` is in `before`. `after` is read back after saving.
- `history.undo(id, read) → { files: [{ file, edits }] } | { blocked: laterId } | { changed: file }`, and `history.redo(read)` with the same answers. `read(file)` gives the text of now. Neither writes; the caller calls `history.settle(id, texts)` once the files are written.
- `history.list() → [{ id, what, files, blocked }]`, newest first. `history.canRedo()`. `history.forget(file)`.
- `follow(ranges, from, to) → ranges | null each`: moves `{ start, end }` from one text to the other.

**How `follow` works:** cut the common start and end of both texts. A range before the difference stays, one after it moves by the difference in length, one that overlaps it is searched for by its own text with up to 40 characters around it, and is `null` when that isn't found exactly once.

- [ ] Failing tests:
  - three changes in one file, the middle one undone: the other two stay, character for character
  - text typed above, below and between the changes is kept by an undo
  - the changed spot itself was edited: `{ changed: file }`, nothing to write
  - a file reformatted from two to four spaces: undo still finds the value
  - A sets `16px` to `20px`, B sets `20px` to `24px`: undoing A gives `{ blocked: B }`; after undoing B it works and gives `16px`
  - an added class and an added CSS line are taken out whole, without a double space or `;;`
  - one save over two files: when one can't be undone, neither is touched
  - undo, undo, redo, redo gives the saved text back; a new save empties redo
  - `forget(file)` drops the changes only in that file; change 201 drops the oldest
- [ ] See them fail, implement, see them pass: `node --test history.test.js`

### Task 2: Save, undo, redo and list in the extension

**Files:** `extension.js`, `core.js`, `server.js` and their tests.

**Produces requests:**
- `save` as now, plus `name` (the element's name, one line, at most 80). Answer unchanged.
- `undo { undo } → { undone: true } | { changed } | { blocked: true }`, `redo {} → { redone: true, saved: [...] } | { changed }`
- `changes {} → { changes: [{ id, lines: [{ from, to }], where, at, name, blocked }], redo: boolean, git: boolean }`. `at` is a place number for `goto`.

- [ ] Failing tests: a save with `name` is listed; undo of the middle one of three in a CSS file and in a JSX file; a refused undo writes nothing; a file with unsaved typing is changed in the editor only; bad ids and names over the limit are refused; `/target` answers protocol 5
- [ ] Replace the `saves` map with `history.js`. "Undo" in the box keeps working through the same request
- [ ] `npm test` passes

### Task 3: Review, with the commit message

**Files:** `history.js` (`commitMessage(changes, relative) → string`), `extension.js`.

- `what.kind` is `words`, `value`, `add` or `class`, with `prop`, `from`, `to`, `name`. Names in the first line: `padding`, `gap`, `margin`, `size` (width, height and their min and max), `alignment` (align, justify, text-align, auto margins from an align button), `colour`, `text`, otherwise the property. For Tailwind the property comes from the CSS the page read.
- First line: `Change <names> in <file>`. More than three names: `Change styles`, or `Change styles and text`. More than one file: `in 3 files`. Cut at 72 characters by dropping names, never mid-word.

- [ ] Failing tests for `commitMessage`: one value; three names in one file; four names; words only, in two languages; three files; a file name long enough to pass 72
- [ ] Failing tests for `review` with a stand-in Git extension: empty field is filled; own earlier message is replaced; typed words stay; two repositories each get their own files; no Git answers `git: false`
- [ ] `review {}`: `vscode.extensions.getExtension('vscode.git')`, activate, `exports.getAPI(1)`, `getRepository(uri)`, set `inputBox.value`, then `workbench.view.scm`
- [ ] On `repository.state.onDidChange`, when `HEAD.commit` is another one: `history.forget` for each file that no longer differs from `HEAD` (not in `workingTreeChanges`, `indexChanges` or `mergeChanges`). Test: a commit of one of two files leaves the other's changes
- [ ] `npm test` passes

### Task 4: The bar

**Files:** create `bar.js`; `picker.js`, `pickerSource.js`, `e2e.test.js`.

**Produces:** `createBar({ root, post, say, actions }) → { draw, follow, height, key, hidden }`

Take look and markup from the test page: 44px main row, 1px lines between groups, `#202124` on `#4a4d51` borders, radius 8, system font, code names in the system's monospace.

- [ ] Failing browser tests:
  - Pick, Esc and Alt+Shift+X work as with the old button, also in a modal dialog where only the position of the press is known (`onBlockedToggle`)
  - save three changes, open Changes, undo the middle one: the page and the file follow; redo brings it back
  - after a page reload the list is still there
  - "Changed again later" is dimmed, and an undo refused for an edited spot shows the message in red
  - Notes: list, Done, Send all, as in today's `notes:` tests
  - the note about the page reaches the extension with the page's address, and typing it never triggers the app's shortcuts
  - the scroll position is the same before and after opening and closing each list
  - no bar button changes place when something is picked, tried or saved
  - Hide and Alt+Shift+H; handles off removes them
  - at 375, 768 and 1280: nothing off screen, the box is clear of the bar, targets are 44px at 375
- [ ] Move Notes into the bar, remove `#dock` and `#notes`, and use the bar's height where `picker.js` now counts 60px
- [ ] `tell { note, url }`: note up to 1000 characters, only a localhost address, pasted into Claude's input like other notes. Unit test for the check
- [ ] All browser parts pass

### Task 5: Path and align

**Files:** create `align.js`; `bar.js`, `panel.js`, `e2e.test.js`.

**Produces:** `alignOptions(el, axis, place) → [{ prop, value, classes }]` in the order of the spec's table; `moves(els, apply) → 'moved' | 'same' | 'ragged'`, which measures before and after and puts the page back.

"Ragged": two or more children whose left edges (sideways) or tops (up and down) were within 1px of each other before and no longer are.

- [ ] Failing browser tests:
  - path: names, `×3`, resting outlines, clicking picks, inner blocks stay and can be picked again, a long path keeps the picked one in view
  - one test per row of the align table, in Tailwind and in plain CSS
  - a list with rows of three lengths, centred sideways: it moves and the rows' left edges are equal
  - no room: "Nothing to move", and no save
  - the active button again takes the value off
  - an element that shares its rule: shown, not saved, and the box asks
  - only a reset or a tag rule: buttons off with the reason; other elements don't move
  - Next.js with `motion.div`: the class goes on its line in the project
- [ ] Implement; saving goes through `panel.js` so that undo and Changes work without extra code
- [ ] All browser parts pass

### Task 6: Docs and real check

- [ ] README (the bar, any-order undo, commit message), CHANGELOG 1.4.0, CONTRIBUTING (new files), `package.json` 1.4.0
- [ ] Every unit and browser part once more; package and check that the three new files are in it
- [ ] Real VS Code, on scratch copies with a real Git repository: café demo, portfolio (centre the list), bar POS. Three changes, undo the middle one, Review, read the message in Source Control, commit there, see the list empty
- [ ] Once with unsaved typing in the file, once with a message already typed
- [ ] Screenshots at phone, tablet and desktop; look at them
- [ ] Tick `TASKS.md`, suggest a commit

## Can't be checked here

The note about the page in the real Claude panel uses the clipboard, so the user tries that one. A real finger on a touch screen.
