# Dendro

Dendro turns a Claude Code session file into a readable tree, so a long build can be reviewed afterwards: what Claude did, in what order, and where it went sideways.

Everything happens on your computer. There is no AI and nothing is uploaded: files are parsed in the browser, and the optional local server only reads your sessions on localhost. The only things stored (in `localStorage`) are a short list of recently opened file names and dates, and where you dragged cards on the board for each session (by session id, the last 40).

## Run it on your computer (no picking files)

```bash
npm install
npm start
```

This builds Dendro and opens it at `http://localhost:4317`. The start screen lists every Claude Code session on this computer, newest first, with a filter. Click one to open it with its subagents. A green dot marks sessions Claude is working in right now.

- **Live.** An open session follows the file: new turns appear as Claude writes them, and if the newest card was on screen the board glides on to the next one. The header shows **Live**.
- **Links.** The address holds the session (`?s=<project>/<id>`), so a refresh or a bookmark reopens it.
- **From the terminal.** `node bin/dendro.mjs open` opens your newest session, and `node bin/dendro.mjs open <file.jsonl>` opens a specific one. Both start the server in the background if it isn't running. `npm link` once gives you a global `dendro` command instead.
- **Open from Claude Code.** `node bin/dendro.mjs hook` prints a `Stop` hook for `~/.claude/settings.json`. When Claude finishes a turn, the session opens in Dendro, once per session (close the tab and it stays closed). If Dendro is already open on another session, it offers to switch with a notice instead of jumping.
- **Where it looks.** Claude Code's own folder (`~/.claude/projects`, or `$CLAUDE_CONFIG_DIR/projects`), any other `~/.claude*` config folder, and the Claude desktop app's folder (`~/Library/Application Support/Claude` on a Mac), searched for `projects` folders of sessions. When sessions come from more than one place, each row says which.
- **Missing sessions.** `npm run doctor` lists the folders found, how many sessions each holds and how far back they go. Two things it can't fix: Claude Code deletes sessions older than 30 days unless you raise `cleanupPeriodDays` in `~/.claude/settings.json`, and cloud sessions (claude.ai/code, or cloud sessions in the desktop app) are never saved on your computer. To read a cloud session, run `claude --teleport` in a checkout of its repo and pick it.
- **Options.** `--port <n>` (or `DENDRO_PORT`), `--root <dir>` (another folder of sessions to read; repeat for several), `--no-open`.

The server listens on `127.0.0.1` only, refuses requests addressed to any other host name, never writes anything, and serves only session transcripts and their subagent files.

## Or pick files

1. Find a session: `~/.claude/projects/<project>/<session-id>.jsonl`. If the session used subagents, they are in `~/.claude/projects/<project>/<session-id>/subagents/agent-*.jsonl`.
2. Open Dendro and choose the files (the Files app on a phone), or drop the files or the whole session folder onto the page on a desktop. Pick the main file and its subagent files together.
3. Read the spine. Each card is one of your turns, kept short: a tile for what it mostly did (edits, commands, reads or a subagent), the first line of your message, the opening of Claude's last reply, any images, a bar for how full the context got and its status (Done, Check or Failed). The session card at the start shows what was opened, its images, its size and its flags.
4. Press **Next flag** (or `F`, `Shift+F` to go back) to step through every flagged card, including those inside branches.
5. Tap a card for the full turn (on a desktop it grows into a modal, with the turn on the left and its facts on the right): your message and images, Claude's replies, and each tool call as a row that opens to its input and output. Edits show as red and green diffs.
6. Search (`/`) across your messages, Claude's replies, file names and commands, or open **Files** to see every file Claude changed with the turns that changed it (files changed in 5 or more turns are marked).
7. In a turn, runs of reads fold into one row, failures Claude never fixed open by themselves, filter chips show only edits, commands, reads or failures, and clicking a flag scrolls to its call. Arriving from **Next flag** with the panel open goes straight to the flagged call.
8. Tap any thumbnail, or the image button in the header (`I`), to see the session's images. The viewer steps through every image in the session in order (arrows or swipe) and links back to the turn that made each one.

| | Phone | Desktop |
|---|---|---|
| Spine | Vertical scroll, branch lanes indented under their card | A horizontal spine on a canvas that runs through the middle of every card on curved connectors, each turn's time above its card, branches forking from the spine into lanes below their turn |
| Navigation | Scroll; the rail on the right edge | Drag or scroll to pan in any direction (a mouse wheel pans along the spine, `Shift` + wheel up and down), pinch or `Ctrl` + wheel to zoom; drag a card to move it (and its branches), and it stays there next time you open the session; **Reset layout** puts everything back. Opens with the spine centred on the screen; the rail along the bottom |
| Detail | Bottom sheet | The card opens into a modal; images open as a gallery of thumbnails in a modal, files in a side panel |

Dendro is built desktop-first and dark by default; the phone layout is for a quick look.

The rail has one tick per turn, with flagged turns in red or amber and the visible range shaded. Tap it to glide to a turn, or press and drag to scrub.

Keys: `J` / `K` or arrows for next and previous turn, `F` for the next flag, `O` to open files, `Esc` to close the detail.

## How a session is read

- **Turns.** The main line is every non-sidechain entry in file order. A new card starts at each real user prompt (not tool results, meta messages, command output or caveats). Slash commands show as `/command args`.
- **Rewinds.** When you edit an earlier message or restore a checkpoint, Claude Code keeps the old branch in the file. Dendro finds prompts that are not ancestors of the session's last message but fork off that ancestry, and hangs them (with everything after them) as a dashed side branch off the turn that replaced them.
- **Subagents.** Sidechain entries, from the main file or from separate `agent-*.jsonl` files, are grouped by agent and hung off the Task or Agent call that started them (matched by agent id, then by prompt, then by time).
- **Images.** Images you attached, screenshots Claude opened (a Read of a PNG, or a screenshot tool's output), images any tool returned, and SVGs Claude wrote. They show as thumbnails on the card, as a strip at the top of the turn, on the tool row that made them, and in the gallery.
- **Images not in the file.** A screenshot Claude saved to disk but never opened isn't stored in the session. Dendro lists image file names that appear in Claude's commands and tool inputs but nowhere as an image. Add those files (pick them, or drop them with the session) and Dendro matches them by file name. They are shown from memory and never stored.
- **Rewinds.** Drawn from the turn they forked off, named by the turn that replaced them, with your old and new message compared word by word. Their edits are listed, since they stay on disk unless you restored code when you rewound.
- **Parallel runs.** When the same session was resumed twice at once, the two lines interleave in the file; Dendro labels that "Parallel run" rather than a rewind.
- **Nested subagents.** A subagent's own subagents nest inside its lane. `agent-<id>.meta.json` files, when picked, name subagents that can't be matched to a call.
- **Other sessions.** Sessions in the picked files that share no history are listed on the session card and open with one click, so a whole project folder can be dropped in.
- **On the spine.** Gaps of 5 minutes or more ("2 h later", or the date) and context compactions (with trigger and size) are marked between cards, and each card has a small bar for how full the context was. The rail can space its ticks by time (the clock at its foot) so stalls show as gaps.
- **Forks.** Sessions made with `--fork-session`, `/branch` or `/fork` copy the history into a new session. Pick both files and Dendro matches the shared history (by message id, or by type, time and content when the copy got new ids) and draws the other session as a blue lane off the turn where they parted. **Follow this line** on the lane, or the line list on the session card, makes that session the main spine. Sessions that share no history are left out with a note.
- **Messages not from you.** A background agent reporting back or a task finishing arrives as a queued message; these show as notes inside the turn, not as new turns.
- **Red flags.** A failed tool call Claude never fixed later in the same turn, three failures in a row (even if it got there in the end), and API or system errors.
- **Retries.** A call that failed and then worked later in the turn (the same command, or an edit to the same file) is normal work: it shows as a grey "1 retry" pill, not a flag.
- **Amber flags.** Interrupted turns, tool calls you stopped or rejected, any file edited 3 or more times in one turn, and turns your next message pushed back on ("no", "revert that", "still broken", "that's not what I asked").

To move a session to a phone, the start screen has a command that zips the newest session of the current project with its subagents; pick the .zip on the phone.

Not supported: claude.ai conversation exports.

## Develop

```bash
npm install
npm run dev      # local dev server, with the local bridge so your sessions are listed
npm run build    # type check, then a single self-contained dist/index.html
npm start        # build, then serve it with the local bridge at localhost:4317
```

The build inlines all code and styles into one HTML file, so `dist/index.html` can be opened from disk, sent to a phone, or hosted anywhere static. The only network request is the Host Grotesk font from Google Fonts, with a system font fallback.

`Open a sample session` on the start screen loads a made-up habit-tracker build (`src/lib/sample.ts`) that exercises every feature: failed commands, an interrupted turn, repeated edits, two subagents in their own file, a rewound prompt, a pasted screenshot, screenshots Claude takes and opens, an SVG icon it writes, one screenshot it saves without opening, a turn you push back on, and a fork made a day later in its own file.

### Layout

```
src/lib/parse.ts        .jsonl entries to turns, branches, flags and totals
src/lib/diff.ts         line diffs for edits without a stored patch
src/lib/sample.ts       the sample session, in the real file format
src/lib/recent.ts       the recent-files list (names and dates only)
src/lib/bridge.ts       talking to the local bridge: list, read and follow sessions on this computer
server/bridge.mjs       the local bridge: a read-only API over ~/.claude/projects (used by bin/ and the dev server)
bin/dendro.mjs          the dendro command: serve, open a session, print the Claude Code hook
src/components/App.tsx  loading, selection, flags, keys, header
src/components/Views.tsx  the phone spine and the desktop board (pan and zoom)
src/components/Cards.tsx  turn cards, branch lanes, the session card
src/components/Rail.tsx   the minimap rail
src/components/Detail.tsx the sheet / side panel with tool rows and diffs
src/components/Gallery.tsx  image strips, the gallery and the full-screen viewer
src/styles/             tokens (light and dark) and the stylesheet
```

## Design

The look started from the uberdesigner **Atelier Agents** template (a dark AI agent node board) and was adapted to this brief: its card surfaces, hairline insets, tinted icon tiles, status pills, dot grid and panel layout are kept; its fixed 1440 × 1080 stage, scripted demo, photos and monospace type are dropped for a responsive spine, light and dark themes, a 6 px radius, denser cards, Host Grotesk only (system monospace appears only inside code and diffs), a muted blue accent for the spine and selection, and 150 ms fades and slides.
