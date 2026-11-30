import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";

import { usePageCommands, type Command } from "../command-center/registry";

import { placeActions, type ActionDef, type ActionSpot, type PlacedAction } from "./model.action";
import type { ActionRunner } from "./runner.action";

/*
 * The action registry (R1-11). A resource declares its actions once while it is mounted
 * (`useDeclareActions`); the shell reads them back by spot (`useDeclaredActions`): the "New"
 * menu reads the page actions that create, the command center lists every page action. A
 * resource that does not declare anything keeps its hand-placed buttons.
 */

interface Declared {
  heading: string;
  defs: readonly ActionDef<never>[];
}

let declared: readonly Declared[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/**
 * The page-spot actions of `defs` as palette commands. Each runs through the page's runner as a
 * menu press, so an action with a cost asks (a dialog) instead of running straight from the palette.
 */
export function commandsFromActions<T>(
  placed: readonly PlacedAction<T>[],
  run: (p: PlacedAction<T>) => void,
): Command[] {
  return placed
    .filter((p) => p.notNow === null)
    .map((p) => ({
      id: `action.${p.id}`,
      title: p.label,
      description: p.def.description,
      group: "page" as const,
      icon: p.icon,
      shortcut: p.def.shortcut,
      cost: p.def.cost,
      run: () => run(p),
    }));
}

/**
 * Declare a resource's actions for as long as the caller is mounted, and list its page actions in
 * the command center. Pass the page's runner so a command asks by cost like a button does.
 */
export function useDeclareActions<T>(
  heading: string,
  defs: readonly ActionDef<T>[],
  runner: ActionRunner,
): void {
  // The newest defs and runner, read when a command or a copy runs, never a stale closure.
  const latest = useRef({ defs, runner });
  useLayoutEffect(() => {
    latest.current = { defs, runner };
  });
  const page = placeActions(defs, "page");
  // The list changes by what people can see, not by identity, so the palette is not rebuilt every render.
  const signature = page.map((p) => `${p.id}|${p.label}|${p.notNow ?? ""}`).join("\n");
  const commands = useMemo(
    () =>
      // oxlint-disable-next-line react/refs -- the callback reads the newest defs when a command runs, never while rendering
      commandsFromActions(page, (p) => {
        const now = placeActions(latest.current.defs, "page").find((x) => x.id === p.id);
        if (now) void latest.current.runner.run(now, [], { spot: "page", anchor: "menu" });
      }),
    // oxlint-disable-next-line react-hooks/exhaustive-deps, react/memo-dependencies -- `signature` stands for `page`: ids, labels and not-now reasons are all the palette shows
    [signature],
  );
  usePageCommands(heading, commands);

  useEffect(() => {
    // Each copy runs the newest `run` of its action, so a list read later never calls a stale closure.
    const entry: Declared = {
      heading,
      defs: latest.current.defs.map((d) => ({
        ...d,
        run: (records: readonly never[], ctx: { spot: ActionSpot }) =>
          latest.current.defs.find((x) => x.id === d.id)?.run(records as readonly T[], ctx),
      })) as readonly ActionDef<never>[],
    };
    declared = [entry, ...declared];
    emit();
    return () => {
      declared = declared.filter((d) => d !== entry);
      emit();
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `signature` is the trigger: a changed list declares again (the copies read the newest defs)
  }, [heading, signature]);
}

/** What the shell can read: every declared action that sits in a record-less spot (page, view). */
export function useDeclaredActions(
  spot: Extract<ActionSpot, "page" | "view">,
): PlacedAction<never>[] {
  const all = useSyncExternalStore(
    subscribe,
    () => declared,
    () => declared,
  );
  return useMemo(() => all.flatMap((d) => placeActions(d.defs, spot)), [all, spot]);
}

/**
 * The create actions the open page declares (`creates` set, page spot, nothing lost if run
 * straight): what the "New" menu lists in place of that page's fixed entry. Permission gates are
 * the page's own (`allowed`), so a person who may not create sees nothing here.
 */
export function useDeclaredCreateActions(): PlacedAction<never>[] {
  const page = useDeclaredActions("page");
  return useMemo(
    () =>
      page.filter(
        (p) =>
          p.def.creates !== undefined &&
          p.def.needs === "nothing" &&
          (p.def.cost === "free" || p.def.cost === "reversible"),
      ),
    [page],
  );
}
