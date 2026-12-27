# Edit on the page: design

Status: approved 2026-12-27. The extension is renamed Touchup with this release. Plan: `docs/superpowers/plans/2026-12-27-edit-on-page.md`.

## Why

When something looks wrong on the page, there are three things to do about it: fix it now, hand it to Claude, or remember it. Today only the second is one click. The goal is one box, opened by the same click, that does all three.

```
click an element
      │
      ▼
┌─ box ────────────────────────────────┐
│ note  [________] Keep  Send          │── Send ─▶ Claude chat (note + tried changes)
│ text  "ເງິນສົດ"  Edit                  │── Keep ─▶ ui-notes.md (you or Claude, later)
│ .ticket .pay        index.css:43     │
│   background  ■ #2f6b4f              │── Save ─▶ the file itself, no Claude, no tokens
│ .ticket button  3 on this page       │
└──────────────────────────────────────┘
```

Who: a developer with the page and VS Code side by side, many times a day, usually on a desktop, sometimes with the browser at phone width.

## Goals

- Change words and style values on the page and have them written to the right line.
- Try a change on the page and hand it to Claude with the note instead of saving it.
- Collect notes while walking through a page, then work through them later, by hand or with Claude.

## Not in this round

Moving or resizing by dragging, new elements, design variants, editing props, hover/focus states and media queries, drag-to-scrub numbers.

## Anti-goals

- Writing to a guessed place. One certain place, or the list, or nothing.
- Slowing down the current habit: click, type a note, Enter still sends to Claude.

## Behaviour

**Keys.** Enter in the note sends. Shift+Enter keeps. Enter in a value saves. Esc drops the unsaved change, then closes. In a number: ↑ ↓ by 1, Shift by 10, Alt by 0.1, as in Chrome DevTools. Only the button Enter will press is blue.

**Styles.** The box lists the declarations in the project's own files that win on this element, grouped by rule, with a link to each. Overridden and browser styles are left out. Changes show on the page at once and stay unsaved until Enter. A property can be added to any listed rule.

**Shared styles.** If a rule or a class line covers more than one element on the page, those elements get a dashed outline and the button says "Save for all 3". "Only this one" adds the value to a rule that matches only this element. If there is none, it goes to Claude as a note. The count covers the open page only, and the text says so.

**Tailwind.** Same box: each class that sets a value is a row, ↑ ↓ moves one step on its scale, and colours offer the ones the project already uses (Tailwind ships no CSS for the others). Saving replaces that class in the class string.

**Words.** Double-click edits in place. Text found by translation key shows every language, each saved to its own line. Words in several places show the list, with "Change both". Text worked out from data (prices, counts) can't be edited, and the box says so.

**Notes.** Keep writes one line to `ui-notes.md` in the project root: a tickbox, the note, the element, file and line, and any tried change. Open notes show as numbered pins while picking. "Send all" mentions that one file, not one mention per note. When Claude or you tick a line, the pin goes.

## Saving

- The page never names a file. The extension gives each value an id and keeps its file, position and old text; the page sends back the id and the new value. The extension checks that the old value is still exactly there. If not, nothing is written and the change stays in the box.
- Written as a VS Code edit, then saved, so Cmd+Z works in the editor.
- If the file already has unsaved typing, the edit is made but the file is not saved, and the box says so.
- Undo in the box works while the file is unchanged since the save.
- Only files the extension already accepts as project source. The save route keeps the origin checks of the existing ones.

## Approaches

| | How | Trade-off |
|---|---|---|
| **A. Direct write (proposed)** | Extension edits the file at the exact position | Instant and free. Only covers values with one clear place |
| B. Claude applies every change | Send the change as a prompt | Handles anything, but costs tokens and waits for each colour |
| C. A plus B | Direct when certain, Claude otherwise | What A becomes with the hand-off above |

Choice: C, with A as the normal path. Replit's editor writes simple changes directly; Cursor's sends them through an agent run.

Tailwind is in the first version, not later: bar-pos-demo has 940 class strings and 106 CSS declarations, Relay has 1,037 declarations and no class strings.

## Known hard parts

- A Tailwind class that isn't on the page yet has no CSS until the dev server rebuilds. Preview the number scale with an inline style; for anything else, show it after saving.
- Class strings built in code (`cn(...)`, conditions) are only editable when the class sits in one plain string.
- React may redraw while words are being typed. The typed text must survive in the box.
- CSS from libraries, or compiled without source maps, is shown without editing.

## Build order

1. Save route: check old value, write, undo. Words, one language then all.
2. Style box for CSS, shared-rule warning, "Only this one".
3. Tailwind rows.
4. Tried changes included when sending to Claude.
5. Keep, `ui-notes.md`, pins, Send all.

Each step works without the ones after it.

## Decided

- The box sits beside the element.
- Notes go in `ui-notes.md`.
- Name: Touchup. The Marketplace id stays `nut-phitsavath.element-to-claude`.
