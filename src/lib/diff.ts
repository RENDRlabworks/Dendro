/** Line diffs for Edit calls that carry no stored patch */
export type DLine = { t: " " | "-" | "+" | "@"; s: string; a?: number; b?: number };

/** LCS line diff with the common head and tail trimmed first; falls back to remove-all/add-all when huge */
export function lineDiff(oldS: string, newS: string, startA = 1, startB = 1): DLine[] {
  const A = oldS === "" ? [] : oldS.split("\n"), B = newS === "" ? [] : newS.split("\n");
  let h = 0;
  while (h < A.length && h < B.length && A[h] === B[h]) h++;
  let t = 0;
  while (t < A.length - h && t < B.length - h && A[A.length - 1 - t] === B[B.length - 1 - t]) t++;
  const a = A.slice(h, A.length - t), b = B.slice(h, B.length - t);
  const out: DLine[] = [];
  let ia = startA, ib = startB;
  for (let i = 0; i < h; i++) out.push({ t: " ", s: A[i], a: ia++, b: ib++ });
  const n = a.length, m = b.length;
  if (n * m > 4_000_000) {
    for (const s of a) out.push({ t: "-", s, a: ia++ });
    for (const s of b) out.push({ t: "+", s, b: ib++ });
  } else {
    const W = m + 1, L = new Uint32Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        L[i * W + j] = a[i] === b[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) { out.push({ t: " ", s: a[i++], a: ia++, b: ib++ }); j++; }
      else if (i < n && (j >= m || L[(i + 1) * W + j] >= L[i * W + j + 1])) out.push({ t: "-", s: a[i++], a: ia++ });
      else out.push({ t: "+", s: b[j++], b: ib++ });
    }
  }
  for (let i = A.length - t; i < A.length; i++) out.push({ t: " ", s: A[i], a: ia++, b: ib++ });
  return out;
}

/** Claude Code's stored hunks, as lines with numbers */
export function hunkLines(hunks: { oldStart: number; newStart: number; lines: string[] }[]): DLine[] {
  const out: DLine[] = [];
  for (const h of hunks) {
    out.push({ t: "@", s: `@@ −${h.oldStart} +${h.newStart} @@` });
    let a = h.oldStart, b = h.newStart;
    for (const l of h.lines) {
      const c = l[0], s = l.slice(1);
      if (c === "-") out.push({ t: "-", s, a: a++ });
      else if (c === "+") out.push({ t: "+", s, b: b++ });
      else if (c === "\\") continue;
      else out.push({ t: " ", s, a: a++, b: b++ });
    }
  }
  return out;
}
