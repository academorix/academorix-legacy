import type { EntityKind, EntityRef } from "@academorix/oversight-api";
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";

/*
 * Entity drawers live in the address, one `drawer=` per level of the stack:
 * `?drawer=office:off_a&drawer=academy:aca_elite`. So a shared link opens the whole stack, a
 * reload keeps it, and Back closes the top. Up to three stack; a fourth replaces the top.
 */

export const DRAWER_PARAM = "drawer";
export const MAX_DRAWERS = 3;

const KINDS: readonly EntityKind[] = [
  "academy",
  "area",
  "office",
  "alert",
  "inspection",
  "case",
  "request",
];

export function parseDrawers(values: readonly string[]): EntityRef[] {
  return values
    .map((part) => {
      const at = part.indexOf(":");
      const kind = part.slice(0, at) as EntityKind;
      const id = part.slice(at + 1);
      return at > 0 && id && KINDS.includes(kind) ? { kind, id } : null;
    })
    .filter((ref): ref is EntityRef => ref !== null)
    .slice(0, MAX_DRAWERS);
}

export const formatDrawers = (refs: readonly EntityRef[]) => refs.map((r) => `${r.kind}:${r.id}`);

/** What opening `ref` does to the stack: on top, or in place of the top when the stack is full. */
export function pushDrawer(stack: readonly EntityRef[], ref: EntityRef): EntityRef[] {
  const top = stack[stack.length - 1];
  if (top && top.kind === ref.kind && top.id === ref.id) return [...stack];
  // Opening something already below the top goes back to it rather than stacking it twice.
  const below = stack.findIndex((r) => r.kind === ref.kind && r.id === ref.id);
  if (below >= 0) return stack.slice(0, below + 1);
  return stack.length >= MAX_DRAWERS ? [...stack.slice(0, -1), ref] : [...stack, ref];
}

export function useDrawers() {
  const [params, setParams] = useSearchParams();
  const raw = params.getAll(DRAWER_PARAM).join("\n");
  const stack = useMemo(() => parseDrawers(raw ? raw.split("\n") : []), [raw]);

  const write = useCallback(
    (next: readonly EntityRef[]) =>
      setParams((prev) => {
        const out = new URLSearchParams(prev);
        out.delete(DRAWER_PARAM);
        for (const value of formatDrawers(next)) out.append(DRAWER_PARAM, value);
        return out;
      }),
    [setParams],
  );

  return {
    stack,
    open: useCallback((ref: EntityRef) => write(pushDrawer(stack, ref)), [write, stack]),
    /** Closes the drawer at `depth` and everything above it. */
    closeFrom: useCallback((depth: number) => write(stack.slice(0, depth)), [write, stack]),
  };
}
