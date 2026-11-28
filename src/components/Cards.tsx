/** The pieces on the spine: a turn card, a branch lane (lanes nest to any depth), a spine row (time, node, markers,
 *  card and lanes) and the session card */
import { memo } from "react";
import type { Branch, Session, Turn } from "../lib/types";
import { base, clock, cx, day, dur } from "../lib/format";
import { Icon, Tile } from "./Icon";
import { useImages } from "./Gallery";
import { useLines } from "./LineCtx";

export type Pick = (id: string, open?: boolean) => void;

const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

function Count({ kind, n, label }: { kind: "edit" | "command" | "read" | "agent"; n: number; label: string }) {
  if (!n) return null;
  return (
    <span className="cnt" title={`${n} ${label}`}>
      <Tile k={kind} kind={kind} size={16} />
      {n}
    </span>
  );
}

/** How full the context was when the turn ended */
function Ctx({ t, window }: { t: Turn; window: number }) {
  if (!t.context) return null;
  const f = Math.min(1, t.context / window);
  return (
    <span className={cx("ctx", f > 0.8 && "hi")} title={`Context ${k(t.context)} of ${k(window)} tokens · ${k(t.out)} written${t.model ? ` · ${t.model}` : ""}`}>
      <i style={{ width: `${Math.max(4, f * 100)}%` }} />
    </span>
  );
}

export const Card = memo(function Card({ t, sel, onPick, window }: { t: Turn; sel: boolean; onPick: Pick; window: number }) {
  const img = useImages();
  const shown = t.files.slice(0, 3);
  const more = t.files.length - shown.length;
  const d = dur(t.end - t.start);
  /* a file edited 3+ times shows as an amber chip; its flag pill only appears when the chip doesn't */
  const flags = t.flags.filter((f) => !f.file || !shown.some(([p]) => p === f.file));
  return (
    <div className={cx("card", sel && "sel", t.red ? "is-red" : t.amber && "is-amber")} data-tid={t.id}>
      {/* the whole card is this one button; the thumbnails sit above it as buttons of their own */}
      <button type="button" className="hit" onClick={() => onPick(t.id, true)} aria-label={`Open turn ${t.label}: ${t.title}`} />
      <div className="c-top">
        <span className="c-n">{t.label}</span>
        <span className="c-title">{t.title}</span>
      </div>
      {t.outcome && (
        <div className="c-out" title={t.outcome}>
          <Icon k="reply" size={12} />
          <span>{t.outcome}</span>
        </div>
      )}
      <div className="c-meta">
        <Count kind="edit" n={t.edits} label="edits" />
        <Count kind="command" n={t.commands} label="commands" />
        <Count kind="read" n={t.reads} label="reads" />
        <Count kind="agent" n={t.agents} label="subagents" />
        {!t.calls && <span className="c-none">No tool calls</span>}
        <Ctx t={t} window={window} />
        {d && <span className="c-dur">{d}</span>}
      </div>
      {shown.length > 0 && (
        <div className="c-files">
          {shown.map(([f, n]) => (
            <span className={cx("fchip", n >= 3 && "hot")} key={f} title={n >= 3 ? `${f}: edited ${n} times` : f}>
              {base(f)}
              {n > 1 && <em>×{n}</em>}
            </span>
          ))}
          {more > 0 && <span className="fmore">+{more}</span>}
        </div>
      )}
      {(flags.length > 0 || t.retries > 0) && (
        <div className="c-flags">
          {flags.slice(0, 4).map((f) => (
            <span className={`pill ${f.tone}`} key={f.label} title={f.detail}>
              <i />
              {f.label}
            </span>
          ))}
          {flags.length > 4 && <span className="pill">+{flags.length - 4}</span>}
          {t.retries > 0 && (
            <span className="pill quiet" title="Failed, then fixed later in the same turn">
              {t.retries} retr{t.retries === 1 ? "y" : "ies"}
            </span>
          )}
        </div>
      )}
      {t.thumbs.length > 0 && (
        <div className="c-thumbs">
          {t.thumbs.slice(0, 4).map((im, i) => (
            <button type="button" key={i} className={cx("th", im.from === "you" && "by-you")} title={im.label} aria-label={`View image: ${im.label}`} onClick={() => img.open(im)}>
              <img src={im.src} alt="" loading="lazy" decoding="async" />
            </button>
          ))}
          {t.thumbs.length > 4 && <span className="th-more">+{t.thumbs.length - 4}</span>}
        </div>
      )}
    </div>
  );
});

type LaneProps = { b: Branch; expanded: Set<string>; selId: string | null; onToggle: (id: string) => void; onPick: Pick; window: number; replacedBy?: Turn };

/** Files an abandoned attempt changed: unless you restored code when you rewound, those edits are still on disk */
function Leftovers({ b }: { b: Branch }) {
  const files = [...new Set(b.turns.flatMap((t) => t.files.map(([f]) => f)))];
  if (b.kind !== "rewind" || b.parallel || !files.length) return null;
  return (
    <p className="leftover" title={files.join("\n")}>
      Its edits stay on disk unless you restored code when you rewound: {files.slice(0, 3).map(base).join(", ")}
      {files.length > 3 ? ` and ${files.length - 3} more` : ""}
    </p>
  );
}

export const LaneView = memo(function LaneView({ b, expanded, selId, onToggle, onPick, window }: LaneProps) {
  const lines = useLines();
  const open = expanded.has(b.id);
  return (
    <div className={cx("lane", b.kind, b.parallel && "parallel", open && "open")}>
      <button type="button" className="lane-tog" onClick={() => onToggle(b.id)} aria-expanded={open} title={`${b.label} · ${b.sub}`}>
        <Tile k={b.kind} kind={b.kind} size={18} />
        <span className="lane-l">{b.label}</span>
        <span className="lane-m">{b.sub}</span>
        {b.red ? <i className="fd red" /> : b.amber ? <i className="fd amber" /> : null}
        <Icon k="chev" size={14} className="chev" />
      </button>
      {open && (
        <div className="lane-body">
          {b.kind === "fork" && b.sessionId != null && (
            <button type="button" className="follow" onClick={() => lines.follow(b.sessionId!)}>
              Follow this line
              <Icon k="chev" size={12} />
            </button>
          )}
          <Leftovers b={b} />
          {b.turns.map((t) => (
            <div className="lane-turn" key={t.id}>
              <Card t={t} sel={selId === t.id} onPick={onPick} window={window} />
              {t.branches.length > 0 && (
                <div className="lanes nested">
                  {t.branches.map((x) => (
                    <LaneView key={x.id} b={x} expanded={expanded} selId={selId} onToggle={onToggle} onPick={onPick} window={window} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

/** "14 min later", "2 h later", "Next day 09:12": shown on the spine when you stepped away */
export function gapLabel(prevEnd: number, start: number) {
  const g = start - prevEnd;
  if (!Number.isFinite(g) || g < 5 * 60_000) return "";
  const a = new Date(prevEnd), b = new Date(start);
  if (a.toDateString() !== b.toDateString())
    return `${b.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}, ${clock(start)}`;
  const m = Math.round(g / 60_000);
  return m < 60 ? `${m} min later` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min ` : ""}later`;
}

/** One stop on the spine: the time, its node, a gap or compaction marker, the card and any branches beside it */
export const Row = memo(function Row({
  t, selId, expanded, onToggle, onPick, gap, window,
}: { t: Turn; selId: string | null; expanded: Set<string>; onToggle: (id: string) => void; onPick: Pick; gap: string; window: number }) {
  const deep = (x: Turn): boolean => x.red || x.branches.some((b) => b.turns.some(deep));
  const warm = (x: Turn): boolean => x.amber || x.branches.some((b) => b.turns.some(warm));
  const flag = deep(t) ? "red" : warm(t) ? "amber" : "";
  const marks = !!gap || !!t.compacted;
  return (
    <div className={cx("row", marks && "has-mark")} data-row={t.n}>
      {marks && (
        <div className="marks">
          {gap && <span className="gap">{gap}</span>}
          {t.compacted && <span className="cmark" title="The conversation was summarised to free up context">Context compacted{t.compacted !== "compacted" && t.compacted !== "summary" ? ` · ${t.compacted}` : ""}</span>}
        </div>
      )}
      <i className={cx("node", flag, selId === t.id && "on")} />
      <span className="when">{clock(t.start)}</span>
      <Card t={t} sel={selId === t.id} onPick={onPick} window={window} />
      {t.branches.length > 0 && (
        <div className="lanes">
          {t.branches.map((b) => (
            <LaneView key={b.id} b={b} expanded={expanded} selId={selId} onToggle={onToggle} onPick={onPick} window={window} />
          ))}
        </div>
      )}
    </div>
  );
});

/** The source of the spine: what was opened and the totals that answer "what happened" at a glance */
export function SessionCard({ s, onJumpFlag, onFiles }: { s: Session; onJumpFlag: (tone: "red" | "amber") => void; onFiles: (file?: string) => void }) {
  const st = s.stats;
  const img = useImages();
  const lines = useLines();
  const span = s.end - s.start;
  const forks = s.lines.filter((l) => l.kind !== "other");
  const others = s.lines.filter((l) => l.kind === "other");
  return (
    <div className="row src">
      <i className="node src" />
      <div className="card scard">
        <div className="s-head">
          <Tile k="read" kind="turn" size={28} />
          <div className="s-tt">
            <b>{s.title}</b>
            <span>
              {s.sample ? "Sample session · " : ""}
              {day(s.start)} · {clock(s.start)} to {clock(s.end)}
            </span>
          </div>
        </div>
        <div className="s-grid">
          <div><b>{st.turns}</b><span>turns</span></div>
          <div><b>{dur(span) || "–"}</b><span>elapsed</span></div>
          <div><b>{st.edits}</b><span>edits</span></div>
          <div><b>{st.commands}</b><span>commands</span></div>
          <div><b>{st.reads}</b><span>reads</span></div>
          <div><b>{st.agents + st.rewinds + st.forks}</b><span>branches</span></div>
        </div>
        <div className="s-flags">
          <button type="button" className="pill red" disabled={!st.red} onClick={() => onJumpFlag("red")}>
            <i />{st.red} with errors
          </button>
          <button type="button" className="pill amber" disabled={!st.amber} onClick={() => onJumpFlag("amber")}>
            <i />{st.amber} to check
          </button>
        </div>
        {forks.length > 1 && (
          <div className="s-lines">
            <span className="k">{forks.length} lines of this session</span>
            {forks.map((l) => (
              <button type="button" key={l.sessionId} className={cx("s-line", l.main && "on")} disabled={l.main} onClick={() => lines.follow(l.sessionId)}>
                <Icon k={l.main ? "turn" : "fork"} size={13} />
                <span className="s-lt">{l.title}</span>
                <span className="s-lm">{l.main ? "Following" : `${l.turns} turns · Follow`}</span>
              </button>
            ))}
          </div>
        )}
        {others.length > 0 && (
          <div className="s-lines">
            <span className="k">{others.length} other session{others.length === 1 ? "" : "s"} in these files</span>
            {others.map((l) => (
              <button type="button" key={l.sessionId} className="s-line" onClick={() => lines.follow(l.sessionId)}>
                <Icon k="turn" size={13} />
                <span className="s-lt">{l.title}</span>
                <span className="s-lm">{day(l.start)} · {l.turns} turns · Open</span>
              </button>
            ))}
          </div>
        )}
        {(s.images.length > 0 || s.missing > 0) && (
          <button type="button" className="s-imgs" onClick={img.gallery}>
            <span className="s-stack">
              {s.images.slice(-3).map((im, i) => <img key={i} src={im.src} alt="" loading="lazy" />)}
            </span>
            <span className="s-il">
              <b>{s.images.length} image{s.images.length === 1 ? "" : "s"}</b>
              <span>{s.images.filter((i) => i.from === "claude").length} from Claude{s.missing ? ` · ${s.missing} not in the file` : ""}</span>
            </span>
            <Icon k="chev" size={14} className="chev" />
          </button>
        )}
        {st.files.length > 0 && (
          <div className="s-files">
            <span className="k">Most edited</span>
            {st.files.slice(0, 4).map(([f, n]) => (
              <button type="button" className="fchip btn" key={f} title={`${f}: see every turn that changed it`} onClick={() => onFiles(f)}>
                {base(f)}
                <em>×{n}</em>
              </button>
            ))}
            <button type="button" className="lnk sm" onClick={() => onFiles()}>All {st.files.length} files</button>
          </div>
        )}
        {s.warnings.map((w) => (
          <p className="s-warn" key={w}>{w}</p>
        ))}
        <p className="s-files-in" title={s.files.join("\n")}>
          {s.files.length === 1 ? base(s.files[0]) : `${s.files.length} files · ${s.files.map(base).join(", ")}`}
        </p>
      </div>
    </div>
  );
}
