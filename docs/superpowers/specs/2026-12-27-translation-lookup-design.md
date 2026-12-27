# Translation lookup: design

Status: approved and built 2026-12-27.

## Why

Alt+click selects text that is written in the JSX. In a translated app the words live in a translation file, so the list has no Text entry at all. Same for a click: Claude gets the JSX line with `t.cancel`, not the words.

## Goals

- Alt+click on translated text opens the string in its translation file, selected.
- The same string in the other languages is offered right below it.
- A click also mentions the translation line, when it is certain which one it is.
- Never present a guess as certain: if several strings fit, show them all with their keys.

## Non-goals

Editing on the page, adding missing translations, text from a server or database, plain data lists that aren't translations, settings. No new dependency, nothing added to the user's project.

## Approaches

| | How | Trade-off |
|---|---|---|
| **A. Words, then key (chosen)** | Find strings equal to the text on the page, confirm with the key named in the element's code | No setup, any translation style. Keys built in code can't be confirmed, so the user picks from the list |
| B. Key first | Read the key in the JSX, look it up | Needs rules per translation style; three apps already use three |
| C. Watch at runtime | Hook the app's translate function | Most exact, but touches the user's app |

Ranking evidence and refusing to guess is borrowed from Impeccable Live, which has Claude do the matching. Here no AI is involved.

## Behaviour

Text written in the JSX, or passed in as a prop, is found as today and wins. The lookup runs only when that finds nothing.

1. **Match.** Every string literal in the project's `.ts .tsx .js .jsx .json` files whose whole value equals the text. Slots (`{n}`, `{{n}}`, `${n}`) match anything, but a string must have some fixed text besides its slots. Exact matches come before slot matches.
2. **Name.** Each match gets its key path, e.g. `en.projects.liveDemo`. For `back: ["Back", "ກັບ"]` the key is `back`.
3. **Confirm.** A match is confirmed when its key is named (`t.cancel`, `t("cancel")`, `t["cancel"]`, `t.projects.liveDemo`) in the clicked element's JSX, or at a call site that passed the text in (`<Button>{t.cancel}</Button>`). For a nested key, the more of its path is named, the better.
4. **Keep.** A match counts only if it is confirmed or has a counterpart in another language. This drops ordinary strings such as `type: "personal"`.
5. **Group languages.** Counterparts are strings with the same key path once the language is taken out: `en.x` / `lo.x` in one file, `messages/en.json` / `messages/lo.json`, or neighbours in one `[en, lo]` list.

| Result | Alt+click | Click |
|---|---|---|
| One key confirmed | That string first, its other languages below, no other matches | Mentions its line too |
| Several confirmed, or none | Every match, with key and file | JSX and CSS only, as today |
| No match | As today | As today |

Real case, bar-pos-demo: "ຍົກເລີກ" is the value of 8 keys (`cancel`, `state_void`, `confirm_void`...). On a button written `{t.cancel}`, Alt+click shows:

```
Text
  "ຍົກເລີກ"    cancel    lib/translations.ts:1400
  "Cancel"     cancel    lib/translations.ts:67
Code
  the element itself     close-shift-dialog.tsx:180
```

## Build

- New `translations.js`, pure logic with no `vscode` import, like `core.js`: read the strings of a file with their key paths and positions; match, confirm and group.
- `extension.js`: call it from the Alt+click list and from the click. It reads through the existing in-memory source cache, which gains `.json` (not `package.json`, lock files or `tsconfig*.json`).
- The proxy doesn't change. No page text is sent to Claude, only the line mention, so the README's privacy promise holds.
- README: a line under "Use it".

## Known limits

- Keys built in code (about 1 in 4 `t(...)` calls in sumsew, 2 of 562 uses in bar-pos-demo) are listed, not confirmed.
- Text beside an icon is found (added after the first build, in `picker.js`). Text beside other words, like `Total <b>5</b>`, isn't.
- Text changed after translation (upper-cased in code, joined with other text) isn't found.

## Tests

Each written first and seen to fail.

- `translations.test.js`: the three real styles (flat by language, nested with lists, `[en, lo]` pairs) plus JSON files; slots; quotes, escapes and comments; 8 strings with the same words narrowed to one by key; two confirmed keys stay a list; ordinary strings dropped.
- `extension.test.js`: what the Alt+click list holds and what a click mentions, for one, several and no match.
- `e2e.test.js`: a translated button on the Vite page, picked in Chrome and traced to its line in the translation file.
- By hand before calling it done: run the lookup against the real bar-pos-demo, portfolio and sumsew files, read-only, and report how many strings it finds and confirms.
- Speed: under 200 ms on bar-pos-demo once files are cached.

## Measured on the real apps (read-only)

Every place a key is written in the JSX as text, in each language: 1,500 lookups.

| App | Confirmed | Listed | Wrong | Missed | Repeat lookup |
|---|---|---|---|---|---|
| bar-pos-demo | 597 of 602 | 5 | 0 | 0 | about 2 ms |
| portfolio | 26 of 26 | 0 | 0 | 0 | under 1 ms |
| sumsew | 870 of 872 | 2 | 0 | 0 | under 1 ms |

It also showed that folders such as `dist-live` were read as source code. They are skipped now.
