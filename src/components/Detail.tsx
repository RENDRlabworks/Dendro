/** A turn in full: the prompt and its images, Claude's words, and every tool call as a row that opens to input and
 *  output. A bottom sheet on the phone; on the desktop the card opens into a modal, the turn on the left and its
 *  facts in a column on the right. */
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import type { Item, Session, ToolCall, Turn } from "../lib/types";
import { hunkLines, lineDiff, type DLine } from "../lib/diff";
import { base, clock, cx, dur, plural } from "../lib/format";
import { Icon, Tile, iconFor } from "./Icon";
import { Missing, Strip, useImages } from "./Gallery";
import { reduced } from "./Views";
import { useMorph } from "./Morph";

type Props = {
  s: Session;
  t: Turn;
  mobile: boolean;
  closing: boolean;
  onClose: () => void;
  onStep: (d: 1 | -1) => void;
  onBranch: (branchId: string) => void;
  onGo: (turnId: string) => void;
  /** Bumped when you arrive from Next flag: the panel scrolls to what was flagged */
  focus: number;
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
  const unfixed = c.error && !c.fixed;
  /* a failure that was never fixed opens by itself: it is usually why you are here */
  const [open, setOpen] = useState(unfixed);
  const img = useImages();
  const quietOut = c.kind === "edit" && !c.error && c.result.length < 300;
  return (
    <div
      className={cx("tr", open && "open", unfixed && "err", c.fixed && "fixed", c.rejected && "rej")}
      data-flag={unfixed ? "red" : c.rejected ? "amber" : undefined}
      data-file={c.file}
    >
      <div className="tr-hw">
        <button type="button" className="tr-h" onClick={() => setOpen(!open)} aria-expanded={open}>
          <Tile k={iconFor(c)} kind={c.name === "WebFetch" || c.name === "WebSearch" ? "web" : c.kind} size={20} />
          <span className="tr-n">{c.label}</span>
          <span className="tr-s">{c.summary}</span>
          {unfixed && <span className="pill red"><i />Failed</span>}
          {c.fixed && <span className="pill quiet" title="A later try of the same command or file worked">Failed, fixed later</span>}
          {c.rejected && <span className="pill amber"><i />Stopped</span>}
          {!c.hasResult && <span className="pill">No result</span>}
          {c.ms != null && c.ms >= 1000 && <span className="tr-ms">{dur(c.ms)}</span>}
          <Icon k="chev" size={14} className="chev" />
        </button>
        {c.images.length > 0 && (
          <button type="button" className="tr-img" onClick={() => img.open(c.images[0])} aria-label={`View image: ${c.images[0].label}`}>
            <img src={c.images[0].src} alt="" loading="lazy" />
            {c.images.length > 1 && <em>{c.images.length}</em>}
          </button>
        )}
      </div>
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

/** A run of reads (Read, Grep, Glob) folded into one row: context gathering rarely needs reading call by call */
function ReadGroup({ calls, onBranch }: { calls: ToolCall[]; onBranch: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const names = [...new Set(calls.map((c) => c.summary.split("/").pop()).filter(Boolean))];
  return (
    <div className={cx("rg", open && "open")}>
      <button type="button" className="tr-h rg-h" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Tile k="read" kind="read" size={20} />
        <span className="tr-n">{calls.length} reads</span>
        <span className="tr-s">{names.slice(0, 4).join(", ")}{names.length > 4 ? ` and ${names.length - 4} more` : ""}</span>
        <Icon k="chev" size={14} className="chev" />
      </button>
      {open && <div className="rg-b">{calls.map((c) => <ToolRow key={c.id} c={c} onBranch={onBranch} />)}</div>}
    </div>
  );
}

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

type Block = { k: "item"; it: Item } | { k: "reads"; calls: ToolCall[] };
/** Folds runs of three or more successful reads into one block */
function fold(items: Item[]): Block[] {
  const out: Block[] = [];
  let run: ToolCall[] = [];
  const flush = () => {
    if (run.length >= 3) out.push({ k: "reads", calls: run });
    else run.forEach((c) => out.push({ k: "item", it: { k: "tool", call: c } }));
    run = [];
  };
  for (const it of items) {
    if (it.k === "tool" && it.call.kind === "read" && !it.call.error && !it.call.images.length) run.push(it.call);
    else if (it.k === "thinking" && run.length) continue;
    else {
      flush();
      out.push({ k: "item", it });
    }
  }
  flush();
  return out;
}

function ItemView({ it, onBranch }: { it: Item; onBranch: (id: string) => void }) {
  if (it.k === "text") return <div className="say"><Rich text={it.text} /></div>;
  if (it.k === "thinking") return <Thinking text={it.text} />;
  if (it.k === "note") return <div className={`note ${it.tone}`} data-flag={it.tone === "red" ? "red" : it.tone === "amber" ? "amber" : undefined}><i />{it.text}</div>;
  return <ToolRow c={it.call} onBranch={onBranch} />;
}

/** Your old message against the one that replaced it, word by word */
function PromptDiff({ before, after }: { before: string; after: string }) {
  const words = (x: string) => x.trim().split(/\s+/).join("\n");
  const d = lineDiff(words(before), words(after));
  return (
    <p className="pdiff">
      {d.map((w, i) => (
        <span key={i} className={w.t === "-" ? "del" : w.t === "+" ? "add" : undefined}>{w.s} </span>
      ))}
    </p>
  );
}

type Filter = "all" | "edit" | "command" | "read" | "failed";
const FILTERS: [Filter, string][] = [["all", "All"], ["edit", "Edits"], ["command", "Commands"], ["read", "Reads"], ["failed", "Failed"]];
const tok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

export function Detail({ s, t, mobile, closing, onClose, onStep, onBranch, onGo, focus }: Props) {
  const img = useImages();
  const claudeImgs = t.thumbs.filter((i) => i.from === "claude");
  const body = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLElement>(null);
  useMorph(root, `[data-tid="${CSS.escape(t.id)}"]`, closing, !mobile);
  const [filter, setFilter] = useState<Filter>("all");
  const scrollTo = (sel: string) => {
    const el = body.current?.querySelector<HTMLElement>(sel);
    if (el) el.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
  };
  useEffect(() => {
    setFilter("all");
    body.current?.scrollTo({ top: 0 });
  }, [t.id]);
  /* arriving from Next flag (focus moved on): go straight to what was flagged */
  const seenFocus = useRef(focus);
  useEffect(() => {
    if (focus === seenFocus.current) return;
    seenFocus.current = focus;
    const id = requestAnimationFrame(() => scrollTo("[data-flag=red], [data-flag=amber]"));
    return () => cancelAnimationFrame(id);
  }, [focus, t.id]);
  const parent = t.parentId ? s.byId.get(t.parentId) : null;
  const branch = parent?.branches.find((b) => b.id === t.branchId);
  const head = t.lane === "main" ? `Turn ${t.n}` : branch?.label ?? (t.lane === "agent" ? "Subagent" : t.lane === "fork" ? "Fork" : "Rewound");
  const d = dur(t.end - t.start);
  const calls = t.items.flatMap((it) => (it.k === "tool" ? [it.call] : []));
  const count = (f: Filter) => (f === "all" ? calls.length : f === "failed" ? calls.filter((c) => c.error).length : calls.filter((c) => c.kind === f).length);
  const shown = filter === "all" ? null : calls.filter((c) => (filter === "failed" ? c.error : c.kind === filter));
  /* a rewritten prompt: this attempt was replaced by a later turn, or this turn replaced an earlier attempt */
  const replacedBy = branch?.replacedBy && branch.turns[0]?.id === t.id ? s.byId.get(branch.replacedBy) : undefined;
  const replaced = t.lane === "main" ? s.order.flatMap((x) => x.branches).find((b) => b.replacedBy === t.id) : undefined;
  const flagGo = (label: string, tone: string, file?: string) => {
    if (file) scrollTo(`[data-file="${CSS.escape(file)}"]`);
    else if (label === "You pushed back") body.current?.scrollTo({ top: body.current.scrollHeight, behavior: reduced() ? "auto" : "smooth" });
    else if (label === "Interrupted") scrollTo(".note.amber");
    else if (/stopped/.test(label)) scrollTo(".tr.rej");
    else scrollTo(`[data-flag=${tone}]`);
  };

  const status = t.red ? ["red", "Has errors"] : t.amber ? ["amber", "Worth a check"] : ["quiet", "No flags"];
  const facts = (
    <div className="facts">
          <div className="dr">
            <span className="k">Calls</span>
            <span className="v">
              {plural(t.calls, "call")}
              <small>{t.edits} edits · {t.commands} commands · {t.reads} reads{t.agents ? ` · ${plural(t.agents, "subagent")}` : ""}</small>
            </span>
          </div>
          {t.context > 0 && (
            <div className="dr">
              <span className="k">Context</span>
              <span className="v">
                {tok(t.context)} of {tok(s.window)} tokens
                <small>{tok(t.out)} written{t.model ? ` · ${t.model}` : ""}</small>
              </span>
            </div>
          )}
          {t.files.length > 0 && (
            <div className="dr">
              <span className="k">Files</span>
              <span className="v files">
                {t.files.map(([f, n]) => (
                  <button type="button" className={cx("fchip", "btn", n >= 3 && "hot")} key={f} title={`${f}: go to its first edit`} onClick={() => { setFilter("all"); requestAnimationFrame(() => scrollTo(`[data-file="${CSS.escape(f)}"]`)); }}>
                    {base(f)}
                    {n > 1 && <em>×{n}</em>}
                  </button>
                ))}
              </span>
            </div>
          )}
          {t.flags.length > 0 && (
            <div className="dr">
              <span className="k">Flags</span>
              <span className="v files">
                {t.flags.map((f) => (
                  <button type="button" className={`pill btn ${f.tone}`} key={f.label} title={f.detail ? `${f.detail}. Go to it` : "Go to it"} onClick={() => { setFilter("all"); requestAnimationFrame(() => flagGo(f.label, f.tone, f.file)); }}>
                    <i />{f.label}
                  </button>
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
  );
  const main = (
    <>
        {replacedBy && (
          <div className="rewrote">
            <div className="io-l">You rewound and rewrote this message as <button type="button" className="lnk" onClick={() => onGo(replacedBy.id)}>turn {replacedBy.n}</button></div>
            <PromptDiff before={t.prompt} after={replacedBy.prompt} />
          </div>
        )}
        {replaced && replaced.turns[0] && (
          <div className="rewrote">
            <div className="io-l">This replaced an earlier attempt you rewound: <button type="button" className="lnk" onClick={() => onGo(replaced.turns[0].id)}>{replaced.turns[0].label}</button></div>
            <PromptDiff before={replaced.turns[0].prompt} after={t.prompt} />
          </div>
        )}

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

        {calls.length > 3 && (
          <div className="chips" role="tablist" aria-label="Show">
            {FILTERS.filter(([f]) => f === "all" || count(f)).map(([f, label]) => (
              <button type="button" role="tab" aria-selected={filter === f} key={f} className={cx("chip", filter === f && "on", f === "failed" && "bad")} onClick={() => setFilter(f)}>
                {label} <em>{count(f)}</em>
              </button>
            ))}
          </div>
        )}

        <div className="flow">
          {t.items.length === 0 && <div className="note quiet"><i />No reply recorded</div>}
          {shown
            ? shown.map((c) => <ToolRow key={c.id} c={c} onBranch={onBranch} />)
            : fold(t.items).map((b, k) => (b.k === "reads" ? <ReadGroup key={k} calls={b.calls} onBranch={onBranch} /> : <ItemView key={k} it={b.it} onBranch={onBranch} />))}
        </div>
    </>
  );

  return (
    <aside ref={root} className={cx("detail", mobile ? "sheet" : "modal", closing && "closing")} aria-label={head} aria-modal={!mobile || undefined} role={mobile ? undefined : "dialog"}>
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
                <button type="button" className="lnk" onClick={() => onGo(parent.id)}>turn {parent.label}</button>
              </>
            )}
          </span>
        </div>
        <span className={cx("pill", "dt-status", status[0])}><i />{status[1]}</span>
        <div className="dt-nav">
          <button type="button" className="ib" onClick={() => onStep(-1)} aria-label="Previous turn"><Icon k="up" size={16} /></button>
          <button type="button" className="ib" onClick={() => onStep(1)} aria-label="Next turn"><Icon k="down" size={16} /></button>
          <button type="button" className="ib" onClick={onClose} aria-label="Close"><Icon k="x" size={16} /></button>
        </div>
      </div>
      {mobile ? (
        <div className="dt-body" ref={body}>
          {facts}
          {main}
        </div>
      ) : (
        <div className="dt-cols">
          <div className="dt-body" ref={body}>{main}</div>
          <div className="dt-side">{facts}</div>
        </div>
      )}
    </aside>
  );
}
