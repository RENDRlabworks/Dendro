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
import { FilesPanel, Search } from "./Find";
import { zipToFiles } from "../lib/zip";
import { ago, hasBridge, keyInUrl, listLocal, projectName, readLocal, setKeyInUrl, watchLocal, type LocalSession } from "../lib/bridge";
import { Icon } from "./Icon";
import { Rail } from "./Rail";
import { SessionPanel } from "./Cards";
import { MORPH_OUT_MS } from "./Morph";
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
  return out.filter((f) => /\.(jsonl?|zip)$/i.test(f.name) || IMG_FILE.test(f.name) || !/\.\w+$/.test(f.name));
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
  /** The Files panel, and the file it should scroll to */
  const [files, setFiles] = useState<{ focus?: string } | null>(null);
  /* the session card, opened into its modal */
  const [sess, setSess] = useState(false);
  /** Bumped by Next flag so an open detail scrolls to what was flagged */
  const [flagFocus, setFlagFocus] = useState(0);
  const [byTime, setByTime] = useState(() => {
    try {
      return localStorage.getItem("dendro.railTime") === "1";
    } catch {
      return false;
    }
  });
  const raw = useRef<{ inputs: Input[]; sample: boolean } | null>(null);
  const disk = useRef(new Map<string, string>());
  const imgIn = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const mobile = useMedia("(max-width: 760px)");
  const api = useRef<ViewApi | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const pend = useRef<{ id: string; smooth: boolean } | null>(null);
  /** The session on this computer being followed live (through the local bridge), as "project/id" */
  const [live, setLive] = useState<string | null>(null);
  /** Sessions on this computer, when Dendro runs through the local bridge (null: no bridge) */
  const [local, setLocal] = useState<LocalSession[] | null>(null);
  /** Another session on this computer just finished a turn (from the Claude Code hook) */
  const [notice, setNotice] = useState<{ key: string; title: string } | null>(null);

  const load = useCallback(async (src: File[] | Input[], sample = false, liveKey: string | null = null) => {
    if (!src.length) return;
    setBusy(true);
    setErr(null);
    await new Promise((r) => setTimeout(r, 30));
    try {
      /* a .zip (a session folder zipped to move it to a phone) is opened first; image files are matched by name to
         screenshots Claude saved; anything else is read as a session file */
      let files = src[0] instanceof File ? (src as File[]) : [];
      if (files.some((f) => /\.zip$/i.test(f.name)))
        files = (await Promise.all(files.map((f) => (/\.zip$/i.test(f.name) ? zipToFiles(f) : [f])))).flat();
      /* from a zip, keep only transcripts, agent metadata and images (skip tool-results text and the like) */
      files = files.filter((f) => !(f as File & { dendroPath?: string }).dendroPath || /\.(jsonl|json|png|jpe?g|webp|gif|svg)$/i.test(f.name));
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
      setFiles(null);
      setLb(null);
      setExpanded(new Set());
      setLive(liveKey);
      setKeyInUrl(liveKey);
      if (!sample && !liveKey) setRecent(addRecent({ names: inputs.map((i) => i.name), date: new Date().toISOString(), turns: next.turns.length }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [s]);

  /* sessions on this computer, through the local bridge */
  const openLocal = useCallback(async (key: string) => {
    setNotice(null);
    try {
      const inputs = await readLocal(key);
      await load(inputs, false, key);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setKeyInUrl(null);
    }
  }, [load]);
  /* Claude wrote to the session being followed: read it again, keeping your place, the open turn and the open
     branches; if the newest turn was on screen, glide on to the new one */
  const sRef = useRef(s);
  sRef.current = s;
  const viewRef = useRef(view);
  viewRef.current = view;
  const tail = useRef(false);
  const refreshing = useRef<"idle" | "busy" | "again">("idle");
  const refresh = useCallback(async (key: string) => {
    if (refreshing.current !== "idle") {
      refreshing.current = "again";
      return;
    }
    refreshing.current = "busy";
    try {
      const inputs = await readLocal(key);
      const cur = sRef.current;
      if (!cur || raw.current?.sample) return;
      const next = parseSession(inputs, disk.current, cur.mainSession);
      if (!next.turns.length) return;
      next.refresh = true;
      raw.current = { inputs, sample: false };
      tail.current = next.turns.length > cur.turns.length && viewRef.current[1] >= cur.turns.length - 1;
      setS(next);
    } catch {
      /* the file may be mid-write: the next change reads it again */
    } finally {
      const again = (refreshing.current as string) === "again";
      refreshing.current = "idle";
      if (again) refresh(key);
    }
  }, []);
  useLayoutEffect(() => {
    if (!tail.current || !s) return;
    tail.current = false;
    const last = s.turns[s.turns.length - 1];
    requestAnimationFrame(() => api.current?.jump(last.id, true));
  }, [s]);
  const liveRef = useRef(live);
  liveRef.current = live;
  useEffect(() => {
    if (!hasBridge) return;
    return watchLocal(live ?? "", {
      change: () => live && refresh(live),
      /* the hook says a session finished a turn: open it from the start screen, otherwise offer it */
      open: (e) => {
        if (e.key === liveRef.current) return;
        if (!sRef.current) openLocal(e.key);
        else setNotice({ key: e.key, title: e.title || "A session" });
      },
    });
  }, [live, refresh, openLocal]);
  /* a link from the hook, or a refresh, reopens the session in the address */
  useEffect(() => {
    const k = keyInUrl();
    if (k && hasBridge) openLocal(k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* the start screen lists this computer's sessions and keeps the list fresh */
  useEffect(() => {
    if (s || !hasBridge) return;
    let on = true;
    const get = () => listLocal().then((l) => on && setLocal(l));
    get();
    const t = setInterval(() => document.visibilityState === "visible" && get(), 5000);
    return () => {
      on = false;
      clearInterval(t);
    };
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
  /* turns you can step to: the spine, and branch turns whose branches (all the way up) are open */
  const nav = useMemo(() => {
    if (!s) return [];
    const shown = (t: Turn): boolean => !t.branchId || (expanded.has(t.branchId) && (!t.parentId || shown(s.byId.get(t.parentId)!)));
    return s.order.filter(shown);
  }, [s, expanded]);
  const orderIx = useMemo(() => new Map(s?.order.map((t, i) => [t.id, i]) ?? []), [s]);

  const jumpTo = useCallback((id: string, smooth = true) => {
    if (!s) return;
    /* open every branch between the spine and this turn (subagents can nest) */
    const need: string[] = [];
    for (let t = s.byId.get(id); t?.branchId; t = t.parentId ? s.byId.get(t.parentId) : undefined) if (!expanded.has(t.branchId)) need.push(t.branchId);
    if (need.length) {
      pend.current = { id, smooth };
      setExpanded((e) => new Set([...e, ...need]));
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
      setFiles(null);
      setSess(false);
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
  /* a modal (desktop) shrinks back into its card before it goes; side panels and sheets just slide away */
  const modal = !mobile && !files && (open || sess || gallery);
  const close = useCallback(() => {
    if (!open && !gallery && !files && !sess) return;
    setClosing(true);
    setTimeout(() => {
      setOpen(false);
      setGallery(false);
      setFiles(null);
      setSess(false);
      setClosing(false);
    }, modal ? MORPH_OUT_MS : 150);
  }, [open, gallery, files, sess, modal]);
  const openFiles = useCallback((focus?: string) => {
    setOpen(false);
    setGallery(false);
    setSess(false);
    setClosing(false);
    setFiles({ focus });
  }, []);
  const openSession = useCallback(() => {
    setOpen(false);
    setGallery(false);
    setFiles(null);
    setClosing(false);
    setSess(true);
  }, []);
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
    setFlagFocus((n) => n + 1);
    jumpTo(target.id);
  }, [s, flagged, sel, orderIx, view, jumpTo]);
  const showBranch = useCallback((bid: string) => {
    if (!s) return;
    const b = s.order.flatMap((t) => t.branches).find((x) => x.id === bid);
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
    setFiles(null);
    setSess(false);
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
      setFiles(null);
      setSess(false);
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
      setFiles(null);
      setSess(false);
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
  const panelOpen = (open && !!sel) || gallery || !!files || sess;
  const panelW = !mobile && !!files ? PANEL_W : 0;
  const toggleTime = () =>
    setByTime((v) => {
      try {
        localStorage.setItem("dendro.railTime", v ? "0" : "1");
      } catch {
        /* storage blocked: the choice lasts this visit */
      }
      return !v;
    });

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
        <Opener busy={busy} err={err} recent={recent} local={local} onLocal={openLocal} onPick={() => fileIn.current?.click()} onSample={() => load(sampleSession(), true)} onClear={() => { clearRecent(); setRecent([]); }} />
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
        <button type="button" className="mk" onClick={() => { setS(null); setErr(null); setLive(null); setNotice(null); setKeyInUrl(null); }} aria-label="Back to start">
          <Icon k="mark" size={18} />
        </button>
        <div className="h-tt">
          <b>Dendro</b>
          <span className="sl">/</span>
          <span className="h-name" title={s.files.join("\n")}>{s.title}</span>
          {live && (
            <span className="live" title="Following this session: new turns appear as Claude writes them">
              <i />
              Live
            </span>
          )}
        </div>
        {!mobile && (
          <div className="h-stats">
            {s.stats.turns} turns · {dur(s.end - s.start)} · {s.stats.edits} edits · {s.stats.commands} commands
          </div>
        )}
        <div className="h-r">
          <Search s={s} mobile={mobile} onGo={openTurn} />
          {s.stats.files.length > 0 && (
            <button type="button" className={cx("imgbtn", files && "on")} onClick={() => (files ? close() : openFiles())} aria-label={`Files (${s.stats.files.length})`} title="Every file Claude changed">
              <Icon k="read" size={16} />
              {!mobile && <span>{s.stats.files.length}</span>}
            </button>
          )}
          {(s.images.length > 0 || s.missing > 0) && (
            <button type="button" className={cx("imgbtn", gallery && "on")} onClick={() => (gallery ? close() : imageApi.gallery())} aria-label={`Images (${s.images.length})`} title="All images (I)">
              <Icon k="image" size={16} />
              {!mobile && <span>{s.images.length}</span>}
            </button>
          )}
          <div className={cx("flagnav", tone)}>
            <button type="button" className="fl-prev" disabled={!flagged.length} onClick={() => nextFlag(-1)} aria-label="Previous flag" title="Previous flag (Shift+F)">
              <Icon k="up" size={14} />
            </button>
            <button type="button" className="flagbtn" disabled={!flagged.length} onClick={() => nextFlag(1)} title="Next flag (F)">
              <i />
              <span className="fl-n">
                {!flagged.length ? "No flags" : flagPos ? `${flagPos} of ${flagged.length}` : `${flagged.length} flag${flagged.length === 1 ? "" : "s"}`}
              </span>
              <Icon k="down" size={14} />
            </button>
          </div>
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

      {notice && !err && (
        <div className="toast note" role="status">
          <span className="t-txt">Turn finished in <b>{notice.title}</b></span>
          <button type="button" className="bg sm" onClick={() => openLocal(notice.key)}>Open</button>
          <button type="button" className="ib" onClick={() => setNotice(null)} aria-label="Dismiss"><Icon k="x" size={14} /></button>
        </div>
      )}

      <main className="stage">
        {mobile ? (
          <PhoneSpine s={s} selId={selId} expanded={expanded} onToggle={toggle} onPick={pick} onView={setView} onJumpFlag={(t) => nextFlag(1, t)} onSession={openSession} api={api} />
        ) : (
          <DeskBoard s={s} selId={selId} expanded={expanded} onToggle={toggle} onPick={pick} onView={setView} onJumpFlag={(t) => nextFlag(1, t)} onSession={openSession} api={api} panelW={panelW} />
        )}
        <Rail turns={s.turns} view={view} vertical={mobile} onJump={railJump} right={panelW} byTime={byTime} onTime={toggleTime} />
        {panelOpen && (mobile || modal) && <div className={cx("scrim", modal && "dim", closing && "closing")} onClick={close} />}
        {open && sel && !gallery && !files && (
          <Detail s={s} t={sel} mobile={mobile} closing={closing} onClose={close} onStep={step} onBranch={showBranch} onGo={go} focus={flagFocus} />
        )}
        {gallery && <Gallery s={s} mobile={mobile} closing={closing} onClose={close} onGo={openTurn} />}
        {sess && !gallery && !files && <SessionPanel s={s} mobile={mobile} closing={closing} onClose={close} onJumpFlag={(t) => nextFlag(1, t)} onFiles={openFiles} onGo={openTurn} />}
        {files && <FilesPanel s={s} mobile={mobile} closing={closing} focus={files.focus} onClose={close} onGo={openTurn} />}
      </main>

      {lb != null && <Lightbox s={s} index={lb} onIndex={setLb} onClose={() => setLb(null)} onGo={openTurn} />}
      {dragOver && <DropHint />}
    </div>
    </ImageCtx.Provider>
    </LineCtx.Provider>
  );
}

/** Zips the newest session of the project you're in, with its subagents, onto the Desktop: AirDrop or iCloud it to a
 *  phone, then pick the .zip here */
const ZIP_CMD = `p=~/.claude/projects/$(pwd | sed 's#[^A-Za-z0-9]#-#g'); s=$(ls -t "$p"/*.jsonl | head -1); (cd "$p" && zip -rq ~/Desktop/session.zip "$(basename "$s")" "$(basename "$s" .jsonl)")`;

function CopyCommand() {
  const [done, setDone] = useState<"" | "ok" | "fail">("");
  return (
    <div className="o-cmd">
      <div className="o-cmd-h">
        <span>To read a session on your phone, run this in the project folder on your computer, then AirDrop or iCloud the zip:</span>
      </div>
      <div className="o-cmd-b">
        <code>{ZIP_CMD}</code>
        <button
          type="button"
          className="bg sm"
          onClick={() =>
            navigator.clipboard
              .writeText(ZIP_CMD)
              .then(() => setDone("ok"), () => setDone("fail"))
              .finally(() => setTimeout(() => setDone(""), 2000))
          }
        >
          {done === "ok" ? "Copied" : done === "fail" ? "Select and copy it" : "Copy"}
        </button>
      </div>
    </div>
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

function Opener({ busy, err, recent, local, onLocal, onPick, onSample, onClear }: { busy: boolean; err: string | null; recent: Recent[]; local: LocalSession[] | null; onLocal: (key: string) => void; onPick: () => void; onSample: () => void; onClear: () => void }) {
  return (
    <div className="opener">
      <div className="o-head">
        <span className="mk big"><Icon k="mark" size={22} /></span>
        <div>
          <h1>Dendro</h1>
          <p>Read a Claude Code session as a tree: one card per turn on a spine, subagents and rewinds as side branches, failures flagged.</p>
        </div>
      </div>
      {local && <LocalList sessions={local} busy={busy} onOpen={onLocal} />}
      {local && err && <p className="o-err" role="alert">{err}</p>}
      <div className={cx("o-drop", local && "quiet")}>
        <div className="o-art" aria-hidden="true">
          <i /><i /><i className="b" /><i /><i className="r" /><i />
        </div>
        <button type="button" className="bp" onClick={onPick} disabled={busy}>
          <Icon k="open" size={16} /> {busy ? "Reading…" : "Choose session files"}
        </button>
        <button type="button" className="bg" onClick={onSample} disabled={busy}>Open a sample session</button>
        <p className="o-hint">
          <span className="desk-only">Or drop them anywhere on this page. </span>
          Sessions are in <code>~/.claude/projects/&lt;project&gt;/</code>. A session's subagents sit in <code>&lt;session&gt;/subagents/</code>: pick them together with the main file, or pick a .zip of the folder.
        </p>
        {!local && (
          <p className="o-hint desk-only">
            Run Dendro on your computer with <code>npm start</code> and your sessions are listed here, and update live while Claude works.
          </p>
        )}
        <CopyCommand />
        {!local && err && <p className="o-err" role="alert">{err}</p>}
      </div>
      <p className="o-priv">
        {local
          ? "Sessions are read from this computer by Dendro's local server and never leave it."
          : "Files are read in this browser and never leave it. Dendro remembers only the names of recent files."}
      </p>
      {!local && recent.length > 0 && (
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

/** The sessions on this computer, newest first, with a filter */
function LocalList({ sessions, busy, onOpen }: { sessions: LocalSession[]; busy: boolean; onOpen: (key: string) => void }) {
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const now = Date.now();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length
    ? sessions.filter((x) => {
        const hay = `${x.title} ${x.prompt} ${projectName(x)} ${x.cwd} ${x.branch}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
    : sessions;
  const shown = all || words.length ? hits : hits.slice(0, 10);
  /* where each session came from matters only when they come from more than one place */
  const sources = new Set(sessions.map((x) => x.source)).size > 1;
  return (
    <div className="o-local">
      <div className="o-rh">
        <span>Sessions on this computer</span>
        {sessions.length > 0 && <span>{sessions.length}</span>}
      </div>
      {sessions.length > 6 && (
        <input className="o-filter" type="search" placeholder="Filter by title, prompt, project or branch" value={q} onChange={(e) => setQ(e.target.value)} />
      )}
      {!sessions.length && <p className="o-hint">No sessions yet. Start Claude Code in a project and its sessions appear here.</p>}
      {sessions.length > 0 && !hits.length && <p className="o-hint">Nothing matches “{q}”.</p>}
      {shown.map((x) => {
        const hot = now - Date.parse(x.mtime) < 2 * 60000;
        return (
          <button type="button" className="o-ls" key={x.key} disabled={busy} onClick={() => onOpen(x.key)} title={x.cwd || x.project}>
            <span className="o-lt">
              {hot && <i className="live-dot" aria-label="Active now" />}
              <span>{x.title || x.prompt || x.id}</span>
            </span>
            <span className="o-lm">
              <span>{projectName(x)}</span>
              {x.branch && x.branch !== "HEAD" && <span className="o-lb">{x.branch}</span>}
              {x.agents > 0 && <span>{x.agents} subagent{x.agents === 1 ? "" : "s"}</span>}
              {sources && <span>{x.source}</span>}
              <span className="o-la">{ago(x.mtime, now)}</span>
            </span>
          </button>
        );
      })}
      {!all && !words.length && hits.length > shown.length && (
        <button type="button" className="lnk o-more" onClick={() => setAll(true)}>Show all {hits.length}</button>
      )}
      <p className="o-hint o-cloud">
        Cloud sessions aren't saved on this computer. To read one here, run <code>claude --teleport</code> in a checkout of its repo and pick it. Missing something else? Run <code>npm run doctor</code> in the Dendro folder.
      </p>
    </div>
  );
}
