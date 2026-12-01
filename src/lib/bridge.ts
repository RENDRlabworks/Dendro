/** The local bridge (bin/dendro.mjs, or the dev server): lists the Claude Code sessions on this computer, reads one,
 *  and tells the page when it changes. Only on localhost; a copy of Dendro opened from disk or hosted anywhere else
 *  never asks. */
import type { Input } from "./parse";

export type LocalSession = {
  key: string;
  project: string;
  id: string;
  cwd: string;
  branch: string;
  title: string;
  prompt: string;
  mtime: string;
  size: number;
  agents: number;
  /** Which folder it was found in: "~/.claude" for Claude Code's own, "Desktop app", or another path */
  source: string;
};

export const hasBridge = /^https?:$/.test(location.protocol) && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

export async function listLocal(): Promise<LocalSession[] | null> {
  if (!hasBridge) return null;
  try {
    const r = await fetch("/api/sessions", { cache: "no-store" });
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return null;
    const b = await r.json();
    return Array.isArray(b.sessions) ? b.sessions : null;
  } catch {
    return null;
  }
}

export async function readLocal(key: string): Promise<Input[]> {
  const r = await fetch(`/api/session?key=${encodeURIComponent(key)}`, { cache: "no-store" });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error === "No such session" ? "That session isn't on this computer any more." : b.error || "Couldn't read that session.");
  return b.files;
}

type Handlers = { change?: () => void; open?: (e: { key: string; hook: boolean; title: string }) => void };
/** Follow one session (or none, on the start screen) and hear when a hook asks to open one */
export function watchLocal(key: string, on: Handlers) {
  if (!hasBridge || typeof EventSource !== "function") return () => {};
  const es = new EventSource(`/api/events${key ? `?key=${encodeURIComponent(key)}` : ""}`);
  es.addEventListener("change", () => on.change?.());
  es.addEventListener("open", (e) => {
    try {
      on.open?.(JSON.parse((e as MessageEvent).data));
    } catch {
      /* a malformed event: ignore it */
    }
  });
  return () => es.close();
}

/** The session in the address (?s=project/id), so a refresh or a link from the hook reopens it */
export function keyInUrl() {
  return new URLSearchParams(location.search).get("s");
}
export function setKeyInUrl(key: string | null) {
  try {
    history.replaceState(null, "", key ? `?s=${encodeURIComponent(key)}` : location.pathname);
  } catch {
    /* some embedded views don't allow it */
  }
}

/** The project's folder name, from its working directory (or the encoded folder name when that's unknown) */
export function projectName(s: LocalSession) {
  if (s.cwd) return s.cwd.split(/[\\/]/).filter(Boolean).pop() ?? s.cwd;
  return s.project.replace(/^-+/, "").split("-").pop() || s.project;
}

export function ago(iso: string, now = Date.now()) {
  const m = Math.round((now - Date.parse(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = new Date(iso);
  return d.toLocaleDateString([], { month: "short", day: "numeric", ...(d.getFullYear() !== new Date(now).getFullYear() && { year: "numeric" }) });
}
