/** The pieces on the spine: a turn card, a branch lane (lanes nest to any depth), a spine row (time, node, markers,
 *  card and lanes) and the session card */
import { memo, useRef, useState } from "react";
import type { Branch, Img, Session, Turn } from "../lib/types";
import { base, clock, cx, day, dur, plural } from "../lib/format";
import { Icon, Tile } from "./Icon";
import { GalleryGrid, Missing, useImages } from "./Gallery";
import { useLines } from "./LineCtx";
import { useMorph } from "./Morph";

export type Pick = (id: string, open?: boolean) => void;

const tok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
/** What a turn mostly did, for its tile */
const did = (t: Turn) => (t.edits ? "edit" : t.commands ? "command" : t.agents ? "agent" : t.reads ? "read" : null);
/** Thumbnails in a row, the last tile counting the rest */
function Media({ imgs, max = 4, onOpen }: { imgs: Img[]; max?: number; onOpen: (im: Img) => void }) {
  if (!imgs.length) return null;
  const shown = imgs.slice(0, imgs.length > max ? max - 1 : max);
  return (
    <div className="c-media">
      {shown.map((im, i) => (
        <button type="button" key={i} className={cx("th", im.from === "you" && "by-you")} title={im.label} aria-label={`View image: ${im.label}`} onClick={() => onOpen(im)}>
          <img src={im.src} alt="" loading="lazy" decoding="async" />
        </button>
      ))}
      {imgs.length > shown.length && <span className="th-more">+{imgs.length - shown.length}</span>}
    </div>
  );
}

/** A turn at a glance: what it mostly did, your message and what Claude says it did, any images, how full the
 *  context got and how it went. Everything else is one click away, in the modal the card opens into. */
export const Card = memo(function Card({ t, sel, onPick, window }: { t: Turn; sel: boolean; onPick: Pick; window: number }) {
  const img = useImages();
  const k = did(t);
  const f = t.context && window ? Math.min(1, t.context / window) : 0;
  const status = t.red ? ["red", "Failed"] : t.amber ? ["amber", "Check"] : ["", "Done"];
  const why = t.flags.map((x) => x.label).join("\n");
  return (
    <div className={cx("card", sel && "sel", t.red ? "is-red" : t.amber && "is-amber")} data-tid={t.id}>
      <button type="button" className="hit" onClick={() => onPick(t.id, true)} aria-label={`Open turn ${t.label}: ${t.title}`} />
      <div className="c-head">
        {k ? <Tile k={k} kind={k} size={30} /> : <Tile k="reply" kind="turn" size={30} />}
        <div className="c-tt">
          <b className="c-title">{t.title}</b>
          <span className="c-sub">{t.outcome || (t.calls ? plural(t.calls, "tool call") : "No tool calls")}</span>
        </div>
        <span className="c-n">{t.label}</span>
      </div>
      <Media imgs={t.thumbs} onOpen={img.open} />
      <div className="c-foot">
        {f > 0 ? (
          <>
            <span className={cx("c-bar", f > 0.8 && "hi")} title={`Context ${tok(t.context)} of ${tok(window)} tokens`}>
              <i style={{ width: `${Math.max(3, f * 100)}%` }} />
            </span>
            <span className="c-fig">{tok(t.context)}/{tok(window)}</span>
          </>
        ) : (
          <span className="c-fig">{plural(t.calls, "call")}</span>
        )}
        <span className={cx("c-status", status[0])} title={why || undefined}>
          <i />
          {status[1]}
          {t.flags.length > 1 && <em>{t.flags.length}</em>}
        </span>
      </div>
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
    <div className={cx("lane", b.kind, b.parallel && "parallel", open && "open")} data-bid={b.id}>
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

type SessProps = { s: Session; onJumpFlag: (tone: "red" | "amber") => void; onFiles: (file?: string) => void };

/** The source of the spine, at a glance: what was opened, how long and how big, and what went wrong. It opens into a
 *  modal with the rest. */
export function SessionCard({ s, onJumpFlag, onOpen }: Omit<SessProps, "onFiles"> & { onOpen: () => void }) {
  const st = s.stats;
  const img = useImages();
  return (
    <div className="row src">
      <i className="node src" />
      <div className="card scard">
        <button type="button" className="hit" onClick={onOpen} aria-label={`Open the session: ${s.title}`} />
        <div className="c-head">
          <Tile k="read" kind="turn" size={30} />
          <div className="c-tt">
            <b className="c-title">{s.title}</b>
            <span className="c-sub">
              {s.sample ? "Sample · " : ""}
              {day(s.start)} · {clock(s.start)}
            </span>
          </div>
        </div>
        <Media imgs={[...s.images].reverse()} max={5} onOpen={img.open} />
        <div className="c-foot">
          <span className="c-fig">{st.turns} turns · {dur(s.end - s.start) || "–"}</span>
          <button type="button" className="c-status red btn" disabled={!st.red} onClick={() => onJumpFlag("red")} title="Next turn with errors">
            <i />{st.red}
          </button>
          <button type="button" className="c-status amber btn" disabled={!st.amber} onClick={() => onJumpFlag("amber")} title="Next turn to check">
            <i />{st.amber}
          </button>
        </div>
      </div>
    </div>
  );
}

function SessionFlags({ s, onJumpFlag }: { s: Session; onJumpFlag: SessProps["onJumpFlag"] }) {
  const st = s.stats;
  return (
    <div className="s-flags">
      <button type="button" className="pill red" disabled={!st.red} onClick={() => onJumpFlag("red")}>
        <i />{st.red} with errors
      </button>
      <button type="button" className="pill amber" disabled={!st.amber} onClick={() => onJumpFlag("amber")}>
        <i />{st.amber} to check
      </button>
    </div>
  );
}

/** The session in full: lines, images and files on the left, the totals on the right */
export function SessionPanel({ s, onJumpFlag, onFiles, onGo, mobile, closing, onClose }: SessProps & { onGo: (turnId: string) => void; mobile: boolean; closing: boolean; onClose: () => void }) {
  const st = s.stats;
  const img = useImages();
  const [imgs, setImgs] = useState(false);
  const lines = useLines();
  const root = useRef<HTMLElement>(null);
  useMorph(root, ".scard", closing, !mobile);
  const forks = s.lines.filter((l) => l.kind !== "other");
  const others = s.lines.filter((l) => l.kind === "other");
  const facts = (
    <div className="facts">
      <div className="dr"><span className="k">Turns</span><span className="v">{st.turns}</span></div>
      <div className="dr"><span className="k">Elapsed</span><span className="v">{dur(s.end - s.start) || "–"}<small>{clock(s.start)} to {clock(s.end)}</small></span></div>
      <div className="dr"><span className="k">Edits</span><span className="v">{st.edits}</span></div>
      <div className="dr"><span className="k">Commands</span><span className="v">{st.commands}</span></div>
      <div className="dr"><span className="k">Reads</span><span className="v">{st.reads}</span></div>
      <div className="dr"><span className="k">Branches</span><span className="v">{st.agents + st.rewinds + st.forks}<small>{plural(st.agents, "subagent")} · {plural(st.rewinds, "rewind")} · {plural(st.forks, "fork")}</small></span></div>
    </div>
  );
  const main = (
    <>
      <SessionFlags s={s} onJumpFlag={(tone: "red" | "amber") => { onClose(); onJumpFlag(tone); }} />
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
        <div className={cx("s-gal", imgs && "open")}>
        <button type="button" className="s-imgs" onClick={() => setImgs((v) => !v)} aria-expanded={imgs}>
          <span className="s-stack">
            {s.images.slice(-3).map((im, i) => <img key={i} src={im.src} alt="" loading="lazy" />)}
          </span>
          <span className="s-il">
            <b>{s.images.length} image{s.images.length === 1 ? "" : "s"}</b>
            <span>{s.images.filter((i) => i.from === "claude").length} from Claude{s.missing ? ` · ${s.missing} not in the file` : ""}</span>
          </span>
          <Icon k="chev" size={14} className="chev" />
        </button>
        {/* the images fold open under the row, in this modal */}
        <div className="s-gal-body" inert={!imgs || undefined}>
          <div className="s-gal-in">
            {s.missing > 0 && <Missing n={s.missing} files={s.missingFiles} onAdd={img.addImages} />}
            <GalleryGrid s={s} onGo={onGo} />
          </div>
        </div>
        </div>
      )}
      {st.files.length > 0 && (
        <div className="s-files">
          <span className="k">Most edited</span>
          {st.files.slice(0, 6).map(([f, n]) => (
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
    </>
  );
  const tone = st.red ? ["red", `${st.red} with errors`] : st.amber ? ["amber", `${st.amber} to check`] : ["quiet", "No flags"];
  return (
    <aside ref={root} className={cx("detail", mobile ? "sheet" : "modal", closing && "closing")} aria-label={s.title} role={mobile ? undefined : "dialog"} aria-modal={!mobile || undefined}>
      {mobile && <button type="button" className="grab" onClick={onClose} aria-label="Close" />}
      <div className="dt-head">
        <Tile k="read" kind="turn" size={30} />
        <div className="dt-tt">
          <b>{s.title}</b>
          <span>{s.sample ? "Sample session · " : ""}{day(s.start)} · {clock(s.start)} to {clock(s.end)}</span>
        </div>
        <span className={cx("pill", "dt-status", tone[0])}><i />{tone[1]}</span>
        <div className="dt-nav">
          <button type="button" className="ib" onClick={onClose} aria-label="Close"><Icon k="x" size={16} /></button>
        </div>
      </div>
      {mobile ? (
        <div className="dt-body">{facts}{main}</div>
      ) : (
        <div className="dt-cols">
          <div className="dt-body s-body">{main}</div>
          <div className="dt-side">{facts}</div>
        </div>
      )}
    </aside>
  );
}
