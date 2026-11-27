/** Dendro's model of a session: turns on a spine, with subagents and rewinds hanging off them as branches */

/** An image in the session: one you attached, or one Claude produced (a screenshot it read, a tool's image output, an
 *  SVG it wrote, or a file it saved that you added from disk) */
export type Img = {
  src: string;
  from: "you" | "claude";
  /** What made it: "Your image 1", "Read · shots/home.png", "Write · icon.svg" */
  label: string;
  /** Added from disk by file name, not stored in the session */
  disk?: boolean;
  turnId?: string;
  callId?: string;
};
export type ToolKind = "edit" | "command" | "read" | "agent" | "other";
export type Tone = "red" | "amber";

/** One hunk of a unified diff, as Claude Code stores it (lines start with " ", "-" or "+") */
export type Hunk = { oldStart: number; newStart: number; lines: string[] };

export type ToolCall = {
  id: string;
  name: string;
  /** Display name: "Bash", "Edit", "github · create_pull_request" */
  label: string;
  kind: ToolKind;
  input: Record<string, unknown>;
  summary: string;
  file?: string;
  hasResult: boolean;
  result: string;
  images: Img[];
  error: boolean;
  /** The user stopped or refused this call */
  rejected: boolean;
  patch?: Hunk[];
  ms?: number;
  /** Image files this call mentions that are not in the session (saved to disk, never opened) */
  imageRefs: string[];
  /** For Task / Agent calls: the branch that holds the subagent's own work */
  branchId?: string;
  agentId?: string;
};

export type Item =
  | { k: "text"; text: string }
  | { k: "thinking"; text: string }
  | { k: "tool"; call: ToolCall }
  | { k: "note"; text: string; tone: Tone | "quiet" };

export type Flag = { tone: Tone; label: string; file?: string };
export type Lane = "main" | "agent" | "rewind";

export type Turn = {
  id: string;
  /** Position on the main spine, from 1 (branch turns share their parent's number) */
  n: number;
  /** What the card shows in its corner: "12", "12·A", "12·R1" */
  label: string;
  lane: Lane;
  prompt: string;
  title: string;
  promptImages: Img[];
  items: Item[];
  start: number;
  end: number;
  calls: number;
  edits: number;
  commands: number;
  reads: number;
  agents: number;
  /** Files written or edited, with how many times, most first */
  files: [string, number][];
  flags: Flag[];
  red: boolean;
  amber: boolean;
  /** Every image in the turn, yours first, then Claude's in order */
  thumbs: Img[];
  /** Image files mentioned in this turn that the session file doesn't hold */
  missing: string[];
  branches: Branch[];
  /** For branch turns: the main turn they hang off */
  parentId?: string;
  /** For branch turns: their branch */
  branchId?: string;
  /** File order of the turn's first entry (used to attach rewinds) */
  order: number;
};

export type Branch = {
  id: string;
  kind: "agent" | "rewind";
  label: string;
  sub: string;
  turns: Turn[];
  red: boolean;
  amber: boolean;
  parentId: string;
};

export type Stats = {
  turns: number;
  calls: number;
  edits: number;
  commands: number;
  reads: number;
  agents: number;
  rewinds: number;
  red: number;
  amber: number;
  files: [string, number][];
};

export type Session = {
  title: string;
  files: string[];
  turns: Turn[];
  /** Every turn in reading order: each main turn, then the turns of its branches */
  order: Turn[];
  byId: Map<string, Turn>;
  start: number;
  end: number;
  stats: Stats;
  warnings: string[];
  /** Every image in reading order */
  images: Img[];
  /** How many mentioned image files are not in the session (and were not added from disk) */
  missing: number;
  missingFiles: string[];
  sample?: boolean;
};
