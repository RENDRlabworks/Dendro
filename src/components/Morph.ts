/** A card opens into its modal: an empty surface grows from the card to the modal's box with a strong ease-out, then
 *  the modal's content staggers in, top to bottom, main column before the side. Closing runs it backwards: the
 *  content fades, the empty surface shrinks into the card (the one you stepped to, if you stepped) and lets go.
 *  The surface is a separate element sized by its box, never scaled, so corners stay round and no text stretches. */
import { useLayoutEffect, type RefObject } from "react";
import { reduced } from "./Views";

const GROW = "cubic-bezier(.16, 1, .3, 1)";
const SHRINK = "cubic-bezier(.55, 0, .25, 1)";
const GROW_MS = 340, FADE_OUT_MS = 100, SHRINK_MS = 300;
/** How long the app waits after you close before taking the modal and its dim away */
export const MORPH_OUT_MS = FADE_OUT_MS + SHRINK_MS;
/** What staggers in, in this order */
const PARTS = ".dt-head, .dt-body > *, .dt-side .facts > *";
const STAGGER = 32, MAX_STEPS = 12;

/** Where the card is on screen, if it is on screen at all */
function cardRect(origin: string | null) {
  const el = origin ? document.querySelector<HTMLElement>(origin) : null;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth ? r : null;
}

const box = (r: DOMRect) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });

function surface(r: DOMRect, radius: string) {
  const g = document.createElement("div");
  g.className = "morph";
  Object.assign(g.style, box(r), { borderRadius: radius });
  document.body.appendChild(g);
  return g;
}

export function useMorph(ref: RefObject<HTMLElement | null>, origin: string | null, closing: boolean, on: boolean) {
  /* open */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    const parts = [...el.querySelectorAll<HTMLElement>(PARTS)];
    if (reduced()) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140 });
      return;
    }
    const to = el.getBoundingClientRect(), from = cardRect(origin);
    let g: HTMLElement | null = null;
    let land = 120;
    if (from) {
      g = surface(from, "10px");
      land = GROW_MS - 60;
      /* hold the modal hidden until the surface has nearly landed, then swap */
      el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: land });
      const a = g.animate([{ ...box(from), borderRadius: "10px" }, { ...box(to), borderRadius: getComputedStyle(el).borderRadius }], { duration: GROW_MS, easing: GROW, fill: "forwards" });
      const done = g;
      a.finished.then(() => done.remove(), () => done.remove());
    } else {
      el.animate([{ opacity: 0, transform: "translateY(10px) scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: GROW });
    }
    parts.forEach((p, i) =>
      p.animate(
        [{ opacity: 0, transform: "translateY(6px)", filter: "blur(3px)" }, { opacity: 1, transform: "none", filter: "none" }],
        { duration: 280, delay: land + Math.min(i, MAX_STEPS) * STAGGER, easing: "cubic-bezier(.2, .7, .2, 1)", fill: "backwards" },
      ),
    );
    return () => g?.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);

  /* close */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !closing || !el) return;
    if (reduced()) {
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: "forwards" });
      return;
    }
    for (const a of el.getAnimations({ subtree: true })) a.cancel();
    const parts = [...el.querySelectorAll<HTMLElement>(PARTS)];
    for (const p of parts) p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_OUT_MS, fill: "forwards" });
    const from = el.getBoundingClientRect(), to = cardRect(origin);
    if (!to) {
      el.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(8px) scale(.98)" }], { duration: 180, easing: SHRINK, fill: "forwards" });
      return;
    }
    /* the content is gone: hand over to an empty surface and shrink it into the card */
    const radius = getComputedStyle(el).borderRadius;
    setTimeout(() => {
      el.style.opacity = "0";
      const g = surface(from, radius);
      const a = g.animate([{ ...box(from), borderRadius: radius }, { ...box(to), borderRadius: "10px" }], { duration: SHRINK_MS, easing: SHRINK, fill: "forwards" });
      a.finished.then(() => g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: "forwards" }).finished).finally(() => g.remove());
    }, FADE_OUT_MS);
  }, [closing, on, origin, ref]);
}
