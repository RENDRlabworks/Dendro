/** The pieces on the spine: a turn card, a branch lane, a spine row (node + card + lanes) and the session card */
import { memo } from "react";
import type { Branch, Session, Turn } from "../lib/types";
import { base, clock, cx, day, dur } from "../lib/format";
import { Icon, Tile } from "./Icon";
import { useImages } from "./Gallery";
import { useLines } from "./LineCtx";

export type Pick = (id: string, open?: boolean) => void;

function Count({ k, n, label }: { k: "edit" | "command" | "read" | "agent"; n: number; label: string }) {
  return (
    <span className={cx("cnt", n === 0 && "zero")} title={`${n} ${label}`}>
      <Tile k={k} kind={k} size={16} />
      {n}
    </span>
  );
}

export const Card = memo(function Card({ t, sel, onPick }: { t: Turn; sel: boolean; onPick: Pick }) {
  const img = useImages();
  const shown = t.files.slice(0, 3);
  const more = t.files.length - shown.length;
  const d = dur(t.end - t.start);
  /* a file edited 3+ times shows as an amber chip; its flag pill only appears when the chip doesn't */
  const flags = t.flags.filter((f) => !f.file || !shown.some(([p]) => p === f.file));
  return (
    <div
      role="button"
      tabIndex={0}
      className={cx("card", sel && "sel", t.red ? "is-red" : t.amber && "is-amber")}
      data-tid={t.id}
      onClick={() => onPick(t.id, true)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onPick(t.id, true))}
      aria-label={`Turn ${t.label}: ${t.title}`}
    >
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
        <Count k="edit" n={t.edits} label="edits" />
        <Count k="command" n={t.commands} label="commands" />
        <Count k="read" n={t.reads} label="reads" />
        {t.agents > 0 && <Count k="agent" n={t.agents} label="subagents" />}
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
            <span
              key={i}
              className={cx("th", im.from === "you" && "by-you")}
              title={im.label}
              onClick={(e) => { e.stopPropagation(); img.open(im); }}
            >
              <img src={im.src} alt={im.label} loading="lazy" decoding="async" />
            </span>
          ))}
          {t.thumbs.length > 4 && <span className="th-more">+{t.thumbs.length - 4}</span>}
        </div>
      )}
    </div>
  );
});

export const LaneView = memo(function LaneView({
  b, open, selId, onToggle, onPick,
}: { b: Branch; open: boolean; selId: string | null; onToggle: (id: string) => void; onPick: Pick }) {
  const lines = useLines();
  return (
    <div className={cx("lane", b.kind, open && "open")}>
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
          {b.turns.map((t) => (
            <Card key={t.id} t={t} sel={selId === t.id} onPick={onPick} />
          ))}
        </div>
      )}
    </div>
  );
});

/** One stop on the spine: its node, the time, the card and any branches under it */
export const Row = memo(function Row({
  t, selId, open, onToggle, onPick,
}: { t: Turn; selId: string | null; open: string; onToggle: (id: string) => void; onPick: Pick }) {
  const opened = open ? open.split(",") : [];
  const flag = t.red || t.branches.some((b) => b.red) ? "red" : t.amber || t.branches.some((b) => b.amber) ? "amber" : "";
  return (
    <div className="row" data-row={t.n}>
      <i className={cx("node", flag, selId === t.id && "on")} />
      <span className="when">{clock(t.start)}</span>
      <Card t={t} sel={selId === t.id} onPick={onPick} />
      {t.branches.length > 0 && (
        <div className="lanes">
          {t.branches.map((b) => (
            <LaneView key={b.id} b={b} open={opened.includes(b.id)} selId={selId} onToggle={onToggle} onPick={onPick} />
          ))}
        </div>
      )}
    </div>
  );
});

/** The source of the spine: what was opened and the totals that answer "what happened" at a glance */
export function SessionCard({ s, onJumpFlag }: { s: Session; onJumpFlag: (tone: "red" | "amber") => void }) {
  const st = s.stats;
  const img = useImages();
  const lines = useLines();
  const span = s.end - s.start;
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
        {s.lines.length > 1 && (
          <div className="s-lines">
            <span className="k">{s.lines.length} lines in these files</span>
            {s.lines.map((l) => (
              <button type="button" key={l.sessionId} className={cx("s-line", l.main && "on")} disabled={l.main} onClick={() => lines.follow(l.sessionId)}>
                <Icon k={l.main ? "turn" : "fork"} size={13} />
                <span className="s-lt">{l.title}</span>
                <span className="s-lm">{l.main ? "Following" : `${l.turns} turns · Follow`}</span>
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
              <span className="fchip" key={f} title={f}>
                {base(f)}
                <em>×{n}</em>
              </span>
            ))}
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
