# Drag spacing and size (Touchup 1.3.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, inline in one session. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Pull padding, margin, gap and size on the page itself, and save the change with the buttons the box already has.

**Architecture:** A new `handles.js` draws handles around the clicked element and turns pointer movement into a value. It never saves: it writes the value into the matching row of `panel.js`, which already previews, shares, saves and undoes. The rules for "which number sets this side" are plain functions in `steps.js`.

**Tech Stack:** plain JS in the page, node:test, headless Chrome over CDP. No build step.

**Spec:** `docs/superpowers/specs/2026-12-27-spacing-drag-design.md`

## Global Constraints

- New branch `drag-spacing`, from `main` once 1.2.0 is merged, otherwise from `edit-on-page`. No commits unless the user asks; no push ever. Each task ends with the tests green instead.
- No new dependencies. `server.js` and `PROTOCOL` (4) don't change. `extension.js` and `edits.js` only change if Task 4's save test needs it.
- Letting go of a handle never saves.
- A drag never scrolls the page, moves the box, selects text, picks another element or follows a link.
- Only the number that sets the side changes. Its unit and the other values stay as written.
- Click, type a note, Enter still sends to Claude: after a click the cursor is in the note, not on a handle.
- Handles live in the picker's shadow root. Nothing is added to the app's own DOM.
- Unit tests: `/Users/macair/.local/bin/agent-sound test npm test`. Browser tests run in scratch copies, split by name and run side by side. New browser tests start with `spacing:` and form a part of their own.

## Review Focus

1. **Small buttons:** handles must not cover the words or each other. A side under 24px has none. Tasks 1 and 3.
2. **`padding-left` after `padding` in the same rule, or `px-4` with `pl-6`:** the handle changes the one that decides the side. Tasks 2 and 5.
3. **Hot reload between two drags:** the second drag starts from the new value and reaches the new rule. Task 3.
4. **The pointer leaves the window or the browser cancels the drag** (`pointercancel`): the last value stays as a tried value and no drag is left running. Task 3.
5. **The default margin of `p` or `h1`** (nothing in the code sets it): the first drag starts at the margin it has now, not at 0. Task 4.

---

### Task 1: Test page, before any product code

The feel of handles on small buttons is the one thing the design could not settle.

**Files:** none in the repo. One HTML page in the scratchpad, published as an artifact.

- [ ] **Step 1:** Build the café ticket from the demo in the picker's real look (colours and type from `panel.js`), with working handles on the ticket, the Cash button, the row of two buttons and a 28px badge. Dragging changes the spacing live and the box shows the CSS line.
- [ ] **Step 2:** Controls: which element is clicked; plain CSS or Tailwind steps; handles always shown or only near the pointer; desktop, tablet or phone frame; reduced motion.
- [ ] **Step 3:** Do each drag at all three sizes. Fix anything covered, cut off or hard to grab.
- [ ] **Step 4: Stop.** Send the link and ask the user what to change. Write their choices into the spec before Task 2.

Result: https://claude.ai/artifact/Xo9xHvRDtqHjMK5Uwp7k2Q. Chosen: always show all handles; an "Only left" button in the box; size handles; no handle on the words; white with a coloured outline for a missing value; handles fade off the element after a change. The page's own functions (`partsOf`, `setSide`, `dragLength`, `sideClass`, `dragClass`, `handles`, `begin`, `apply`) are tried out there and are the model for Tasks 2 to 6.

### Task 2: Rules for sides and units

**Files:** Modify `steps.js`. Test `steps.test.js`.

**Produces** (sides are `top right bottom left`; for gap `row column`):

- `sidePart(prop, value, side, rtl = false) -> { text, start, end, sides } | null`: the part of `value` that sets `side`, and every side it sets. Null when the property doesn't set that side. Knows `padding`, `margin` and `gap` with their `-top`, `-inline`, `-inline-start`, `row-` and `column-` forms.
- `setSide(prop, value, side, text, alone, rtl = false) -> string`: `value` with that part replaced. With `alone`, a shared part is split so only `side` changes.
- `dragLength(text, px, unitPx, min) -> string | null`: `text` moved by `px` pixels, where one unit is `unitPx` pixels. Null for anything but a plain number with `px`, `rem`, `em` or `%`, or `0`.
- `sideClass(name, rtl = false) -> { kind, sides } | null`: for `p-4`, `-mt-2`, `md:gap-x-3`, `pl-[13px]`.
- `dragClass(name, steps) -> string`: like `stepClass`, and a margin can cross 0 (`mt-1` by −2 is `-mt-1`).

- [ ] **Step 1: Write the failing tests**

```js
test('a side knows which number sets it, and which sides move along', () => {
  assert.deepEqual(sidePart('padding', '24px', 'left').sides, ['top', 'right', 'bottom', 'left']);
  assert.deepEqual(sidePart('padding', '12px 24px', 'left'), { text: '24px', start: 5, end: 9, sides: ['right', 'left'] });
  assert.deepEqual(sidePart('padding', '1px 2px 3px', 'left').sides, ['right', 'left']);
  assert.deepEqual(sidePart('padding-left', '24px', 'left').sides, ['left']);
  assert.equal(sidePart('padding-left', '24px', 'top'), null);
  assert.deepEqual(sidePart('margin-inline-start', '8px', 'right', true).sides, ['right']);
  assert.equal(sidePart('padding', 'calc(1px + 2px) 8px', 'left').text, '8px');
  assert.deepEqual(sidePart('gap', '8px', 'row').sides, ['row', 'column']);
});
test('setting a side keeps the rest, and alone splits it off', () => {
  assert.equal(setSide('padding', '12px 24px', 'left', '30px'), '12px 30px');
  assert.equal(setSide('padding', '24px', 'left', '30px', true), '24px 24px 24px 30px');
  assert.equal(setSide('padding', '12px 24px', 'left', '30px', true), '12px 24px 12px 30px');
  assert.equal(setSide('gap', '8px', 'column', '14px', true), '8px 14px');
  assert.equal(setSide('padding', '12px 24px !important', 'top', '14px'), '14px 24px !important');
});
test('a drag keeps the unit', () => {
  assert.equal(dragLength('24px', 6, 1, 0), '30px');
  assert.equal(dragLength('1.5rem', 2, 16, 0), '1.625rem');
  assert.equal(dragLength('0', 5, 1, 0), '5px');
  assert.equal(dragLength('4px', -9, 1, 0), '0px');
  assert.equal(dragLength('4px', -9, 1, -Infinity), '-5px');
  for (const fixed of ['auto', 'var(--gap)', 'calc(1px + 2px)', 'clamp(1px, 2vw, 9px)']) assert.equal(dragLength(fixed, 5, 1, 0), null);
});
test('Tailwind classes: their sides, and steps through 0', () => {
  assert.deepEqual(sideClass('md:px-4'), { kind: 'padding', sides: ['right', 'left'] });
  assert.deepEqual(sideClass('-mt-2'), { kind: 'margin', sides: ['top'] });
  assert.deepEqual(sideClass('gap-x-3'), { kind: 'gap', sides: ['column'] });
  assert.equal(sideClass('placeholder-red-500'), null);
  assert.equal(dragClass('px-4', 1), 'px-5');
  assert.equal(dragClass('mt-1', -2), '-mt-1');
  assert.equal(dragClass('p-1', -4), 'p-0');
  assert.equal(dragClass('p-[13px]', 3), 'p-[16px]');
});
```

- [ ] **Step 2:** Run `node --test steps.test.js`. Expected: FAIL, `sidePart is not a function`.
- [ ] **Step 3:** Write the functions and export them. Split a value on spaces outside brackets, leaving `!important` out.
- [ ] **Step 4:** Run the unit tests. Expected: all pass.

### Task 3: Handles for values that are in the CSS

**Files:** Create `handles.js`. Modify `panel.js`, `pickerSource.js` (join it after `steps.js`), `picker.js` (only if a press reaches the app). Test `e2e.test.js`.

**Produces:**

- `createHandles({ root, spacing, change, done, save }) -> { show(el), hide(), follow(), key(e) }`
  - `spacing(kind, side) -> { group, decl, sides, locked } | null` and `change(target, value)` come from `panel.js`.
  - `done(target)`: the drag ended; the panel puts the cursor in that row, without scrolling the page, so Enter saves.
- In `panel.js`, `inForce` also gives each declaration `sets`, the longhands it decides, and class rows get it from `found.wins`. `spacing` picks the first group whose declaration sets that side, and inside a group the one that sets the fewest sides.
- Each handle is a `button.handle` with `data-kind`, `data-side` and a label such as "Left padding, 24px".

**Pointer directions** (what gives a larger value):

| Handle | Larger |
| --- | --- |
| Padding | Toward the middle of the element |
| Margin left, top | Right, down: the element follows the pointer |
| Margin right, bottom | Right, down: the neighbour follows the pointer |
| Gap | Right, down |

**Rules:** a drag starts after 3px. Use pointer capture, `touch-action: none`, and at most one change per frame. Holding or letting go of Shift or Alt during a drag counts from the start value again. A gap handle stands between the first two children on each axis, and words count as a child (measure them with a Range). Handles on one line share the height of a low element. A handle under the box slides along its edge, or goes. `follow` runs with `panel.follow`. Show handles only with one element marked and no words being edited.

- [ ] **Step 1: Write the failing browser tests** (with the `styles()` fixture and a new `drag(kind, side, dx, dy, { alt, shift, drop = true })` helper that sends real mouse events)
  - `spacing: dragging a padding moves the sides that share its number`: `.header`, left by 6. `padding` is `12px 30px`, nothing is saved, and the box says "1 change, not saved". Enter saves `[['.header|padding|12px 24px', '12px 30px']]`. Undo works.
  - `spacing: Alt moves one side`: the value is `12px 24px 12px 30px`. The same from a plain drag and then the "Only left" button, which only shows when sides moved together.
  - `spacing: a gap is dragged between two children`: `.header`, 24px to 34px. Also on a button with an icon and plain words.
  - `spacing: after the hot reload the next drag goes on from the new value`: 24 → 30, save, by 2 → 32.
  - `spacing: a shared rule outlines the others and saves for all`: `.card` by 4 gives `20px` on every card, with the button "Save for all n".
  - `spacing: Escape during a drag puts the value back and leaves the box open`; the same drag ended by `pointercancel` keeps the value, and moving the mouse then changes nothing.
  - `spacing: arrow keys on a handle`: 1px, 10px with Shift, and the focus stays on the handle; Enter saves.
  - `spacing: a drag never reaches the app`: over a link there is no navigation and no click; `scrollY`, the box's position and the text selection are the same before and after.
  - `spacing: small sides have no handle, and none is off screen or on the box`: `.badge` (2px 8px) at 390, 820 and 1280 wide.
  - `spacing: no handle lies on the words`: `.badge`, `.header` and a button without padding.
  - `spacing: after a change the handles fade off the element and over the box, and come back`.
  - `spacing: after a click the cursor is still in the note`.
- [ ] **Step 2:** Run them. Expected: FAIL, no `.handle` found.
- [ ] **Step 3:** Write `handles.js` and wire it up. In `panel.key`, a handle gets the key first, so Escape during a drag doesn't discard the other tried values.
- [ ] **Step 4:** Run the `spacing:` tests and every older part side by side. Expected: all pass.

### Task 4: Sides without a value, and values that can't be dragged

**Files:** Modify `panel.js`, `handles.js`. Test `e2e.test.js`.

**Produces:** `spacing` returns `{ group, decl: null, start }` for a side nothing in the code sets. `start` is the computed value, so a `p` with its default margin goes on from 16px. The value becomes a tried row of its own, `margin-left: 12px`. A group can hold several: `tries` is keyed by spot and property for new lines.

Which group: the first CSS rule only this element uses, else the first shared one that has an "Add property" row. In a Tailwind element, the class string (Task 5).

- [ ] **Step 1: Write the failing browser tests**
  - `spacing: a side without a value fills the Add row`: `.card`, left margin by 12. A new row reads `margin-left: 12px`, and saving sends `['.card|+', 'margin-left: 12px']`.
  - `spacing: two missing sides are saved together`: `margin-left` and `margin-top`, in one save and one Undo. In `extension.test.js`: two `add` edits on one rule both land, in a rule over several lines, on one line, and in an empty rule.
  - `spacing: a default margin goes on from where it is`: a `p` with 16px dragged down by 4 gives `margin-top: 20px`.
  - `spacing: var, calc and auto are shown and not dragged`: `main` (`margin: 0 auto`) has a locked left handle labelled `auto`, and dragging it changes nothing.
  - `spacing: a value set in the JSX is locked and names it`: `style={{ padding: 8 }}`.
  - `spacing: says when nothing moved`: a margin that collapses into a larger one. The box says "This has no effect here" and still offers Save.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Build it. "Nothing moved" compares the boxes of everything on the page before the drag and after it (up to 2,000 elements), with transitions settled. The message stands beside the Save buttons in `drawEnd`; `tell` would replace them.
- [ ] **Step 4:** Run all parts. Expected: all pass.

### Task 5: Tailwind

**Files:** Modify `handles.js`, `panel.js` (`canShow`), `steps.js` (`spacingBody`). Test `steps.test.js`, `e2e.test.js`.

**Produces:** `spacingBody(name) -> string | null`, the CSS for a spacing class the page doesn't have yet: `pl-5` → `padding-left: calc(var(--spacing, 0.25rem) * 5)`. `canShow` falls back to it. Today `canShow` reads `decl.layer`, which doesn't exist for an added class, so guard that.

One step is the distance the page moves for it: the computed value divided by the number in the class, or 4px for a new class. Alt + drag on `px-4` adds `pl-5` and leaves `px-4`, because Tailwind lets the narrower class win.

- [ ] **Step 1: Write the failing tests**
  - Unit: `spacingBody` for `pl-5`, `-mt-2`, `gap-x-3`, `px-4`, and null for `text-lg`.
  - `spacing: Tailwind goes by its own steps`: `.utility` has `px-4`. A drag of 5px gives `px-5` on all three, and nothing in between.
  - `spacing: Alt adds a class for one side`: `pl-5` in a new row, 20px on the left and 16px on the right, shown before saving.
  - `spacing: a missing side adds a class`: top margin by 12 gives `mt-3`. Save, hot reload, Undo.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Build it.
- [ ] **Step 4:** Run all parts. Expected: all pass.

### Task 6: Size

**Files:** Modify `steps.js`, `handles.js`, `panel.js`. Test `steps.test.js`, `e2e.test.js`.

**Produces:** `sidePart` and `sideClass` also know `width` and `height`, with and without `min-` and `max-` (`max-w-105`, `min-h-13`, `w-[352px]`). Handles `data-kind="size"` with `data-side` `corner`, `width` and `height`. `newSize(side, to, own) -> prop`: `max-width` below the element's own width, `min-width` above it, `min-height` for the height.

`100%` and `w-full` don't count as the value that sets the size. For `box-sizing: content-box`, take padding and border off the measured size before writing it.

- [ ] **Step 1: Write the failing tests**
  - Unit: `sidePart('max-width', '420px', 'width')`; `dragClass('max-w-105', -15)` is `max-w-90`; `sideClass('w-full')`; the three outcomes of `newSize`.
  - `spacing: the corner changes width and height`: an element with a `max-width` and no height gets the new `max-width` and a `min-height` row, saved together.
  - `spacing: a centred element keeps its edge under the pointer`: pulled 30px in, it is 60px narrower.
  - `spacing: a full-width button keeps width: 100%`: a `max-width` is added.
  - `spacing: a content-box element gets the size it shows`.
  - `spacing: the corner is reachable at every size`: 390, 820 and 1280 wide, on an element taller than the box.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Build it.
- [ ] **Step 4:** Run all parts. Expected: all pass.

### Task 7: Docs, 1.3.0, and a real check

**Files:** `README.md`, `CHANGELOG.md`, `package.json` (1.3.0).

- [ ] **Step 1:** README: one paragraph and three key rows (drag, Shift, Alt). Say that sides sharing a number move together, and what can't be dragged.
- [ ] **Step 2:** Run every unit and browser test.
- [ ] **Step 3:** Package the vsix and check that it holds `handles.js`.
- [ ] **Step 4:** In a separate real VS Code window on the café demo, with that vsix: drag, save, see the line change and undo, for a padding, a margin, a gap and a corner, in CSS and in Tailwind. Also once with unsaved typing in the CSS file, and send one dragged value to Claude. The page must not scroll and the box must not move during a drag.
