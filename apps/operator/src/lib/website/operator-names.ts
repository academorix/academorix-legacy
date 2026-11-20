import { useOperatorRoster } from "@academorix/api/react";
import { useMemo } from "react";

/*
 * Names for the operator ids the Website reads carry (an activity entry, a changed chip). The
 * roster is the only place Ops has names, and only an operator who holds the `roster` capability
 * may read it: for anyone else the read is refused and this answers an empty map, so a screen
 * shows what it has (the content engine's own author name, or no name) and never an id as a name.
 */
export function useOperatorNames(): Readonly<Record<string, string>> {
  const roster = useOperatorRoster();
  return useMemo(() => {
    const out: Record<string, string> = {};
    for (const o of roster.data ?? []) if (o.name) out[o.userId] = o.name;
    return out;
  }, [roster.data]);
}
