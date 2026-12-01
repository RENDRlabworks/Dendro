/** Images: a full-screen viewer that steps through every image in the session, and a gallery grouped by turn */
import { createContext, useContext, useEffect, useRef } from "react";
import type { Img, Session, Turn } from "../lib/types";
import { cx } from "../lib/format";
import { useMorph } from "./Morph";
import { Icon } from "./Icon";

/** Lets any card, row or strip open an image, the gallery, or the image-file picker */
export const ImageCtx = createContext<{ open: (img: Img) => void; gallery: () => void; addImages: () => void }>({
  open: () => {},
  gallery: () => {},
  addImages: () => {},
});
export const useImages = () => useContext(ImageCtx);

const where = (s: Session, im: Img) => {
  const t = im.turnId ? s.byId.get(im.turnId) : undefined;
  return t ? (t.lane === "main" ? `Turn ${t.n}` : `Turn ${t.label}`) : "";
};

/** A row of thumbnails with what made each one; tap opens the viewer */
export function Strip({ images, big }: { images: Img[]; big?: boolean }) {
  const { open } = useImages();
  return (
    <div className={cx("strip", big && "big")}>
      {images.map((im, i) => (
        <button type="button" key={i} className={cx("shot", im.from === "you" && "by-you")} onClick={(e) => { e.stopPropagation(); open(im); }} title={im.label}>
          <img src={im.src} alt={im.label} loading="lazy" decoding="async" />
          <span>{im.from === "you" ? "You" : im.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Lightbox({ s, index, onIndex, onClose, onGo }: { s: Session; index: number; onIndex: (i: number) => void; onClose: () => void; onGo: (turnId: string) => void }) {
  const im = s.images[index];
  const N = s.images.length;
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") { e.preventDefault(); e.stopImmediatePropagation(); onIndex((index + 1) % N); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopImmediatePropagation(); onIndex((index - 1 + N) % N); }
      else if (e.key === "Escape") { e.stopImmediatePropagation(); onClose(); }
    };
    addEventListener("keydown", k, true);
    return () => removeEventListener("keydown", k, true);
  }, [index, N, onIndex, onClose]);
  if (!im) return null;
  const t: Turn | undefined = im.turnId ? s.byId.get(im.turnId) : undefined;
  return (
    <div
      className="lightbox"
      role="dialog"
      aria-label="Image viewer"
      onClick={(e) => {
        if (swiped.current) swiped.current = false;
        else if (e.target === e.currentTarget) onClose();
      }}
      onPointerDown={(e) => {
        swiped.current = false;
        swipe.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        const s0 = swipe.current;
        swipe.current = null;
        if (!s0) return;
        const dx = e.clientX - s0.x, dy = e.clientY - s0.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          swiped.current = true;
          onIndex(((dx < 0 ? index + 1 : index - 1) + N) % N);
        }
      }}
      onPointerCancel={() => (swipe.current = null)}
    >
      <div className="lb-top">
        <div className="lb-cap">
          <b>{where(s, im)}{im.from === "you" ? " · your image" : ""}</b>
          <span>{im.from === "you" ? t?.title : im.label}{im.disk ? " · added from disk" : ""}</span>
        </div>
        <span className="lb-n">{index + 1} / {N}</span>
        <button type="button" className="ib" onClick={onClose} aria-label="Close"><Icon k="x" size={18} /></button>
      </div>
      <img key={index} src={im.src} alt={im.label} onClick={(e) => e.stopPropagation()} />
      <div className="lb-bot">
        <button type="button" className="ib" onClick={() => onIndex((index - 1 + N) % N)} aria-label="Previous image"><Icon k="chev" size={18} className="flip" /></button>
        {t && (
          <button type="button" className="bg sm" onClick={() => onGo(t.id)}>
            Open {where(s, im).toLowerCase()}
          </button>
        )}
        <button type="button" className="ib" onClick={() => onIndex((index + 1) % N)} aria-label="Next image"><Icon k="chev" size={18} /></button>
      </div>
    </div>
  );
}

function TurnHead({ t, onGo }: { t: Turn; onGo: (turnId: string) => void }) {
  return (
    <button type="button" className="g-h" onClick={() => onGo(t.id)}>
      <span className="c-n">{t.label}</span>
      <span className="g-t">{t.title}</span>
      <Icon k="chev" size={14} className="chev" />
    </button>
  );
}

/** Every image as a thumbnail tile, grouped under the turn that made it: a tile opens the viewer, a heading the turn */
export function GalleryGrid({ s, onGo }: { s: Session; onGo: (turnId: string) => void }) {
  const { open } = useImages();
  return (
    <>
      {s.order.filter((t) => t.thumbs.length).map((t) => (
        <section className="g-turn" key={t.id}>
          <TurnHead t={t} onGo={onGo} />
          <div className="g-grid">
            {t.thumbs.map((im, i) => (
              <button type="button" key={i} className={cx("g-tile", im.from === "you" && "by-you")} onClick={() => open(im)} title={im.label} aria-label={`View image: ${im.label}`}>
                <img src={im.src} alt="" loading="lazy" decoding="async" />
                <span>{im.from === "you" ? "Your image" : im.label}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

/** Every image in the session, grouped under the turn that made it */
export function Gallery({ s, mobile, closing, onClose, onGo }: { s: Session; mobile: boolean; closing: boolean; onClose: () => void; onGo: (turnId: string) => void }) {
  const { addImages } = useImages();
  const groups = s.order.filter((t) => t.thumbs.length);
  const root = useRef<HTMLElement>(null);
  /* on the desktop it grows out of the session card's images, like any card into its modal */
  useMorph(root, ".scard .c-media", closing, !mobile);
  return (
    <aside ref={root} className={cx("detail", mobile ? "sheet" : "modal gallery", closing && "closing")} aria-label="Images" role={mobile ? undefined : "dialog"} aria-modal={!mobile || undefined}>
      {mobile && <button type="button" className="grab" onClick={onClose} aria-label="Close" />}
      <div className="dt-head">
        <span className="tile t-turn" style={{ width: 30, height: 30 }}><Icon k="image" size={18} /></span>
        <div className="dt-tt">
          <b>Images</b>
          <span>{s.images.length} in {groups.length} turn{groups.length === 1 ? "" : "s"} · {s.images.filter((i) => i.from === "claude").length} from Claude</span>
        </div>
        <div className="dt-nav">
          <button type="button" className="ib" onClick={onClose} aria-label="Close"><Icon k="x" size={16} /></button>
        </div>
      </div>
      <div className="dt-body">
        {s.missing > 0 && <Missing n={s.missing} files={s.missingFiles} onAdd={addImages} />}
        {!groups.length && <p className="g-empty">No images in this session yet. Screenshots Claude opens, images tools return and SVGs it writes all show here.</p>}
        {mobile
          ? groups.map((t) => (
              <section className="g-turn" key={t.id}>
                <TurnHead t={t} onGo={onGo} />
                <Strip images={t.thumbs} big />
              </section>
            ))
          : <GalleryGrid s={s} onGo={onGo} />}
      </div>
    </aside>
  );
}

export function Missing({ n, onAdd, files }: { n: number; onAdd: () => void; files?: string[] }) {
  return (
    <div className="missing">
      <Icon k="image" size={16} />
      <div>
        <b>{n} image file{n === 1 ? "" : "s"} named here {n === 1 ? "isn't" : "aren't"} in the session</b>
        <span>
          {files?.length ? files.slice(0, 4).map((f) => f.split("/").pop()).join(", ") + (files.length > 4 ? ` and ${files.length - 4} more` : "") + ". " : ""}
          Claude saved {n === 1 ? "it" : "them"} to disk without opening {n === 1 ? "it" : "them"}. Add the files and Dendro matches them by name.
        </span>
      </div>
      <button type="button" className="bg sm" onClick={onAdd}>Add images</button>
    </div>
  );
}
