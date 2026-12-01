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

/** A curved connector from a card down into one of its branch lanes */
type Wire = { d: string; kind: string; len: number };
type Wires = { w: number; h: number; list: Wire[] };

/** Curves from each card that has branches to each of its lanes: out of the card's left side at its header, bowing
 *  into the gap beside it and back into the lane's left edge, so a card with several branches fans out like a node.
 *  Measured in world units, so zoom doesn't matter. */
function wiresIn(w: HTMLElement, k: number): Wires {
  const wr = w.getBoundingClientRect();
  const list: Wire[] = [];
  for (const lanes of w.querySelectorAll<HTMLElement>(".lanes")) {
    const card = lanes.previousElementSibling as HTMLElement | null;
    if (!card?.classList.contains("card")) continue;
    const cr = card.getBoundingClientRect();
    const x0 = (cr.left - wr.left) / k, y0 = (cr.top - wr.top) / k + 24;
    for (const lane of lanes.children) {
      const tog = lane.querySelector<HTMLElement>(":scope > .lane-tog");
      if (!tog) continue;
      const r = tog.getBoundingClientRect();
      const x1 = (r.left - wr.left) / k, y1 = (r.top + r.height / 2 - wr.top) / k;
      const dy = y1 - y0, dx = x1 - x0;
      /* how far the curve bows out: more for a longer drop, never past the gap to the column on the left */
      const bow = Math.min(22, 10 + dy * 0.06);
      const f = (n: number) => n.toFixed(1);
      list.push({
        d: `M${f(x0)} ${f(y0)} C${f(x0 - bow)} ${f(y0 + dy * 0.15)} ${f(x1 - bow - dx)} ${f(y1 - dy * 0.15)} ${f(x1)} ${f(y1)}`,
        kind: lane.classList.contains("rewind") ? "rewind" : lane.classList.contains("fork") ? "fork" : "agent",
        len: dy + 2 * bow,
      });
    }
  }
  return { w: w.scrollWidth, h: w.scrollHeight, list };
}

/** The connectors, under the cards, with a couple of dots drifting along each from the turn into its branch */
function WireLayer({ wires }: { wires: Wires }) {
  const still = reduced();
  return (
    <svg className="wires" width={wires.w} height={wires.h} aria-hidden="true">
      {wires.list.map((x, i) => {
        const dur = Math.max(1.8, x.len / 36);
        return (
          <g key={i} className={`wire ${x.kind}`}>
            <path id={`dw-${i}`} d={x.d} />
            {!still &&
              [0, 1].map((j) => (
                <circle key={j} r="1.7">
                  <animateMotion dur={`${dur.toFixed(2)}s`} begin={`${(-j * dur) / 2}s`} repeatCount="indefinite" calcMode="linear">
                    <mpath href={`#dw-${i}`} />
                  </animateMotion>
                </circle>
              ))}
          </g>
        );
      })}
    </svg>
  );
}

export function DeskBoard(p: Props & { panelW: number }) {
  const { s, onView, api, panelW } = p;
  const vp = useRef<HTMLDivElement>(null), world = useRef<HTMLDivElement>(null);
  const cam = useRef({ x: 0, y: 0, k: 1 });
  const anim = useRef(0);
  const panelRef = useRef(panelW);
  panelRef.current = panelW;
  const [pct, setPct] = useState(100);
  const [wires, setWires] = useState<Wires>({ w: 0, h: 0, list: [] });

  /* where each spine row sits on the canvas (unscaled), measured after every layout change */
  const geo = useRef<{ left: number; right: number }[]>([]);
  const measure = useCallback(() => {
    const w = world.current;
    if (!w) return;
    geo.current = [...w.querySelectorAll<HTMLElement>(".row[data-row]")].map((r) => ({ left: r.offsetLeft, right: r.offsetLeft + r.offsetWidth }));
    const next = wiresIn(w, cam.current.k);
    setWires((cur) => (cur.w === next.w && cur.h === next.h && cur.list.map((x) => x.d).join() === next.list.map((x) => x.d).join() ? cur : next));
  }, []);
  /* cards change height when fonts arrive and lanes open with a short slide: measure again when things settle */
  useEffect(() => {
    const w = world.current;
    if (!w || typeof ResizeObserver !== "function") return;
    const rows = w.querySelector(".rows");
    if (!rows) return;
    const ro = new ResizeObserver(() => measure());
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
    c.x = clamp(c.x, Math.min(0, W - ww - 120), 120);
    c.y = clamp(c.y, Math.min(0, H - wh - 80), 60);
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

  useLayoutEffect(() => {
    cam.current = { x: 0, y: 0, k: 1 };
    measure();
    apply();
  }, [s, apply, measure]);
  useLayoutEffect(() => {
    measure();
    apply();
  }, [p.expanded, panelW, apply, measure]);

  useEffect(() => {
    api.current = {
      jump(id, smooth) {
        const v = vp.current, w = world.current;
        const el = w?.querySelector<HTMLElement>(`[data-tid="${CSS.escape(id)}"]`);
        if (!v || !w || !el) return;
        const c = cam.current, wr = w.getBoundingClientRect(), er = el.getBoundingClientRect();
        const wx = (er.left - wr.left) / c.k, wy = (er.top - wr.top) / c.k, ew = er.width / c.k, eh = er.height / c.k;
        const W = v.clientWidth - panelRef.current, H = v.clientHeight - 26;
        /* only move along an axis where the card is out of view: sideways, the card is centred; vertically, back up
           to the spine for a spine card, a fifth of the way down for a branch card */
        const left = c.x + wx * c.k, top = c.y + wy * c.k;
        const inX = left >= 8 && left + ew * c.k <= W - 8, inY = top >= 8 && top + eh * c.k <= H - 8;
        const onSpine = !el.closest(".lanes");
        const tx = inX ? c.x : W / 2 - (wx + ew / 2) * c.k;
        const ty = inY ? c.y : onSpine ? 0 : Math.min(0, H * 0.2 - wy * c.k);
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
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean; d?: number } | null>(null);
  const suppress = useRef(false);
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest(".zoom")) return;
    stop();
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    suppress.current = false;
    drag.current = { x: e.clientX, y: e.clientY, cx: cam.current.x, cy: cam.current.y, moved: false };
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
    }
    cam.current.x = d.cx + dx;
    cam.current.y = d.cy + dy;
    bound();
    apply();
  };
  const onUp = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId);
    if (drag.current?.moved) suppress.current = true;
    if (pts.current.size === 0) drag.current = null;
    else if (drag.current) drag.current.d = undefined;
    vp.current?.classList.remove("panning");
  };

  const zoomBtn = (f: number) => {
    const v = vp.current!;
    zoomAt(f, (v.clientWidth - panelW) / 2, v.clientHeight / 3);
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
        <WireLayer wires={wires} />
        <Rows {...p} desk />
      </div>
      <div className="zoom" style={{ right: panelW + 16 }}>
        <button type="button" onClick={() => zoomBtn(1 / 1.2)} aria-label="Zoom out"><Icon k="minus" size={14} /></button>
        <button type="button" className="zpct" onClick={() => { const c = cam.current; glide(c.x, c.y, 1); setPct(100); }} aria-label="Reset zoom">{pct}%</button>
        <button type="button" onClick={() => zoomBtn(1.2)} aria-label="Zoom in"><Icon k="plus" size={14} /></button>
      </div>
    </div>
  );
}
