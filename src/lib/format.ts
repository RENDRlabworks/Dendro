export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function dur(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}
export const clock = (t: number) =>
  Number.isFinite(t) ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
export const day = (t: number) =>
  Number.isFinite(t) ? new Date(t).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : "";
export const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
