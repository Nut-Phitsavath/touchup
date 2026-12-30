# Changelog

## 1.4.2

- The edit window shows long text in full: the boxes wrap and grow as you type, instead of cutting it off on one line.
- Editing a paragraph starts with the caret at its end, so the first key no longer replaces all of it.
- The blue outline of a selected box is no longer cut off on the left.

## 1.4.1

- New icon: a word with a typing cursor.

## 1.4.0

- A control bar at the bottom of the page replaces the single button.
- **Changes** lists everything you saved. Undo any one of them and keep the rest, or go back and forward with **Undo** and **Redo**.
- The path of the picked element is in the bar. Click a step to pick a parent or a child.
- Align an element to the left, centre, right, top, middle or bottom of the box it is in, in CSS or with Tailwind classes.
- **Review in VS Code** opens Source Control with a commit message made from your changes.
- **Tell Claude about this page** sends a note without picking an element.
- Plain HTML sites work too: change words, CSS values and spacing, with undo, and no refresh needed.
- Whole paragraphs can be changed on the page, up to 1500 characters.
- Fixed: with several editor windows open, a click could go to the window of another project, which found no styles and showed no handles.
- New icon.
- After this update, reload every open window.

## 1.3.0

- Drag an element's padding, margin, gap and size on the page. The value in your CSS, or the Tailwind class, follows, and Enter saves it.
- Sides that share a number move together. Alt or **Only left** changes one side, and Shift moves by 10.
- Fixed: elements that a library makes, such as framer-motion's `<motion.div>`, are found on their line in your code, with their classes.
- Fixed: two properties added to the same rule in one save could be written in the wrong order.
- Fixed: after a save or undo, a class such as `ticket` could show up as a value to change.
- Fixed: the outline follows the element when hot reload or a loading image moves it, and the box stays where it is through a save and an undo.

## 1.2.0

- New name: Touchup, formerly Element to Claude. Your install updates as usual. Reload every open window after the update.
- Change words on the page: press Edit or double-click them. Translated words show every language, and each is saved to its own place.
- Change CSS values and add properties, with a live preview, ↑ ↓ steps and your stylesheet's colours. Styles that other elements share are outlined, and you choose all of them or only this one.
- Change Tailwind classes the same way, one step on their scale at a time.
- Saving writes to your files, with Undo in the box and in the editor.
- A value you tried but didn't save goes to Claude with your note.
- Keep notes for later in `ui-notes.md`: pins on the page, a list to tick off, and Send all to Claude.
- Fixed: after an editor restart the browser could show its saved copy of the page, without the picker.
- Fixed: Alt+click could list class strings of other elements when a class was written as a template string.

## 1.1.0

- A click now opens a small box: type what should change and press Enter, and Claude's input gets the lines and your note. Enter alone sends just the lines. Shift+click marks several elements to send together.
- Translated text is found in your translation files, confirmed by the key your code names. Resting on it shows the key and the other languages.
- Alt+click finds text beside an icon, wrapped over lines or written with `&amp;`, and never selects part of a tag or handler name. It says so when the text isn't in the project.
- Alt+click offers Tailwind class strings when no CSS rule of the element's own is found.
- Nested CSS and SCSS rules are found, and commented-out ones are skipped.
- Picking works on disabled buttons, in dialogs, in shadow DOM and on `forwardRef` and `memo` components. Clicking an icon picks its button.
- Next.js 16.4: exact lines work again.
- "Other port…" is always offered, a pick no longer closes your preview tab, and `dist-…` folders are skipped.

## 1.0.1

- The listing now says this is an unofficial extension, not affiliated with Anthropic, and shows the README's shorter layout.

## 1.0.0

- First marketplace release. Tested on React 19 with Vite and on Next.js 16 (Turbopack, Server and Client Components). React 18, Vue and Svelte are early support.
- Security: the proxy refuses requests and live-reload connections from other websites. Before, it passed them on as if they came from the dev server itself, which switched off the dev server's own cross-site checks.
- A source path from outside the workspace no longer opens a different file that happens to have the same name.
- A stale build pointing past the end of an edited file opens the last line instead of showing a misleading error.
- The extension no longer follows redirects when it fetches source maps, and starting the picker again picks up a dev server that switched between http and https.

## 0.12.0

- Alt+click shows one list for every small change: the text first (Enter edits it), then each value of the CSS rule, then the code around the element. With one place to go it opens straight away. Alt+Shift+click stays as a shortcut to the CSS values.

## 0.11.1

- Every jump (Alt+click, Alt+Shift+click, the lists) centres the spot in the editor and flashes it for 1.5 seconds in the theme's find-match colours. The selection stays, so you can type straight away.

## 0.11.0

- Alt+click on text lands where that text is written, selected: `New` in `tag="New"`, or `Add to cart` in the button. Type, save, done, with no chat.
- Alt+Shift+click lists the CSS rule's values and selects the one you pick, ready to type over.
- A pick mentions a call site only when the clicked text was passed in there, so most picks are two mentions instead of three.
- To do this the picker reads the clicked element's text again (up to 120 characters), only to find it in your source. It is still never sent to Claude.

## 0.10.0

- Removed the Include Details setting and its snapshot file. A pick is only @-mentions of lines in your own files, which keeps the chat short. The page's HTML, text and computed styles are no longer collected at all.

## 0.9.2

- A CSS rule that doesn't name the element's own class or id, such as `input, select, button`, is labelled shared in the Alt+click list, since changing it restyles other elements too.

## 0.9.1

- The Alt+click list also offers the CSS rule that styles the element, next to the element and its call sites. Alt+Shift+click still opens the rule directly.

## 0.9.0

- Pick the parent: while hovering, ↑ or Alt+scroll up moves the highlight to the containing element, ↓ or Alt+scroll down goes back. Click or Alt+click then uses that level.

## 0.8.0

- Next.js (Turbopack): exact source lines for Server Components, read from Next's compiled files on disk, and for Client Components, past the React code Next bundles under other names. Before, both fell back to the component-name search.
- Next.js CSS: a rule in the built CSS file is mapped back to `globals.css` (or whichever stylesheet it came from).

## 0.7.0

- Alt+click inside a shared component lists where it is used, so the badge's "New" leads to `tag="New"` in `App.jsx`, not only to `Badge.jsx`. React 19.
- A pick also mentions that outermost call site, so Claude can change an element's text or props straight away.

## 0.6.0

- A pick no longer writes files to your project. It mentions the source line and the CSS rule that styles the element, both files you already have.
- Alt+Shift+click opens the CSS rule behind an element, such as `.over` in `index.css`.
- New setting, Include Details (off by default): also sends the element's HTML, text and final CSS values, from a file in the extension's own storage.

## 0.5.0

- Vue and Svelte: picks name the component file, and Svelte picks the exact template line.
- React 18: Alt+click opens the exact JSX line, not just the component.
- HTTPS dev servers work, including ones with self-signed certificates.
- If the Claude panel can't be reached, the pick is still saved and its @-mention is copied for you to paste.
- Picks older than a week are deleted from `.element-picks/` when the editor starts.
- The status bar button only shows in projects with a `package.json`.
- Faster repeat picks in large projects: source files are read once and kept up to date.
- The picker still loads when another app holds port 5199.

## 0.4.0

- React 19: picks and Alt+click use the exact JSX line, found through React's debug stack and the dev server's source maps.

## 0.3.0

- First public build: pick an element on a localhost page and it becomes an @-mention in the Claude Code panel.
