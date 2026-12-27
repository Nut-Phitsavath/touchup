# Drag spacing on the page: design

Status: approved 2026-12-27. Plan: `docs/superpowers/plans/2026-12-27-spacing-drag.md`. Planned for 1.3.0, after 1.2.0 is out.

## Why

"Move this a bit to the left" is one of the most common UI fixes. Today you must know which property does it, find its row and step the number. You should be able to pull the edge itself, and still end up with code you would have written by hand.

## What you see

Click an element, as now. The box opens, and the element also gets handles:

```
            ┄┄┄┄ margin (orange) ┄┄┄┄
          ┌───────────━━━───────────┐
          │      padding (green)    │
          ┃   ┌─────┐  ┃  ┌─────┐   ┃      ━ ┃  handles
          │   │  A  │ gap │  B  │   │
          │   └─────┘  ┃  └─────┘   │      ┌──────────────┐
          └───────────━━━───────────┘      │ gap 8 → 14px │  label at the pointer
                                           └──────────────┘
```

- **Padding:** a handle just inside each edge. This is also how text moves inside its button or card.
- **Margin:** a handle just outside each edge. This moves the element away from what is around it.
- **Gap:** a handle between the children of a flex or grid element.

Resting on a handle colours the space it controls and shows its value. The colours follow browser dev tools.

| Do this | Result |
| --- | --- |
| Drag | The value follows the pointer, 1px at a time |
| Shift + drag | Steps of 10px |
| Alt + drag | This side only (see "Which sides move") |
| Arrow keys on a focused handle | 1px, or 10px with Shift |
| Escape while dragging | Back to the value before the drag |

Letting go saves nothing. The value is now a tried value in its row, so the rest is as today: Enter or Save writes it, Discard drops it, Undo takes it back, Send passes it to Claude. If other elements share the rule they are outlined and move too, and the buttons read "Save for all 5" and "Only this one".

## Which sides move

A drag changes the number in the code that sets that side. Sides that share the number move together, and all of them light up first.

| In the code | Drag the left padding | Alt + drag the left padding |
| --- | --- | --- |
| `padding: 24px` | All four sides | `24px 24px 24px 30px` |
| `padding: 12px 24px` | Left and right | `12px 24px 12px 30px` |
| `padding-left: 24px` | Left only | Left only |

This differs from Figma and Webflow, where a plain drag moves one side and Alt moves the opposite one too. They store four numbers; we edit code somebody wrote, and `24px` turning into `24px 24px 24px 30px` by accident is the mess this tool should not make.

## When the value isn't there yet

A side without a value has a fainter handle at 0. Dragging it fills the existing "Add property" row, for example `margin-left: 12px`. It goes in the strongest rule that only this element uses, or else in the shared one, with the usual "all 5" warning. One new line per rule at a time: save it before adding another.

## Units and Tailwind

- `px`, `rem`, `em` and `%` keep their unit. The size of one unit is measured on the element.
- Padding and gap stop at 0. Margin can go negative.
- Tailwind moves through its own steps (`px-4` → `px-5`), so the drag snaps. Values such as `p-[13px]` move by 1px. A missing side adds a class, for example `mt-3`.
- `var()`, `calc()`, `clamp()` and `auto` can't be dragged. The handle shows the value, and it can still be typed in its row.

## Edge cases

- **The value changes but nothing moves** (collapsed margins, a fixed width): the box says "This has no effect here".
- **Value can't be edited in the box** (inline style, a selector that is in the file twice): the handle is locked and names the file and line.
- **Small elements:** a side shorter than 24px gets no handle. Its row still works.
- **Several elements marked, or words being edited:** no handles.
- **Dragging never** scrolls the page, selects text, picks another element or reaches the page's own handlers. The box stays where it is during the drag.
- **Touch:** handles have a 24px target.
- **Reduced motion:** colours appear without a fade.

## Approaches considered

1. **Handles that drive the existing rows (chosen).** Saving, sharing, undo and conflicts are already solved and tested there.
2. **Move freely with an offset** (`position: relative; left`). Feels like Figma, but overlaps neighbours and breaks at other widths.
3. **Let Claude work out the spacing after a drag.** Handles any layout, but costs tokens and time for a 4px change. Send already covers the hard cases.

## Not in this version

- Reordering or moving an element to another parent. That moves JSX; use a note.
- Resizing width and height.
- Snapping to other elements, and guides.
- Different values per screen size: a drag changes the rule that applies at the current width.

## Build notes

- New `handles.js`, joined into the page script by `pickerSource.js`. It draws the handles and turns pointer movement into a value; `panel.js` gives it the rows.
- The rules for sides and units are plain functions in `steps.js`: which part of a shorthand sets a side, change that part, split it for one side. Unit tests cover them.
- The extension side and the protocol don't change: a drag ends in the same `/save`.
- Browser tests: drag padding, margin and gap; shared value; Alt; a missing side; Tailwind; Escape; a handle over a link doesn't follow it; phone width.

## Done when

On the café demo, in real VS Code: round trip (drag, save, see the line change, undo) for a padding, a margin and a gap, in CSS and in Tailwind, without the page scrolling or the box moving during a drag.
