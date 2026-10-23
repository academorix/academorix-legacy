import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError, ErrCode } from "encore.dev/api";
import { settings } from "~encore/clients";

import { authAs } from "../../lib/synthetic-auth";
import type { Actor } from "./op";
import { nextNumber, type Settings } from "./settings";

/*
 * Document numbering and due days from the Settings Registry (settings audit 2026-10-18, slice 2).
 *
 *   - `invoicing.numbering.sequence` (academy only) picks the series:
 *       tenant  one counter for the academy (today's behaviour), prefix read at the academy;
 *       node    one counter per branch that sets its own prefix, prefix read at the issuing node;
 *       entity  one counter per business entity (TRN), for branches that set their own prefix.
 *     A node that inherits the academy's prefix stays on the academy counter, so two series never
 *     share a prefix. Switching the sequence opens new series; issued numbers are never renumbered.
 *   - `invoicing.dueDays` is read at the issuing node (a branch may override it).
 *   - Until an academy saves a value in the Registry (source `default`), its former
 *     `commerce_settings` value applies, so deploy order and the backfill don't change a number.
 *
 * shortcut: switching node -> entity -> node for the same branch prefix can hit a number issued by
 * the other series; the unique (tenant, number) constraint refuses it (nothing duplicates). The
 * console warns before a sequence change (slice 7).
 */

export type DocKind = "invoice" | "credit_note" | "order";
export type Sequence = "tenant" | "entity" | "node";

export const PREFIX_KEYS: Record<DocKind, string> = {
  invoice: "invoicing.numbering.invoicePrefix",
  credit_note: "invoicing.numbering.creditNotePrefix",
  order: "invoicing.numbering.orderPrefix",
};
const LEGACY: Record<DocKind, keyof Settings["numbering"]> = {
  invoice: "invoicePrefix",
  credit_note: "creditNotePrefix",
  order: "orderPrefix",
};
export const SEQUENCE_KEY = "invoicing.numbering.sequence";
export const DUE_DAYS_KEY = "invoicing.dueDays";

export interface EntryLike {
  key: string;
  value: unknown;
  source: string;
  sourceRef: string | null;
}

export interface Numbering {
  sequence: Sequence;
  /** Per kind: the prefix, and the node that set it (null = the academy or the default). */
  prefixes: Record<DocKind, { prefix: string; owner: string | null }>;
  dueDays: number;
}

/**
 * Pure: the Registry entries read at the issuing node (`at`) and, for the `tenant` sequence, at
 * the academy (`academy`; null = `at` is the academy) plus the former `commerce_settings` values.
 */
export function resolveNumbering(
  at: EntryLike[],
  academy: EntryLike[] | null,
  legacy: Settings,
): Numbering {
  const find = (set: EntryLike[], key: string) => {
    const e = set.find((x) => x.key === key);
    return e && e.source !== "default" ? e : null;
  };
  const sequence = (find(at, SEQUENCE_KEY)?.value as Sequence | undefined) ?? "tenant";
  const prefixSet = sequence === "tenant" && academy ? academy : at;
  const prefix = (kind: DocKind) => {
    const e = find(prefixSet, PREFIX_KEYS[kind]);
    if (!e) return { prefix: legacy.numbering[LEGACY[kind]], owner: null };
    return { prefix: e.value as string, owner: e.source === "node" ? e.sourceRef : null };
  };
  const due = find(at, DUE_DAYS_KEY)?.value;
  return {
    sequence,
    prefixes: {
      invoice: prefix("invoice"),
      credit_note: prefix("credit_note"),
      order: prefix("order"),
    },
    dueDays: typeof due === "number" ? due : legacy.invoiceDueDays,
  };
}

/** The counter series a document takes ('' = the academy-wide one, where every old number is). */
export function seriesFor(n: Numbering, kind: DocKind, entityId: string | null): string {
  const owner = n.prefixes[kind].owner;
  if (!owner || n.sequence === "tenant") return "";
  if (n.sequence === "node") return `node:${owner}`;
  return entityId ? `entity:${entityId}` : "";
}

/**
 * Numbering for a document issued at `scopeId` (null = the academy), read with the actor's own
 * AuthData (a system actor reads as a server-built caller of its tenant). An archived node falls
 * back to the academy. Fails closed: a document number is never taken from guessed settings.
 */
export async function numberingAt(
  actor: Actor,
  scopeId: string | null,
  legacy: Settings,
): Promise<Numbering> {
  const authData =
    actor.auth ?? authAs({ tenantID: actor.tenantID, name: actor.system ?? "System" });
  const read = async (scope: string) =>
    (await settings.effectiveInternal({ scope }, { authData })).entries;
  try {
    let at: EntryLike[];
    let node = !!scopeId;
    try {
      at = await read(scopeId ? `node:${scopeId}` : "tenant");
    } catch (e) {
      if (!(e instanceof APIError && e.code === ErrCode.NotFound)) throw e;
      at = await read("tenant");
      node = false;
    }
    const sequence = at.find((e) => e.key === SEQUENCE_KEY)?.value ?? "tenant";
    const branchPrefix = at.some(
      (e) => Object.values(PREFIX_KEYS).includes(e.key) && e.source === "node",
    );
    const academy = node && sequence === "tenant" && branchPrefix ? await read("tenant") : null;
    return resolveNumbering(at, academy, legacy);
  } catch (e) {
    if (e instanceof APIError && e.code !== ErrCode.Unavailable && e.code !== ErrCode.Internal)
      throw e;
    throw APIError.unavailable("Document numbering settings are unavailable; try again");
  }
}

/** Take the next number of `kind` in its series, inside the write's transaction. */
export function takeNumber(
  em: EntityManager,
  n: Numbering,
  kind: DocKind,
  entityId: string | null,
): Promise<string> {
  return nextNumber(em, kind, n.prefixes[kind].prefix, seriesFor(n, kind, entityId));
}

/** The academy's numbering as the former settings form shows it (Registry over the shadow). */
export async function withRegistryNumbering<S extends Settings>(actor: Actor, s: S): Promise<S> {
  const n = await numberingAt(actor, null, s);
  return {
    ...s,
    invoiceDueDays: n.dueDays,
    numbering: {
      invoicePrefix: n.prefixes.invoice.prefix,
      creditNotePrefix: n.prefixes.credit_note.prefix,
      orderPrefix: n.prefixes.order.prefix,
    },
  };
}

/**
 * The former settings form's numbering and due days as Registry rows for the academy scope
 * (`importLegacyOverrides` rows): only the fields present in `patch`.
 */
export function registryRows(
  tenantId: string,
  patch: Partial<Pick<Settings, "numbering" | "invoiceDueDays">>,
): { layer: "tenant"; tenantId: string; key: string; value: unknown }[] {
  const rows: { layer: "tenant"; tenantId: string; key: string; value: unknown }[] = [];
  if (patch.numbering)
    for (const kind of Object.keys(PREFIX_KEYS) as DocKind[]) {
      const v = patch.numbering[LEGACY[kind]];
      if (v !== undefined)
        rows.push({ layer: "tenant", tenantId, key: PREFIX_KEYS[kind], value: v });
    }
  if (patch.invoiceDueDays !== undefined)
    rows.push({ layer: "tenant", tenantId, key: DUE_DAYS_KEY, value: patch.invoiceDueDays });
  return rows;
}
