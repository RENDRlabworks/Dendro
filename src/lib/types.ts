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
  /** It failed, then the same command or file worked later in the turn */
  fixed?: boolean;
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

/** file: the flag is about one file edited over and over; detail: a longer note, such as your words that pushed back */
export type Flag = { tone: Tone; label: string; file?: string; detail?: string };
export type Lane = "main" | "agent" | "rewind" | "fork";

export type Turn = {
  id: string;
  /** Position on the main spine, from 1 (branch turns share their parent's number) */
  n: number;
  /** What the card shows in its corner: "12", "12·A", "12·R1" */
  label: string;
  lane: Lane;
  prompt: string;
  title: string;
  /** The opening of Claude's last reply in the turn: what it says it did */
  outcome: string;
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
  /** Calls that failed and were then fixed in the same turn (normal work, not a flag) */
  retries: number;
  /** Context in use when the turn ended (input tokens of its last reply), tokens Claude wrote, and the model */
  context: number;
  out: number;
  model: string;
  /** Set when the context was compacted during this turn: "auto, 168k tokens" */
  compacted?: string;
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
  kind: "agent" | "rewind" | "fork";
  /** For forks: the other session's id, so it can be followed as the main line */
  sessionId?: string;
  /** For rewinds: the main turn that replaced the abandoned attempt */
  replacedBy?: string;
  /** For rewinds: the "attempt" ran at the same time as the main line (the same session resumed twice) */
  parallel?: boolean;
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
  forks: number;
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
  /** The session being followed as the main line, and every line (session) these files hold */
  mainSession: string;
  lines: { sessionId: string; title: string; turns: number; start: number; main: boolean; kind: "main" | "fork" | "other" }[];
  /** The context window the bars on cards are drawn against */
  window: number;
  /** Every image in reading order */
  images: Img[];
  /** How many mentioned image files are not in the session (and were not added from disk) */
  missing: number;
  missingFiles: string[];
  sample?: boolean;
  /** Read again after Claude wrote to it (followed live): the board keeps its place */
  refresh?: boolean;
};
