import { useEffect, useSyncExternalStore, type ReactNode } from "react";

/*
 * The command registry (spec 056 §3, X.5). Every palette entry is one typed `Command`: the
 * shell's built-ins, nav, create and settings entries, and the contextual commands a page
 * registers while it is mounted (`usePageCommands`). A command is plain data plus `run`, so the
 * same list can be handed to the assistant (`commandManifest`) and executed by id
 * (`runCommand`) later; nothing here is palette-specific.
 */

export type CommandGroup = "page" | "create" | "navigate" | "settings" | "action" | "help";

export interface CommandShortcut {
  /** ⌘ on macOS, Ctrl elsewhere (`ShortcutKbd` draws the right glyph). */
  mod?: boolean;
  shift?: boolean;
  /** The US-layout glyph; bound by its physical key (`codeOf`). */
  key: string;
  /** Also fires inside a text field (only for openers like ⌘K). */
  whileTyping?: boolean;
}

export interface Command {
  /** Stable and dotted: `athlete.edit`, `nav.finance`. */
  id: string;
  /** Already translated. */
  title: string;
  /** One sentence for the assistant and screen readers; already translated. */
  description?: string;
  group: CommandGroup;
  keywords?: readonly string[];
  icon?: ReactNode;
  /** Only for a key that is really bound. */
  shortcut?: CommandShortcut;
  /** Right-hand hint (a scope level, a module). */
  hint?: string;
  /** Set when the command is a registered action (R1-11): what it costs, so the assistant can ask first. */
  cost?: "free" | "reversible" | "people" | "money" | "irreversible";
  run(): void;
}

/** What an assistant may read: no functions, no nodes. */
export type CommandManifestEntry = Pick<
  Command,
  "id" | "title" | "description" | "group" | "cost"
> & {
  keywords: readonly string[];
  shortcut?: string;
};

export function commandManifest(commands: readonly Command[]): CommandManifestEntry[] {
  return commands.map((c) => ({
    id: c.id,
    title: c.title,
    description: c.description,
    group: c.group,
    cost: c.cost,
    keywords: c.keywords ?? [],
    shortcut: c.shortcut
      ? `${c.shortcut.mod ? "Mod+" : ""}${c.shortcut.shift ? "Shift+" : ""}${c.shortcut.key}`
      : undefined,
  }));
}

/** Run a command by id; false when it is not available (so a caller can say so). */
export function runCommand(commands: readonly Command[], id: string): boolean {
  const c = commands.find((x) => x.id === id);
  if (!c) return false;
  c.run();
  return true;
}

// --- page commands ----------------------------------------------------------------------

interface PageEntry {
  /** Heading of the palette group (already translated). */
  heading: string;
  commands: readonly Command[];
}

let entries: readonly PageEntry[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Register `commands` for as long as the caller is mounted. Pass a memoised list. */
export function usePageCommands(heading: string, commands: readonly Command[]): void {
  useEffect(() => {
    if (!commands.length) return;
    const entry: PageEntry = { heading, commands };
    entries = [entry, ...entries];
    emit();
    return () => {
      entries = entries.filter((e) => e !== entry);
      emit();
    };
  }, [heading, commands]);
}

/** The registered page groups, innermost (latest mounted) first. */
export function usePageCommandGroups(): readonly PageEntry[] {
  return useSyncExternalStore(
    subscribe,
    () => entries,
    () => entries,
  );
}
