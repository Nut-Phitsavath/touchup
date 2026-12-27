# Touchup

*Formerly Element to Claude.*

Click an element on your localhost page and fix it there. Change its words, a CSS value or a Tailwind class, see it at once, and save it to your code. For anything bigger, type a note: Claude Code gets @-mentions of the exact lines behind the element. No screenshots, no describing which button you mean.

![Centre a button from the bar, change its colour, drag the space between the cards, undo only the colour, then open Source Control with the commit message written, while the CSS file changes beside the page](docs/demo.gif)

## What you need

- VS Code or Cursor, with the [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) extension.
- A dev server on localhost (http or https).

## Use it

Run your dev server (`npm run dev`), then click **Touchup** in the bottom bar. Your site opens with picking on and a bar at the bottom of the page. Click an element and a small box opens beside it.

**Fix it yourself.** No Claude, no tokens:

| In the box | What it does |
| --- | --- |
| **Edit**, or double-click words on the page | Change the words where they stand. Translated words show every language |
| A CSS value | Type, or press ↑ ↓ to step by 1 (Shift 10, Alt 0.1). Colours your stylesheet uses are one click away |
| A Tailwind class | ↑ ↓ goes one step on its scale: `px-4` to `px-5`, `text-lg` to `text-xl`, `bg-red-500` to `bg-red-600` |
| The handles around the element | Drag to change its padding (green), margin (orange), gap (purple) or size (blue) |
| **Enter** | Saves to the file. **Undo** takes it back |
| **Esc** | Puts the page back, then closes the box |

When other elements share the style, they are outlined and you choose: **Save for all 5** or **Only this one**.

**Drag the spacing and size.** A drag fills in a real value for you to save: `padding: 24px` becomes `28px`, and `px-4` becomes `px-5`. Sides that share a number in your code move together. Hold **Alt**, or press **Only left** afterwards, to change just one. **Shift** moves by 10. With **Tab** and the arrow keys you can do the same without a mouse. A hollow handle has no value yet, and dragging it adds one.

**Use the bar.** It stays at the bottom of the page:

| In the bar | What it does |
| --- | --- |
| The path of the picked element | Click any step to pick that element instead |
| The align buttons | Move the element to the left, centre, right, top, middle or bottom of the box it is in. Saved at once |
| **Undo** and **Redo** | Go one change back or forward |
| **Changes** | Lists every change you saved, with its file and line. Undo any one of them and keep the rest |
| **Review in VS Code** | Opens Source Control with a commit message made from your changes. You read it and press Commit |
| **Notes** | Your open notes, and **Send all to Claude** |
| **Tell Claude about this page** | A note about the whole page, with its address, without picking anything |

**Send it to Claude.** Type what should change and press **Enter**. Claude's input gets the lines, your note, and any value you tried but didn't save, ready for you to send.

**Keep it for later.** Press **Shift+Enter** and the note goes to `ui-notes.md` in your project, as a list you can tick off. Open notes show as numbered pins while you pick. **Send all to Claude** has Claude work through the file.

| Keys while picking | |
| --- | --- |
| **Shift+click** | Mark several, up to ten, for one note. Shift+click again takes one back |
| **↑** / **Alt+scroll up** | Pick the parent instead (↓ goes back) |
| **Alt+click** | Open the code: a list of its text, CSS values and class strings, each selected and ready to type over |
| **Alt+Shift+click** | Straight to the list of CSS values |
| **Rest** on translated text | Its key and the other languages show in the label |
| **Esc** / **Alt+Shift+X** | Stop / start picking (or use the **Pick** button) |
| **Alt+Shift+H** | Hide the bar, or show it again |

Text set by a parent component is found where it's written: the "New" on a card badge leads to `tag="New"` in `App.jsx`, not to `{children}` in `Badge.jsx`. When several translations share the same words, the key your code names (`t.cancel`, `t("cancel")`) decides; if none is named, you choose.

## Good to know

- Saving changes your files. Only the value you changed is written, and nothing is when the file changed in the meantime. If the file has unsaved typing, the change is made in the editor and left for you to save.
- Touchup never stages, commits or pushes. A commit message you typed yourself is left as it is.
- **Changes** holds what you saved since the window opened, up to 200 changes. Once committed, a change leaves the list. A change can't be undone when that spot was edited by hand afterwards, and the list says so.
- An align button is off when it would do nothing or would put the element out of line with the ones beside it.
- `ui-notes.md` is only made when you keep a note. Add it to `.gitignore` if you don't want it in git.
- Can't be changed in the box: words worked out while the app runs, such as names from a database; classes written outside the tag, such as shadcn's `buttonVariants`; Sass variables; and CSS in `@container` or `@scope`. A grey handle can't be dragged because its value is `auto`, `calc()` or a variable. A note still works for all of these.
- Tailwind makes the CSS for a class once your code uses it. Most new sizes and colours are previewed anyway; for the others the box says that they show after saving.
- Claude only gets @-mentions of lines in your own files, your note, and the values you tried.
- Notes are pasted into the Claude tab, and copied text is put back afterwards. A copied file or image is lost, so paste it first. With Claude in the side bar, the note waits on the clipboard for you to paste.
- Your site opens on a different port (e.g. `localhost:5300` for 3000). Local storage, and links hardcoded to the old port, don't carry over.
- In Cursor, use this button rather than Cursor's own add-to-chat, which sends to Cursor's chat.
- With several editor windows open, a page belongs to the window you opened it from. Open it from the window that has the project.
- Local folders only for now: remote windows (WSL, SSH, Dev Containers) aren't supported.
- If something goes wrong, the **Touchup** channel in the Output panel shows what happened.

## Supported

| Framework | Click and Alt+click go to |
| --- | --- |
| React 19: Vite, Next.js 15+ with Turbopack (Server and Client Components) | The exact JSX line of the element |
| Next.js with webpack | The line where the component is declared |
| React 18, Vue 3, Svelte 4/5 *(early support, not yet tested on real apps)* | The JSX or template line (Vue: the `.vue` file) |
| Plain HTML, served on localhost | The CSS rule. Values, spacing and align can be changed; words can't yet |

CSS rules are found in plain CSS, Sass and Less files, including Next.js's built CSS. Nested rules count too. Tailwind classes are found in the class strings of the element and of the components around it (tested with Tailwind 4). Inline styles and CSS-in-JS live in the JSX, so the source line already covers them.

## Privacy and safety

- Both local servers listen on 127.0.0.1 only and refuse requests whose Host isn't localhost, which blocks DNS rebinding.
- Only localhost pages can send picks or use the proxy. Requests from any other website get a 403, so your dev server's own cross-site checks keep working.
- A page can't name a file to write to. It can only change places the extension found for an element you clicked, in your own source files.
- Files are read only from your open workspace. The only files read by a path a page names are Next.js build files under `.next`.

## License

MIT. Contributing and development notes: [CONTRIBUTING.md](CONTRIBUTING.md).

*This is an unofficial extension, not affiliated with or endorsed by Anthropic. Claude and Claude Code are trademarks of Anthropic, PBC.*
