/** The two ways the spine is laid out: a vertical scroll on the phone, a left-to-right spine on a pannable, zoomable
 *  board on the desktop */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Session, Turn } from "../lib/types";
import { clamp } from "../lib/format";
import { Row, SessionCard, gapLabel, type Pick } from "./Cards";
import { Icon } from "./Icon";

export type ViewApi = { jump: (id: string, smooth: boolean) => void };
type Props = {
  s: Session;
  selId: string | null;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  onPick: Pick;
  onView: (v: [number, number]) => void;
  onJumpFlag: (tone: "red" | "amber") => void;
  onSession: () => void;
  api: React.RefObject<ViewApi | null>;
};

export const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The selection, passed only to the row that holds it (at any depth), so other rows skip re-rendering */
const holds = (t: Turn, id: string): boolean => t.id === id || t.branches.some((b) => b.turns.some((x) => holds(x, id)));
/** A row's own open branches, as one set per row that only changes when one of them does */
const EMPTY = new Set<string>();
const subtree = (t: Turn, out: string[] = []) => {
  for (const b of t.branches) {
    out.push(b.id);
    b.turns.forEach((x) => subtree(x, out));
  }
  return out;
};

function Rows({ s, selId, expanded, onToggle, onPick, onJumpFlag, onSession, desk }: Omit<Props, "onView" | "api"> & { desk: boolean }) {
  return (
    <div className={desk ? "rows desk" : "rows phone"}>
      <SessionCard s={s} onJumpFlag={onJumpFlag} onOpen={onSession} />
      {s.turns.map((t, i) => {
        const mine = subtree(t).filter((id) => expanded.has(id));
        return (
          <Row
            key={t.id}
            t={t}
            selId={selId && holds(t, selId) ? selId : null}
            expanded={mine.length ? expanded : EMPTY}
            onToggle={onToggle}
            onPick={onPick}
            gap={i ? gapLabel(s.turns[i - 1].end, t.start) : ""}
            window={s.window}
          />
        );
      })}
    </div>
  );
}

/* ---------------- phone ---------------- */

export function PhoneSpine(p: Props) {
  const { s, onView, api, expanded } = p;
  const sc = useRef<HTMLDivElement>(null);
  const geo = useRef<{ top: number; bottom: number }[]>([]);
  const raf = useRef(0);

  const measure = useCallback(() => {
    const el = sc.current;
    if (!el) return;
    geo.current = [...el.querySelectorAll<HTMLElement>(".row[data-row]")].map((r) => ({ top: r.offsetTop, bottom: r.offsetTop + r.offsetHeight }));
  }, []);
  const report = useCallback(() => {
    const el = sc.current, g = geo.current;
    if (!el || !g.length) return;
    const top = el.scrollTop + 8, bottom = el.scrollTop + el.clientHeight - 8;
    let a = g.findIndex((r) => r.bottom > top);
    if (a < 0) a = g.length - 1;
    let b = a;
    while (b + 1 < g.length && g[b + 1].top < bottom) b++;
    onView([a, b]);
  }, [onView]);

  useLayoutEffect(() => {
    measure();
    report();
  }, [s, expanded, measure, report]);
  useEffect(() => {
    const ro = new ResizeObserver(() => {
      measure();
      report();
    });
    if (sc.current) ro.observe(sc.current);
    return () => ro.disconnect();
  }, [measure, report]);

  useEffect(() => {
    api.current = {
      jump(id, smooth) {
        const el = sc.current, card = el?.querySelector<HTMLElement>(`[data-tid="${CSS.escape(id)}"]`);
        if (!el || !card) return;
        const r = card.getBoundingClientRect(), sr = el.getBoundingClientRect();
        const top = el.scrollTop + (r.top - sr.top) - Math.min(120, sr.height * 0.22);
        el.scrollTo({ top: Math.max(0, top), behavior: smooth && !reduced() ? "smooth" : "auto" });
      },
    };
  }, [api]);

  return (
    <div
      className="scroller"
      ref={sc}
      onScroll={() => {
        cancelAnimationFrame(raf.current);
        raf.current = requestAnimationFrame(report);
      }}
    >
      <Rows {...p} desk={false} />
    </div>
  );
}

/* ---------------- desktop ---------------- */

const K_MIN = 0.25, K_MAX = 1.6;

/** A curved connector: the spine from one card to the next, or a branch from a card into one of its lanes */
type Wire = { d: string; kind: string; len: number };
/** Where the spine enters a card, drawn as its node: flag colour, selection, or the session's square */
type Port = { x: number; y: number; cls: string };
type Wires = { w: number; h: number; spine: Wire[]; list: Wire[]; ports: Port[] };
const NO_WIRES: Wires = { w: 0, h: 0, spine: [], list: [], ports: [] };
const f1 = (n: number) => n.toFixed(1);

/** The board's connectors, measured from the cards in world units (so zoom doesn't matter). The spine runs through
 *  the middle of every card: out of one card's right side and into the next one's left, curving where their middles
 *  differ. Each branch forks from the point where the spine enters its card, bowing into the gap and back into the
 *  lane, so a card with several branches fans out like a node. */
function wiresIn(w: HTMLElement, k: number): Wires {
  const wr = w.getBoundingClientRect();
  const box = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { l: (r.left - wr.left) / k, r: (r.right - wr.left) / k, t: (r.top - wr.top) / k, b: (r.bottom - wr.top) / k };
  };
  const spine: Wire[] = [], list: Wire[] = [], ports: Port[] = [];
  const rows = [...w.querySelectorAll<HTMLElement>(".rows.desk > .row")];
  let prev: { x: number; y: number } | null = null;
  for (const row of rows) {
    const card = row.querySelector(":scope > .card");
    if (!card) continue;
    const c = box(card), y = (c.t + c.b) / 2;
    if (prev) {
      const g = (c.l - prev.x) / 2;
      spine.push({ d: `M${f1(prev.x)} ${f1(prev.y)} C${f1(prev.x + g)} ${f1(prev.y)} ${f1(c.l - g)} ${f1(y)} ${f1(c.l)} ${f1(y)}`, kind: "spine", len: 2 * g + Math.abs(y - prev.y) });
    }
    ports.push({ x: c.l, y, cls: row.querySelector(":scope > .node")?.getAttribute("class") ?? "node" });
    prev = { x: c.r, y };
  }
  for (const lanes of w.querySelectorAll<HTMLElement>(".rows.desk .lanes")) {
    const card = lanes.previousElementSibling;
    if (!card?.classList.contains("card")) continue;
    const c = box(card);
    const x0 = c.l, y0 = (c.t + c.b) / 2;
    for (const lane of lanes.children) {
      const tog = lane.querySelector(":scope > .lane-tog");
      if (!tog) continue;
      const t = box(tog);
      const x1 = t.l, y1 = (t.t + t.b) / 2, dy = y1 - y0, dx = x1 - x0;
      /* how far the curve bows out: more for a longer drop, never past the gap to the card on the left */
      const bow = Math.min(26, 12 + dy * 0.06);
      list.push({
        d: `M${f1(x0)} ${f1(y0)} C${f1(x0 - bow)} ${f1(y0 + dy * 0.2)} ${f1(x1 - bow - dx)} ${f1(y1 - dy * 0.15)} ${f1(x1)} ${f1(y1)}`,
        kind: lane.classList.contains("rewind") ? "rewind" : lane.classList.contains("fork") ? "fork" : "agent",
        len: dy + 2 * bow,
      });
    }
  }
  return { w: w.scrollWidth, h: w.scrollHeight, spine, list, ports };
}
const sameWires = (a: Wires, b: Wires) =>
  a.w === b.w && a.h === b.h &&
  [a.spine, a.list].flat().map((x) => x.d).join() === [b.spine, b.list].flat().map((x) => x.d).join() &&
  a.ports.map((p) => p.cls + p.y).join() === b.ports.map((p) => p.cls + p.y).join();

function WirePath({ x, id, dots }: { x: Wire; id: string; dots: number }) {
  const dur = Math.max(1.8, x.len / 36);
  return (
    <g className={`wire ${x.kind}`}>
      <path id={id} d={x.d} />
      {Array.from({ length: dots }, (_, j) => (
        <circle key={j} r="1.7">
          <animateMotion dur={`${dur.toFixed(2)}s`} begin={`${((-j * dur) / dots).toFixed(2)}s`} repeatCount="indefinite" calcMode="linear">
            <mpath href={`#${id}`} />
          </animateMotion>
        </circle>
      ))}
    </g>
  );
}

/** The connectors, with dots drifting along them in the direction of time, and the nodes where the spine meets
 *  each card. It sits over the cards but only ever draws in the gaps and on their edges. */
function WireLayer({ wires }: { wires: Wires }) {
  const still = reduced();
  return (
    <svg className="wires" width={wires.w} height={wires.h} aria-hidden="true">
      {wires.spine.map((x, i) => <WirePath key={`s${i}`} x={x} id={`ds-${i}`} dots={still ? 0 : 1} />)}
      {wires.list.map((x, i) => <WirePath key={`b${i}`} x={x} id={`db-${i}`} dots={still ? 0 : 2} />)}
      {wires.ports.map((p, i) =>
        p.cls.includes("src") ? (
          <rect key={i} className="port src" x={p.x - 5.5} y={p.y - 5.5} width="11" height="11" rx="3" />
        ) : (
          <circle key={i} className={p.cls.replace("node", "port")} cx={p.x} cy={p.y} r={p.cls.includes(" on") ? 6 : 4.5} />
        ),
      )}
    </svg>
  );
}

/* ---------- where you moved cards, kept per session in this browser ---------- */
type Offsets = Map<string, { x: number; y: number }>;
const LAYOUTS = "dendro.layouts";
/** How many sessions' layouts to keep; the least recently changed go first */
const KEEP = 40;
function readLayouts(): Record<string, { t: number; m: Record<string, [number, number]> }> {
  try {
    const v = JSON.parse(localStorage.getItem(LAYOUTS) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
function loadLayout(sid: string): Offsets {
  const m = readLayouts()[sid]?.m;
  const out: Offsets = new Map();
  if (m && typeof m === "object")
    for (const [k, v] of Object.entries(m)) if (Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1])) out.set(k, { x: v[0], y: v[1] });
  return out;
}
function saveLayout(sid: string, m: Offsets) {
  try {
    const all = readLayouts();
    if (m.size) all[sid] = { t: Date.now(), m: Object.fromEntries([...m].map(([k, o]) => [k, [Math.round(o.x), Math.round(o.y)]])) };
    else delete all[sid];
    const keep = Object.entries(all).sort((a, b) => b[1].t - a[1].t).slice(0, KEEP);
    localStorage.setItem(LAYOUTS, JSON.stringify(Object.fromEntries(keep)));
  } catch {
    /* storage blocked: the layout lasts until you close the page */
  }
}

/** Where the middle of the spine sits on the canvas (unscaled, ignoring cards you moved): the median of the cards'
 *  middles, so one tall card doesn't pull it off */
function spineMid(w: HTMLElement) {
  const ys = [...w.querySelectorAll<HTMLElement>(".rows.desk > .row")].flatMap((r) => {
    const c = r.querySelector<HTMLElement>(":scope > .card");
    return c ? [r.offsetTop + c.offsetTop + c.offsetHeight / 2] : [];
  }).sort((a, b) => a - b);
  return ys.length ? ys[Math.floor(ys.length / 2)] : 0;
}

export function DeskBoard(p: Props & { panelW: number }) {
  const { s, onView, api, panelW } = p;
  const vp = useRef<HTMLDivElement>(null), world = useRef<HTMLDivElement>(null);
  const cam = useRef({ x: 0, y: 0, k: 1 });
  const anim = useRef(0);
  const panelRef = useRef(panelW);
  panelRef.current = panelW;
  const [pct, setPct] = useState(100);
  const [wires, setWires] = useState<Wires>(NO_WIRES);
  /* cards you dragged somewhere else: a spine column by its turn number (or "src" for the session card), a branch
     lane by its id, each with its offset in world units */
  const moved = useRef(new Map<string, { x: number; y: number }>());
  const [anyMoved, setAnyMoved] = useState(false);
  const movable = (key: string) =>
    world.current?.querySelector<HTMLElement>(key === "src" ? ".rows.desk > .row.src" : key.startsWith("lane:") ? `[data-bid="${CSS.escape(key.slice(5))}"]` : `.rows.desk > .row[data-row="${key}"]`) ?? null;
  const place = (el: HTMLElement, o: { x: number; y: number }) => {
    el.style.translate = o.x || o.y ? `${o.x.toFixed(1)}px ${o.y.toFixed(1)}px` : "";
  };
  /* lanes that open or reopen are new elements: put every moved card back where you left it after each render */
  useLayoutEffect(() => {
    for (const [key, o] of moved.current) {
      const el = movable(key);
      if (el && el.style.translate === "") place(el, o);
    }
  });

  /* where each spine row sits on the canvas (unscaled), measured after every layout change */
  const geo = useRef<{ left: number; right: number }[]>([]);
  const measure = useCallback(() => {
    const w = world.current;
    if (!w) return;
    geo.current = [...w.querySelectorAll<HTMLElement>(".row[data-row]")].map((r) => ({ left: r.offsetLeft, right: r.offsetLeft + r.offsetWidth }));
    const next = wiresIn(w, cam.current.k);
    setWires((cur) => (sameWires(cur, next) ? cur : next));
  }, []);
  /* cards change height when fonts arrive and lanes open with a short slide: measure again when things settle */
  useEffect(() => {
    const w = world.current;
    if (!w || typeof ResizeObserver !== "function") return;
    const rows = w.querySelector(".rows");
    if (!rows) return;
    const ro = new ResizeObserver(() => {
      /* card heights settle as the font arrives: keep the spine centred until you move the board yourself */
      if (!touched.current) {
        home();
        apply();
      }
      measure();
    });
    ro.observe(rows);
    return () => ro.disconnect();
  }, [measure, s]);
  useEffect(() => {
    const id = setTimeout(measure, 220);
    return () => clearTimeout(id);
  }, [p.expanded, measure]);

  const apply = useCallback(() => {
    const { x, y, k } = cam.current, v = vp.current, w = world.current;
    if (!v || !w) return;
    w.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${k})`;
    v.style.backgroundPosition = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
    v.style.backgroundSize = `${24 * k}px ${24 * k}px`;
    const g = geo.current;
    if (!g.length) return;
    const x0 = -x / k + 8, x1 = (v.clientWidth - panelRef.current - x) / k - 8;
    let a = g.findIndex((r) => r.right > x0);
    if (a < 0) a = g.length - 1;
    let b = a;
    while (b + 1 < g.length && g[b + 1].left < x1) b++;
    onView([a, b]);
  }, [onView]);

  /* the most the board can be pulled past its edges */
  const bound = useCallback(() => {
    const v = vp.current, w = world.current, c = cam.current;
    if (!v || !w) return;
    const ww = w.scrollWidth * c.k, wh = w.scrollHeight * c.k, W = v.clientWidth - panelRef.current, H = v.clientHeight - 26;
    /* a short or narrow session can sit in the middle of the screen; a big one can be pulled a little past its edges */
    c.x = clamp(c.x, Math.min(0, W - ww - 120), Math.max(120, W - ww));
    c.y = clamp(c.y, Math.min(0, H - wh - 80), Math.max(60, H * 0.62));
  }, []);

  const stop = () => cancelAnimationFrame(anim.current);
  const glide = useCallback((tx: number, ty: number, tk = cam.current.k) => {
    stop();
    const c = cam.current, from = { ...c };
    if (reduced()) {
      Object.assign(c, { x: tx, y: ty, k: tk });
      apply();
      return;
    }
    const t0 = performance.now(), D = 320;
    const tick = (now: number) => {
      const u = clamp((now - t0) / D, 0, 1), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      c.x = from.x + (tx - from.x) * e;
      c.y = from.y + (ty - from.y) * e;
      c.k = from.k + (tk - from.k) * e;
      apply();
      if (u < 1) anim.current = requestAnimationFrame(tick);
      else setPct(Math.round(c.k * 100));
    };
    anim.current = requestAnimationFrame(tick);
  }, [apply]);

  const zoomAt = useCallback((f: number, cx: number, cy: number) => {
    const c = cam.current, k = clamp(c.k * f, K_MIN, K_MAX), r = k / c.k;
    c.x = cx - (cx - c.x) * r;
    c.y = cy - (cy - c.y) * r;
    c.k = k;
    bound();
    apply();
    setPct(Math.round(k * 100));
  }, [apply, bound]);

  /* a new session: put back the cards you moved last time, and centre the spine on the screen */
  const touched = useRef(false);
  const home = useCallback(() => {
    const v = vp.current, w = world.current;
    if (!v || !w) return;
    const W = v.clientWidth - panelRef.current, H = v.clientHeight - 26, ww = w.scrollWidth;
    cam.current = { x: ww < W ? (W - ww) / 2 : 0, y: H / 2 - spineMid(w), k: 1 };
    setPct(100);
  }, []);
  useLayoutEffect(() => {
    /* the same session, read again as Claude writes to it: keep the camera and the cards where they are */
    if (s.refresh) {
      for (const [key, o] of moved.current) {
        const el = movable(key);
        if (el) place(el, o);
      }
      measure();
      apply();
      return;
    }
    const w = world.current;
    w?.querySelectorAll<HTMLElement>(".rows.desk > .row, .rows.desk .lane[data-bid]").forEach((el) => (el.style.translate = ""));
    moved.current = loadLayout(s.mainSession);
    for (const [key, o] of moved.current) {
      const el = movable(key);
      if (el) place(el, o);
    }
    setAnyMoved(moved.current.size > 0);
    touched.current = false;
    home();
    measure();
    apply();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, apply, measure, home]);
  useLayoutEffect(() => {
    measure();
    apply();
  }, [p.expanded, panelW, apply, measure]);
  /* the selected card's node grows */
  useLayoutEffect(() => measure(), [p.selId, measure]);

  useEffect(() => {
    api.current = {
      jump(id, smooth) {
        const v = vp.current, w = world.current;
        const el = w?.querySelector<HTMLElement>(`[data-tid="${CSS.escape(id)}"]`);
        if (!v || !w || !el) return;
        const c = cam.current, wr = w.getBoundingClientRect(), er = el.getBoundingClientRect();
        const wx = (er.left - wr.left) / c.k, wy = (er.top - wr.top) / c.k, ew = er.width / c.k, eh = er.height / c.k;
        const W = v.clientWidth - panelRef.current, H = v.clientHeight - 26;
        /* only move along an axis where the card is out of view: sideways, the card is centred; vertically, a spine
           card is centred too, a branch card lands a third of the way down */
        const left = c.x + wx * c.k, top = c.y + wy * c.k;
        const inX = left >= 8 && left + ew * c.k <= W - 8, inY = top >= 8 && top + eh * c.k <= H - 8;
        const onSpine = !el.closest(".lanes");
        const tx = inX ? c.x : W / 2 - (wx + ew / 2) * c.k;
        const ty = inY ? c.y : onSpine ? H / 2 - (wy + eh / 2) * c.k : H * 0.33 - wy * c.k;
        touched.current = true;
        if (smooth) glide(tx, ty);
        else {
          stop();
          Object.assign(c, { x: tx, y: ty });
          apply();
        }
      },
    };
  }, [api, apply, glide]);

  /* wheel: trackpad scroll pans both ways, a mouse wheel pans along the spine (shift for up and down), ctrl / pinch zooms */
  useEffect(() => {
    const v = vp.current!;
    const onWheel = (e: WheelEvent) => {
      touched.current = true;
      if ((e.target as Element).closest(".zoom")) return;
      e.preventDefault();
      stop();
      const r = v.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        zoomAt(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 33 : 1), -40, 40) * 0.0035), e.clientX - r.left, e.clientY - r.top);
        return;
      }
      const line = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? v.clientWidth : 1;
      let dx = e.deltaX * line, dy = e.deltaY * line;
      const wd = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
      const mouse = e.deltaMode !== 0 || (!!wd && wd % 120 === 0 && Math.abs(wd) !== Math.abs(e.deltaY) * 3 && dx === 0);
      if (mouse && dx === 0 && !e.shiftKey) [dx, dy] = [dy, 0];
      cam.current.x -= dx;
      cam.current.y -= dy;
      bound();
      apply();
    };
    /* focusing a card can scroll the clipped board; fold that scroll into the pan instead */
    const onScroll = () => {
      if (!v.scrollLeft && !v.scrollTop) return;
      cam.current.x -= v.scrollLeft;
      cam.current.y -= v.scrollTop;
      v.scrollLeft = v.scrollTop = 0;
      bound();
      apply();
    };
    v.addEventListener("wheel", onWheel, { passive: false });
    v.addEventListener("scroll", onScroll);
    return () => {
      v.removeEventListener("wheel", onWheel);
      v.removeEventListener("scroll", onScroll);
    };
  }, [apply, bound, zoomAt]);

  /* drag to pan (mouse, pen or one finger), two fingers to pinch */
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean; d?: number; card?: { el: HTMLElement; key: string; ox: number; oy: number } } | null>(null);
  const suppress = useRef(false);
  const remeasure = useRef(0);
  /* pressing on a card picks up its spine column, or the branch lane it sits in; anywhere else pans the board */
  const pickUp = (target: Element) => {
    const card = target.closest(".card");
    if (!card) return undefined;
    const lane = card.closest<HTMLElement>(".lane[data-bid]");
    const row = card.closest<HTMLElement>(".rows.desk > .row");
    const el = lane ?? row;
    if (!el) return undefined;
    const key = lane ? `lane:${lane.dataset.bid}` : row!.classList.contains("src") ? "src" : row!.dataset.row!;
    const o = moved.current.get(key) ?? { x: 0, y: 0 };
    return { el, key, ox: o.x, oy: o.y };
  };
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest(".zoom")) return;
    stop();
    touched.current = true;
    const first = pts.current.size === 0;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    suppress.current = false;
    drag.current = { x: e.clientX, y: e.clientY, cx: cam.current.x, cy: cam.current.y, moved: false, card: first ? pickUp(e.target as Element) : undefined };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y), r = vp.current!.getBoundingClientRect();
      if (d.d) zoomAt(dist / d.d, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      d.d = dist;
      d.moved = true;
      return;
    }
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    if (!d.moved) {
      d.moved = true;
      vp.current!.setPointerCapture(e.pointerId);
      vp.current!.classList.add("panning");
      d.card?.el.classList.add("dragging");
    }
    if (d.card) {
      const k = cam.current.k, o = { x: d.card.ox + dx / k, y: d.card.oy + dy / k };
      moved.current.set(d.card.key, o);
      place(d.card.el, o);
      cancelAnimationFrame(remeasure.current);
      remeasure.current = requestAnimationFrame(measure);
      return;
    }
    cam.current.x = d.cx + dx;
    cam.current.y = d.cy + dy;
    bound();
    apply();
  };
  const onUp = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId);
    if (drag.current?.moved) suppress.current = true;
    if (drag.current?.card && drag.current.moved) {
      drag.current.card.el.classList.remove("dragging");
      setAnyMoved(true);
      saveLayout(s.mainSession, moved.current);
      measure();
    }
    if (pts.current.size === 0) drag.current = null;
    else if (drag.current) drag.current.d = undefined;
    vp.current?.classList.remove("panning");
  };

  /* every moved card glides back into place */
  const resetLayout = () => {
    for (const key of moved.current.keys()) {
      const el = movable(key);
      if (!el) continue;
      if (!reduced()) el.animate([{ translate: el.style.translate || "0 0" }, { translate: "0 0" }], { duration: 320, easing: "cubic-bezier(.16, 1, .3, 1)" });
      el.style.translate = "";
    }
    moved.current.clear();
    setAnyMoved(false);
    saveLayout(s.mainSession, moved.current);
    const t0 = performance.now();
    const follow = () => {
      measure();
      if (performance.now() - t0 < 340) remeasure.current = requestAnimationFrame(follow);
    };
    follow();
  };

  const zoomBtn = (f: number) => {
    const v = vp.current!;
    zoomAt(f, (v.clientWidth - panelW) / 2, (v.clientHeight - 26) / 2);
  };

  return (
    <div
      className="board"
      ref={vp}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onClickCapture={(e) => {
        if (suppress.current) {
          e.stopPropagation();
          e.preventDefault();
          suppress.current = false;
        }
      }}
    >
      <div className="world" ref={world}>
        <Rows {...p} desk />
        <WireLayer wires={wires} />
      </div>
      <div className="zoom" style={{ right: panelW + 16 }}>
        <button type="button" onClick={() => zoomBtn(1 / 1.2)} aria-label="Zoom out"><Icon k="minus" size={14} /></button>
        {anyMoved && (
          <button type="button" className="zreset" onClick={resetLayout} title="Put every card back on the spine">Reset layout</button>
        )}
        <button type="button" className="zpct" onClick={() => { const c = cam.current; glide(c.x, c.y, 1); setPct(100); }} aria-label="Reset zoom">{pct}%</button>
        <button type="button" onClick={() => zoomBtn(1.2)} aria-label="Zoom in"><Icon k="plus" size={14} /></button>
      </div>
    </div>
  );
}
