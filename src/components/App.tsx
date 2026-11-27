/** Dendro: open session files, lay the turns on a spine, flag where it went sideways, open any turn in full */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { IMG_FILE, parseSession, type Input } from "../lib/parse";
import { sampleSession } from "../lib/sample";
import { addRecent, clearRecent, getRecent, type Recent } from "../lib/recent";
import type { Img, Session, Turn } from "../lib/types";
import { clamp, cx, dur } from "../lib/format";
import { Detail } from "./Detail";
import { Gallery, ImageCtx, Lightbox } from "./Gallery";
import { LineCtx } from "./LineCtx";
import { Icon } from "./Icon";
import { Rail } from "./Rail";
import { DeskBoard, PhoneSpine, type ViewApi } from "./Views";

const PANEL_W = 460;

function useMedia(q: string) {
  const [m, setM] = useState(() => typeof matchMedia === "function" && matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q), on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [q]);
  return m;
}

/** Files from a drop, walking into dropped folders (a session folder holds its subagents) */
async function droppedFiles(dt: DataTransfer): Promise<File[]> {
  const items = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!items.length) return [...dt.files];
  const out: File[] = [];
  const walk = async (e: FileSystemEntry, path: string): Promise<void> => {
    if (e.isFile) {
      const f = await new Promise<File>((res, rej) => (e as FileSystemFileEntry).file(res, rej));
      Object.defineProperty(f, "dendroPath", { value: path + f.name });
      out.push(f);
    } else if (e.isDirectory) {
      const r = (e as FileSystemDirectoryEntry).createReader();
      let batch: FileSystemEntry[];
      do {
        batch = await new Promise<FileSystemEntry[]>((res, rej) => r.readEntries(res, rej));
        for (const c of batch) await walk(c, path + e.name + "/");
      } while (batch.length);
    }
  };
  for (const e of items) await walk(e, "");
  return out.filter((f) => /\.jsonl?$/i.test(f.name) || IMG_FILE.test(f.name) || !/\.\w+$/.test(f.name));
}

export function App() {
  const [s, setS] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [recent, setRecent] = useState<Recent[]>(getRecent);
  const [selId, setSelId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [view, setView] = useState<[number, number]>([0, 0]);
  const [lb, setLb] = useState<number | null>(null);
  const [gallery, setGallery] = useState(false);
  const raw = useRef<{ inputs: Input[]; sample: boolean } | null>(null);
  const disk = useRef(new Map<string, string>());
  const imgIn = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const mobile = useMedia("(max-width: 760px)");
  const api = useRef<ViewApi | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const pend = useRef<{ id: string; smooth: boolean } | null>(null);

  const load = useCallback(async (src: File[] | Input[], sample = false) => {
    if (!src.length) return;
    setBusy(true);
    setErr(null);
    await new Promise((r) => setTimeout(r, 30));
    try {
      /* image files are matched by name to screenshots Claude saved; anything else is read as a session file */
      const files = src[0] instanceof File ? (src as File[]) : [];
      const isImg = (f: File) => f.type.startsWith("image/") || IMG_FILE.test(f.name);
      const imgs = files.filter(isImg);
      const docs = files.filter((f) => !isImg(f));
      if (files.length && !docs.length) {
        if (!raw.current) throw new Error("Open a session file first, then add its images.");
        for (const f of imgs) disk.current.set(f.name.toLowerCase(), URL.createObjectURL(f));
        const before = s?.missing ?? 0;
        const next = parseSession(raw.current.inputs, disk.current, s?.mainSession);
        next.sample = raw.current.sample;
        setS(next);
        const found = before - next.missing;
        if (found <= 0) setErr(`None of those ${imgs.length} image${imgs.length === 1 ? "" : "s"} match a file named in this session.`);
        return;
      }
      if (docs.length) {
        for (const u of disk.current.values()) URL.revokeObjectURL(u);
        disk.current = new Map(imgs.map((f) => [f.name.toLowerCase(), URL.createObjectURL(f)]));
      }
      const inputs: Input[] = files.length
        ? await Promise.all(docs.map(async (f) => ({
            name: (f as File & { dendroPath?: string }).dendroPath || f.webkitRelativePath || f.name,
            text: await f.text(),
          })))
        : (src as Input[]);
      if (!files.length) disk.current = new Map();
      const next = parseSession(inputs, disk.current);
      if (!next.turns.length) throw new Error(`No Claude Code turns found in ${inputs.map((i) => i.name).join(", ")}. Dendro reads session .jsonl files from ~/.claude/projects.`);
      next.sample = sample;
      raw.current = { inputs, sample };
      setS(next);
      setSelId(null);
      setOpen(false);
      setGallery(false);
      setLb(null);
      setExpanded(new Set());
      if (!sample) setRecent(addRecent({ names: inputs.map((i) => i.name), date: new Date().toISOString(), turns: next.turns.length }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [s]);

  /* drag and drop anywhere */
  useEffect(() => {
    let depth = 0;
    const has = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    const enter = (e: DragEvent) => { if (has(e)) { depth++; setDragOver(true); } };
    const leave = () => { depth = Math.max(0, depth - 1); if (!depth) setDragOver(false); };
    const over = (e: DragEvent) => { if (has(e)) e.preventDefault(); };
    const drop = async (e: DragEvent) => {
      if (!has(e)) return;
      e.preventDefault();
      depth = 0;
      setDragOver(false);
      load(await droppedFiles(e.dataTransfer!));
    };
    addEventListener("dragenter", enter);
    addEventListener("dragleave", leave);
    addEventListener("dragover", over);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragenter", enter);
      removeEventListener("dragleave", leave);
      removeEventListener("dragover", over);
      removeEventListener("drop", drop);
    };
  }, [load]);

  /* selection, branches and jumps */
  const sel = s && selId ? s.byId.get(selId) ?? null : null;
  const nav = useMemo(() => (s ? s.order.filter((t) => t.lane === "main" || expanded.has(t.branchId!)) : []), [s, expanded]);
  const orderIx = useMemo(() => new Map(s?.order.map((t, i) => [t.id, i]) ?? []), [s]);

  const jumpTo = useCallback((id: string, smooth = true) => {
    const t = s?.byId.get(id);
    if (!t) return;
    if (t.branchId && !expanded.has(t.branchId)) {
      pend.current = { id, smooth };
      setExpanded((e) => new Set(e).add(t.branchId!));
    } else api.current?.jump(id, smooth);
  }, [s, expanded]);
  useLayoutEffect(() => {
    const p = pend.current;
    if (!p) return;
    pend.current = null;
    requestAnimationFrame(() => api.current?.jump(p.id, p.smooth));
  }, [expanded]);

  const pick = useCallback((id: string, openIt = false) => {
    setSelId(id);
    if (openIt) {
      setOpen(true);
      setGallery(false);
      setClosing(false);
    }
  }, []);
  const toggle = useCallback((id: string) => {
    setExpanded((e) => {
      const n = new Set(e);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);
  const close = useCallback(() => {
    if (!open && !gallery) return;
    setClosing(true);
    setTimeout(() => {
      setOpen(false);
      setGallery(false);
      setClosing(false);
    }, 150);
  }, [open, gallery]);
  const step = useCallback((d: 1 | -1) => {
    if (!s || !nav.length) return;
    const i = sel ? nav.findIndex((t) => t.id === sel.id) : -1;
    const next = nav[clamp(i < 0 ? (d > 0 ? view[0] : view[1]) : i + d, 0, nav.length - 1)];
    setSelId(next.id);
    jumpTo(next.id);
  }, [s, nav, sel, view, jumpTo]);

  const flagged = useMemo(() => (s ? s.order.filter((t) => t.flags.length) : []), [s]);
  const nextFlag = useCallback((d: 1 | -1 = 1, tone?: "red" | "amber") => {
    if (!s) return;
    const list = tone ? flagged.filter((t) => (tone === "red" ? t.red : t.amber && !t.red)) : flagged;
    if (!list.length) return;
    const here = sel ? orderIx.get(sel.id)! : (orderIx.get(s.turns[view[0]]?.id) ?? 0) - 1;
    const ix = (t: Turn) => orderIx.get(t.id)!;
    const target = d > 0 ? list.find((t) => ix(t) > here) ?? list[0] : [...list].reverse().find((t) => ix(t) < here) ?? list[list.length - 1];
    setSelId(target.id);
    jumpTo(target.id);
  }, [s, flagged, sel, orderIx, view, jumpTo]);
  const showBranch = useCallback((bid: string) => {
    if (!s) return;
    const b = s.turns.flatMap((t) => t.branches).find((x) => x.id === bid);
    if (!b?.turns[0]) return;
    setSelId(b.turns[0].id);
    jumpTo(b.turns[0].id);
  }, [s, jumpTo]);
  const go = useCallback((id: string) => {
    setSelId(id);
    jumpTo(id);
  }, [jumpTo]);
  /* open a turn in full from the gallery or the viewer */
  const openTurn = useCallback((id: string) => {
    setLb(null);
    setGallery(false);
    setOpen(true);
    setClosing(false);
    go(id);
  }, [go]);
  /* read another session in these files (a fork) as the main line; land on the turn where the lines part */
  const lineApi = useMemo(() => ({
    follow: (sid: string) => {
      if (!raw.current) return;
      const next = parseSession(raw.current.inputs, disk.current, sid);
      next.sample = raw.current.sample;
      const fork = next.turns.find((t) => t.branches.some((b) => b.kind === "fork"));
      const lane = fork?.branches.find((b) => b.kind === "fork");
      setS(next);
      setOpen(false);
      setGallery(false);
      setExpanded(new Set(lane ? [lane.id] : []));
      if (fork) {
        setSelId(fork.id);
        pend.current = { id: fork.id, smooth: false };
      } else setSelId(null);
    },
  }), []);
  const imageApi = useMemo(() => ({
    open: (im: Img) => {
      const i = s ? s.images.indexOf(im) : -1;
      if (i >= 0) setLb(i);
    },
    gallery: () => {
      setOpen(false);
      setClosing(false);
      setGallery(true);
    },
    addImages: () => imgIn.current?.click(),
  }), [s]);
  const railJump = useCallback((i: number, smooth: boolean) => {
    if (s?.turns[i]) api.current?.jump(s.turns[i].id, smooth);
  }, [s]);

  /* keys */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest?.("input,textarea")) return;
      if (lb != null) return;
      if (e.key === "Escape") {
        close();
        return;
      }
      if (!s) return;
      if (e.key === "f" || e.key === "F") nextFlag(e.shiftKey ? -1 : 1);
      else if (e.key === "j" || e.key === "ArrowRight" || e.key === "ArrowDown") { if (!(e.target as Element).closest?.(".dt-body") || e.key === "j") { e.preventDefault(); step(1); } }
      else if (e.key === "k" || e.key === "ArrowLeft" || e.key === "ArrowUp") { if (!(e.target as Element).closest?.(".dt-body") || e.key === "k") { e.preventDefault(); step(-1); } }
      else if (e.key === "o") fileIn.current?.click();
      else if (e.key === "i" && s.images.length) imageApi.gallery();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [s, lb, close, nextFlag, step, imageApi]);

  const flagPos = sel && sel.flags.length ? flagged.findIndex((t) => t.id === sel.id) + 1 : 0;
  const tone = s ? (s.stats.red ? "red" : s.stats.amber ? "amber" : "") : "";
  const panelW = !mobile && ((open && sel) || gallery) ? PANEL_W : 0;

  const picker = (
    <input
      ref={fileIn}
      type="file"
      multiple
      hidden
      onChange={(e) => {
        load([...(e.target.files ?? [])]);
        e.target.value = "";
      }}
    />
  );
  const imgPicker = (
    <input
      ref={imgIn}
      type="file"
      accept="image/*"
      multiple
      hidden
      onChange={(e) => {
        load([...(e.target.files ?? [])]);
        e.target.value = "";
      }}
    />
  );

  if (!s)
    return (
      <div className="app empty">
        {picker}
        <Opener busy={busy} err={err} recent={recent} onPick={() => fileIn.current?.click()} onSample={() => load(sampleSession(), true)} onClear={() => { clearRecent(); setRecent([]); }} />
        {dragOver && <DropHint />}
      </div>
    );

  return (
    <LineCtx.Provider value={lineApi}>
    <ImageCtx.Provider value={imageApi}>
    <div className={cx("app", mobile ? "is-phone" : "is-desk")}>
      {picker}
      {imgPicker}
      <header className="hdr">
        <button type="button" className="mk" onClick={() => { setS(null); setErr(null); }} aria-label="Back to start">
          <Icon k="mark" size={18} />
        </button>
        <div className="h-tt">
          <b>Dendro</b>
          <span className="sl">/</span>
          <span className="h-name" title={s.files.join("\n")}>{s.title}</span>
        </div>
        {!mobile && (
          <div className="h-stats">
            {s.stats.turns} turns · {dur(s.end - s.start)} · {s.stats.edits} edits · {s.stats.commands} commands
          </div>
        )}
        <div className="h-r">
          {(s.images.length > 0 || s.missing > 0) && (
            <button type="button" className={cx("imgbtn", gallery && "on")} onClick={() => (gallery ? close() : imageApi.gallery())} aria-label={`Images (${s.images.length})`} title="All images (I)">
              <Icon k="image" size={16} />
              <span>{s.images.length}</span>
            </button>
          )}
          <button type="button" className={cx("flagbtn", tone)} disabled={!flagged.length} onClick={() => nextFlag(1)} title="Next flagged card (F)">
            <i />
            <span className="fl-l">{mobile ? "Next" : "Next flag"}</span>
            <span className="fl-n">{flagPos ? `${flagPos}/${flagged.length}` : flagged.length}</span>
            <Icon k="down" size={14} />
          </button>
          <button type="button" className="ib" onClick={() => fileIn.current?.click()} aria-label="Open files" title="Open files (O)">
            <Icon k="open" size={16} />
          </button>
        </div>
        {busy && <div className="h-busy" />}
      </header>

      {err && (
        <div className="toast" role="alert">
          {err}
          <button type="button" className="ib" onClick={() => setErr(null)} aria-label="Dismiss"><Icon k="x" size={14} /></button>
        </div>
      )}

      <main className="stage">
        {mobile ? (
          <PhoneSpine s={s} selId={selId} expanded={expanded} onToggle={toggle} onPick={pick} onView={setView} onJumpFlag={(t) => nextFlag(1, t)} api={api} />
        ) : (
          <DeskBoard s={s} selId={selId} expanded={expanded} onToggle={toggle} onPick={pick} onView={setView} onJumpFlag={(t) => nextFlag(1, t)} api={api} panelW={panelW} />
        )}
        <Rail turns={s.turns} view={view} vertical onJump={railJump} right={panelW} />
        {((open && sel) || gallery) && mobile && <div className={cx("scrim", closing && "closing")} onClick={close} />}
        {open && sel && !gallery && (
          <Detail s={s} t={sel} mobile={mobile} closing={closing} onClose={close} onStep={step} onBranch={showBranch} onGo={go} />
        )}
        {gallery && <Gallery s={s} mobile={mobile} closing={closing} onClose={close} onGo={openTurn} />}
      </main>

      {lb != null && <Lightbox s={s} index={lb} onIndex={setLb} onClose={() => setLb(null)} onGo={openTurn} />}
      {dragOver && <DropHint />}
    </div>
    </ImageCtx.Provider>
    </LineCtx.Provider>
  );
}

function DropHint() {
  return (
    <div className="dropzone">
      <div>
        <Icon k="open" size={22} />
        <b>Drop session files or a session folder</b>
        <span>The main .jsonl, any subagents/agent-*.jsonl, and screenshots Claude saved</span>
      </div>
    </div>
  );
}

function Opener({ busy, err, recent, onPick, onSample, onClear }: { busy: boolean; err: string | null; recent: Recent[]; onPick: () => void; onSample: () => void; onClear: () => void }) {
  return (
    <div className="opener">
      <div className="o-head">
        <span className="mk big"><Icon k="mark" size={22} /></span>
        <div>
          <h1>Dendro</h1>
          <p>Read a Claude Code session as a tree: one card per turn on a spine, subagents and rewinds as side branches, failures flagged.</p>
        </div>
      </div>
      <div className="o-drop">
        <div className="o-art" aria-hidden="true">
          <i /><i /><i className="b" /><i /><i className="r" /><i />
        </div>
        <button type="button" className="bp" onClick={onPick} disabled={busy}>
          <Icon k="open" size={16} /> {busy ? "Reading…" : "Choose session files"}
        </button>
        <button type="button" className="bg" onClick={onSample} disabled={busy}>Open a sample session</button>
        <p className="o-hint">
          <span className="desk-only">Or drop them anywhere on this page. </span>
          Sessions are in <code>~/.claude/projects/&lt;project&gt;/</code>. A session's subagents sit in <code>&lt;session&gt;/subagents/</code>: pick them together with the main file.
        </p>
        {err && <p className="o-err" role="alert">{err}</p>}
      </div>
      <p className="o-priv">Files are read in this browser and never leave it. Dendro remembers only the names of recent files.</p>
      {recent.length > 0 && (
        <div className="o-recent">
          <div className="o-rh">
            <span>Recent</span>
            <button type="button" className="lnk" onClick={onClear}>Clear</button>
          </div>
          {recent.map((r) => (
            <button type="button" className="o-ri" key={r.names.join("|") + r.date} onClick={onPick} title="Choose the file again to reopen it">
              <Icon k="read" size={14} />
              <span className="o-rn">{r.names[0]}{r.names.length > 1 ? ` +${r.names.length - 1}` : ""}</span>
              <span className="o-rd">{r.turns} turns · {new Date(r.date).toLocaleDateString([], { month: "short", day: "numeric" })}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
