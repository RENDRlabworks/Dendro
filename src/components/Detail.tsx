/** A turn in full: the prompt and its images, Claude's words, and every tool call as a row that opens to input and
 *  output. A bottom sheet on the phone, a side panel on the desktop. */
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import type { Item, Session, ToolCall, Turn } from "../lib/types";
import { hunkLines, lineDiff, type DLine } from "../lib/diff";
import { base, clock, cx, dur, plural } from "../lib/format";
import { Icon, Tile, iconFor } from "./Icon";
import { Missing, Strip, useImages } from "./Gallery";

type Props = {
  s: Session;
  t: Turn;
  mobile: boolean;
  closing: boolean;
  onClose: () => void;
  onStep: (d: 1 | -1) => void;
  onBranch: (branchId: string) => void;
  onGo: (turnId: string) => void;
};

/* -------- text -------- */

function inline(s: string, key: string): ReactNode[] {
  return s.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((p, i) =>
    p.startsWith("`") && p.endsWith("`") && p.length > 2 ? (
      <code key={key + i}>{p.slice(1, -1)}</code>
    ) : p.startsWith("**") && p.endsWith("**") && p.length > 4 ? (
      <b key={key + i}>{p.slice(2, -2)}</b>
    ) : (
      p
    ),
  );
}
/** Light markdown: fenced code, inline code and bold; everything else stays as written */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/```[^\n]*\n?/);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <pre className="code" key={i}>{p.replace(/\n$/, "")}</pre>
        ) : p.trim() ? (
          <div className="prose" key={i}>{inline(p.replace(/^\n+|\n+$/g, ""), `p${i}`)}</div>
        ) : null,
      )}
    </>
  );
}

function Long({ text, limit = 4000, className = "code" }: { text: string; limit?: number; className?: string }) {
  const [all, setAll] = useState(false);
  const cut = !all && text.length > limit;
  return (
    <>
      <pre className={className}>{cut ? text.slice(0, limit) + "\n…" : text}</pre>
      {cut && (
        <button type="button" className="more" onClick={() => setAll(true)}>
          Show all · {(text.length / 1024).toFixed(1)} KB
        </button>
      )}
    </>
  );
}

/* -------- diffs -------- */

function DiffView({ lines }: { lines: DLine[] }) {
  const [all, setAll] = useState(false);
  const cap = 300, shown = all ? lines : lines.slice(0, cap);
  const add = lines.filter((l) => l.t === "+").length, del = lines.filter((l) => l.t === "-").length;
  return (
    <div className="diff">
      <div className="diff-h">
        <span className="add-n">+{add}</span>
        <span className="del-n">−{del}</span>
      </div>
      <div className="diff-b">
        {shown.map((l, i) => (
          <div key={i} className={cx("dl", l.t === "+" ? "add" : l.t === "-" ? "del" : l.t === "@" ? "hunk" : "ctx")}>
            <span className="ln">{l.t === "+" ? l.b : l.t === "@" ? "" : l.a}</span>
            <span className="sg">{l.t === "@" ? "" : l.t}</span>
            <code>{l.s || " "}</code>
          </div>
        ))}
      </div>
      {lines.length > cap && !all && (
        <button type="button" className="more" onClick={() => setAll(true)}>
          Show {lines.length - cap} more lines
        </button>
      )}
    </div>
  );
}

function diffFor(c: ToolCall): DLine[] | null {
  const i = c.input;
  if (c.patch?.length) return hunkLines(c.patch);
  if (c.name === "Edit") return lineDiff(String(i.old_string ?? ""), String(i.new_string ?? ""));
  if (c.name === "MultiEdit" && Array.isArray(i.edits))
    return (i.edits as { old_string?: string; new_string?: string }[]).flatMap((e, k) => [
      ...(k ? [{ t: "@" as const, s: `edit ${k + 1}` }] : []),
      ...lineDiff(String(e.old_string ?? ""), String(e.new_string ?? "")),
    ]);
  if (c.name === "Write") return lineDiff("", String(i.content ?? ""));
  if (c.name === "NotebookEdit") return lineDiff("", String(i.new_source ?? ""));
  return null;
}

/* -------- tool rows -------- */

function ToolInput({ c }: { c: ToolCall }) {
  const i = c.input;
  if (c.kind === "edit") {
    const d = diffFor(c);
    return (
      <>
        <div className="io-k">{String(i.file_path ?? i.notebook_path ?? "")}</div>
        {d ? <DiffView lines={d} /> : <Long text={JSON.stringify(i, null, 2)} />}
      </>
    );
  }
  if (c.kind === "command")
    return (
      <>
        {!!i.description && <div className="io-k">{String(i.description)}</div>}
        <Long text={"$ " + String(i.command ?? "")} />
      </>
    );
  if (c.name === "Read")
    return (
      <div className="io-k">
        {String(i.file_path ?? "")}
        {i.offset != null && ` · from line ${i.offset}`}
        {i.limit != null && ` · ${i.limit} lines`}
      </div>
    );
  if (c.kind === "agent")
    return (
      <>
        <div className="io-k">{String(i.subagent_type ?? "Subagent")} · {String(i.description ?? "")}</div>
        <Long text={String(i.prompt ?? "")} className="code wrap" />
      </>
    );
  if (c.name === "TodoWrite" && Array.isArray(i.todos))
    return (
      <ul className="todos">
        {(i.todos as { content?: string; status?: string }[]).map((x, k) => (
          <li key={k} className={x.status}>{x.content}</li>
        ))}
      </ul>
    );
  return <Long text={JSON.stringify(i, null, 2)} />;
}

const ToolRow = memo(function ToolRow({ c, onBranch }: { c: ToolCall; onBranch: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const img = useImages();
  const quietOut = c.kind === "edit" && !c.error && c.result.length < 300;
  return (
    <div className={cx("tr", open && "open", c.error && "err", c.rejected && "rej")}>
      <button type="button" className="tr-h" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Tile k={iconFor(c)} kind={c.name === "WebFetch" || c.name === "WebSearch" ? "web" : c.kind} size={20} />
        <span className="tr-n">{c.label}</span>
        <span className="tr-s">{c.summary}</span>
        {c.error && <span className="pill red"><i />Failed</span>}
        {c.rejected && <span className="pill amber"><i />Stopped</span>}
        {!c.hasResult && <span className="pill">No result</span>}
        {c.images.length > 0 && (
          <span className="tr-img" role="button" tabIndex={-1} onClick={(e) => { e.stopPropagation(); img.open(c.images[0]); }} title="View image">
            <img src={c.images[0].src} alt="" loading="lazy" />
            {c.images.length > 1 && <em>{c.images.length}</em>}
          </span>
        )}
        {c.ms != null && c.ms >= 1000 && <span className="tr-ms">{dur(c.ms)}</span>}
        <Icon k="chev" size={14} className="chev" />
      </button>
      {open && (
        <div className="tr-b">
          <div className="io-l">Input</div>
          <ToolInput c={c} />
          {c.branchId && (
            <button type="button" className="bg sm" onClick={() => onBranch(c.branchId!)}>
              <Icon k="agent" size={14} /> Show the subagent's branch
            </button>
          )}
          {c.hasResult && (
            <>
              <div className="io-l">{c.error ? "Error" : "Output"}</div>
              {c.result ? <Long text={c.result} className={cx("code", quietOut && "quiet", c.error && "bad")} /> : !c.images.length && <div className="io-k">No output</div>}
              {c.images.length > 0 && <Strip images={c.images} />}
              {c.imageRefs.length > 0 && <div className="io-k">Saved, not in the session: {c.imageRefs.join(", ")}</div>}
            </>
          )}
        </div>
      )}
    </div>
  );
});

function Thinking({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cx("think", open && "open")}>
      <button type="button" className="think-h" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon k="think" size={14} />
        <span>Thinking</span>
        {!open && <span className="think-p">{text.slice(0, 140)}</span>}
        <Icon k="chev" size={14} className="chev" />
      </button>
      {open && <div className="think-b prose">{text}</div>}
    </div>
  );
}

function ItemView({ it, onBranch }: { it: Item; onBranch: (id: string) => void }) {
  if (it.k === "text") return <div className="say"><Rich text={it.text} /></div>;
  if (it.k === "thinking") return <Thinking text={it.text} />;
  if (it.k === "note") return <div className={`note ${it.tone}`}><i />{it.text}</div>;
  return <ToolRow c={it.call} onBranch={onBranch} />;
}

export function Detail({ s, t, mobile, closing, onClose, onStep, onBranch, onGo }: Props) {
  const img = useImages();
  const claudeImgs = t.thumbs.filter((i) => i.from === "claude");
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [t.id]);
  const parent = t.parentId ? s.byId.get(t.parentId) : null;
  const branch = parent?.branches.find((b) => b.id === t.branchId);
  const head = t.lane === "main" ? `Turn ${t.n}` : branch?.label ?? (t.lane === "agent" ? "Subagent" : t.lane === "fork" ? "Fork" : "Rewound");
  const d = dur(t.end - t.start);

  return (
    <aside className={cx("detail", mobile ? "sheet" : "side", closing && "closing")} aria-label={head}>
      {mobile && <button type="button" className="grab" onClick={onClose} aria-label="Close" />}
      <div className="dt-head">
        <Tile k={t.lane === "main" ? "turn" : t.lane} kind={t.lane === "main" ? "turn" : t.lane} size={30} />
        <div className="dt-tt">
          <b>{head}</b>
          <span>
            {clock(t.start)}
            {d && ` · ${d}`}
            {t.lane !== "main" && parent && (
              <>
                {" · from "}
                <button type="button" className="lnk" onClick={() => onGo(parent.id)}>turn {parent.n}</button>
              </>
            )}
          </span>
        </div>
        <div className="dt-nav">
          <button type="button" className="ib" onClick={() => onStep(-1)} aria-label="Previous turn"><Icon k="up" size={16} /></button>
          <button type="button" className="ib" onClick={() => onStep(1)} aria-label="Next turn"><Icon k="down" size={16} /></button>
          <button type="button" className="ib" onClick={onClose} aria-label="Close"><Icon k="x" size={16} /></button>
        </div>
      </div>
      <div className="dt-body" ref={body}>
        <div className="facts">
          <div className="dr">
            <span className="k">Calls</span>
            <span className="v">
              {plural(t.calls, "call")}
              <small>{t.edits} edits · {t.commands} commands · {t.reads} reads{t.agents ? ` · ${plural(t.agents, "subagent")}` : ""}</small>
            </span>
          </div>
          {t.files.length > 0 && (
            <div className="dr">
              <span className="k">Files</span>
              <span className="v files">
                {t.files.map(([f, n]) => (
                  <span className={cx("fchip", n >= 3 && "hot")} key={f} title={f}>
                    {base(f)}
                    {n > 1 && <em>×{n}</em>}
                  </span>
                ))}
              </span>
            </div>
          )}
          {t.flags.length > 0 && (
            <div className="dr">
              <span className="k">Flags</span>
              <span className="v files">
                {t.flags.map((f) => (
                  <span className={`pill ${f.tone}`} key={f.label} title={f.detail}><i />{f.label}</span>
                ))}
                {t.flags.filter((f) => f.detail && f.label === "You pushed back").map((f) => (
                  <small className="quote" key="q">Your next message: “{f.detail}”</small>
                ))}
              </span>
            </div>
          )}
          {t.retries > 0 && (
            <div className="dr">
              <span className="k">Retries</span>
              <span className="v">
                {t.retries} call{t.retries === 1 ? "" : "s"} failed, then worked later in the turn
              </span>
            </div>
          )}
          {t.branches.length > 0 && (
            <div className="dr">
              <span className="k">Branches</span>
              <span className="v files">
                {t.branches.map((b) => (
                  <button type="button" key={b.id} className={cx("pill", "btn", b.red ? "red" : b.amber && "amber")} onClick={() => onBranch(b.id)}>
                    <Icon k={b.kind} size={12} />
                    {b.label}
                  </button>
                ))}
              </span>
            </div>
          )}
        </div>

        {claudeImgs.length > 0 && (
          <div className="t-imgs">
            <div className="io-l">{claudeImgs.length === 1 ? "Image from Claude" : `${claudeImgs.length} images from Claude`}</div>
            <Strip images={claudeImgs} big />
          </div>
        )}
        {t.missing.length > 0 && <Missing n={t.missing.length} files={t.missing} onAdd={img.addImages} />}

        <div className="you">
          <div className="who">{t.lane === "agent" ? "Task for the subagent" : "You"}</div>
          {t.prompt ? <div className="prose">{t.prompt}</div> : <div className="prose dim">No message starts this part of the session.</div>}
          {t.promptImages.length > 0 && <Strip images={t.promptImages} />}
        </div>

        <div className="flow">
          {t.items.length === 0 && <div className="note quiet"><i />No reply recorded</div>}
          {t.items.map((it, k) => (
            <ItemView key={k} it={it} onBranch={onBranch} />
          ))}
        </div>
      </div>
    </aside>
  );
}
