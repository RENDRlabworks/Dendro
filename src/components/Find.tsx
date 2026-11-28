/** Finding things in a long session: search across prompts, replies, files and commands, and a Files view listing
 *  every file Claude changed with the turns that changed it */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Session, Turn } from "../lib/types";
import { base, cx } from "../lib/format";
import { Icon } from "./Icon";

/* ---------------- search ---------------- */

type Hit = { t: Turn; where: string; snip: [string, string, string] };

/** One lower-cased haystack per turn, with what each part is, built once per session */
function useIndex(s: Session) {
  return useMemo(
    () =>
      s.order.map((t) => {
        const parts: [string, string][] = [["Your message", t.prompt], ["Reply", t.outcome]];
        for (const [f] of t.files) parts.push(["File", f]);
        for (const it of t.items) {
          if (it.k === "text") parts.push(["Reply", it.text]);
          if (it.k === "tool") {
            const c = it.call;
            parts.push([c.label, [c.summary, typeof c.input.command === "string" ? c.input.command : "", typeof c.input.pattern === "string" ? c.input.pattern : ""].join(" ")]);
          }
        }
        return { t, parts: parts.filter(([, v]) => v).map(([k, v]) => [k, v, v.toLowerCase()] as const) };
      }),
    [s],
  );
}

export function Search({ s, onGo, mobile }: { s: Session; onGo: (turnId: string) => void; mobile: boolean }) {
  const index = useIndex(s);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(!mobile);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const hits = useMemo<Hit[]>(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    const out: Hit[] = [];
    for (const { t, parts } of index) {
      const p = parts.find(([, , low]) => low.includes(needle));
      if (!p) continue;
      const i = p[2].indexOf(needle), v = p[1];
      const from = Math.max(0, i - 40);
      out.push({ t, where: p[0], snip: [(from ? "…" : "") + v.slice(from, i).replace(/\s+/g, " "), v.slice(i, i + needle.length), v.slice(i + needle.length, i + needle.length + 80).replace(/\s+/g, " ")] });
      if (out.length >= 60) break;
    }
    return out;
  }, [q, index]);
  useEffect(() => setAt(0), [q]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "/" && !(e.target as Element).closest?.("input,textarea")) {
        e.preventDefault();
        setOpen(true);
        requestAnimationFrame(() => input.current?.focus());
      }
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
  const go = (h: Hit) => {
    onGo(h.t.id);
    setQ("");
    input.current?.blur();
    if (mobile) setOpen(false);
  };
  if (!open)
    return (
      <button type="button" className="ib" onClick={() => { setOpen(true); requestAnimationFrame(() => input.current?.focus()); }} aria-label="Search">
        <Icon k="search" size={16} />
      </button>
    );
  return (
    <div className={cx("search", mobile && "m")}>
      <Icon k="search" size={14} />
      <input
        ref={input}
        id="dendro-search"
        type="search"
        value={q}
        placeholder={mobile ? "Search" : "Search prompts, replies, files, commands  /"}
        onChange={(e) => setQ(e.target.value)}
        onBlur={() => mobile && !q && setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(hits.length - 1, a + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
          else if (e.key === "Enter" && hits[at]) go(hits[at]);
          else if (e.key === "Escape") { setQ(""); e.currentTarget.blur(); if (mobile) setOpen(false); }
          e.stopPropagation();
        }}
        aria-label="Search the session"
        autoComplete="off"
      />
      {q.trim().length >= 2 && (
        <div className="hits" role="listbox">
          {!hits.length && <div className="hit-none">Nothing matches “{q.trim()}”</div>}
          {hits.map((h, i) => (
            <button type="button" role="option" aria-selected={i === at} key={h.t.id} className={cx("hit-row", i === at && "on")} onMouseDown={(e) => e.preventDefault()} onClick={() => go(h)} onMouseEnter={() => setAt(i)}>
              <span className="c-n">{h.t.label}</span>
              <span className="hit-b">
                <b>{h.t.title}</b>
                <span>
                  <em>{h.where}</em> {h.snip[0]}
                  <mark>{h.snip[1]}</mark>
                  {h.snip[2]}
                </span>
              </span>
            </button>
          ))}
          {hits.length >= 60 && <div className="hit-none">Showing the first 60</div>}
        </div>
      )}
    </div>
  );
}

/* ---------------- files ---------------- */

type FileRow = { path: string; edits: number; turns: { t: Turn; n: number }[] };

export function FilesPanel({ s, mobile, closing, focus, onClose, onGo }: { s: Session; mobile: boolean; closing: boolean; focus?: string; onClose: () => void; onGo: (turnId: string) => void }) {
  const [q, setQ] = useState("");
  const rows = useMemo<FileRow[]>(() => {
    const m = new Map<string, FileRow>();
    for (const t of s.order)
      for (const [f, n] of t.files) {
        if (!m.has(f)) m.set(f, { path: f, edits: 0, turns: [] });
        const r = m.get(f)!;
        r.edits += n;
        r.turns.push({ t, n });
      }
    return [...m.values()].sort((a, b) => b.turns.length - a.turns.length || b.edits - a.edits);
  }, [s]);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    body.current?.querySelector<HTMLElement>(`[data-file="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: "start" });
  }, [focus]);
  const shown = q ? rows.filter((r) => r.path.toLowerCase().includes(q.toLowerCase())) : rows;
  const dir = (p: string) => p.split(/[\\/]/).slice(-3, -1).join("/");
  return (
    <aside className={cx("detail", mobile ? "sheet" : "side", closing && "closing")} aria-label="Files">
      {mobile && <button type="button" className="grab" onClick={onClose} aria-label="Close" />}
      <div className="dt-head">
        <span className="tile t-edit" style={{ width: 30, height: 30 }}><Icon k="edit" size={18} /></span>
        <div className="dt-tt">
          <b>Files</b>
          <span>{rows.length} changed · {s.stats.edits} edits · most churn first</span>
        </div>
        <div className="dt-nav">
          <button type="button" className="ib" onClick={onClose} aria-label="Close"><Icon k="x" size={16} /></button>
        </div>
      </div>
      <div className="dt-body" ref={body}>
        <input className="f-filter" id="dendro-file-filter" type="search" placeholder="Filter files" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        {!rows.length && <p className="g-empty">Claude didn't change any files in this session.</p>}
        {shown.map((r) => (
          <section key={r.path} className={cx("f-row", focus === r.path && "on")} data-file={r.path}>
            <div className="f-h" title={r.path}>
              <b>{base(r.path)}</b>
              <span className="f-dir">{dir(r.path)}</span>
              {r.turns.length >= 5 && <span className="pill amber" title="Changed again and again across the session"><i />{r.turns.length} turns</span>}
              <span className="f-n">{r.edits} edit{r.edits === 1 ? "" : "s"}</span>
            </div>
            <div className="f-turns">
              {r.turns.map(({ t, n }) => (
                <button type="button" key={t.id} className={cx("f-turn", t.red ? "red" : t.amber && "amber")} onClick={() => onGo(t.id)} title={t.title}>
                  {t.label}
                  {n > 1 && <em>×{n}</em>}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </aside>
  );
}
