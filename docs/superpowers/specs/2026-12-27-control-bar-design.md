# A control bar for the page: design

Status: approved 2026-12-27. Plan: `docs/superpowers/plans/2026-12-27-control-bar.md`. Test page: https://claude.ai/artifact/PuUmqoPuAqxykEJf5oBhe9. Planned for 1.4.0.

## Why

Touchup can change words, values, classes, spacing and size, but the page shows one button in a corner. Most of it stays hidden, and after a few saves you can't see what you changed or take back anything but the last one. On a real page two things were hard: grabbing the block around some text, and centring it without knowing the class.

The bar makes all of it visible: what you can do, what you did, and what is left before you commit.

## What you see

```
Nothing picked
┌──────────────────────────────────────────────────────────────────────┐
│ ⌖ Pick │ ↶ ↷ │ Changes 4 │ Notes 2 │ Tell Claude about this page   │ ⋯ │
└──────────────────────────────────────────────────────────────────────┘
Something picked: a row on top
┌──────────────────────────────────────────────────────────────────────┐
│ section › grid › [motion.div] › div ×3 › h3 ×3        ⇤ ↔ ⇥   ⤒ ↕ ⤓ │
├──────────────────────────────────────────────────────────────────────┤
│ ⌖ Pick │ ↶ ↷ │ Changes 4 │ Notes 2 │ Tell Claude about this page   │ ⋯ │
└──────────────────────────────────────────────────────────────────────┘
```

Chosen on the test page: path and align buttons in the bar, aligning saves at once, buttons with words, dark.

- The bar is at the bottom centre, 940px wide or the window less 16px. It keeps that width, so no button moves from under the mouse.
- It replaces the "Touch up" and "Notes" buttons. The box beside the element stays as it is and keeps clear of the bar.
- Under 480px it fills the width, shows icons of at least 44px, and Align opens the six buttons above the bar. While a list is open there, the box is hidden.
- Lists open above the bar. Opening and closing them keeps the page's scroll position. Esc closes the list, then drops an unsaved try, then stops picking, then lets go of the element.
- While picking, the text field becomes a hint: "Click an element. ↑ grabs the block around it".

## The parts

### Path

The blocks around what you clicked, outermost first, by the name the label already uses. Resting on one outlines it, clicking picks it. What is inside the picked block stays in the path, dimmed, so you can go back. `×3` means three elements come from that line. A long path scrolls sideways without a scrollbar and keeps the picked one in view.

The names the path leaves out: elements outside `<body>`, and Touchup's own.

### Align

Six buttons: left, centre, right, top, middle, bottom. They move **the block you picked**, and what is inside keeps its arrangement.

Which property does that depends on the layout, so the page tries these in order and takes the first one that works:

| Case | Sideways | Up and down |
| --- | --- | --- |
| Holds only text | `text-align` | next rows |
| Flex column with room to spare | next rows | `justify-content` |
| Flex row with room to spare | `justify-content` | next rows |
| Parent is a grid | `justify-self` | `align-self` |
| Parent is a flex row | auto margins | `align-self` |
| Parent is a flex column | `align-self` | auto margins |
| Parent is a plain block | fit the content's width, with auto margins | not possible |

"Works" is measured on the page: something moved, and children that were lined up still are. That second check is there because `items-center` on a list puts every row out of line, which happened on the test page.

- If none works, nothing is saved and it says "Nothing to move: it already fills this space, or is already there."
- Pressing the active button again takes the value off.
- It writes a Tailwind class when the element has a class string with Tailwind classes, else a line in the element's own rule. As with dragging, never in a rule for the whole page. With neither, the buttons are off and say why.
- **It saves at once only when the change touches just this element.** When others share the rule or the line of code, it is shown first, and the box asks "Save for all 3" or "Only this one", as it does for every other change.

### Undo, redo and Changes

Every save from the page is a change: words, values, classes, drags, aligning. Several values saved with one Enter are one change.

Changes lists them, newest first: what it was and is, `About.tsx:36`, the element's name, and Undo. Clicking the place opens the file there.

- Any change can be undone, not only the last.
- A change that was changed again later is dimmed until the later one is undone: "Changed again later".
- Undo takes back just those characters, so other edits in the same file stay, also ones you typed in VS Code. If you edited that same spot, it refuses: "About.tsx was changed there after that. Use Cmd+Z in the file."
- Redo brings back what was undone, until the next new save.
- The list lives in VS Code, so reloading the page keeps it. Restarting VS Code empties it. The code stays as saved, and Source Control still shows it.
- Once a file is committed, its changes leave the list. The number on the button is what still has to be committed.

### Review in VS Code, with the commit message filled in

At the bottom of Changes: "Not committed yet" and **Review in VS Code**. It opens Source Control with a message in the commit field:

```
Change padding, gap and alignment in About.tsx

- motion.div: add justify-center
- div: gap-4 to gap-6
- "Add Customer" to "New customer"
```

- The first line has at most 72 characters and names up to three things and one file, or "3 files". Below it, one line per change. With a single change there is only the first line.
- It is put together by rule, without AI. So it says "Change alignment in About.tsx", not "Centre the skills list": it can't know that the block is a skills list. You reword it if you want.
- A message you typed is never replaced. Only an empty field, or the message Touchup itself put there, is filled.
- With several repositories open, each gets the message for its own files.
- Without Git, or with Git switched off in VS Code, the button isn't shown and the line says "Saved in your files".
- Touchup never stages, commits or pushes. A file can hold other unfinished work, which the page can't show, and a push may put your site live.

### Notes

The list that exists today, moved above the bar: open, Done, and Send all to Claude.

### Tell Claude about this page

A note without an element. Enter puts it in Claude's input with the page's address, ready for you to send. It uses the clipboard like other notes do, and puts copied text back.

### ⋯

Spacing and size handles on or off, Hide the bar (Alt+Shift+H, which also brings it back; a small "Show Touchup" button stays in the corner), and the keys. Both settings last until the page is reloaded.

## Rules it keeps

- The page never names a file. It gets numbers for changes, as it does for places, and the extension decides what they mean.
- The bar works in dialogs and shadow DOM, above everything else on the page, as the button does now.
- Red only for errors. Muted text at least 4.5:1. `prefers-reduced-motion` turns movement off.
- System fonts and drawn icons, nothing loaded from the network.

## Approaches

1. **One bar, with a row for the picked element.** Everything in view, little of the page covered. Chosen.
2. A docked side panel, as in Figma. Room for more, but takes too much of the page in a VS Code tab.
3. The button as it is, plus Undo. Quick, but path, align and changes would stay hidden.

For undo: putting the whole file back, as now, is simple but can only undo the newest change. Undo through VS Code's own history can't skip a change either. Remembering each piece of text and following it as the file changes does both.

## Left out

- Variants made by AI and design checks. Impeccable does those.
- A Commit or Push button.
- Aligning several picked elements with each other, or spreading them evenly.
- Choosing a side or light colours for the bar.
- Keeping the list of changes after VS Code restarts.

## How it is checked

Unit tests for following text through edits, undo in any order, and the commit message. Browser tests for the bar, path and each row of the align table, at phone, tablet and desktop widths. By hand in real VS Code: the café demo and copies of the portfolio and the bar POS, with a real Git repository for the message.
