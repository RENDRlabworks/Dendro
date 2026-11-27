/** The signature minimap: a thin rail with one tick per turn, flagged ticks coloured, the visible range shaded.
 *  Tap to glide to a turn; press and drag to scrub. It runs down the right edge, beside the vertical spine, and moves
 *  left of the side panel when that is open. */
import { memo, useRef, useState } from "react";
import type { Turn } from "../lib/types";
import { clamp, cx } from "../lib/format";

type Props = { turns: Turn[]; view: [number, number]; vertical: boolean; onJump: (i: number, smooth: boolean) => void; right?: number };

const tone = (t: Turn) =>
  t.red || t.branches.some((b) => b.red) ? "red" : t.amber || t.branches.some((b) => b.amber) ? "amber" : "";

export const Ticks = memo(function Ticks({ turns, vertical }: { turns: Turn[]; vertical: boolean }) {
  const N = Math.max(1, turns.length);
  return (
    <>
      {turns.map((t, i) => {
        const p = `${((i + 0.5) / N) * 100}%`;
        return <i key={t.id} className={cx("tick", tone(t))} style={vertical ? { top: p } : { left: p }} />;
      })}
    </>
  );
});

export function Rail({ turns, view, vertical, onJump, right = 0 }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const down = useRef<{ i: number; moved: boolean } | null>(null);
  const N = Math.max(1, turns.length);
  const at = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const f = vertical ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    return clamp(Math.floor(f * N), 0, N - 1);
  };
  const [a, b] = view;
  const lo = clamp(Math.min(a, b), 0, N - 1), hi = clamp(Math.max(a, b), 0, N - 1);
  const pos = (i: number) => `${((i + 0.5) / N) * 100}%`;
  return (
    <div
      ref={ref}
      className={cx("rail", vertical ? "v" : "h", drag != null && "drag")}
      style={right ? { right } : undefined}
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
        <Ticks turns={turns} vertical={vertical} />
        <div
          className="rail-view"
          style={
            vertical
              ? { top: `${(lo / N) * 100}%`, height: `${((hi - lo + 1) / N) * 100}%` }
              : { left: `${(lo / N) * 100}%`, width: `${((hi - lo + 1) / N) * 100}%` }
          }
        />
      </div>
      {drag != null && turns[drag] && (
        <div className="rail-bub" style={vertical ? { top: pos(drag) } : { left: pos(drag) }}>
          <b>{turns[drag].label}</b>
          <span>{turns[drag].title}</span>
        </div>
      )}
    </div>
  );
}
