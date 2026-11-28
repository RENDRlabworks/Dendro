/**
 * Parses Claude Code session files (.jsonl, one JSON entry per line) into Dendro's tree, entirely in the browser.
 *
 * - The main line is every non-sidechain entry in file order, minus rewound work.
 * - A rewind is a real user prompt that is not an ancestor of the session's last message but forks off that ancestry
 *   (the user edited an earlier message, or restored a checkpoint). It and everything under it become a branch.
 * - Subagents are sidechain entries (in the main file, or in their own agent-<id>.jsonl), grouped by agentId and hung
 *   off the Task / Agent call that started them.
 */
import type { Branch, Flag, Hunk, Img, Lane, Session, Stats, ToolCall, ToolKind, Turn } from "./types";

export type Input = { name: string; text: string };
// Raw transcript entries are loosely typed by nature
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type E = any;

const EDIT = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
const CMD = new Set(["Bash", "PowerShell"]);
const READ = new Set(["Read", "Grep", "Glob", "LS", "NotebookRead"]);
const AGENT = new Set(["Task", "Agent"]);
const call0Kind = (name: string): ToolKind => kindOf(name);
export const kindOf = (name: string): ToolKind =>
  EDIT.has(name) ? "edit" : CMD.has(name) ? "command" : READ.has(name) ? "read" : AGENT.has(name) ? "agent" : "other";

const tsOf = (e: E) => {
  const v = Date.parse(e?.timestamp);
  return Number.isFinite(v) ? v : NaN;
};
const blocks = (c: unknown): E[] => (Array.isArray(c) ? c : typeof c === "string" ? [{ type: "text", text: c }] : []);
const textOf = (c: unknown) =>
  blocks(c)
    .filter((b) => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("\n");
/** The image in a content block, as a src: Anthropic's base64 / url sources, or an MCP-style { data, mimeType } */
function srcOf(b: E): string | null {
  if (b?.type !== "image") return null;
  const s = b.source;
  if (s?.type === "base64" && s.data) return `data:${s.media_type || "image/png"};base64,${s.data}`;
  if (s?.type === "url" && s.url) return String(s.url);
  if (typeof b.data === "string" && b.data) return `data:${b.mimeType || b.mediaType || "image/png"};base64,${b.data}`;
  return null;
}
const IMG_PATH = /(?:[\w.~@-]+\/)*[\w.~@-]+\.(?:png|jpe?g|webp|gif)\b/gi;
export const IMG_FILE = /\.(png|jpe?g|webp|gif|svg)$/i;
const baseName = (p: string) => p.split(/[\\/]/).pop()!.toLowerCase();
const strip = (s: string) => s.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
const firstLine = (s: unknown) =>
  String(s ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean) ?? "";
export const shortPath = (p: unknown) => String(p ?? "").split(/[\\/]/).filter(Boolean).slice(-2).join("/");
const INTERRUPT = /^\[Request interrupted by user/;
const REJECT = /^The user doesn't want to proceed|\[Request interrupted by user for tool use\]/;

/** The words of a real user prompt, or null if the entry is a tool result, meta, a caveat, command output… */
/** Messages that arrive while Claude works but weren't typed by a person: a background agent reporting back, a task
 *  finishing, a scheduled wake-up */
function machineNote(e: E): string | null {
  const a = e.type === "attachment" && e.attachment?.type === "queued_command" ? e.attachment : null;
  const origin = (a ?? e).origin?.kind;
  const text = a ? String(typeof a.prompt === "string" ? a.prompt : textOf(a.prompt)) : "";
  if (origin === "peer" || /^<agent-message/.test(text)) return "A background agent reported back";
  if (origin === "task-notification" || a?.commandMode === "task-notification" || /^<task-notification/.test(text)) return "A background task finished";
  if (origin && origin !== "human") return `Message from ${String(origin).replace(/-/g, " ")}`;
  if (a && (a.isMeta || (a.commandMode && a.commandMode !== "prompt"))) return "Automated message";
  return null;
}

function promptOf(e: E): string | null {
  if (machineNote(e)) return null;
  if (e.type === "attachment" && e.attachment?.type === "queued_command") {
    const p = e.attachment.prompt;
    const s = strip(typeof p === "string" ? p : textOf(p));
    return s || null;
  }
  if (e.type !== "user" || e.isMeta || e.isCompactSummary || e.isVisibleInTranscriptOnly) return null;
  const bs = blocks(e.message?.content);
  if (bs.some((b) => b?.type === "tool_result")) return null;
  const s = strip(textOf(e.message?.content));
  const hasImg = bs.some((b) => b?.type === "image");
  if (!s && !hasImg) return null;
  if (INTERRUPT.test(s)) return null;
  if (/^<(local-command-stdout|local-command-stderr|bash-stdout|bash-stderr|local-command-caveat)>/.test(s)) return null;
  if (/^Caveat: The messages below were generated/.test(s)) return null;
  const cmd = /<command-name>([\s\S]*?)<\/command-name>/.exec(s);
  if (cmd) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(s)?.[1]?.trim() ?? "";
    const name = cmd[1].trim();
    return `${name.startsWith("/") ? name : "/" + name}${args ? " " + args : ""}`;
  }
  const bash = /<bash-input>([\s\S]*?)<\/bash-input>/.exec(s);
  if (bash) return "! " + bash[1].trim();
  return s || "(image)";
}

function toolLabel(name: string) {
  if (!name.startsWith("mcp__")) return name;
  const [, server = "", ...rest] = name.split("__");
  return `${server.replace(/^plugin_[^_]+_/, "").replace(/_/g, " ")} · ${rest.join("__")}`;
}
export function summarize(name: string, i: Record<string, unknown>): string {
  switch (name) {
    case "Bash":
    case "PowerShell":
      return String(i.description || firstLine(i.command));
    case "Read":
    case "Edit":
    case "MultiEdit":
    case "Write":
      return shortPath(i.file_path);
    case "NotebookEdit":
    case "NotebookRead":
      return shortPath(i.notebook_path);
    case "Grep":
      return `${i.pattern ?? ""}${i.path ? " in " + shortPath(i.path) : ""}`;
    case "Glob":
      return String(i.pattern ?? "");
    case "LS":
      return shortPath(i.path);
    case "Task":
    case "Agent":
      return String(i.description || firstLine(i.prompt));
    case "WebFetch":
      return String(i.url ?? "");
    case "WebSearch":
      return String(i.query ?? "");
    case "TodoWrite":
      return `${Array.isArray(i.todos) ? i.todos.length : 0} todos`;
  }
  const v = Object.values(i).find((x) => typeof x === "string");
  return v ? firstLine(v).slice(0, 140) : "";
}

type Result = { block: E; e: E };
type Ctx = {
  results: Map<string, Result>;
  agentCalls: ToolCall[];
  uses: Map<string, number>;
  disk: Map<string, string>;
  /** Which turn each entry ended up in (to find where another session forked off) */
  turnOf: Map<E, Turn>;
  /** Replies already counted for tokens (one reply is stored as one entry per content block) */
  counted: Set<string>;
  /** Images added from disk already shown: each appears once, at the first call that named it */
  diskUsed: Set<string>;
};

function newTurn(lane: Lane, id: string, prompt: string, imgs: Img[], ts: number, order: number): Turn {
  return {
    id, n: 0, label: "", lane, prompt, title: firstLine(prompt) || "(no message)", outcome: "", promptImages: imgs, items: [],
    start: ts, end: ts, calls: 0, edits: 0, commands: 0, reads: 0, agents: 0, files: [], flags: [], retries: 0, context: 0, out: 0, model: "", red: false,
    amber: false, thumbs: [], missing: [], branches: [], order,
  };
}

function makeCall(b: E, e: E, ctx: Ctx): ToolCall {
  const name = String(b.name ?? "tool");
  const input = (b.input && typeof b.input === "object" ? b.input : {}) as Record<string, unknown>;
  const r = ctx.results.get(b.id);
  const rb = r?.block;
  const srcs: string[] = [];
  let result = "";
  if (rb) {
    if (typeof rb.content === "string") result = rb.content;
    else
      for (const x of blocks(rb.content)) {
        if (x?.type === "text") result += (result ? "\n" : "") + x.text;
        const src = srcOf(x);
        if (src) srcs.push(src);
      }
  }
  const tur = r?.e?.toolUseResult;
  /* Read of an image keeps a copy in toolUseResult.file */
  if (!srcs.length && tur?.type === "image" && typeof tur.file?.base64 === "string")
    srcs.push(`data:${tur.file.type || "image/png"};base64,${tur.file.base64}`);
  /* an SVG Claude wrote is an image it made */
  const fp = String(input.file_path ?? "");
  if (name === "Write" && /\.svg$/i.test(fp) && /<svg[\s>]/i.test(String(input.content ?? "")))
    srcs.push(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(String(input.content))}`);
  const what = `${toolLabel(name)} · ${summarize(name, input) || "image"}`;
  const images: Img[] = srcs.map((src, k) => ({ src, from: "claude", label: srcs.length > 1 ? `${what} (${k + 1})` : what, callId: b.id }));
  /* image files the call names (a screenshot saved to disk) that the session doesn't hold: match ones added from disk */
  const imageRefs: string[] = [];
  /* names inside text Claude writes (a manifest, a stylesheet) are references, not saved images */
  if (!(name === "Read" && images.length) && call0Kind(name) !== "edit" && name !== "Grep" && name !== "Glob") {
    /* only what Claude asked for (a command, a tool's file name), never a tool's output, which can list any file */
    const text = Object.values(input).filter((v) => typeof v === "string").join("\n");
    const seen = new Set<string>();
    for (const m of text.match(IMG_PATH) ?? []) {
      const k = baseName(m);
      if (seen.has(k)) continue;
      seen.add(k);
      const src = ctx.disk.get(k);
      if (src && ctx.diskUsed.has(k)) continue;
      if (src) ctx.diskUsed.add(k);
      if (src) images.push({ src, from: "claude", label: `${toolLabel(name)} · ${m.split("/").slice(-2).join("/")}`, disk: true, callId: b.id });
      else imageRefs.push(m);
    }
  }
  const rejected = !!rb && REJECT.test(result.trim());
  const call: ToolCall = {
    id: String(b.id ?? Math.random()), name, label: toolLabel(name), kind: kindOf(name), input, summary: summarize(name, input),
    hasResult: !!rb, result, images, imageRefs, rejected,
    error: !!rb && !rejected && (rb.is_error === true || /^<tool_use_error>/.test(result.trim())),
  };
  const f = input.file_path ?? input.notebook_path;
  if (call.kind === "edit" && f) call.file = String(f);
  if (tur && typeof tur === "object") {
    if (Array.isArray(tur.structuredPatch) && tur.structuredPatch.length)
      call.patch = tur.structuredPatch.map((h: E): Hunk => ({ oldStart: h.oldStart ?? 0, newStart: h.newStart ?? 0, lines: h.lines ?? [] }));
    if (typeof tur.agentId === "string") call.agentId = tur.agentId;
    if (tur.interrupted === true && call.kind === "command") call.rejected = true;
  }
  const t0 = ctx.uses.get(call.id) ?? tsOf(e), t1 = tsOf(r?.e);
  if (Number.isFinite(t0) && Number.isFinite(t1) && t1 >= t0) call.ms = t1 - t0;
  if (call.kind === "agent") ctx.agentCalls.push(call);
  return call;
}

/** What makes two calls "the same attempt": the command without its cd, the file for an edit, else the tool */
function attempt(c: ToolCall) {
  if (c.kind === "command") {
    const w = String(c.input.command ?? "").replace(/^\s*cd\s+\S+\s*&&\s*/, "").trim().split(/\s+/);
    const n = w[1] && !w[1].startsWith("-") ? (["run", "exec", "x"].includes(w[1]) && w[2] ? 3 : 2) : 1;
    return "cmd:" + w.slice(0, n).join(" ");
  }
  if (c.kind === "edit") return "edit:" + (c.file ?? "");
  return "tool:" + c.name;
}

/** The opening of a reply as plain text: its first paragraph, markdown stripped */
function plain(text: string) {
  const para = text.split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && !/^```/.test(p)) ?? "";
  return para
    .replace(/^#+\s*/gm, "")
    .replace(/^\s*[-*\d.]+\s+/gm, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 320);
}

function finish(t: Turn) {
  const files = new Map<string, number>();
  let rejected = 0, interrupted = false, api = 0;
  const calls: ToolCall[] = [];
  for (const it of t.items) {
    if (it.k === "note" && it.tone === "amber") interrupted = true;
    if (it.k === "note" && it.tone === "red") api++;
    if (it.k !== "tool") continue;
    const c = it.call;
    t.calls++;
    if (c.kind === "edit") t.edits++;
    else if (c.kind === "command") t.commands++;
    else if (c.kind === "read") t.reads++;
    else if (c.kind === "agent") t.agents++;
    if (c.file) files.set(c.file, (files.get(c.file) ?? 0) + 1);
    if (c.rejected) rejected++;
    calls.push(c);
    t.thumbs.push(...c.images);
    t.missing.push(...c.imageRefs);
  }
  /* one picture per file: a screenshot read twice, or matched from disk and also read, shows once */
  const keep = new Set<string>();
  t.thumbs = [...t.promptImages, ...t.thumbs].filter((im) => {
    const k = im.disk ? im.src : im.src.length > 200 ? im.src.slice(-160) + im.src.length : im.src;
    if (keep.has(k)) return false;
    keep.add(k);
    return true;
  });
  t.missing = [...new Map(t.missing.map((m) => [baseName(m), m])).values()];
  for (const im of t.thumbs) im.turnId = t.id;
  t.files = [...files].sort((a, b) => b[1] - a[1]);
  /* a failure Claude fixed later in the turn (the same command or file succeeding) is a retry, not a flag; one it
     never fixed, or a run of three in a row, is */
  let unresolved = 0, streak = 0, worst = 0;
  calls.forEach((c, i) => {
    streak = c.error ? streak + 1 : c.hasResult ? 0 : streak;
    worst = Math.max(worst, streak);
    if (!c.error) return;
    const a = attempt(c);
    if (calls.slice(i + 1).some((d) => d.hasResult && !d.error && !d.rejected && attempt(d) === a)) {
      t.retries++;
      c.fixed = true;
    } else unresolved++;
  });
  const lastText = [...t.items].reverse().find((it) => it.k === "text");
  t.outcome = lastText && lastText.k === "text" ? plain(lastText.text) : "";
  const flags: Flag[] = [];
  if (unresolved) flags.push({ tone: "red", label: `${unresolved} failed call${unresolved > 1 ? "s" : ""}`, detail: "Failed and not fixed later in the turn" });
  if (worst >= 3) flags.push({ tone: "red", label: `${worst} failures in a row`, detail: "Claude struggled here, even if it got there in the end" });
  if (api) flags.push({ tone: "red", label: api > 1 ? `${api} errors` : "Error" });
  if (interrupted) flags.push({ tone: "amber", label: "Interrupted" });
  if (rejected) flags.push({ tone: "amber", label: `${rejected} stopped call${rejected > 1 ? "s" : ""}` });
  for (const [f, n] of t.files) if (n >= 3) flags.push({ tone: "amber", label: `${shortPath(f).split("/").pop()} ×${n}`, file: f });
  t.flags = flags;
  t.red = flags.some((f) => f.tone === "red");
  t.amber = flags.some((f) => f.tone === "amber");
}

/** Walks entries in order and cuts them into turns at each real user prompt */
function buildTurns(entries: E[], lane: Lane, ctx: Ctx): Turn[] {
  const turns: Turn[] = [];
  let t: Turn | null = null;
  const cur = (e: E) => {
    if (!t) {
      t = newTurn(lane, `${lane}:${e.uuid}`, "", [], tsOf(e), e._o);
      t.title = lane === "agent" ? "Subagent" : "Continued session";
      turns.push(t);
    }
    return t;
  };
  for (const e of entries) {
    const ts = tsOf(e);
    const p = promptOf(e);
    if (p != null) {
      const imgs: Img[] = blocks(e.message?.content)
        .map(srcOf)
        .filter((x): x is string => !!x)
        .map((src, k) => ({ src, from: "you", label: `Your image ${k + 1}` }));
      t = newTurn(lane, `${lane}:${e.uuid}`, p, imgs, ts, e._o);
      turns.push(t);
      ctx.turnOf.set(e, t);
      continue;
    }
    const mn = machineNote(e);
    if (mn) cur(e).items.push({ k: "note", text: mn, tone: "quiet" });
    else if (e.type === "user") {
      const s = strip(textOf(e.message?.content));
      if (e.isCompactSummary) {
        const t0 = cur(e);
        if (!t0.compacted) {
          t0.compacted = "summary";
          t0.items.push({ k: "note", text: "Context compacted", tone: "quiet" });
        }
      }
      else if (INTERRUPT.test(s)) cur(e).items.push({ k: "note", text: s.replace(/^\[|\]$/g, ""), tone: "amber" });
    } else if (e.type === "assistant") {
      const turn = cur(e);
      const bs = blocks(e.message?.content);
      const u = e.message?.usage;
      if (u) {
        const id = e.message?.id ?? e.uuid;
        const inTok = (u?.input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0);
        if (inTok) turn.context = inTok;
        if (u && !ctx.counted.has(id)) {
          ctx.counted.add(id);
          turn.out += u.output_tokens ?? 0;
        }
      }
      const model = e.message?.model;
      if (model && model !== "<synthetic>") turn.model = String(model);
      for (const b of bs) {
        if (b?.type === "text" && String(b.text ?? "").trim()) {
          const text = String(b.text);
          if (e.isApiErrorMessage || /^API Error/.test(text.trim())) turn.items.push({ k: "note", text: firstLine(text), tone: "red" });
          else turn.items.push({ k: "text", text });
        } else if (b?.type === "thinking" && String(b.thinking ?? "").trim()) turn.items.push({ k: "thinking", text: String(b.thinking) });
        else if (b?.type === "tool_use") turn.items.push({ k: "tool", call: makeCall(b, e, ctx) });
      }
      if (e.error && !bs.length) turn.items.push({ k: "note", text: String(e.error), tone: "red" });
    } else if (e.type === "system") {
      if (e.subtype === "compact_boundary") {
        const m = e.compactMetadata ?? {};
        const pre = Number(m.preTokens);
        const what = [m.trigger, pre ? `${Math.round(pre / 1000)}k tokens` : ""].filter(Boolean).join(", ");
        const t0 = cur(e);
        t0.compacted = what || "compacted";
        t0.items.push({ k: "note", text: `Context compacted${what ? ` (${what})` : ""}`, tone: "quiet" });
      }
      else if (e.level === "error") cur(e).items.push({ k: "note", text: firstLine(e.content) || "System error", tone: "red" });
    }
    const turn: Turn | null = t;
    if (turn) ctx.turnOf.set(e, turn);
    if (turn && Number.isFinite(ts)) {
      if (!Number.isFinite(turn.start)) turn.start = ts;
      if (!(ts <= turn.end)) turn.end = ts;
    }
  }
  turns.forEach(finish);
  return turns;
}

const sum = (ts: Turn[], k: "calls" | "edits" | "commands" | "reads" | "agents") => ts.reduce((a, t) => a + t[k], 0);
const dur = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};

function makeBranch(kind: Branch["kind"], id: string, label: string, turns: Turn[], parent: Turn): Branch {
  const calls = sum(turns, "calls");
  const span = Math.max(0, (turns.at(-1)?.end ?? 0) - (turns[0]?.start ?? 0));
  const sub = kind === "fork"
    ? `${turns.length} turn${turns.length === 1 ? "" : "s"} · ${new Date(turns[0]?.start).toLocaleDateString([], { month: "short", day: "numeric" })}`
    : kind === "rewind"
    ? `${turns.length} turn${turns.length === 1 ? "" : "s"} · ${calls} calls`
    : `${calls} call${calls === 1 ? "" : "s"}${Number.isFinite(span) && span > 0 ? " · " + dur(span) : ""}`;
  const b: Branch = { id, kind, label, sub, turns, parentId: parent.id, red: turns.some((t) => t.red), amber: turns.some((t) => t.amber) };
  for (const t of turns) {
    t.parentId = parent.id;
    t.branchId = id;
  }
  return b;
}

/** Your next message reads as a correction: "no", "revert that", "still broken", "that's not what I asked" */
const PUSHBACK_START = /^(no\b|nope\b|not quite|that'?s not\b|that is not\b|that'?s wrong|wrong\b|stop\b|revert\b|undo\b|roll ?back\b|why did you|you (broke|didn'?t|did not|missed|forgot|ignored)|it'?s still|still (broken|not|doesn'?t|failing|wrong|the same|seeing)|(it|this) (broke|is broken|doesn'?t work|isn'?t working)|didn'?t work|doesn'?t work|not working)/i;
const PUSHBACK_ANY = /\b(revert (that|this|it|the)|undo (that|this|it)|that'?s (wrong|not what i)|not what i (asked|wanted|meant)|still (broken|failing|not working|doesn'?t work|wrong)|you broke)\b/i;
export const pushedBack = (p: string) => PUSHBACK_START.test(p.trim()) || PUSHBACK_ANY.test(p);

/** Flags a turn amber when the message that follows it pushes back */
function markPushback(seq: Turn[]) {
  for (let i = 0; i + 1 < seq.length; i++) {
    const next = seq[i + 1].prompt;
    if (!pushedBack(next)) continue;
    const t = seq[i];
    t.flags.push({ tone: "amber", label: "You pushed back", detail: firstLine(next).slice(0, 160) });
    t.amber = true;
  }
}

/** disk: image files added alongside the session, by lower-case file name, as object URLs.
 *  follow: the session to read as the main line when the files hold several (forks of one another). */
export function parseSession(inputs: Input[], disk: Map<string, string> = new Map(), follow?: string): Session {
  const all: E[] = [];
  const seen = new Set<string>();
  const titles = new Map<string, string>();
  const warnings: string[] = [];
  let bad = 0, o = 0;
  /** agent-<id>.meta.json files beside subagent transcripts: their type and description */
  const metas = new Map<string, E>();
  for (const f of inputs) {
    const meta = /agent-([\w-]+)\.meta\.json$/i.exec(f.name)?.[1];
    if (meta) {
      try {
        metas.set(meta, JSON.parse(f.text));
      } catch {
        /* not readable: the transcript still works without it */
      }
      continue;
    }
    const fileAgent = /agent-([\w-]+)\.jsonl?$/i.exec(f.name)?.[1];
    for (const line of f.text.split("\n")) {
      const s = line.trim();
      if (!s) continue;
      let d: E;
      try {
        d = JSON.parse(s);
      } catch {
        bad++;
        continue;
      }
      if (!d || typeof d !== "object") continue;
      if (d.type === "ai-title" && d.aiTitle) titles.set(d.sessionId ?? "", String(d.aiTitle));
      if (d.type === "summary" && d.summary && !titles.has(d.sessionId ?? "")) titles.set(d.sessionId ?? "", String(d.summary));
      if (!d.uuid) continue;
      if (fileAgent) {
        d.isSidechain = true;
        d.agentId ??= fileAgent;
      }
      /* a fork copies its history into a new session, so the same message can sit in two sessions: keep both */
      const key = d.isSidechain ? d.uuid : `${d.sessionId ?? ""}|${d.uuid}`;
      if (seen.has(key)) continue;
      seen.add(key);
      d._o = o++;
      all.push(d);
    }
  }
  if (bad) warnings.push(`${bad} line${bad > 1 ? "s" : ""} could not be read`);

  const results = new Map<string, Result>();
  const uses = new Map<string, number>();
  for (const e of all)
    for (const b of blocks(e.message?.content)) {
      if (b?.type === "tool_result" && b.tool_use_id) results.set(b.tool_use_id, { block: b, e });
      if (b?.type === "tool_use" && b.id) uses.set(b.id, tsOf(e));
    }
  const ctx: Ctx = { results, agentCalls: [], uses, disk, turnOf: new Map(), counted: new Set(), diskUsed: new Set() };

  /* the main line: the session you chose to follow, else the one with the most prompts */
  const side = all.filter((e) => e.isSidechain);
  const bySession = new Map<string, E[]>();
  for (const e of all) {
    if (e.isSidechain) continue;
    const k = e.sessionId ?? "";
    if (!bySession.has(k)) bySession.set(k, []);
    bySession.get(k)!.push(e);
  }
  const score = (es: E[]) => es.filter((e) => promptOf(e) != null).length;
  const ranked = [...bySession.keys()].sort((a, b) => score(bySession.get(b)!) - score(bySession.get(a)!));
  const mainSid = follow && bySession.has(follow) ? follow : (ranked[0] ?? "");
  const main = bySession.get(mainSid) ?? [];

  /* rewinds: prompts that fork off the ancestry of the last message */
  const by = new Map<string, E>(main.map((e) => [e.uuid, e]));
  const parentOf = (e: E): E | undefined => {
    const p = e.parentUuid ?? e.logicalParentUuid;
    return p ? by.get(p) : undefined;
  };
  const A = new Set<string>();
  const leaf = [...main].reverse().find((e) => e.type === "user" || e.type === "assistant");
  for (let c = leaf, g = 0; c && !A.has(c.uuid) && g < 1e7; c = parentOf(c), g++) A.add(c.uuid);
  const children = new Map<string, E[]>();
  for (const e of main) {
    const p = e.parentUuid ?? e.logicalParentUuid;
    if (!p) continue;
    if (!children.has(p)) children.set(p, []);
    children.get(p)!.push(e);
  }
  /** Does this entry's ancestry meet the main line (a real fork), as opposed to a broken or separate chain? */
  const meets = new Map<string, boolean>();
  const meetsA = (e: E): boolean => {
    const path: E[] = [];
    let c: E | undefined = e, r = false;
    while (c) {
      if (A.has(c.uuid)) { r = true; break; }
      const m = meets.get(c.uuid);
      if (m != null) { r = m; break; }
      path.push(c);
      c = parentOf(c);
      if (path.length > 1e6) break;
    }
    for (const x of path) meets.set(x.uuid, r);
    return r;
  };
  const abandoned = new Set<string>();
  const roots: E[] = [];
  for (const e of main) {
    if (A.has(e.uuid) || abandoned.has(e.uuid) || promptOf(e) == null || !leaf || e._o > leaf._o) continue;
    if (!meetsA(e)) continue;
    roots.push(e);
    const stack = [e];
    while (stack.length) {
      const x = stack.pop()!;
      if (abandoned.has(x.uuid) || A.has(x.uuid)) continue;
      abandoned.add(x.uuid);
      stack.push(...(children.get(x.uuid) ?? []));
    }
  }

  const turns = buildTurns(main.filter((e) => !abandoned.has(e.uuid)), "main", ctx);
  turns.forEach((t, i) => {
    t.n = i + 1;
    t.label = String(i + 1);
  });

  /* rewind branches hang off the turn they forked from, and name the turn that replaced them. When the "abandoned"
     entries interleave in the file with the main line, it wasn't a rewind but the same session running twice. */
  let rw = 0;
  const mainOrder = main.filter((e) => !abandoned.has(e.uuid)).map((e) => e._o as number);
  for (const r of roots) {
    const ids = new Set<string>();
    const stack = [r];
    while (stack.length) {
      const x = stack.pop()!;
      if (ids.has(x.uuid)) continue;
      ids.add(x.uuid);
      stack.push(...(children.get(x.uuid) ?? []));
    }
    const es = main.filter((e) => ids.has(e.uuid));
    const bt = buildTurns(es, "rewind", ctx);
    if (!bt.length || !turns.length) continue;
    const replaced = turns.find((t) => t.order > r._o);
    const forkAt = parentOf(r);
    const fromTurn = forkAt ? ctx.turnOf.get(forkAt) : undefined;
    const parent = fromTurn?.lane === "main" ? fromTurn : (replaced ?? turns[turns.length - 1]);
    const lastO = es[es.length - 1]._o as number;
    const parallel = mainOrder.some((o) => o > r._o && o < lastO);
    rw++;
    const k = parent.branches.filter((b) => b.kind === "rewind").length + 1;
    bt.forEach((t, i) => {
      t.n = parent.n;
      t.label = `${parent.n}·${parallel ? "P" : "R"}${k}${bt.length > 1 ? "." + (i + 1) : ""}`;
    });
    const label = parallel
      ? `Parallel run · ${bt.length} turn${bt.length === 1 ? "" : "s"}`
      : `Rewound${replaced ? ` · replaced by turn ${replaced.n}` : ""}`;
    const br = makeBranch("rewind", `rw:${r.uuid}`, label, bt, parent);
    br.replacedBy = parallel ? undefined : replaced?.id;
    br.parallel = parallel;
    parent.branches.push(br);
  }

  /* forks: other sessions that share history with the main line (--fork-session, /branch, /fork). The shared part is
     matched by message id, or by type, time and content when the copy got new ids; the rest becomes a lane off the
     turn where they parted. */
  const fp = (e: E) => (e.timestamp ? `${e.type}|${e.timestamp}|${JSON.stringify(e.message?.content ?? e.attachment ?? e.content ?? "").slice(0, 240)}` : "");
  const byUuid = new Map<string, E>(), byFp = new Map<string, E>();
  const index = (es: E[]) => {
    for (const e of es) {
      if (!byUuid.has(e.uuid)) byUuid.set(e.uuid, e);
      const f = fp(e);
      if (f && !byFp.has(f)) byFp.set(f, e);
    }
  };
  index(main);
  const others = [...bySession.keys()]
    .filter((k) => k !== mainSid)
    .sort((a, b) => tsOf(bySession.get(a)![0]) - tsOf(bySession.get(b)![0]));
  let forks = 0, unrelated = 0;
  /** How many turns a reader sees when following each line: the shared ones up to the fork, then its own */
  const lineTurns = new Map<string, number>();
  for (const sid of others) {
    const es = bySession.get(sid)!;
    let anchor: E | undefined;
    const own: E[] = [];
    for (const e of es) {
      const m = byUuid.get(e.uuid) ?? byFp.get(fp(e));
      if (m && ctx.turnOf.has(m)) anchor = m;
      else if (!m) own.push(e);
    }
    if (!anchor) {
      unrelated++;
      continue;
    }
    const bt = buildTurns(own, "fork", ctx);
    index(own);
    if (!bt.length) continue;
    const at = ctx.turnOf.get(anchor)!;
    const host = at.lane === "main" ? at : (turns.find((x) => x.id === at.parentId) ?? at);
    forks++;
    const k = host.branches.filter((b) => b.kind === "fork").length + 1;
    bt.forEach((t, i) => {
      t.n = host.n;
      t.label = `${host.n}·F${k}${bt.length > 1 ? "." + (i + 1) : ""}`;
    });
    markPushback(bt);
    const name = titles.get(sid) || bt[0].title;
    const br = makeBranch("fork", `fk:${sid}`, `${at.lane === "fork" ? "Fork of a fork" : "Fork"} · ${name}`, bt, host);
    br.sessionId = sid;
    lineTurns.set(sid, host.n + bt.length);
    host.branches.push(br);
  }
  void unrelated;

  /* your next message pushing back marks the turn before it */
  markPushback(turns);
  for (const t of turns) for (const b of t.branches) if (b.kind === "rewind") markPushback(b.turns);
  for (const t of turns) for (const b of t.branches) {
    b.red = b.turns.some((x) => x.red);
    b.amber = b.turns.some((x) => x.amber);
  }

  /* subagents: group sidechain entries, then hang each group off the call that started it */
  const sideBy = new Map<string, E>(side.map((e) => [e.uuid, e]));
  const rootKey = new Map<string, string>();
  const keyOf = (e: E): string => {
    if (e.agentId) return String(e.agentId);
    const path: E[] = [];
    let c: E | undefined = e, k = "";
    while (c) {
      const m = rootKey.get(c.uuid);
      if (m) { k = m; break; }
      path.push(c);
      const p: E | undefined = c.parentUuid ? sideBy.get(c.parentUuid) : undefined;
      if (!p) { k = c.uuid; break; }
      c = p;
    }
    for (const x of path) rootKey.set(x.uuid, k);
    return k;
  };
  const groups = new Map<string, E[]>();
  for (const e of side) {
    const k = keyOf(e);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(e);
  }
  const agentTurns = new Map<string, Turn[]>();
  for (const [k, es] of groups) {
    const bt = buildTurns(es, "agent", ctx);
    if (bt.length) agentTurns.set(k, bt);
  }
  /* every turn that holds a Task call, subagent turns included, so a subagent's own subagents nest under it */
  const owner = new Map<string, Turn>();
  const allTurns = [...turns, ...turns.flatMap((t) => t.branches.flatMap((b) => b.turns)), ...[...agentTurns.values()].flat()];
  for (const t of allTurns) for (const it of t.items) if (it.k === "tool" && it.call.kind === "agent") owner.set(it.call.id, t);
  const unused = new Set(agentTurns.keys());
  const link = (call: ToolCall, key: string) => {
    const bt = agentTurns.get(key)!;
    const t = owner.get(call.id)!;
    if (bt.includes(t)) return;
    bt.forEach((x, i) => {
      if (x.title === "Subagent" || i === 0) x.title = String(call.input.description || x.title);
    });
    const type = String(call.input.subagent_type || metas.get(key)?.agentType || "Subagent");
    const br = makeBranch("agent", `ag:${key}`, `${type} · ${call.summary || "subagent"}`, bt, t);
    t.branches.push(br);
    call.branchId = br.id;
    unused.delete(key);
  };
  for (const c of ctx.agentCalls) if (c.agentId && unused.has(c.agentId) && owner.has(c.id)) link(c, c.agentId);
  for (const c of ctx.agentCalls) {
    if (c.branchId || !owner.has(c.id)) continue;
    const want = String(c.input.prompt ?? "").trim();
    const k = [...unused].find((k) => agentTurns.get(k)![0].prompt.trim() === want && want);
    if (k) link(c, k);
  }
  for (const k of [...unused]) {
    const bt = agentTurns.get(k)!;
    if (!turns.length) break;
    const s = bt[0].start;
    const parent = [...turns].reverse().find((t) => t.start <= s) ?? turns[0];
    const m = metas.get(k);
    const name = String(m?.description || m?.agentType || m?.subagent_type || "Subagent");
    parent.branches.push(makeBranch("agent", `ag:${k}`, name, bt, parent));
  }

  /* labels for subagent turns, down any depth: 12·A, 12·A·B… (rewinds and forks were labelled when built) */
  const labelAgents = (t: Turn, n: number) => {
    t.branches.sort((a, b) => (a.turns[0]?.start ?? 0) - (b.turns[0]?.start ?? 0));
    let k = 0;
    for (const b of t.branches) {
      if (b.kind === "agent") {
        const letter = k < 26 ? String.fromCharCode(65 + k) : `A${k}`;
        k++;
        b.turns.forEach((x, i) => {
          x.n = n;
          x.label = `${t.label}·${letter}${b.turns.length > 1 ? "." + (i + 1) : ""}`;
        });
      }
      for (const x of b.turns) labelAgents(x, n);
    }
  };
  for (const t of turns) labelAgents(t, t.n);

  /* reading order (each turn, then its branches, depth first), lookup, totals */
  const order: Turn[] = [];
  const walk = (t: Turn) => {
    order.push(t);
    for (const b of t.branches) b.turns.forEach(walk);
  };
  turns.forEach(walk);
  const allBranches = order.flatMap((t) => t.branches);
  for (const b of allBranches) {
    b.red = b.turns.some((x) => x.red);
    b.amber = b.turns.some((x) => x.amber);
  }
  const byId = new Map(order.map((t) => [t.id, t]));
  const fileCount = new Map<string, number>();
  for (const t of order) for (const [f, n] of t.files) fileCount.set(f, (fileCount.get(f) ?? 0) + n);
  const stats: Stats = {
    turns: turns.length,
    calls: sum(order, "calls"),
    edits: sum(order, "edits"),
    commands: sum(order, "commands"),
    reads: sum(order, "reads"),
    agents: allBranches.filter((b) => b.kind === "agent").length,
    rewinds: rw,
    forks,
    red: order.filter((t) => t.red).length,
    amber: order.filter((t) => t.amber && !t.red).length,
    files: [...fileCount].sort((a, b) => b[1] - a[1]),
  };
  const images = order.flatMap((t) => t.thumbs);
  /* a file is missing only if no call anywhere opened it (a screenshot saved in one turn may be read in another) */
  const opened = new Set<string>();
  for (const t of order)
    for (const it of t.items)
      if (it.k === "tool" && it.call.images.length && it.call.input.file_path) opened.add(baseName(String(it.call.input.file_path)));
  const missingAll = new Map<string, string>();
  for (const t of order) {
    t.missing = t.missing.filter((m) => !opened.has(baseName(m)));
    for (const m of t.missing) if (!missingAll.has(baseName(m))) missingAll.set(baseName(m), m);
  }
  const missingFiles = [...missingAll.values()];
  const missing = missingFiles.length;
  /* the span of the line being followed: forks made days later would stretch it */
  const times = order.filter((t) => t.lane !== "fork").flatMap((t) => [t.start, t.end]).filter(Number.isFinite);
  const forkSids = new Set(allBranches.filter((b) => b.kind === "fork").map((b) => b.sessionId));
  const lines = [mainSid, ...others]
    .filter((sid) => score(bySession.get(sid) ?? []) > 0)
    .map((sid) => {
      const es = bySession.get(sid) ?? [];
      const kind: "main" | "fork" | "other" = sid === mainSid ? "main" : forkSids.has(sid) ? "fork" : "other";
      return {
        sessionId: sid, kind, main: sid === mainSid, start: tsOf(es[0]),
        title: titles.get(sid) || firstLine(promptOf(es.find((e) => promptOf(e) != null) ?? {}) ?? sid),
        turns: sid === mainSid ? turns.length : (lineTurns.get(sid) ?? score(es)),
      };
    });
  const peak = Math.max(0, ...order.map((t) => t.context));
  return {
    title: titles.get(mainSid) || turns[0]?.title || inputs[0]?.name || "Session",
    mainSession: mainSid,
    lines,
    window: peak > 200_000 ? 1_000_000 : 200_000,
    files: inputs.map((i) => i.name),
    turns, order, byId, stats, warnings, images, missing, missingFiles,
    start: times.length ? Math.min(...times) : NaN,
    end: times.length ? Math.max(...times) : NaN,
  };
}
