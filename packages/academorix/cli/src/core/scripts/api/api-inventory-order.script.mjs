// Stable ordering helpers for packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs (tested in api-inventory.test.mjs).
//
// The TypeScript checker keeps a union's members in type-id order, and a literal type gets its id
// the first time anything mentions it. So `"full" | "read"` comes back as ["read", "full"] when
// some file checked earlier happened to mention "read" first, and that order followed the
// directory listing. The same goes for the properties of a mapped type (`Omit<T, "x">`,
// `Pick<T, K>`, `Record<K, V>`): they come out in the order of their key union. The inventory
// walks files in sorted order, sorts enum values, and puts mapped properties back in the order
// they are declared in the source.

/** Code-point order; never the machine's locale. */
export const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** An enum's literal values in a stable order: numbers ascending, then strings by code point. */
export function sortLiterals(values) {
  return [...values].sort((a, b) => {
    if (typeof a === "number" && typeof b === "number") return a - b;
    if (typeof a !== typeof b) return typeof a === "number" ? -1 : 1;
    return byCodePoint(String(a), String(b));
  });
}

/**
 * Reorders only the runs of consecutive items for which `isMapped` holds, by `keyOf` (an array of
 * strings / numbers compared in turn); every other item keeps its place. An interface's own
 * members and its base members stay where the checker put them (source order already).
 */
export function orderMappedRuns(items, isMapped, keyOf) {
  const out = [...items];
  const cmp = (a, b) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
      const x = ka[i];
      const y = kb[i];
      if (x === y) continue;
      if (x === undefined) return -1;
      if (y === undefined) return 1;
      if (typeof x === "number" && typeof y === "number") return x - y;
      return byCodePoint(String(x), String(y));
    }
    return 0;
  };
  for (let i = 0; i < out.length;) {
    if (!isMapped(out[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j < out.length && isMapped(out[j])) j++;
    out.splice(i, j - i, ...out.slice(i, j).sort(cmp));
    i = j;
  }
  return out;
}
