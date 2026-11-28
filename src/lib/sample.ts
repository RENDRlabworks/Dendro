/**
 * A made-up Claude Code session (a habit-tracker build) written in the real .jsonl shape, so Dendro can open in a
 * working state and every feature has something to show: failed commands, an interrupted turn, a file edited over and
 * over, two subagents stored in their own file, a rewound prompt and a pasted screenshot.
 */
import type { Input } from "./parse";

type Step =
  | ["say", string]
  | ["think", string]
  | ["read", string, string?]
  | ["grep", string, string]
  | ["glob", string, string]
  | ["edit", string, string, string]
  | ["write", string, string]
  | ["bash", string, string, string, boolean?]
  | ["agent", string, string, string, Step[], string]
  | ["todo", number]
  | ["reject", string]
  /** Claude screenshots the app with Playwright, then opens the file to look at it */
  | ["shot", string, Look]
  /** Claude saves a screenshot and never opens it */
  | ["saveshot", string]
  | ["interrupt"]
  /** The context fills up and is compacted automatically */
  | ["compact"];
type T = { p: string; s: Step[]; img?: boolean; gap?: number; rewind?: { p: string; s: Step[] } };

const SCREEN = (() => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="640" viewBox="0 0 390 640"><rect width="390" height="640" fill="#f4f4f2"/><rect x="0" y="0" width="390" height="64" fill="#ffffff"/><text x="20" y="40" font-family="sans-serif" font-size="20" font-weight="600" fill="#1b1b1d">Tally</text>${[0, 1, 2, 3, 4]
    .map((i) => `<rect x="16" y="${84 + i * 76}" width="358" height="64" rx="8" fill="#fff" stroke="#e2e2df"/><rect x="32" y="${104 + i * 76}" width="24" height="24" rx="5" fill="none" stroke="${i === 2 ? "#d0453b" : "#9a9aa0"}" stroke-width="2"/><rect x="72" y="${108 + i * 76}" width="${150 + ((i * 37) % 80)}" height="10" rx="4" fill="#cfcfcc"/>`)
    .join("")}<circle cx="44" cy="268" r="26" fill="none" stroke="#d0453b" stroke-width="3"/></svg>`;
  return btoa(svg);
})();

type Look = { dark?: boolean; week?: boolean; empty?: boolean; grip?: boolean };
/** A phone-sized mock of the Tally app, as the screenshots Claude takes along the way */
function mock(l: Look) {
  const bg = l.dark ? "#111113" : "#f4f4f2", card = l.dark ? "#1b1b1e" : "#ffffff", ink = l.dark ? "#ececea" : "#1b1b1d", line = l.dark ? "#2c2c30" : "#e2e2df", soft = l.dark ? "#3a3a40" : "#d6d6d2";
  const names = [[150, 5], [118, 3], [176, 12], [96, 0], [134, 7]];
  const rows = l.empty ? `<text x="195" y="250" text-anchor="middle" font-family="sans-serif" font-size="15" fill="${soft}">No habits yet.</text>` : names.map(([w, st], i) => {
    const y = 96 + i * 84, done = i !== 3;
    const week = l.week ? [...Array(7)].map((_, d) => `<rect x="${72 + d * 16}" y="${y + 40}" width="12" height="12" rx="2" fill="${(i * 3 + d) % 4 ? ink : soft}" opacity="${(i * 3 + d) % 4 ? 1 : .5}"/>`).join("") : "";
    return `<rect x="16" y="${y}" width="358" height="72" rx="8" fill="${card}" stroke="${line}"/>${l.grip ? `<g fill="${soft}">${[0, 1, 2].map((k) => `<circle cx="30" cy="${y + 28 + k * 8}" r="1.6"/><circle cx="36" cy="${y + 28 + k * 8}" r="1.6"/>`).join("")}</g>` : ""}<rect x="${l.grip ? 46 : 32}" y="${y + 16}" width="22" height="22" rx="5" fill="${done ? ink : "none"}" stroke="${ink}" stroke-width="2"/><rect x="72" y="${y + 21}" width="${w}" height="10" rx="4" fill="${soft}"/><text x="352" y="${y + 32}" text-anchor="end" font-family="sans-serif" font-size="16" font-weight="600" fill="${ink}">${st}</text>${week}`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="560" viewBox="0 0 390 560"><rect width="390" height="560" fill="${bg}"/><text x="20" y="52" font-family="sans-serif" font-size="24" font-weight="700" fill="${ink}">Tally</text><rect x="16" y="68" width="358" height="1" fill="${line}"/>${rows}<rect x="16" y="508" width="358" height="40" rx="8" fill="${card}" stroke="${line}"/><text x="32" y="533" font-family="sans-serif" font-size="14" fill="${soft}">Add a habit</text></svg>`;
  return btoa(svg);
}
const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="40" fill="#111"/><g fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round"><path d="M56 60v72M80 60v72M104 60v72M128 60v72"/><path d="M44 120L148 72"/></g></svg>`;

const APP0 = `import { useState } from "react";
import { HabitList } from "./HabitList";

export function App() {
  const [habits, setHabits] = useState<string[]>([]);
  return <HabitList habits={habits} onAdd={(h) => setHabits([...habits, h])} />;
}`;

const SCRIPT: T[] = [
  {
    p: "Set up a Vite + React + TS project for Tally, a tiny habit tracker. Keep dependencies to a minimum.",
    s: [
      ["think", "Start from the react-ts template, strip the demo files, keep only what the app needs."],
      ["bash", "npm create vite@latest tally -- --template react-ts --no-interactive", "Scaffold project", "Scaffolding project in ./tally...\nDone."],
      ["bash", "cd tally && npm install", "Install dependencies", "added 64 packages in 6s"],
      ["write", "tally/src/App.tsx", APP0],
      ["write", "tally/src/HabitList.tsx", `export function HabitList({ habits, onAdd }: { habits: string[]; onAdd: (h: string) => void }) {\n  return (\n    <ul>\n      {habits.map((h) => <li key={h}>{h}</li>)}\n    </ul>\n  );\n}`],
      ["bash", "cd tally && npm run build", "Build", "vite v8.4.0 building for production...\n✓ 31 modules transformed.\n✓ built in 412ms"],
      ["say", "Tally is scaffolded with a bare App and HabitList. The build passes; no extra dependencies."],
    ],
  },
  {
    p: "Add habits with a text field, let me delete them, and keep everything in localStorage.",
    s: [
      ["read", "tally/src/App.tsx"],
      ["write", "tally/src/store.ts", `const KEY = "tally.habits";\nexport type Habit = { id: string; name: string; days: string[] };\nexport const load = (): Habit[] => JSON.parse(localStorage.getItem(KEY) ?? "[]");\nexport const save = (h: Habit[]) => localStorage.setItem(KEY, JSON.stringify(h));`],
      ["edit", "tally/src/App.tsx", `const [habits, setHabits] = useState<string[]>([]);`, `const [habits, setHabits] = useState<Habit[]>(load);\n  useEffect(() => save(habits), [habits]);`],
      ["edit", "tally/src/HabitList.tsx", `{habits.map((h) => <li key={h}>{h}</li>)}`, `{habits.map((h) => (\n        <li key={h.id}>\n          {h.name}\n          <button onClick={() => onDelete(h.id)}>Delete</button>\n        </li>\n      ))}`],
      ["bash", "cd tally && npx tsc --noEmit", "Type check", "src/App.tsx(4,39): error TS2304: Cannot find name 'Habit'.\nsrc/App.tsx(5,3): error TS2304: Cannot find name 'useEffect'.", true],
      ["edit", "tally/src/App.tsx", `import { useState } from "react";`, `import { useEffect, useState } from "react";\nimport { load, save, type Habit } from "./store";`],
      ["bash", "cd tally && npx tsc --noEmit", "Type check", ""],
      ["say", "Habits persist in localStorage under tally.habits. I had to add two missing imports after the first type check."],
    ],
  },
  {
    p: "The checkboxes don't toggle on my iPhone (screenshot). Tapping does nothing.",
    img: true,
    s: [
      ["think", "Likely the label wraps a custom div and the input is display:none; iOS won't toggle a hidden input on label tap without a click handler."],
      ["grep", "type=\"checkbox\"", "tally/src"],
      ["read", "tally/src/HabitList.tsx"],
      ["edit", "tally/src/HabitList.tsx", `<input type="checkbox" hidden />`, `<input type="checkbox" className="sr" />`],
      ["edit", "tally/src/index.css", `.check input { display: none; }`, `.check .sr { position: absolute; opacity: 0; }`],
      ["edit", "tally/src/HabitList.tsx", `<span className="box" />`, `<span className="box" aria-hidden />`],
      ["bash", "cd tally && npm test -- HabitList", "Run HabitList tests", "FAIL src/HabitList.test.tsx\n  ✕ toggles today on tap (31 ms)\n    Expected: true\n    Received: false", true],
      ["edit", "tally/src/HabitList.tsx", `onChange={() => toggle(h.id)}`, `onChange={() => toggle(h.id, today())}`],
      ["edit", "tally/src/HabitList.tsx", `checked={h.days.includes(today)}`, `checked={h.days.includes(today())}`],
      ["bash", "cd tally && npm test -- HabitList", "Run HabitList tests", "PASS src/HabitList.test.tsx\n  ✓ toggles today on tap (24 ms)"],
      ["shot", "checkboxes.png", {}],
      ["say", "The input was display:none, which iOS Safari won't toggle through its label. It's now visually hidden instead, and the test that reproduced it passes. I also fixed today being read as a value instead of called."],
    ],
  },
  {
    p: "How should streaks work across time zones and DST? Look at what we have before changing anything.",
    s: [
      ["agent", "Research streak edge cases", "Explore", "Find every place Tally reads or writes dates and list the time-zone and DST risks for a daily streak. Do not edit files.", [
        ["glob", "tally/src/**/*.ts*", "tally/src/App.tsx\ntally/src/HabitList.tsx\ntally/src/store.ts\ntally/src/date.ts"],
        ["grep", "new Date|toISOString", "tally/src"],
        ["read", "tally/src/date.ts"],
        ["read", "tally/src/store.ts"],
        ["say", "Days are stored as toISOString().slice(0,10), which is UTC. A habit ticked at 23:30 in Auckland lands on the previous day."],
      ], "Days are keyed by UTC date in two places (date.ts, store.ts). Use local calendar dates (YYYY-MM-DD from getFullYear/getMonth/getDate) and compute streaks by walking calendar days, not 24-hour steps."],
      ["say", "The subagent found days keyed by UTC date, which breaks streaks for anyone far from UTC. Plan: store local calendar dates and walk calendar days, so DST changes don't matter."],
    ],
  },
  {
    p: "Do that, and add a streak counter on each habit row.",
    s: [
      ["todo", 4],
      ["write", "tally/src/date.ts", `export const dayKey = (d = new Date()) =>\n  \`\${d.getFullYear()}-\${String(d.getMonth() + 1).padStart(2, "0")}-\${String(d.getDate()).padStart(2, "0")}\`;\nexport const today = () => dayKey();`],
      ["write", "tally/src/streak.ts", `import { dayKey } from "./date";\n\nexport function streak(days: string[], from = new Date()) {\n  const set = new Set(days);\n  let n = 0;\n  const d = new Date(from);\n  while (set.has(dayKey(d))) {\n    n++;\n    d.setDate(d.getDate() - 1);\n  }\n  return n;\n}`],
      ["edit", "tally/src/HabitList.tsx", `{h.name}`, `{h.name}\n          <span className="streak">{streak(h.days)}</span>`],
      ["bash", "cd tally && npm test", "Run all tests", "FAIL src/streak.test.ts\n  ✕ counts across DST (12 ms)\n    Expected: 3\n    Received: 2", true],
      ["read", "tally/src/streak.test.ts"],
      ["edit", "tally/src/streak.test.ts", `new Date("2026-03-29T00:30:00Z")`, `new Date(2026, 2, 29, 12)`],
      ["bash", "cd tally && npm test", "Run all tests", "PASS src/streak.test.ts\nPASS src/HabitList.test.tsx\nTests: 6 passed"],
      ["say", "Days are now local calendar dates and each row shows its streak. One test built its date in UTC, which put it on the wrong side of the DST change; fixed the test, not the code."],
    ],
  },
  {
    p: "Add a weekly view: seven small squares per habit, filled for done days.",
    rewind: {
      p: "Add a weekly chart using a chart library, something like recharts.",
      s: [
        ["bash", "cd tally && npm install recharts", "Install recharts", "added 38 packages in 4s"],
        ["write", "tally/src/Week.tsx", `import { BarChart, Bar } from "recharts";\nexport function Week() { return <BarChart width={280} height={60} data={[]}><Bar dataKey="n" /></BarChart>; }`],
        ["bash", "cd tally && npm run build", "Build", "✓ built in 1.9s\ndist/assets/index.js  412.31 kB │ gzip: 121.04 kB"],
        ["say", "Added a recharts bar chart. The bundle grew from 48 kB to 412 kB."],
      ],
    },
    s: [
      ["bash", "cd tally && npm uninstall recharts", "Remove recharts", "removed 38 packages in 1s"],
      ["write", "tally/src/Week.tsx", `import { dayKey } from "./date";\n\nexport function Week({ days }: { days: string[] }) {\n  const set = new Set(days);\n  const cells = [...Array(7)].map((_, i) => {\n    const d = new Date();\n    d.setDate(d.getDate() - 6 + i);\n    return set.has(dayKey(d));\n  });\n  return <div className="week">{cells.map((on, i) => <i key={i} className={on ? "on" : ""} />)}</div>;\n}`],
      ["edit", "tally/src/HabitList.tsx", `<span className="streak">{streak(h.days)}</span>`, `<span className="streak">{streak(h.days)}</span>\n          <Week days={h.days} />`],
      ["bash", "cd tally && npm run build", "Build", "✓ built in 402ms\ndist/assets/index.js  48.92 kB │ gzip: 16.10 kB"],
      ["shot", "week.png", { week: true }],
      ["saveshot", "week-desktop.png"],
      ["say", "The weekly view is seven plain divs, no library. Bundle back to 49 kB."],
    ],
  },
  {
    p: "Make it installable as a PWA with offline support.",
    s: [
      ["write", "tally/public/sw.js", `self.addEventListener("install", (e) => {\n  e.waitUntil(caches.open("tally-v1").then((c) => c.addAll(["/", "/index.html"])));\n});`],
      ["edit", "tally/src/main.tsx", `createRoot(`, `if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");\ncreateRoot(`],
      ["bash", "cd tally && npx workbox-cli generateSW", "Generate service worker", "", false],
      ["interrupt"],
    ],
  },
  {
    p: "Skip the service worker for now. Just add a manifest and icons so it can be added to the home screen.",
    s: [
      ["edit", "tally/src/main.tsx", `if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");\n`, ``],
      ["bash", "rm tally/public/sw.js", "Remove service worker", ""],
      ["write", "tally/public/icon.svg", ICON_SVG],
      ["write", "tally/public/manifest.webmanifest", `{ "name": "Tally", "short_name": "Tally", "display": "standalone", "start_url": "/", "theme_color": "#111111", "icons": [{ "src": "/icon-192.png", "sizes": "192x192", "type": "image/png" }] }`],
      ["edit", "tally/index.html", `<title>Tally</title>`, `<title>Tally</title>\n    <link rel="manifest" href="/manifest.webmanifest" />\n    <meta name="apple-mobile-web-app-capable" content="yes" />`],
      ["say", "Service worker removed. The manifest and iOS meta tags are in, so Tally can be added to the home screen."],
    ],
  },
  {
    p: "Dark mode, following the system setting.",
    s: [
      ["read", "tally/src/index.css"],
      ["edit", "tally/src/index.css", `:root {\n  --bg: #fff;\n  --ink: #111;\n}`, `:root {\n  color-scheme: light dark;\n  --bg: light-dark(#fff, #111);\n  --ink: light-dark(#111, #eee);\n}`],
      ["edit", "tally/src/index.css", `.week i { background: #eee; }`, `.week i { background: color-mix(in srgb, var(--ink) 10%, transparent); }`],
      ["edit", "tally/src/index.css", `.week i.on { background: #111; }`, `.week i.on { background: var(--ink); }`],
      ["edit", "tally/src/index.css", `.box { border: 2px solid #999; }`, `.box { border: 2px solid color-mix(in srgb, var(--ink) 40%, transparent); }`],
      ["bash", "cd tally && npm run build", "Build", "✓ built in 398ms"],
      ["shot", "dark.png", { dark: true, week: true }],
      ["say", "Colours now come from two light-dark() tokens, and the week squares and checkbox borders mix from the ink colour."],
    ],
  },
  {
    p: "Reorder habits by drag and drop.",
    s: [
      ["think", "Native HTML drag and drop doesn't work on iOS touch. Pointer events with a small handle is simpler than a library."],
      ["read", "tally/src/HabitList.tsx"],
      ["edit", "tally/src/HabitList.tsx", `<li key={h.id}>`, `<li key={h.id} onPointerDown={(e) => startDrag(e, h.id)}>`],
      ["write", "tally/src/useDrag.ts", `export function useDrag(onMove: (from: number, to: number) => void) {\n  // pointer-based reordering with a 6px threshold\n}`],
      ["edit", "tally/src/HabitList.tsx", `export function HabitList(`, `import { useDrag } from "./useDrag";\n\nexport function HabitList(`],
      ["edit", "tally/src/HabitList.tsx", `<li key={h.id} onPointerDown={(e) => startDrag(e, h.id)}>`, `<li key={h.id}>\n          <span className="grip" onPointerDown={(e) => startDrag(e, h.id)} />`],
      ["bash", "cd tally && npm test", "Run all tests", "PASS 3 suites\nTests: 8 passed"],
      ["edit", "tally/src/HabitList.tsx", `className="grip"`, `className="grip" aria-label="Reorder"`],
      ["shot", "grip.png", { week: true, grip: true }],
      ["say", "Rows reorder by dragging the grip, with pointer events so it works on touch. Dragging the whole row conflicted with the checkbox tap, so I moved it to a handle."],
    ],
  },
  {
    p: "Review the code for anything sloppy before I share it.",
    gap: 2.3 * 3600_000,
    s: [
      ["agent", "Review Tally source", "general-purpose", "Review every file in tally/src for bugs, dead code and accessibility problems. Report findings with file and line. Do not edit.", [
        ["glob", "tally/src/**/*", "tally/src/App.tsx\ntally/src/HabitList.tsx\ntally/src/Week.tsx\ntally/src/date.ts\ntally/src/streak.ts\ntally/src/store.ts\ntally/src/useDrag.ts"],
        ["read", "tally/src/store.ts"],
        ["read", "tally/src/useDrag.ts"],
        ["bash", "cd tally && npx eslint src", "Lint", "src/useDrag.ts\n  1:24  error  'onMove' is defined but never used\n\n✖ 1 problem (1 error, 0 warnings)", true],
        ["read", "tally/src/HabitList.tsx"],
        ["agent", "Check accessibility", "a11y-checker", "List accessibility problems in HabitList.tsx. Do not edit.", [
          ["read", "tally/src/HabitList.tsx"],
          ["grep", "aria-label", "tally/src"],
          ["say", "The delete button has no accessible name and the grip has no keyboard alternative."],
        ], "Delete button lacks an accessible name; drag has no keyboard alternative."],
        ["say", "Three findings: load() throws on corrupt JSON; useDrag is a stub that never calls onMove; the delete button has no confirmation."],
      ], "1. store.ts:3 load() throws if localStorage holds invalid JSON. 2. useDrag.ts is still a stub: reordering does nothing. 3. Delete has no undo."],
      ["say", "The review found that drag reordering was never actually wired up (useDrag is a stub), load() crashes on bad stored JSON, and delete has no undo. I'll fix these next if you want."],
    ],
  },
  {
    p: "Yes, fix all three.",
    s: [
      ["edit", "tally/src/store.ts", `export const load = (): Habit[] => JSON.parse(localStorage.getItem(KEY) ?? "[]");`, `export function load(): Habit[] {\n  try {\n    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");\n    return Array.isArray(v) ? v : [];\n  } catch {\n    return [];\n  }\n}`],
      ["write", "tally/src/useDrag.ts", `import { useRef } from "react";\n\nexport function useDrag(onMove: (from: number, to: number) => void) {\n  const start = useRef<{ y: number; i: number } | null>(null);\n  return {\n    down: (e: React.PointerEvent, i: number) => { start.current = { y: e.clientY, i }; },\n    up: (e: React.PointerEvent) => {\n      const s = start.current;\n      if (!s) return;\n      const to = s.i + Math.round((e.clientY - s.y) / 56);\n      if (to !== s.i) onMove(s.i, to);\n      start.current = null;\n    },\n  };\n}`],
      ["edit", "tally/src/HabitList.tsx", `<button onClick={() => onDelete(h.id)}>Delete</button>`, `<button onClick={() => onDelete(h.id)}>Delete</button>`],
      ["edit", "tally/src/App.tsx", `return <HabitList`, `const [undo, setUndo] = useState<Habit[] | null>(null);\n  return <HabitList`],
      ["bash", "cd tally && npm test", "Run all tests", "PASS 4 suites\nTests: 11 passed"],
      ["say", "All three fixed: load() falls back to an empty list, drag reordering works, and a deleted habit can be restored from a 5-second undo bar."],
    ],
  },
  {
    p: "Deploy it to GitHub Pages.",
    s: [
      ["edit", "tally/vite.config.ts", `plugins: [react()],`, `plugins: [react()],\n  base: "/tally/",`],
      ["bash", "cd tally && npm run build && npx gh-pages -d dist", "Build and publish to gh-pages", "✓ built in 410ms\nfatal: could not read Username for 'https://github.com': No such device or address", true],
      ["reject", "git push origin gh-pages --force"],
      ["say", "The publish step needs GitHub credentials this environment doesn't have, and I stopped short of force-pushing. Run npx gh-pages -d dist from your machine, or I can add a GitHub Action that deploys on push."],
    ],
  },
  {
    p: "Add the GitHub Action instead.",
    s: [
      ["write", "tally/.github/workflows/pages.yml", `name: Pages\non: { push: { branches: [main] } }\npermissions: { pages: write, id-token: write }\njobs:\n  deploy:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm ci && npm run build\n      - uses: actions/upload-pages-artifact@v3\n        with: { path: dist }\n      - uses: actions/deploy-pages@v4`],
      ["bash", "cd tally && git add -A && git commit -m \"Deploy to Pages on push\"", "Commit workflow", "[main 4f1c2aa] Deploy to Pages on push\n 1 file changed, 14 insertions(+)"],
      ["say", "The workflow builds and deploys on every push to main. Turn on Pages with source \"GitHub Actions\" in the repo settings once."],
    ],
  },
];

/** Filler polish turns so the spine is long enough to need the rail */
const POLISH: [string, string, string, string][] = [
  ["Tighten the spacing between rows a little.", "tally/src/index.css", "li { padding: 14px 16px; }", "li { padding: 10px 14px; }"],
  ["Make the add field submit on Enter.", "tally/src/AddHabit.tsx", "<input value={name}", "<input value={name} onKeyDown={(e) => e.key === \"Enter\" && submit()}"],
  ["Show an empty state when there are no habits.", "tally/src/HabitList.tsx", "<ul>", "{habits.length === 0 && <p className=\"empty\">No habits yet.</p>}\n    <ul>"],
  ["Use tabular numbers for the streak count.", "tally/src/index.css", ".streak {", ".streak {\n  font-variant-numeric: tabular-nums;"],
  ["Cap habit names at 40 characters.", "tally/src/AddHabit.tsx", "<input value={name}", "<input maxLength={40} value={name}"],
  ["Add a subtle haptic when a habit is ticked on phones.", "tally/src/HabitList.tsx", "toggle(h.id, today())", "toggle(h.id, today());\n            navigator.vibrate?.(8)"],
  ["Round the week squares slightly.", "tally/src/index.css", ".week i {", ".week i {\n  border-radius: 2px;"],
  ["Still not rounded in Safari. Fix it properly this time.", "tally/src/index.css", ".week i {\n  border-radius: 2px;", ".week i {\n  border-radius: 2px;\n  -webkit-appearance: none;\n  overflow: hidden;"],
  ["Sort finished habits to the bottom of the list.", "tally/src/App.tsx", "habits={habits}", "habits={sortDone(habits)}"],
];

export function sampleSession(): Input[] {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let t = Date.parse("2026-11-20T09:12:04Z");
  let n = 0;
  const id = () => `s${(++n).toString(36).padStart(5, "0")}-${Math.floor(rnd() * 1e8).toString(36)}`;
  const main: object[] = [], agents: object[] = [];
  let sid = "sample-tally-0001";
  let parent: string | null = null;

  const entry = (out: object[], o: Record<string, unknown>, side?: { agentId: string; parent: { v: string | null } }) => {
    const uuid = id();
    t += 400 + rnd() * 2600;
    const e = {
      parentUuid: side ? side.parent.v : parent, isSidechain: !!side, type: "user", uuid, sessionId: sid,
      timestamp: new Date(t).toISOString(), cwd: "/work", version: "2.1.0", ...(side ? { agentId: side.agentId } : {}), ...o,
    };
    out.push(e);
    if (side) side.parent.v = uuid;
    else parent = uuid;
    return uuid;
  };
  const tu = (name: string, input: object) => ({ type: "tool_use", id: "toolu_" + id(), name, input });
  let agentN = 0;
  let ctxTok = 24_000, sideCtx = 14_000;

  const run = (steps: Step[], out: object[], side?: { agentId: string; parent: { v: string | null } }) => {
    const ass = (content: object[]) => {
      /* the context grows with every reply; subagents have their own, smaller one */
      if (side) sideCtx += 900 + Math.floor(rnd() * 1800);
      else ctxTok += 700 + Math.floor(rnd() * 1300);
      const usage = { input_tokens: 6, cache_read_input_tokens: side ? sideCtx : ctxTok, cache_creation_input_tokens: 900, output_tokens: 120 + Math.floor(rnd() * 900) };
      return entry(out, { type: "assistant", message: { id: "msg_" + id(), role: "assistant", model: "claude-opus-5-5", content, usage } }, side);
    };
    const res = (use: { id: string }, content: unknown, extra: Record<string, unknown> = {}, isErr = false) => {
      t += 800 + rnd() * (side ? 3000 : 9000);
      entry(out, { message: { role: "user", content: [{ type: "tool_result", tool_use_id: use.id, content, is_error: isErr }] }, ...extra }, side);
    };
    for (const s of steps) {
      switch (s[0]) {
        case "say": ass([{ type: "text", text: s[1] }]); break;
        case "think": ass([{ type: "thinking", thinking: s[1], signature: "x" }]); break;
        case "read": { const u = tu("Read", { file_path: "/work/" + s[1] }); ass([u]); res(u, s[2] ?? "     1\t// " + s[1] + "\n     2\t…"); break; }
        case "grep": { const u = tu("Grep", { pattern: s[1], path: "/work/" + s[2] }); ass([u]); res(u, `/work/${s[2]}/HabitList.tsx\n/work/${s[2]}/store.ts`); break; }
        case "glob": { const u = tu("Glob", { pattern: s[1] }); ass([u]); res(u, s[2]); break; }
        case "edit": {
          const u = tu("Edit", { file_path: "/work/" + s[1], old_string: s[2], new_string: s[3] });
          ass([u]);
          res(u, `The file /work/${s[1]} has been updated.`, { toolUseResult: { filePath: "/work/" + s[1], oldString: s[2], newString: s[3] } });
          break;
        }
        case "write": {
          const u = tu("Write", { file_path: "/work/" + s[1], content: s[2] });
          ass([u]);
          res(u, `File created successfully at: /work/${s[1]}`, { toolUseResult: { type: "create", filePath: "/work/" + s[1], content: s[2], structuredPatch: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: s[2].split("\n").length, lines: s[2].split("\n").map((l) => "+" + l) }] } });
          break;
        }
        case "bash": {
          const u = tu("Bash", { command: s[1], description: s[2] });
          ass([u]);
          const err = !!s[4];
          res(u, err ? `Exit code 1\n${s[3]}` : s[3] || "(no output)", { toolUseResult: { stdout: err ? "" : s[3], stderr: err ? s[3] : "", interrupted: false } }, err);
          break;
        }
        case "todo": { const u = tu("TodoWrite", { todos: [...Array(s[1])].map((_, i) => ({ content: `Step ${i + 1}`, status: "pending" })) }); ass([u]); res(u, "Todos have been modified successfully."); break; }
        case "reject": { const u = tu("Bash", { command: s[1], description: "Force-push gh-pages" }); ass([u]); res(u, "The user doesn't want to proceed with this tool use. The tool use was rejected.", {}, true); break; }
        case "shot": {
          const file = `/work/shots/${s[1]}`;
          const u = tu("Bash", { command: `node shoot.mjs --url http://localhost:5173 --out ${file} --size 390x560`, description: "Screenshot the app at phone size" });
          ass([u]);
          res(u, `Saved ${file}`, { toolUseResult: { stdout: `Saved ${file}`, stderr: "", interrupted: false } });
          const r = tu("Read", { file_path: file });
          ass([r]);
          const data = mock(s[2]);
          res(r, [{ type: "image", source: { type: "base64", media_type: "image/svg+xml", data } }], { toolUseResult: { type: "image", file: { base64: data, type: "image/svg+xml" } } });
          break;
        }
        case "saveshot": {
          const file = `/work/shots/${s[1]}`;
          const u = tu("Bash", { command: `node shoot.mjs --url http://localhost:5173 --out ${file} --size 1280x800`, description: "Screenshot the app at desktop size" });
          ass([u]);
          res(u, `Saved ${file}`, { toolUseResult: { stdout: `Saved ${file}`, stderr: "", interrupted: false } });
          break;
        }
        case "compact": {
          entry(out, { type: "system", subtype: "compact_boundary", content: "Conversation compacted", compactMetadata: { trigger: "auto", preTokens: ctxTok } }, side);
          ctxTok = 31_000;
          break;
        }
        case "interrupt": entry(out, { message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] } }, side); break;
        case "agent": {
          const agentId = `a${(++agentN).toString(16)}${Math.floor(rnd() * 1e6).toString(16)}`;
          const u = tu("Task", { description: s[1], subagent_type: s[2], prompt: s[3] });
          ass([u]);
          const sp = { agentId, parent: { v: null as string | null } };
          sideCtx = 14_000;
          const t0 = t;
          entry(agents, { message: { role: "user", content: s[3] } }, sp);
          run(s[4], agents, sp);
          res(u, [{ type: "text", text: s[5] }], { toolUseResult: { status: "completed", agentId, prompt: s[3], totalDurationMs: t - t0 } });
          break;
        }
      }
    }
  };

  const prompt = (p: string, img?: boolean, out: object[] = main) =>
    entry(out, { message: { role: "user", content: img ? [{ type: "text", text: p }, { type: "image", source: { type: "base64", media_type: "image/svg+xml", data: SCREEN } }] : p } });

  const turns = [...SCRIPT];
  POLISH.forEach(([p, f, a, b], i) => {
    const s: Step[] = [["read", f], ["edit", f, a, b]];
    if (i === 2) s.push(["shot", "empty.png", { empty: true }]);
    if (i === 4) s.unshift(["compact"]);
    if (i === 3) s.push(["edit", f, b, b + "\n  letter-spacing: 0;"], ["edit", f, b + "\n  letter-spacing: 0;", b]);
    if (i % 3 === 1) s.push(["bash", "cd tally && npm test", "Run all tests", "PASS 4 suites\nTests: 11 passed"]);
    if (i === 5) s.push(["bash", "cd tally && npm run build", "Build", "src/HabitList.tsx(31,26): error TS2339: Property 'vibrate' does not exist on type 'never'.", true], ["edit", f, "navigator.vibrate?.(8)", "(navigator as Navigator).vibrate?.(8)"], ["bash", "cd tally && npm run build", "Build", "✓ built in 401ms"]);
    s.push(["say", "Done."]);
    turns.splice(9 + i, 0, { p, s });
  });

  const marks: number[] = [];
  for (const tr of turns) {
    marks.push(main.length);
    t += 30_000 + rnd() * 240_000 + (tr.gap ?? 0);
    if (tr.rewind) {
      const fork: string | null = parent;
      prompt(tr.rewind.p);
      run(tr.rewind.s, main);
      t += 60_000;
      parent = fork;
    }
    prompt(tr.p, tr.img);
    run(tr.s, main);
  }
  main.push({ type: "ai-title", aiTitle: "Tally habit tracker build", sessionId: sid });

  /* a fork made later with --fork-session after the dark-mode turn: the history is copied into a new session (here
     with new message ids, to exercise matching by content) and then goes its own way */
  const dark = turns.findIndex((x) => x.p.startsWith("Dark mode"));
  const cut = marks[dark + 1];
  const forkSid = "sample-tally-fork-0002";
  const ids = new Map<string, string>();
  const fork: object[] = (main.slice(0, cut) as Record<string, unknown>[]).map((e) => {
    const nu = "f" + String(e.uuid).slice(1);
    ids.set(String(e.uuid), nu);
    return { ...e, uuid: nu, parentUuid: e.parentUuid ? (ids.get(String(e.parentUuid)) ?? null) : null, sessionId: forkSid };
  });
  sid = forkSid;
  parent = (fork[fork.length - 1] as { uuid: string }).uuid;
  t += 26 * 3600_000;
  prompt("Instead of following the system setting, add a theme switch with light, dark and high contrast.", false, fork);
  run([
    ["read", "tally/src/index.css"],
    ["write", "tally/src/theme.ts", `export type Theme = "light" | "dark" | "contrast";\nexport const applyTheme = (t: Theme) => document.documentElement.setAttribute("data-theme", t);`],
    ["edit", "tally/src/index.css", `:root {\n  color-scheme: light dark;`, `:root[data-theme="contrast"] {\n  --bg: #000;\n  --ink: #fff;\n}\n:root {\n  color-scheme: light dark;`],
    ["bash", "cd tally && npm run build", "Build", "✓ built in 405ms"],
    ["shot", "contrast.png", { dark: true, week: true }],
    ["say", "Added a three-way theme switch. High contrast is pure black and white."],
  ], fork);
  t += 120_000;
  prompt("The week squares disappear in high contrast. Make the empty ones visible.", false, fork);
  run([
    ["edit", "tally/src/index.css", `.week i { background: color-mix(in srgb, var(--ink) 10%, transparent); }`, `.week i { background: transparent; box-shadow: inset 0 0 0 1px var(--ink); }`],
    ["bash", "cd tally && npm test", "Run all tests", "PASS 4 suites\nTests: 11 passed"],
    ["say", "Empty days now show as outlined squares, so they read in every theme."],
  ], fork);
  fork.push({ type: "ai-title", aiTitle: "Tally theme switch experiment", sessionId: forkSid });

  const jsonl = (es: object[]) => es.map((e) => JSON.stringify(e)).join("\n");
  return [
    { name: "sample-tally.jsonl", text: jsonl(main) },
    { name: "sample-tally/subagents/agent-sample.jsonl", text: jsonl(agents) },
    { name: "sample-tally-fork.jsonl", text: jsonl(fork) },
  ];
}
