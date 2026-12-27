# Translation Lookup Implementation Plan

> **For agentic workers:** executed inline in one session, no subagents. Steps use checkbox syntax. Do not commit: the user commits.

**Goal:** Alt+click on translated text opens the string in its translation file; a click mentions that line when the key is certain.

**Architecture:** A new pure module, `translations.js`, reads string literals with their key paths, matches them to the page text, and confirms a match by the key named in the element's JSX. `extension.js` calls it only when the text isn't written in the JSX.

**Tech Stack:** plain Node, node:test, VS Code API.

**Spec:** [2026-12-27-translation-lookup-design.md](../specs/2026-12-27-translation-lookup-design.md)

## Global Constraints

- No new dependency. Nothing added to the user's project. No page text sent to Claude.
- `picker.js` and the proxy don't change.
- Text written in the JSX, or passed as a prop, still wins.
- Several possible keys are listed, never narrowed by a guess.
- Under 200 ms on bar-pos-demo once files are cached.

## Review Focus

- Translation file edited but not saved: positions come from the editor's copy (Task 3).
- Dictionary in a file that also has JSX with apostrophes, like portfolio's `i18n.tsx`: later strings keep their right keys (Task 1).
- Same words in both languages ("POS"): listed for both, not mentioned to Claude (Task 2, 3).
- A neighbouring button naming another key with the same words: doesn't confirm it (Task 2).
- Key only partly named, as with `useTranslations('dialog')` and `t('cancel')`: a flat `cancel` and `dialog.cancel` are both listed (Task 2).

### Task 1: Read strings with their keys

**Files:** create `translations.js`, `translations.test.js`; add the test to `npm test` in `package.json`.

**Produces:** `readStrings(source) -> [{ value, root, path, line, column, length }]`. `path` holds object keys and list indexes; `root` is the variable's name or `''`; the position covers the text inside the quotes.

- [x] Tests, seen failing: flat by language, nested with lists, `[en, lo]` pairs with a type annotation, JSON; escapes; comments; `as const`; a ternary, a joined string and a function argument aren't entries; apostrophes in JSX after a dictionary
- [x] Implement, passing

### Task 2: Match, confirm, group

**Produces:**
- `elementCode(source, line, column) -> string`: the element's JSX from `<` to its end.
- `lookupTranslation(files, text, codes) -> { certain, hits: [{ key, value, file, line, column, length, matches }] }`, with `files` as `[{ path, rel, strings }]`. `certain` means one key is confirmed: hits are then that key's languages, matching ones first.

- [x] Tests, seen failing: every row of the spec's result table; slots; languages by first key, last key, variable name, file name, folder and list; ordinary strings dropped; the Review Focus cases
- [x] Implement, passing

### Task 3: Wire into Alt+click and click

**Files:** `extension.js`, `extension.test.js`.

- [x] Tests, seen failing: list contents for one key, several keys and no match; a click mentions the line only when certain; unsaved edits
- [x] Implement: source cache gains `.json` minus `package.json`, lock files and `tsconfig*.json`
- [x] `npm test` passes

### Task 4: Real browser, real apps, README

- [x] `playground/`: a translated button; `e2e.test.js`: pick it in Chrome, trace it to its line
- [x] Read-only run on bar-pos-demo, portfolio and sumsew: found, confirmed, time
- [x] README: one row under "Use it"
- [x] Full unit, Vite and Next.js tests
