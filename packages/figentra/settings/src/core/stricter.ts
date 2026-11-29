import type { StricterKind } from "./define";

/*
 * Stricter-only comparators (spec 049, Requirement 3). `lessStrict(kind, child, parent)` is
 * true when `child` would loosen `parent` — the write is refused, or (when the parent moved)
 * the child is clamped to the parent during resolution.
 */
export function lessStrict(
  kind: StricterKind,
  child: unknown,
  parent: unknown,
  /** `rank` only: the enum's option ids, strictest first. */
  rank: readonly string[] = [],
): boolean {
  if (parent === null || parent === undefined) return false;
  switch (kind) {
    case "rank":
      return rank.indexOf(String(child)) > rank.indexOf(String(parent));
    case "min":
      return typeof child === "number" && typeof parent === "number" && child < parent;
    case "max":
      return typeof child === "number" && typeof parent === "number" && child > parent;
    case "true":
      return parent === true && child !== true;
    case "superset": {
      if (!Array.isArray(parent)) return false;
      if (!Array.isArray(child)) return parent.length > 0;
      const have = new Set(child);
      return parent.some((p) => !have.has(p));
    }
  }
}

/** The bound a refusal names ("at least 10", "at most 168", "include owner, admin"). */
export function describeBound(kind: StricterKind, parent: unknown): string {
  switch (kind) {
    case "min":
      return `at least ${String(parent)}`;
    case "max":
      return `at most ${String(parent)}`;
    case "true":
      return "on";
    case "rank":
      return `${String(parent)} or stricter`;
    case "superset":
      return `include ${Array.isArray(parent) ? parent.join(", ") : String(parent)}`;
  }
}
