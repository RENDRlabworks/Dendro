#!/usr/bin/env node
/** dendro: run Dendro on this computer with your Claude Code sessions one click away.
 *
 *    dendro                 start Dendro at http://localhost:4317 and open it
 *    dendro open [file]     open a session (the newest one if no file is given)
 *    dendro open --hook     for a Claude Code hook: reads the hook's JSON on stdin
 *    dendro hook            print the hook to add to ~/.claude/settings.json
 *    dendro doctor          show where sessions were found, and why some might be missing
 *
 *  Options: --port <n> (or DENDRO_PORT), --root <dir> (another folder of sessions to read; repeat for several), --no-open */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createBridge, keyOf, rootLabel, sendFile } from "../server/bridge.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const APP = join(here, "..", "dist", "index.html");
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const opt = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const PORT = Number(opt("port") ?? process.env.DENDRO_PORT ?? 4317);
/** --root, as many times as given: folders to read on top of the ones Dendro finds itself */
const ROOTS = argv.flatMap((a, i) => (argv[i - 1] === "--root" ? [resolve(a)] : []));
const BASE = `http://localhost:${PORT}`;
const cmd = argv.find((a, i) => !a.startsWith("--") && !["--port", "--root"].includes(argv[i - 1])) ?? "serve";
const rest = argv.filter((a, i) => a !== cmd && !a.startsWith("--") && !["--port", "--root"].includes(argv[i - 1]));

function openBrowser(url) {
  const [bin, args] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  try {
    spawn(bin, args, { stdio: "ignore", detached: true }).on("error", () => console.log(`Open ${url}`)).unref();
  } catch {
    console.log(`Open ${url}`);
  }
}

async function ping() {
  try {
    const r = await fetch(`${BASE}/api/ping`, { signal: AbortSignal.timeout(800) });
    return r.ok && (await r.json()).dendro ? true : "other";
  } catch {
    return false;
  }
}

function serve({ quiet = false } = {}) {
  if (!existsSync(APP)) {
    console.error(`Dendro isn't built yet. Run "npm run build" in ${resolve(here, "..")} first.`);
    process.exit(1);
  }
  const bridge = createBridge({ roots: ROOTS });
  const server = createServer((req, res) =>
    bridge.handle(req, res, () => {
      const path = new URL(req.url ?? "/", BASE).pathname;
      if (req.method !== "GET" || (path !== "/" && path !== "/index.html")) {
        res.writeHead(404).end();
        return;
      }
      sendFile(res, APP, "text/html; charset=utf-8");
    }),
  );
  server.on("error", (e) => {
    console.error(e.code === "EADDRINUSE" ? `Port ${PORT} is in use. Try --port <another>.` : String(e));
    process.exit(1);
  });
  /* localhost only: the sessions never leave this computer */
  server.listen(PORT, "127.0.0.1", async () => {
    if (quiet) return;
    console.log(`Dendro is running at ${BASE}`);
    for (const r of await bridge.getRoots()) console.log(`Reading sessions from ${r}`);
    console.log("Press Ctrl+C to stop.");
    if (!flag("no-open")) openBrowser(BASE);
  });
}

/** Starts the server in the background (for `dendro open` and the hook) and waits for it to answer */
async function ensureServer() {
  const up = await ping();
  if (up === true) return true;
  if (up === "other") throw new Error(`Something else is using port ${PORT}. Set DENDRO_PORT to another port.`);
  const args = [fileURLToPath(import.meta.url), "serve", "--quiet", "--no-open", "--port", String(PORT), ...ROOTS.flatMap((r) => ["--root", r])];
  spawn(process.execPath, args, { stdio: "ignore", detached: true }).unref();
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if ((await ping()) === true) return true;
  }
  throw new Error("Dendro's server didn't start.");
}

async function readStdin() {
  if (process.stdin.isTTY) return "";
  let s = "";
  for await (const c of process.stdin) s += c;
  return s;
}

async function openSession() {
  const hook = flag("hook");
  let key;
  if (hook) {
    const input = JSON.parse((await readStdin()) || "{}");
    if (!input.transcript_path) return;
    key = keyOf(input.transcript_path);
  } else if (rest[0]) {
    key = rest[0].endsWith(".jsonl") ? keyOf(resolve(rest[0])) : rest[0];
  }
  await ensureServer();
  if (!key) {
    const { sessions } = await (await fetch(`${BASE}/api/sessions`)).json();
    if (!sessions.length) throw new Error("No sessions found on this computer. Try: dendro doctor");
    key = sessions[0].key;
  }
  const r = await fetch(`${BASE}/api/open`, { method: "POST", body: JSON.stringify({ key, hook }) });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error ?? "Couldn't open that session.");
  if (body.openBrowser) openBrowser(`${BASE}/?s=${encodeURIComponent(key)}`);
  else if (!hook) console.log(`Opened in the Dendro tab that's already open.`);
}

function printHook() {
  const me = fileURLToPath(import.meta.url);
  const command = `node "${me}" open --hook${PORT !== 4317 ? ` --port ${PORT}` : ""}`;
  console.log(`Add this to ~/.claude/settings.json (merge it into any "hooks" you already have):\n`);
  console.log(JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command, timeout: 10 }] }] } }, null, 2));
  console.log(`\nWhen Claude finishes a turn, the session opens in Dendro (once; close the tab and it stays closed).`);
  console.log(`A Dendro tab that's already open follows the session live, or offers to switch to it.`);
}

/** Where sessions were found, how many, how far back they go, and what can make them go missing */
async function doctor() {
  const bridge = createBridge({ roots: ROOTS });
  const roots = await bridge.getRoots();
  const { sessions, skipped } = await bridge.list();
  bridge.close();
  const day = (iso) => new Date(iso).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
  console.log("Folders of sessions:");
  const line = (name, mine) => {
    const range = mine.length ? `, ${day(mine[mine.length - 1].mtime)} to ${day(mine[0].mtime)}` : "";
    console.log(`  ${name}\n    ${mine.length} session${mine.length === 1 ? "" : "s"}${range}`);
  };
  /* Cowork keeps one folder per task: count them together */
  const cowork = roots.filter((r) => rootLabel(r) === "Cowork");
  for (const r of roots) if (!cowork.includes(r)) line(r, sessions.filter((x) => x.root === r));
  if (cowork.length) line(`Cowork (${cowork.length} task folder${cowork.length === 1 ? "" : "s"} in the desktop app)`, sessions.filter((x) => cowork.includes(x.root)));
  if (skipped) console.log(`  (${skipped} files with no messages, left by resumes, are not listed)`);
  const cfg = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  let days = 30;
  try {
    const v = JSON.parse(readFileSync(join(cfg, "settings.json"), "utf8")).cleanupPeriodDays;
    if (typeof v === "number") days = v;
  } catch {
    /* no settings file: Claude Code's default applies */
  }
  console.log(`\nClaude Code deletes sessions older than ${days} days (cleanupPeriodDays in ${join(cfg, "settings.json")}).`);
  if (days <= 30) console.log(`  To keep them longer, add "cleanupPeriodDays": 365 to that file. Sessions already deleted can't be brought back.`);
  console.log(`\nCloud sessions (claude.ai/code, or cloud sessions in the desktop app) aren't saved on this computer.`);
  console.log(`  To read one here, run "claude --teleport" in a checkout of its repo and pick it; it then shows in Dendro.`);
  console.log(`\nIf a session you can see in Claude is still missing, its transcript is somewhere Dendro doesn't look.`);
  console.log(`  Find it with: find ~ -name "<session-id>.jsonl" 2>/dev/null, then add --root <its projects folder> when you start Dendro.`);
}

try {
  if (cmd === "doctor") await doctor();
  else if (cmd === "serve") {
    if (flag("quiet")) serve({ quiet: true });
    else {
      const up = await ping();
      if (up === true) {
        console.log(`Dendro is already running at ${BASE}`);
        if (!flag("no-open")) openBrowser(BASE);
      } else serve();
    }
  } else if (cmd === "open") await openSession();
  else if (cmd === "hook") printHook();
  else {
    console.log("Usage: dendro [open [file|--hook] | hook | doctor] [--port n] [--root dir] [--no-open]");
    process.exit(1);
  }
} catch (e) {
  /* a hook must never get in Claude's way: say what went wrong and carry on */
  console.error(`dendro: ${e instanceof Error ? e.message : e}`);
  process.exit(flag("hook") ? 0 : 1);
}
