/* Pure key-path diff behind ValueDiff (no React, so it is unit-testable). */

export type Line = { path: string; sign: "+" | "-"; text: string };

const leaf = (v: unknown) => JSON.stringify(v);

/** `{ a: { b: 1 }, c: [1] }` → `a.b = 1`, `c[0] = 1`; empty containers are leaves. */
export function flatten(v: unknown, path = "", out = new Map<string, string>()) {
  if (v !== null && typeof v === "object") {
    const entries = Array.isArray(v)
      ? v.map((x, i) => [`${path}[${i}]`, x] as const)
      : Object.entries(v).map(([k, x]) => [path ? `${path}.${k}` : k, x] as const);
    if (entries.length) {
      for (const [p, x] of entries) flatten(x, p, out);
      return out;
    }
  }
  out.set(path || "(value)", v === undefined ? "—" : v === null ? "null" : (leaf(v) ?? String(v)));
  return out;
}

/** The +/- lines between two values, in key-path order. */
export function diffLines(before: unknown, after: unknown) {
  const a = flatten(before);
  const b = flatten(after);
  const lines: Line[] = [];
  const counts = { added: 0, removed: 0, changed: 0 };
  for (const [p, x] of a) {
    if (!b.has(p)) {
      lines.push({ path: p, sign: "-", text: x });
      counts.removed++;
    } else if (b.get(p) !== x) {
      lines.push({ path: p, sign: "-", text: x }, { path: p, sign: "+", text: b.get(p)! });
      counts.changed++;
    }
  }
  for (const [p, x] of b)
    if (!a.has(p)) {
      lines.push({ path: p, sign: "+", text: x });
      counts.added++;
    }
  return { lines: lines.sort((l, r) => l.path.localeCompare(r.path)), counts };
}
