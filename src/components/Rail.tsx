/** The signature minimap: a thin rail with one tick per turn, flagged ticks coloured, the visible range shaded.
 *  Tap to glide to a turn; press and drag to scrub. Ticks can be spaced by time, so stalls and long turns show as
 *  gaps. On the phone it runs down the right edge; on the desktop it runs along the bottom, under the horizontal spine,
 *  and stops at the side panel when that is open. */
import { memo, useMemo, useRef, useState } from "react";
import type { Turn } from "../lib/types";
import { clamp, cx } from "../lib/format";
import { Icon } from "./Icon";

type Props = { turns: Turn[]; view: [number, number]; vertical: boolean; onJump: (i: number, smooth: boolean) => void; right?: number; byTime: boolean; onTime: () => void };

const deep = (t: Turn): boolean => t.red || t.branches.some((b) => b.turns.some(deep));
const warm = (t: Turn): boolean => t.amber || t.branches.some((b) => b.turns.some(warm));
const tone = (t: Turn) => (deep(t) ? "red" : warm(t) ? "amber" : "");
/** Above this many turns ticks are grouped into bins, each showing its worst flag */
const BINS = 180;

/** Each turn's position on the rail, 0 to 1: evenly spaced, or by when it started */
function positions(turns: Turn[], byTime: boolean) {
  const N = turns.length;
  if (!byTime || N < 2) return turns.map((_, i) => (i + 0.5) / Math.max(1, N));
  const t0 = turns[0].start, t1 = turns[N - 1].end;
  const span = t1 - t0 || 1;
  return turns.map((t) => 0.01 + 0.98 * clamp((t.start - t0) / span, 0, 1));
}

const Ticks = memo(function Ticks({ turns, pos, vertical }: { turns: Turn[]; pos: number[]; vertical: boolean }) {
  const ticks = useMemo(() => {
    if (turns.length <= BINS) return turns.map((t, i) => ({ key: t.id, p: pos[i], tone: tone(t) }));
    const bins = new Map<number, { p: number; tone: string; n: number }>();
    turns.forEach((t, i) => {
      const b = Math.floor(pos[i] * BINS);
      const cur = bins.get(b) ?? { p: (b + 0.5) / BINS, tone: "", n: 0 };
      const tn = tone(t);
      if (tn === "red" || (tn === "amber" && cur.tone !== "red")) cur.tone = tn;
      cur.n++;
      bins.set(b, cur);
    });
    return [...bins].map(([b, v]) => ({ key: String(b), p: v.p, tone: v.tone }));
  }, [turns, pos]);
  return (
    <>
      {ticks.map((x) => (
        <i key={x.key} className={cx("tick", x.tone)} style={vertical ? { top: `${x.p * 100}%` } : { left: `${x.p * 100}%` }} />
      ))}
    </>
  );
});

export function Rail({ turns, view, vertical, onJump, right = 0, byTime, onTime }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const down = useRef<{ i: number; moved: boolean } | null>(null);
  const N = Math.max(1, turns.length);
  const pos = useMemo(() => positions(turns, byTime), [turns, byTime]);
  /** The turn nearest the pointer */
  const at = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const f = vertical ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    let best = 0;
    for (let i = 1; i < pos.length; i++) if (Math.abs(pos[i] - f) < Math.abs(pos[best] - f)) best = i;
    return best;
  };
  const [a, b] = view;
  const lo = clamp(Math.min(a, b), 0, N - 1), hi = clamp(Math.max(a, b), 0, N - 1);
  const half = 0.5 / N;
  const top = Math.max(0, (pos[lo] ?? 0) - half), bottom = Math.min(1, (pos[hi] ?? 0) + half);
  const span = `${Math.max(0.4, (bottom - top) * 100)}%`;
  return (
    <div className={cx("rail", vertical ? "v" : "h")} style={right ? { right } : undefined}>
      <div
        ref={ref}
        className={cx("rail-hit", drag != null && "drag")}
        role="slider"
        aria-label="Turns"
        aria-valuemin={1}
        aria-valuemax={N}
        aria-valuenow={lo + 1}
        tabIndex={0}
        onKeyDown={(e) => {
          const d = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
          if (d) {
            e.preventDefault();
            e.stopPropagation();
            onJump(clamp(lo + d, 0, N - 1), true);
          }
        }}
        onPointerDown={(e) => {
          if (!turns.length) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const i = at(e);
          down.current = { i, moved: false };
          setDrag(i);
        }}
        onPointerMove={(e) => {
          if (!down.current) return;
          const i = at(e);
          if (i !== down.current.i || down.current.moved) {
            down.current = { i, moved: true };
            setDrag(i);
            onJump(i, false);
          }
        }}
        onPointerUp={() => {
          const d = down.current;
          down.current = null;
          setDrag(null);
          if (d && !d.moved) onJump(d.i, true);
        }}
        onPointerCancel={() => {
          down.current = null;
          setDrag(null);
        }}
      >
        <div className="rail-track">
          <Ticks turns={turns} pos={pos} vertical={vertical} />
          <div className="rail-view" style={vertical ? { top: `${top * 100}%`, height: span } : { left: `${top * 100}%`, width: span }} />
        </div>
        {drag != null && turns[drag] && (
          <div className="rail-bub" style={vertical ? { top: `${pos[drag] * 100}%` } : { left: `${pos[drag] * 100}%` }}>
            <b>{turns[drag].label}</b>
            <span>{turns[drag].title}</span>
          </div>
        )}
      </div>
      <button type="button" className={cx("rail-time", byTime && "on")} onClick={onTime} aria-pressed={byTime} title={byTime ? "Ticks spaced by time. Space them by turn" : "Space ticks by time, so long gaps show"}>
        <Icon k="clock" size={12} />
      </button>
    </div>
  );
}
