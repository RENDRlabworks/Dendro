/** 24 × 24 stroke icons, drawn the Atelier way (1.6 stroke, round caps), and tinted tiles for tool kinds */
import type { ToolCall, ToolKind } from "../lib/types";

const P = {
  mark: '<path d="M12 21V3"/><path d="M12 8.5 7 5"/><path d="M12 13l5.5-3.5"/><path d="M12 17.5l-4-2.5"/><circle cx="7" cy="5" r="1.4"/><circle cx="17.5" cy="9.5" r="1.4"/><circle cx="8" cy="15" r="1.4"/>',
  edit: '<path d="M5 19h4L19 9l-4-4L5 15z"/><path d="M13 7l4 4"/>',
  command: '<path d="M5 7l5 5-5 5"/><path d="M12.5 17H19"/>',
  read: '<path d="M7 3.5h7l4 4v13H7z"/><path d="M14 3.5v4h4"/><path d="M10 13h5M10 16.5h5"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.6-4.6"/>',
  agent: '<rect x="4.5" y="8" width="15" height="11" rx="3"/><path d="M12 4.5V8"/><circle cx="12" cy="3.6" r="1"/><path d="M9.5 13.2v.6M14.5 13.2v.6"/>',
  fork: '<circle cx="6.5" cy="5.5" r="2"/><circle cx="6.5" cy="18.5" r="2"/><circle cx="17.5" cy="8" r="2"/><path d="M6.5 7.5v9M17.5 10c0 4.5-6 4-10.2 7.2"/>',
  reply: '<path d="M9 7l-5 5 5 5"/><path d="M4 12h9a7 7 0 0 1 7 7"/>',
  rewind: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
  web: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.6 5.3 3.6 8.5s-1.1 5.9-3.6 8.5c-2.5-2.6-3.6-5.3-3.6-8.5s1.1-5.9 3.6-8.5z"/>',
  todo: '<path d="M4 6.5l1.6 1.6L8.5 5"/><path d="M4 13.5l1.6 1.6 2.9-3.1"/><path d="M11.5 7h8.5M11.5 14h8.5M11.5 19.5h6"/>',
  tool: '<path d="M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5l-2.6 2.6-2.4-.6-.6-2.4z"/>',
  turn: '<path d="M5 5h14v10H10l-5 4z"/>',
  open: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M3.5 10.5h17"/>',
  x: '<path d="M7 7l10 10M17 7L7 17"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  flag: '<path d="M6 21V4"/><path d="M6 4.5h11l-2.5 4 2.5 4H6"/>',
  think: '<path d="M9.5 18h5M10.5 21h3"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z"/>',
  plus: '<path d="M12 6v12M6 12h12"/>',
  minus: '<path d="M6 12h12"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-8.5 8.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
} as const;
export type IconKey = keyof typeof P;

export function Icon({ k, size, className }: { k: IconKey; size?: number; className?: string }) {
  return (
    <svg
      className={className ? `ico ${className}` : "ico"}
      viewBox="0 0 24 24"
      width={size ?? 16}
      height={size ?? 16}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: P[k] }}
    />
  );
}

export function iconFor(c: ToolCall): IconKey {
  if (c.name === "Grep" || c.name === "Glob") return "search";
  if (c.name === "WebFetch" || c.name === "WebSearch") return "web";
  if (c.name === "TodoWrite") return "todo";
  if (c.kind === "other") return "tool";
  return c.kind;
}

/** A small tinted tile holding an icon; the tint names the tool kind */
export function Tile({ k, kind, size = 22 }: { k: IconKey; kind: ToolKind | "turn" | "rewind" | "fork" | "web"; size?: number }) {
  return (
    <span className={`tile t-${kind}`} style={{ width: size, height: size }}>
      <Icon k={k} size={Math.round(size * 0.62)} />
    </span>
  );
}
