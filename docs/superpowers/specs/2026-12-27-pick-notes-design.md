# Notes, several picks, and clearer results: design

Approved in chat 2026-12-27 ("do all"). Look: the picker's existing dark DevTools style.

## Click, note, send

- A click marks the element and opens a small box beside it, ready to type. Enter sends, with or without a note. Esc drops everything.
- Shift+click marks more elements, numbered on the page and in the box. Click a number in the box, or Shift+click the element again, to remove it. One Enter sends them all with one note. At most 10.
- A failed send keeps the box and the note.
- Inside a dialog the box moves into that dialog: a modal dialog makes everything outside it unusable, and focus-trapping dialogs (Radix, shadcn) pull focus back.

Claude Code lets another extension add only file mentions to an open chat, so the note goes in with VS Code's Paste command, and the clipboard's text is put back. It is pasted only when a Claude tab is the active tab, so it can't land in a source file. Otherwise (Claude in the side bar) the note stays on the clipboard and a message says to paste it.

| Rejected | Why |
|---|---|
| Claude Code's "open with prompt" link | Opens a new chat for every pick |
| Send at once, add a note afterwards | Sending moves the focus to Claude, away from the box |

## Smaller ones

- **Icon in a button or link:** hovering or clicking the `<svg>` picks the button. ↓ goes to the icon.
- **Text not found:** the Alt+click list says so, instead of leaving the text out.
- **Class names:** when no rule of the element's own is found (Tailwind), the list offers the class strings in the code that end up on the element, selected when chosen. Also at the call site: `<Button className="h-12">`.
- **Translation on hover:** resting on translated text shows its key and other languages in the label, when one key is certain.

## Limits

An image on the clipboard isn't put back after a note, only text is.
