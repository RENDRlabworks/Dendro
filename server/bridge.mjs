/** The local bridge: a read-only API over ~/.claude/projects, so Dendro can list and open sessions on this computer
 *  without picking files, and follow a session live while Claude writes to it. Used by bin/dendro.mjs and, in
 *  development, by the Vite dev server. It never writes anything, and serves only session transcripts and their
 *  subagent files. */
import { createReadStream } from "node:fs";
import { open, readdir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, isAbsolute } from "node:path";

export const VERSION = 1;

export function defaultRoot() {
  const base = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  return join(base, "projects");
}

/** Other places Claude keeps session transcripts. Claude Code's own folder is always read; the Claude desktop app and
 *  other config folders (a CLAUDE_CONFIG_DIR set elsewhere, ~/.claude-work and the like) may hold more, in a
 *  "projects" folder laid out the same way. Where the desktop app keeps them isn't documented, so this looks. */
const SKIP_DIRS = /^(node_modules|\.git|Cache|Code Cache|GPUCache|DawnCache|DawnGraphiteCache|DawnWebGPUCache|ShaderCache|GrShaderCache|IndexedDB|Local Storage|Session Storage|blob_storage|Crashpad|Service Worker|WebStorage|logs|vm_bundles|Partitions|shared_proto_db|VideoDecodeStats|Dictionaries)$/i;
async function hasSessions(dir) {
  for (const p of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (!p.isDirectory()) continue;
    const names = await readdir(join(dir, p.name)).catch(() => []);
    if (names.some((n) => n.endsWith(".jsonl"))) return true;
  }
  return false;
}
export async function findRoots() {
  const home = homedir();
  const found = [defaultRoot()];
  /* config folders in your home folder: ~/.claude, ~/.claude-work, ... */
  for (const d of await readdir(home, { withFileTypes: true }).catch(() => []))
    if (d.isDirectory() && /^\.claude/i.test(d.name)) found.push(join(home, d.name, "projects"));
  /* the desktop app's own folder: walk it (not too deep, skipping caches) for "projects" folders of sessions */
  const app =
    process.platform === "darwin" ? [join(home, "Library", "Application Support", "Claude")]
    : process.platform === "win32" ? [join(process.env.APPDATA || join(home, "AppData", "Roaming"), "Claude")]
    : [join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "Claude")];
  let budget = 8000;
  const walk = async (dir, depth) => {
    if (depth > 7 || --budget < 0) return;
    const kids = await readdir(dir, { withFileTypes: true }).catch(() => []);
    /* a folder with its own .claude is one agent's home (a Cowork session): its sessions are in .claude/projects, and
       the rest is that session's working files, which can be large, so don't search them */
    if (kids.some((d) => d.isDirectory() && d.name === ".claude")) {
      const p = join(dir, ".claude", "projects");
      if (await hasSessions(p)) found.push(p);
      return;
    }
    for (const d of kids) {
      if (!d.isDirectory() || SKIP_DIRS.test(d.name)) continue;
      const sub = join(dir, d.name);
      if (d.name === "projects" && (await hasSessions(sub))) found.push(sub);
      else await walk(sub, depth + 1);
    }
  };
  for (const a of app) await walk(a, 0);
  /* the same folder reached two ways counts once; folders without sessions are dropped (Claude Code's own stays) */
  const out = [], seen = new Set();
  for (const r of found) {
    const real = await realpath(r).catch(() => null);
    if (!real || seen.has(real)) continue;
    seen.add(real);
    if (r === found[0] || (await hasSessions(real))) out.push(real);
  }
  return out.length ? out : [resolve(found[0])];
}

/** A label for where a folder of sessions lives */
export function rootLabel(root) {
  const home = homedir();
  if (/local-agent-mode-sessions/i.test(root)) return "Cowork";
  if (/Application Support[\\/]Claude|AppData[\\/]Roaming[\\/]Claude|\.config[\\/]Claude/i.test(root)) return "Desktop app";
  const r = root.startsWith(home) ? "~" + root.slice(home.length) : root;
  return r.replace(/[\\/]projects$/, "");
}

/** A session is addressed as "<project folder>/<session id>" */
const PART = /^[\w.-]+$/;
export function keyOf(transcriptPath) {
  const id = basename(transcriptPath).replace(/\.jsonl$/i, "");
  return `${basename(dirname(transcriptPath))}/${id}`;
}

/* how much of a file to read for the list: a little first, more only when nothing you typed turns up in it (a session
   can open with large attachments or a compaction summary) */
const HEAD = 128 * 1024;
const HEAD_MAX = 2 * 1024 * 1024;
const LIST_MAX = 2000;

async function readHead(file, n = HEAD) {
  const fh = await open(file, "r");
  try {
    const buf = Buffer.alloc(n);
    const { bytesRead } = await fh.read(buf, 0, n, 0);
    return buf.subarray(0, bytesRead).toString("utf8");
  } finally {
    await fh.close();
  }
}

/** Context an app wraps around what you typed (an IDE's open file or selection, reminders): not your words */
const WRAPPED = /<(ide_[\w-]+|system-reminder|local-command-[\w-]+|bash-[\w-]+|user-memory-input)(?:\s[^>]*)?>[\s\S]*?<\/\1>/g;

/** The first thing you typed in a session: skips meta messages, tool results, command output and caveats */
function promptText(d) {
  if (d.type !== "user" || d.isMeta || d.isSidechain || d.toolUseResult) return null;
  const c = d.message?.content;
  if (Array.isArray(c) && c.some((p) => p?.type === "tool_result")) return null;
  const parts = typeof c === "string" ? [c] : Array.isArray(c) ? c.filter((p) => p?.type === "text").map((p) => String(p.text ?? "")) : [];
  /* an IDE sends the open file as its own text part before yours: take the first part with words of yours */
  let t = "";
  for (const part of parts) {
    const own = part.replace(WRAPPED, "").trim();
    if (own) {
      t = own;
      break;
    }
  }
  if (!t && Array.isArray(c) && c.some((p) => p?.type === "image")) t = "[Image]";
  const cmd = /<command-name>\s*([^<]+)<\/command-name>/.exec(t);
  if (cmd) {
    const args = /<command-args>([^<]*)<\/command-args>/.exec(t)?.[1]?.trim();
    return `${cmd[1].trim()}${args ? " " + args : ""}`;
  }
  if (!t || /^<(local-command|bash-|command-|task-notification|system)/.test(t) || t.startsWith("Caveat:") || t.startsWith("[Request interrupted")) return null;
  return t;
}

/** What the list shows for a session, read from the start of its file (cached until the file changes) */
const facts = new Map();
async function sessionFacts(file, st) {
  const hit = facts.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit;
  let title = "", prompt = "", cwd = "", branch = "", prompts = 0, turns = 0;
  for (let n = HEAD; ; n *= 4) {
    title = prompt = cwd = branch = "";
    prompts = turns = 0;
    scan(await readHead(file, Math.min(n, HEAD_MAX)).catch(() => ""), st.size > n);
    if (prompt || title || n >= HEAD_MAX || n >= st.size) break;
  }
  function scan(head, cut) {
  const lines = head.split("\n");
  /* the last line of a partial read is usually cut off */
  if (cut) lines.pop();
  for (const line of lines) {
    if (!line.trim()) continue;
    let d;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (d.type === "ai-title" && d.aiTitle) title = String(d.aiTitle);
    else if (d.type === "custom-title" && d.customTitle) title = String(d.customTitle);
    else if (d.type === "summary" && d.summary && !title) title = String(d.summary);
    if ((d.type === "user" || d.type === "assistant") && !d.isSidechain) turns++;
    if (!cwd && d.cwd) cwd = String(d.cwd);
    if (!branch && d.gitBranch) branch = String(d.gitBranch);
    const p = promptText(d);
    if (p) {
      prompts++;
      if (!prompt) prompt = p.split("\n")[0].slice(0, 200);
    }
  }
  }
  const f = { mtimeMs: st.mtimeMs, size: st.size, title, prompt, cwd, branch, prompts, turns };
  facts.set(file, f);
  return f;
}

async function subagentFiles(dir) {
  const sub = join(dir, "subagents");
  const names = await readdir(sub).catch(() => []);
  return names.filter((n) => /^agent-[\w-]+\.(jsonl|meta\.json)$/i.test(n)).map((n) => join(sub, n));
}

/** roots: more folders of sessions to read, on top of the ones Dendro finds itself (findRoots, looked for again every
 *  minute) */
export function createBridge({ roots = [] } = {}) {
  const extra = roots.map((r) => resolve(r));
  let found = { at: 0, roots: [defaultRoot()] };
  async function getRoots() {
    if (Date.now() - found.at > 60000) found = { at: Date.now(), roots: await findRoots() };
    return [...new Set([...found.roots, ...extra])];
  }

  /** The session files for a key, or null if the key doesn't name a session in any of the folders */
  async function sessionPaths(key) {
    const [project, id, ...rest] = String(key ?? "").split("/");
    if (rest.length || !PART.test(project ?? "") || !PART.test(id ?? "")) return null;
    for (const root of await getRoots()) {
      const main = join(root, project, `${id}.jsonl`);
      const rel = relative(root, main);
      if (rel.startsWith("..") || isAbsolute(rel)) continue;
      const st = await stat(main).catch(() => null);
      if (st?.isFile()) return { main, subs: await subagentFiles(join(root, project, id)) };
    }
    return null;
  }

  async function list() {
    const roots = await getRoots();
    const all = [];
    const seen = new Set();
    for (const root of roots) {
      for (const p of await readdir(root, { withFileTypes: true }).catch(() => [])) {
        if (!p.isDirectory() || !PART.test(p.name)) continue;
        const dir = join(root, p.name);
        for (const n of await readdir(dir).catch(() => [])) {
          if (!/^[\w.-]+\.jsonl$/i.test(n)) continue;
          const id = n.replace(/\.jsonl$/i, "");
          /* a session in two folders (copied, or a project dir shared by name) is listed once */
          if (seen.has(`${p.name}/${id}`)) continue;
          const file = join(dir, n);
          const st = await stat(file).catch(() => null);
          if (st?.isFile() && st.size > 0) {
            seen.add(`${p.name}/${id}`);
            all.push({ root, project: p.name, id, file, st });
          }
        }
      }
    }
    all.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
    const out = [];
    let skipped = 0;
    for (const s of all.slice(0, LIST_MAX)) {
      const f = await sessionFacts(s.file, s.st);
      /* a file with no messages at all (only summaries or file snapshots, left by a resume) isn't a session to read */
      if (!f.turns && !f.title) {
        skipped++;
        continue;
      }
      const agents = (await subagentFiles(join(s.root, s.project, s.id))).filter((x) => x.endsWith(".jsonl")).length;
      out.push({
        key: `${s.project}/${s.id}`,
        project: s.project,
        id: s.id,
        cwd: f.cwd,
        branch: f.branch,
        title: f.title,
        prompt: f.prompt,
        mtime: new Date(s.st.mtimeMs).toISOString(),
        size: s.st.size,
        agents,
        source: rootLabel(s.root),
        root: s.root,
      });
    }
    return { roots: roots.map(rootLabel), total: all.length, skipped, sessions: out };
  }

  async function files(key) {
    const p = await sessionPaths(key);
    if (!p) return null;
    const id = key.split("/")[1];
    const out = [{ name: `${id}.jsonl`, text: await readFile(p.main, "utf8") }];
    for (const f of p.subs) {
      const text = await readFile(f, "utf8").catch(() => null);
      if (text != null) out.push({ name: `${id}/subagents/${basename(f)}`, text });
    }
    return { key, files: out };
  }

  /** A fingerprint of a session's files: it changes whenever Claude writes to the session or a subagent */
  async function signature(key) {
    const p = await sessionPaths(key);
    if (!p) return "gone";
    const sts = await Promise.all([p.main, ...p.subs].map((f) => stat(f).catch(() => null)));
    return sts.map((s) => (s ? `${s.size}:${s.mtimeMs}` : "-")).join("|");
  }

  /* open tabs, each following one session (or none: the start screen) */
  const clients = new Set();
  const sigs = new Map();
  /** sessions a hook has already opened a tab for, so closing the tab isn't undone every turn */
  const hooked = new Set();
  const send = (c, event, data) => c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  let busy = false;
  const timer = setInterval(async () => {
    if (busy || !clients.size) return;
    busy = true;
    try {
      const keys = new Set([...clients].map((c) => c.key).filter(Boolean));
      for (const k of keys) {
        const sig = await signature(k);
        const was = sigs.get(k);
        sigs.set(k, sig);
        if (was != null && was !== sig) for (const c of clients) if (c.key === k) send(c, "change", { key: k });
      }
      for (const k of sigs.keys()) if (!keys.has(k)) sigs.delete(k);
    } finally {
      busy = false;
    }
  }, 1000);
  timer.unref?.();
  const beat = setInterval(() => {
    for (const c of clients) c.res.write(": beat\n\n");
  }, 20000);
  beat.unref?.();

  const json = (res, code, body) => {
    res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };

  /** Connect-style middleware: handles /api/*, passes anything else on */
  async function handle(req, res, next) {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!url.pathname.startsWith("/api/")) return next?.();
    /* only pages served from this computer may use the bridge: a page elsewhere that points a name at 127.0.0.1
       (DNS rebinding) arrives with its own Host */
    const host = String(req.headers.host ?? "").replace(/:\d+$/, "");
    if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) return json(res, 403, { error: "Dendro's bridge only answers on localhost" });
    try {
      if (url.pathname === "/api/ping") return json(res, 200, { dendro: VERSION, roots: await getRoots(), tabs: clients.size });
      if (url.pathname === "/api/sessions") return json(res, 200, await list());
      if (url.pathname === "/api/session") {
        const body = await files(url.searchParams.get("key"));
        return body ? json(res, 200, body) : json(res, 404, { error: "No such session" });
      }
      if (url.pathname === "/api/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        res.write("retry: 2000\n\n");
        const c = { res, key: url.searchParams.get("key") || "" };
        clients.add(c);
        if (c.key) signature(c.key).then((s) => sigs.has(c.key) || sigs.set(c.key, s));
        req.on("close", () => clients.delete(c));
        return;
      }
      if (url.pathname === "/api/open" && req.method === "POST") {
        let raw = "";
        for await (const chunk of req) raw += chunk;
        const { key, hook } = JSON.parse(raw || "{}");
        const paths = await sessionPaths(key);
        if (!paths) return json(res, 404, { error: "No such session" });
        const f = await sessionFacts(paths.main, await stat(paths.main));
        for (const c of clients) send(c, "open", { key, hook: !!hook, title: f.title || f.prompt });
        /* a hook opens a browser tab once per session; after that, closing the tab is respected */
        const first = !hooked.has(key);
        hooked.add(key);
        return json(res, 200, { tabs: clients.size, openBrowser: !clients.size && (!hook || first) });
      }
      return json(res, 404, { error: "Unknown endpoint" });
    } catch (e) {
      return json(res, 500, { error: e instanceof Error ? e.message : String(e) });
    }
  }

  return { getRoots, list, handle, close: () => (clearInterval(timer), clearInterval(beat)) };
}

/** Serves a static file (the built app) */
export function sendFile(res, file, type) {
  res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
  createReadStream(file).pipe(res);
}
