import type {
  OperatorCopyChannel,
  OperatorCopyOverview,
  OperatorCopyVersion,
} from "@academorix/api";

/*
 * Notification wording (Ops, pure helpers): the platform's default wording for a notification sits
 * between an academy's own copy and the code's text. These helpers only shape what the server
 * answered (grouping, the search, which button shows, a quick "does this text name a variable the
 * notice does not have"); the server re-checks every save, so nothing here decides access or truth.
 */

export const COPY_LOCALES = ["en", "ar", "ru"] as const;
export type CopyLocale = (typeof COPY_LOCALES)[number];

/** The server's limits (`services/platform/notifications/src/modules/notifications/services/copy.service.ts`), mirrored to stop a doomed save early. */
export const SUBJECT_MAX = 120;
export const BODY_MAX = 1000;

export type CopyTemplate = OperatorCopyOverview["templates"][number];

export interface CopyGroup {
  category: string;
  templates: CopyTemplate[];
}

/** Templates matching the search (name, key, category or description), grouped by category in A to Z order. */
export function groupTemplates(templates: readonly CopyTemplate[], query: string): CopyGroup[] {
  const q = query.trim().toLowerCase();
  const byCategory = new Map<string, CopyTemplate[]>();
  for (const t of templates) {
    const haystack = `${t.name} ${t.key} ${t.category} ${t.description}`.toLowerCase();
    if (q && !haystack.includes(q)) continue;
    const list = byCategory.get(t.category) ?? [];
    list.push(t);
    byCategory.set(t.category, list);
  }
  return [...byCategory.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, list]) => ({
      category,
      templates: [...list].sort((a, b) => a.name.localeCompare(b.name)),
    }));
}

/** `{{ name }}` slots, the way the server reads them. */
const SLOT = /\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}/g;

/** The variable names a text uses that the notice does not offer (sorted, once each). */
export function unknownVariables(
  allowed: readonly { name: string }[],
  ...texts: (string | null | undefined)[]
): string[] {
  const ok = new Set(allowed.map((v) => v.name));
  const bad = new Set<string>();
  for (const text of texts)
    for (const [, name = ""] of (text ?? "").matchAll(SLOT)) if (!ok.has(name)) bad.add(name);
  return [...bad].sort();
}

export type DraftProblem =
  | { kind: "empty" }
  | { kind: "bodyLong" }
  | { kind: "subjectLong" }
  | { kind: "unknown"; names: string[] };

/** What stops this wording from being saved (null = fine); the server checks the same things again. */
export function draftProblem(input: {
  subject: string;
  body: string;
  hasSubject: boolean;
  variables: readonly { name: string }[];
}): DraftProblem | null {
  const body = input.body.trim();
  const subject = input.hasSubject ? input.subject.trim() : "";
  if (!body) return { kind: "empty" };
  if (body.length > BODY_MAX) return { kind: "bodyLong" };
  if (subject.length > SUBJECT_MAX) return { kind: "subjectLong" };
  const names = unknownVariables(input.variables, subject, body);
  return names.length > 0 ? { kind: "unknown", names } : null;
}

/** What a channel serves: nothing editable (fixed by the privacy rules), a platform version, or the code's text. */
export type ChannelServing = "fixed" | "published" | "code";

export const servingOf = (c: OperatorCopyChannel): ChannelServing =>
  !c.editable ? "fixed" : c.published ? "published" : "code";

/** The buttons a channel offers: the roster role only shows them, the server answers every write. */
export function channelActions(c: OperatorCopyChannel, canEdit: boolean) {
  const open = canEdit && c.editable;
  return {
    edit: open,
    publish: open && c.draft !== null,
    discard: open && c.draft !== null,
    withdraw: open && c.published !== null,
  };
}

/** The text a draft starts from: the waiting draft, else what is served, else empty. */
export function startingText(c: OperatorCopyChannel): { subject: string; body: string } {
  const from = c.draft ?? c.published;
  return { subject: from?.subject ?? "", body: from?.body ?? "" };
}

/** A version's marker tone on the history trail. */
export const versionTone = (v: OperatorCopyVersion): "default" | "success" | "warning" =>
  v.status === "published" ? "success" : v.status === "withdrawn" ? "warning" : "default";

/** Newest version first, the order the history is read in. */
export const newestFirst = (history: readonly OperatorCopyVersion[]): OperatorCopyVersion[] =>
  [...history].sort((a, b) => b.version - a.version);
