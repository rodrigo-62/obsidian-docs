# Manual testing checklist

Claude can't see Obsidian's UI, so these are the by-hand checks. Each step says what you should see. Tick them off, and note anything wrong next to the step.

## Setup (once)

1. `cd` into the repo and run `nix develop`, then `npm install`.
2. Run `npm run dev`, and leave it running (it rebuilds into `test-vault/.obsidian/plugins/folio/`).
3. In Obsidian: *Open another vault → Open folder as vault →* choose `test-vault/` **inside this repo**.
4. If asked, choose **Trust author and enable plugins** (or Settings → Community plugins → turn off Restricted mode). Make sure **Folio** and **Hot Reload** are both on.
5. Optional: open the developer console (Ctrl+Shift+I). You should see `[folio] loaded` and no red errors.
6. If you mess up the notes: run `npm run vault:reset` (this only rewrites the sample notes).

## Phase 0: setup

- [ ] The vault opens and shows *Start here*, with a table linking 7 notes.
- [ ] Settings → Community plugins lists Folio 0.1.0 as enabled.

## Phase 2: comment core

No UI yet. This phase is covered by unit tests (`npm test`). Nothing to check by hand.

## Phase 3: copy for LLM

Open *Essays/Sample essay*. Paste results into any text editor to check them.

- [ ] A clipboard icon appears in the note's header (top-right). Click it. A notice says **"Copied: 6xx words, 6 threads (1 resolved omitted)"**.
- [ ] The pasted text starts with `<document title="Sample essay">` and a `<notation>` block. The headings read `# ⟦c1⟧A Short History of Lighthouses:⟦/c1⟧ Light at the Edge of the Map`.
- [ ] No `<!--`, no `folio` keys and no "Check the opening date against the harbour records" (private comment) appear in the paste.
- [ ] `<footnotes>` lists `[^1]`, `[^2]` (the inline one about whale oil) and `[^3]`, in that order.
- [ ] In `<comments>`, thread c2 has 4 comments; `c2.3` has `reply-to="c2.1"` and `c2.4` has `reply-to="c2.2"`. Dates are in your local time.
- [ ] Command palette → **Folio: Copy for LLM including resolved comments**. Now 7 threads, and the "every few hours … Find a source" thread has `status="resolved"`.
- [ ] Select a sentence → right-click → **Copy selection for LLM**. Only threads touching the selection are included, and the notation says it's an excerpt.
- [ ] Command palette → **Folio: Copy for LLM (choose options)…**. A modal with Content / Selection / Resolved / Embeds / Private options appears, and **Copy** works.
- [ ] Open *Footnotes and embeds* → Copy for LLM. The paste contains `<embed source="Embedded note">` with that note's text (no `<!--c:` markers), `<embed source="Embedded note#Second section">`, and `[image: diagram.png — A small test diagram]`.
- [ ] **Ctrl+Alt+C** (default hotkey) also copies.
- [ ] Settings → Folio → turn off *Header buttons*. The clipboard icon disappears from open notes.

## Phase 4: editor integration

Use *Comments without doc mode* and *Overlapping comments*, in Live Preview unless stated otherwise.

- [ ] No `<!--c:…-->` markers and no `<!--folio:threads` block are visible anywhere, in Live Preview **and** Source mode (toggle with Ctrl+E). The note ends after its last paragraph (plus one empty line).
- [ ] Commented text has a soft yellow highlight. In *Overlapping comments*, the middle clause of "Overlap" (in both ranges) is visibly darker, and so is the nested inner phrase.
- [ ] The `html` code block and the inline code in "Code is ignored" show their `<!--c:zz99-->` text literally, with no highlight.
- [ ] Click inside highlighted text. That highlight gets stronger with an underline (it is now "active"). Click plain text and it goes back to normal.
- [ ] Arrow keys move over the hidden markers without getting "stuck" (one key press per visible character).
- [ ] Put the cursor at the end of a highlighted word and type `xyz`. The new text is **not** highlighted. Same at the start of a highlight.
- [ ] Put the cursor right after the start of a highlight (visually at its first letter) and press Backspace. The character *before* the highlight is deleted, and the highlight stays intact.
- [ ] Select a phrase that starts before a highlight and ends inside it, then press Delete. The highlight shrinks but survives.
- [ ] Select exactly a whole highlighted phrase and delete it. The highlight disappears. Ctrl+Z brings back the text *and* its highlight.
- [ ] Select some text that includes a highlight and press Ctrl+C. Paste into another app: no `<!--` markers.
- [ ] Ctrl+A then Delete in a test note. The text is gone. Switch to Source mode: still no thread block visible. Ctrl+Z restores everything.
- [ ] Press Ctrl+End and type a letter. It appears at the end of the visible text, not after a hidden block.
- [ ] In *Plain note*, select a word and press **Ctrl+Alt+M** (or right-click → *Add comment*, or the speech-bubble header button). A modal opens with the quote and a focused text box. Type something and press **Ctrl+Enter**: the word is now highlighted. (Phase 5 replaces the modal with a margin card.)
- [ ] Start a comment, then press Esc in the modal. Nothing changes in the note (check Source mode).
- [ ] Select text inside a code block and press Ctrl+Alt+M. A notice says comments can't start or end inside a code block.
- [ ] Command palette → **Folio: Repair comment markers in this note** in *Overlapping comments*. The notice reports 1 removed marker (the lone `lone` start marker).

## Phase 5: margin cards

Make the Obsidian window wide (≥ 1100 px editor pane). Open *Essays/Sample essay* in Live Preview.

- [ ] Comment cards appear in a column **to the right of the text**, each roughly level with its highlighted text. The text column moves a little to the left to make room. Cards never overlap.
- [ ] Scroll: the cards scroll together with the text, without lagging or jumping.
- [ ] Hover a card: its highlight in the text gets stronger. Move away and it softens.
- [ ] Click a card: its text is selected, the card gets a shadow and a coloured border and expands to show all comments plus a "Reply…" box. Cards above it shift up and cards below shift down, so the active card stays level with its text.
- [ ] Click inside highlighted text in the editor: the matching card becomes active.
- [ ] The "Light and Distance" card, when inactive, shows the first comment, "2 more replies" and the last reply. When active, it shows all 4. The third comment shows a chip **↳ re: "One idea: start with a ship…"** (on the 4th comment). Click the chip and the first comment flashes.
- [ ] In that card, the second comment's `---` lines render as horizontal separators (not as a heading), and `**Check**` in the 4th comment is bold.
- [ ] Type a reply and press Ctrl+Enter. It appears at the bottom of the card. In Source mode, the JSON at the end has a new line with `"parent": "a4"` (the last comment).
- [ ] Hover a reply and click its ↩ icon. The reply box says "Replying to …". Send, and the new reply shows a ↳ re: chip if it isn't directly below its parent.
- [ ] Hover a reply and use ✎ to edit it. Save with Ctrl+Enter, and "(edited)" appears. Use 🗑 to delete it; it disappears, and Ctrl+Z in the editor brings it back.
- [ ] Click ✓ on a card. The card disappears and its highlight goes away. Command palette → **Folio: Toggle show resolved comments**: it comes back greyed with a "Resolved" badge and a ↺ button. Click ↺ to re-open it.
- [ ] ⋯ → **Delete thread** asks for confirmation, then removes the card, the highlight and the markers (check in Source mode).
- [ ] Select new text and press Ctrl+Alt+M. A "New comment" card appears in the margin level with the selection, with the cursor in it. Esc cancels and nothing is left behind. Again, type and Ctrl+Enter: the new card is active.
- [ ] Start a new comment, then click back into the text without typing. The empty draft disappears.
- [ ] *Overlapping comments*: a **Detached comments (2)** header with dashed cards for "dt5k" and "lone" appears below the end of the text (scroll down).
- [ ] Make the pane narrow (split the window or shrink it). The margin disappears and a **💬 N** pill appears top-right. Click it: the **Comments** sidebar opens on the right, listing the threads in document order with quotes. Clicking a sidebar card selects its text. Ctrl+Alt+M now opens the modal.
- [ ] Command palette → **Folio: Open comments sidebar** works in wide panes too. It follows the note you switch to.
- [ ] *Performance — very long note*: scrolling and typing stay smooth with 100 cards in the margin.
- [ ] Open the same note in two panes side by side (wide window). Both show cards. Replying in one pane updates the other.

## Phase 6: tree view, navigation, reading view

- [ ] In *Essays/Sample essay*, activate the "Light and Distance" card and click the branch icon in its header. Replies indent under the comment they answer (a2 and a3 under a1, a4 under a2). Click ▾ next to a comment to collapse its branch ("▸ 1 reply"). Click the list icon to go back to time order.
- [ ] Settings → Folio → *Thread display: Tree*. New cards (e.g. after reopening the note) start in tree view.
- [ ] Put the cursor at the top of the essay and press **Ctrl+Alt+.** repeatedly. Each press selects the next comment's text and activates its card, wrapping to the first after the last. **Ctrl+Alt+,** goes backwards.
- [ ] With a card active, run **Folio: Reply to the active comment**. The cursor jumps into that card's reply box.
- [ ] Switch the essay to **Reading view** (Ctrl+E or the book icon). Commented passages are highlighted (not the resolved one). The list item, blockquote and heading comments keep their formatting, and no raw `<!--` text appears anywhere.
- [ ] Click a highlight in Reading view. The Comments sidebar opens with that thread active, and you can reply from there. The reading view refreshes with the reply saved.
- [ ] Settings → Folio → change *Margin width* (e.g. to 400). The margin in an open note widens right away.

## Phase 1: doc mode and page appearance

- [ ] Open *Essays/Sample essay* (doc mode, light, Liberation Serif 13 pt). The note shows as a **white page with a soft shadow on a grey background**, centred, with a slim **toolbar** at the top: zoom 100%, font, `− 13 +`, width 42 em, a sun icon, then comment buttons and a **Copy for LLM** button.
- [ ] *Plain note* (no doc mode) looks completely normal and has no toolbar.
- [ ] Zoom dropdown → 150%. Text **and** page width grow together, and the margin cards move with the text and stay aligned. Run `cat` on the file (or check Source mode): the frontmatter has `folio-zoom: 150`.
- [ ] Hold **Ctrl+Alt** and scroll over the page. Zoom steps up and down smoothly, and the frontmatter updates shortly after you stop.
- [ ] Font size − / +: the text shrinks or grows by 1 pt. Click the number to type a size.
- [ ] Font dropdown: fonts you don't have are marked "(not installed)". Pick one you have (e.g. Liberation Serif); the page font changes. Pick *Custom font name…* and type a name.
- [ ] Width dropdown → 30 em: the page gets narrower. *Custom…* lets you type a width.
- [ ] Theme button: sun (paper light) → moon (paper dark): **only this page** goes dark while the sidebar, header and other panes keep the app theme. Next click → monitor icon: follows the app again. Highlights stay readable in both.
- [ ] Open *Overlapping comments* (dark page) side by side with the essay (light page). **Two panes with different notes look different.**
- [ ] Open the essay in **two panes**. Change the zoom in one: the other pane updates to the same zoom.
- [ ] Command palette → **Folio: Toggle doc mode for this note** on *Plain note*. It becomes a page with a toolbar, and `folio: true` appears in its properties. Run it again: back to normal, and the toolbar, background and fonts are all gone.
- [ ] Commands **Zoom in / Zoom out / Reset zoom (doc mode)** work and are greyed out for notes without doc mode.
- [ ] Switch a doc-mode note to Reading view. It still looks like a page with the same font and width.
- [ ] Disable the Folio plugin (Settings → Community plugins). All pages, toolbars, margins and header buttons disappear without reloading. Enable it again and they come back.

## Feedback round 1

- [ ] In a comment or reply box, **Ctrl+Enter** sends (no click needed). It does **not** toggle a checkbox in the note. **Esc** cancels, and so does the Cancel button; either way the box is cleared and loses focus.
- [ ] The idle "Reply…" box is a single line with the placeholder vertically centred and no scrollbar.
- [ ] Type a plain reply in a thread that already has replies. It shows **no** "↳ re:" chip. In tree view it sits one level under the first comment (no staircase). Use a reply's ↩ button and send: that reply shows a chip in flat view and nests under its target in tree view.
- [ ] Click a "↳ re:" chip. The referenced comment flashes briefly and **stays visible** (also in a dark theme).
- [ ] In tree view, ▾/▸ sits at the right end of the comment's date line. There is no empty line with a lone arrow.
- [ ] Select text in the middle of a long note and press Ctrl+Alt+M. The page does **not** jump; the selection and the new comment card stay in view.
- [ ] Put the cursor just before or just after a highlight (at its edge): the card does not activate. Move one character inside: it activates.
- [ ] **Comments sidebar** button (toolbar or command): the sidebar lists the note's comments, with quotes. Switch notes: it follows. If it is ever blank, it should now show a message; tell me what it says.
- [ ] The toolbar's main button reads **Copy**. The right-click editor menu still says "Copy for LLM".
- [ ] **Ctrl+Alt+F** in a sentence inserts `[^n]` (next number) and moves the cursor to a new `[^n]: ` line at the end of the text (before the comments). Type the footnote and press Ctrl+Alt+F: back to just after `[^n]` in the sentence. Press again: back to the footnote. Check in Source mode that the definition is not inside the hidden comment block.
- [ ] Toolbar theme button cycles monitor → sun → **coffee (sepia)** → moon. Sepia gives a warm paper page with dark-brown text.
- [ ] Settings → Folio → **Page theme: Paper light / Sepia / Paper dark** sliders (page brightness, text brightness, surround contrast, warmth) change open pages live. The ↺ button resets a theme.
- [ ] In the light theme, the area around the page is clearly greyer than the page, and the page has a thin border.
- [ ] The font dropdown's list uses a larger font.

## Feedback round 2

- [ ] Toolbar → Comments sidebar (or the command). The sidebar lists the note's threads with quotes. Clicking a card selects its text.
- [ ] Activate a card, then click the grey area around the page (or empty space between cards). The card is no longer active.
- [ ] Command palette → **Folio: Create new doc**, or right-click a folder → **New doc**, or the ribbon's document icon. "Untitled doc" opens with the page look and the toolbar, title ready to rename.

## Feedback round 3

- [ ] In a doc, at the end of a paragraph press Enter. The caret on the new empty line is about as tall as the text (not twice as tall), and the line spacing looks unchanged.
- [ ] Toolbar **Aa** dropdown (next to the comment buttons): pick 16. All comment cards (margin and sidebar) get bigger text. Also under Settings → Folio → Comment text size.
- [ ] Send a long reply. The empty "Reply…" box afterwards is back to one line.
- [ ] Click once into a highlighted word from somewhere else (e.g. from a card or another paragraph). Its card activates. Drag-select from plain text into a highlight: the card does **not** activate.
- [ ] In a note with many comments, click a highlight far down. Its card is exactly level with the text; earlier cards move up (some may go off screen). Start a new comment there: the "New comment" card is level with the selection, and typing a long comment pushes the next cards down without covering them.
- [ ] Double-click (or right-click) a comment in a card. A menu offers Reply to this comment, Edit, Copy text, Go to the commented text, Resolve, and Delete.
- [ ] The active card stands out: page-coloured, shadow, soft outline, shifted slightly towards the text. Inactive cards are flat and tinted.
- [ ] **Ctrl+Alt+↓ / Ctrl+Alt+↑** jump to the next or previous heading. (If nothing happens, your desktop may be taking these keys; rebind under Settings → Hotkeys → "Folio: Go to next heading".)

## Feedback round 4

- [ ] Change the toolbar **Aa** size: the comment cards change at once, without hovering.
- [ ] Comment text looks as sharp as the page text.
- [ ] Light or sepia page in a dark app: the toolbar dropdown arrows (zoom, font, width, Aa) are dark.
- [ ] The active card steps only slightly towards the page. In dark mode its outline is a soft pastel gold.
- [ ] `npm run update-vaults` updates `/home/parrhasius/vault` (with Hot Reload there it reloads by itself; otherwise toggle Folio off and on).

## Rename to Docs (F5)

- [ ] Restart Obsidian on the test vault. Settings → Community plugins lists **Docs** (not Folio), enabled, with your settings kept (e.g. comment size). Commands read "Docs: …".
- [ ] The test notes (still in the old Folio format) look and work as before: page, toolbar, comments.
- [ ] Command palette → **Docs: Upgrade notes from the old Folio format**. A notice reports how many notes were upgraded; the notes' properties now say `docs`, `docs-zoom`, …
- [ ] Your other vault: `npm run update-vaults`, then restart Obsidian there. "Docs" is enabled in place of "Folio" with your settings, the old Folio plugin is gone, and your notes work. Run the upgrade command there too, whenever you like.

## Publishing preparation (F6)

- [ ] Hotkeys: in your vaults, Ctrl+Alt+M / C / F / . / , / ↓ / ↑ still work after `npm run update-vaults` (the script adds them where you had none). In the test vault they come from `.obsidian/hotkeys.json`.
- [ ] A comment whose text starts with a `---` line shows all its text, with a separator line at the top.
- [ ] Tree view: the first comment has no ▾ and no empty line above its text.

## Search scopes (F8)

- [ ] Sample essay, Ctrl+F, search **keeper**: the count is 5, and every step (Enter / arrows) highlights a visible word. Search **Agreed** (only in a comment) or **resolved**: no match.
- [ ] Ctrl+F → replace **false** with **true**, Replace All: resolved threads stay resolved (comments unchanged). Replace a word that is in both the text and comments: only the text changes.
- [ ] Comments sidebar: type **ship** in *Search comments*. Only "Light and Distance" is listed, with "ship" highlighted. Enter / Shift+Enter step through the matching threads and select their text; Esc clears.
- [ ] Search **Find** with *Show resolved* off: "No comments match" plus "1 more in resolved threads"; clicking that shows it.
- [ ] Select a word in the note, run **Docs: Search comments**: the sidebar opens with that word searched.

## Comment box, search, priority, menus (F9)

- [ ] In a reply or new comment, select a word and press **Ctrl+B**: the word gets `**` in the comment; the note doesn't change. Ctrl+Z undoes it. Ctrl+I and Ctrl+K work the same way.
- [ ] Comment search: search a word that is deep in a long comment and press Enter. The match is highlighted in orange and scrolled into view in the sidebar and in the margin card. The count reads "1 / N in M threads".
- [ ] New comment: the box has a "⚑ Normal" chip; choose **Critical**, save. The card shows a red "Critical" badge and a red left edge. Right-click a comment → "High priority": an orange badge and edge. "Normal priority" removes them (and the `priority` field from the note).
- [ ] An older note without priorities looks and works as before.
- [ ] Right-click a comment three times in different places: only one menu is open.

## Export to Google Docs (F10)

- [ ] Sample essay: run **Docs: Export to Google Docs…** (also in the toolbar and the editor's right-click menu), export, and save. Upload the file to Google Drive and open it. Headings, list, quote and footnotes look right, and the comments are on the right text.
- [ ] In Google Docs, check whether replies are grouped under their comment ("Light and Distance" has four comments).
- [ ] Export again with *Include comments* off: the document has no comments.
- [ ] "Footnotes and embeds": the diagram and the embedded note are in the document.
