/*
 * The words of the settings scope line (ACA-2645), kept free of runtime imports so a node test loads
 * it directly. The line names the scope the page ACTUALLY edits, which is not always the one the
 * header shows: a coded scope-level page edits an organization or a branch (the academy's first
 * organization at "All", a team's branch at a team), and a framework page edits the nearest node the
 * settings service offers (or the academy). Where the two differ the line says so plainly, so nobody
 * believes an edit covers the whole academy when it does not.
 *
 * The level words arrive from the academy's own terminology (`useScopeLabel`, `useAllOfLevel`); this
 * only places them mid-sentence (lower case where the language has case).
 */

/** A scope node as the line names it: its name, ltree path and the academy's word for its level. */
export interface ScopeLineNode {
  name: string;
  path: string;
  level: string;
}

/**
 * What a settings page edits, as the page knows it (a coded page's settings scope, a framework
 * page's selector): the academy, or a node with its level key (`type`, looked up in the academy's
 * words by the line) and the paths of every node of that level the page could edit.
 */
export type EditedTarget =
  | { kind: "academy" }
  | { kind: "node"; name: string; path: string; type: string | null; peers: readonly string[] };

/**
 * What a settings page declares it saves to, for its header (ACA-2645 r3). A page at a scope-level
 * registry item states one; nothing is assumed for it:
 * - a target (`EditedTarget`): the framework selector the page follows; the scope line names it;
 * - `"settings-scope"`: the page saves through `useScopeKey(…, "scope")`, so it edits the settings
 *   scope the shell resolved from the header's (an organization or a branch); the line names that;
 * - `"academy-wide"`: the page saves the academy's own values whatever the header shows (the
 *   endpoint takes no scope): "Applies to the whole academy.", and no "Change";
 * - `"none"`: the page saves no academy or scope value here (the signed-in person's own calendar
 *   connections, a link onward): no line;
 * - `null`: what it edits is not known yet (the selector is loading): no line.
 */
export type PageEditing = EditedTarget | "settings-scope" | "academy-wide" | "none" | null;

/** What the scope line names: a declared target, or the settings scope the shell resolved. */
export type ScopeLineTarget = EditedTarget | "settings-scope";

/**
 * The scope line's target for a page's declaration, or null where the page draws no scope line
 * (academy-wide, nothing saved, not known yet, or no declaration at all, which is never guessed).
 */
export function scopeLineTargetOf(editing: PageEditing | undefined): ScopeLineTarget | null {
  if (editing === undefined || editing === null) return null;
  if (editing === "academy-wide" || editing === "none") return null;
  return editing;
}

/** What a settings page edits, with the node's level in the academy's words. */
export type EditedScope =
  | { kind: "academy" }
  | ({
      kind: "node";
      /**
       * The paths of every node of the same level the page could edit (the edited one among them):
       * when the header covers others too, the line says the edit is this node's only.
       */
      peers: readonly string[];
    } & ScopeLineNode);

export interface ScopeLineInput {
  /** The academy's name (the session's tenant). */
  academy: string;
  /** The header's active node, or null at "All". */
  header: ScopeLineNode | null;
  /** The scope the page edits. */
  edited: EditedScope;
  /** "All branches" in the academy's words (`useAllOfLevel("branch", …)`). */
  allBranches: string;
  locale: string;
}

/** One sentence of the line; the component turns each id into its catalogue message. */
export type ScopeLine =
  /** The academy, at "All": "Editing Elite · all branches". */
  | { id: "all"; academy: string; all: string }
  /** The node the header shows: "Editing Elite · Marina branch". */
  | { id: "node"; academy: string; name: string; level: string }
  /** A node, the only one of its level the header covers: "Editing Elite Sport organization · all branches". */
  | { id: "whole"; name: string; level: string; all: string }
  /** A node inside what the header shows, among others: "… applies to this organization only, not to all of Elite". */
  | { id: "only"; name: string; level: string; whole: string }
  /** A node above the header's (a team edits its branch): "… applies to all of this branch, U12 team included". */
  | { id: "above"; name: string; level: string; header: string; headerLevel: string }
  /** The academy while the header shows a node: "… applies to the whole academy, Marina branch included". */
  | { id: "academyAtNode"; academy: string; header: string; headerLevel: string }
  /** A node the header's is not part of: "… Marina branch is not changed here". */
  | { id: "other"; name: string; level: string; header: string; headerLevel: string };

const within = (path: string, above: string) => path === above || path.startsWith(`${above}.`);

export function scopeLineFor(input: ScopeLineInput): ScopeLine {
  const lower = (s: string) => s.toLocaleLowerCase(input.locale);
  const { academy, header, edited } = input;
  const all = lower(input.allBranches);
  if (edited.kind === "academy")
    return header
      ? { id: "academyAtNode", academy, header: header.name, headerLevel: lower(header.level) }
      : { id: "all", academy, all };
  const name = edited.name;
  const level = lower(edited.level);
  if (header && header.path === edited.path)
    return { id: "node", academy, name: header.name, level: lower(header.level) };
  if (header && within(header.path, edited.path))
    return { id: "above", name, level, header: header.name, headerLevel: lower(header.level) };
  if (!header || within(edited.path, header.path)) {
    // What the header covers: the whole academy at "All", else the header's node.
    const covered = (p: string) => !header || within(p, header.path);
    const others = edited.peers.some((p) => p !== edited.path && covered(p));
    return others
      ? { id: "only", name, level, whole: header ? header.name : academy }
      : { id: "whole", name, level, all };
  }
  return { id: "other", name, level, header: header.name, headerLevel: lower(header.level) };
}
