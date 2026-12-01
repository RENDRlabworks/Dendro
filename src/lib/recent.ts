/** Names and dates of recently opened files (never their contents). The only other thing Dendro keeps is where you
 *  dragged cards, per session (see Views.tsx). */
export type Recent = { names: string[]; date: string; turns: number };
const KEY = "dendro.recent";

export function getRecent(): Recent[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((r) => r && Array.isArray(r.names)).slice(0, 8) : [];
  } catch {
    return [];
  }
}
export function addRecent(r: Recent) {
  try {
    const key = r.names.join("|");
    const next = [r, ...getRecent().filter((x) => x.names.join("|") !== key)].slice(0, 8);
    localStorage.setItem(KEY, JSON.stringify(next));
    return next;
  } catch {
    return getRecent();
  }
}
export function clearRecent() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage blocked */
  }
}
