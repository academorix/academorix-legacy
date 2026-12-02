import { Y, isEmptySiteDoc, jsonEqual, readSite, writeSite } from "@academorix/collaboration";
import { toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { withoutGuardianWords } from "./site-asks.action";

/*
 * An erased guardian's words and the website's shared live draft (ACA-1182). The live state is a
 * Yjs history that every open copy (an editor's tab, a site-sync instance) also holds and sends
 * back whole with each snapshot. Rebuilding it from the scrubbed draft would not remove the
 * words: the old copy's sections and the rebuilt ones share ids, and a merge keeps whichever
 * client id wins, so the words come back about half the time. They are therefore taken out as
 * edits on the state's own history, which a merge of an older copy cannot undo, and every
 * snapshot takes out again what a copy opened before the erasure still writes (an edit to the
 * same quotes list). Ids and counts only leave here; never a word.
 */

/** What an erased guardian's quote reads as: the words are gone (the column needs some text). */
export const ERASED_QUOTE = "-";

/** The lock every write of the shared state takes (snapshot, open, erasure), per academy. */
export const lockSiteLive = (em: EntityManager, tenant: string) =>
  em.execute("select pg_advisory_xact_lock(hashtext(?))", [`marketing:site-live:${tenant}`]);

/** A document's text with `scrub` applied, as edits on the document's history; true when it changed. */
export function scrubSiteDoc(doc: Y.Doc, scrub: (d: object) => object): boolean {
  if (isEmptySiteDoc(doc)) return false;
  const was = readSite(doc);
  const now = scrub(was);
  if (jsonEqual(now, was)) return false;
  writeSite(doc, was, now);
  return true;
}

/**
 * The permissions of erased guardians in this academy, by guardian: the asks the erasure cleared
 * (`site-asks-erasure.ts`: words `ERASED_QUOTE`, no name form, the permission kept for the live
 * filter). A guardian's own yes always records a name form, so only an erased ask has none.
 */
async function erasedPermissions(
  em: EntityManager,
  tenant: string,
): Promise<Map<string, Set<string>>> {
  const rows = await em.execute<{ guardian_id: string; permission_at: Date }[]>(
    `SELECT guardian_id::text AS guardian_id, permission_at FROM site_quote_asks
      WHERE tenant_id = ?::uuid AND quote = ? AND name_as IS NULL AND permission_at IS NOT NULL`,
    [tenant, ERASED_QUOTE],
  );
  const out = new Map<string, Set<string>>();
  for (const r of rows) {
    const user = toPublicId("user", r.guardian_id);
    const keys = out.get(user) ?? new Set<string>();
    keys.add(`${user}|${new Date(r.permission_at).toISOString()}`);
    out.set(user, keys);
  }
  return out;
}

/**
 * The snapshot's guard: the merged state with every erased guardian's words taken out (as edits,
 * so the stored state, the draft projected from it and the update sent back to the open copies
 * all carry the deletion). True when something was taken out.
 */
export async function scrubErasedWords(
  em: EntityManager,
  tenant: string,
  doc: Y.Doc,
): Promise<boolean> {
  const erased = await erasedPermissions(em, tenant);
  if (!erased.size) return false;
  return scrubSiteDoc(doc, (d) => {
    let out = d;
    for (const [user, keys] of erased) out = withoutGuardianWords(out, user, ERASED_QUOTE, keys);
    return out;
  });
}

/**
 * The erasure's part: the stored live state and its base with `scrub` applied, in place, under
 * the snapshot's lock (taken by the caller). A state that cannot be read, or holds no site, has
 * no history worth keeping: it is dropped, and the next open builds a fresh one from the scrubbed
 * draft (a copy still open elsewhere is cleaned by its next snapshot, `scrubErasedWords`).
 * True when the stored row changed.
 */
export async function scrubLiveDocument(
  em: EntityManager,
  tenant: string,
  scrub: (d: object) => object,
): Promise<boolean> {
  const [row] = await em.execute<{ ydoc_state: Buffer; draft_base: object }[]>(
    `SELECT ydoc_state, draft_base FROM site_live_documents WHERE tenant_id = ?::uuid FOR UPDATE`,
    [tenant],
  );
  if (!row) return false;
  const doc = new Y.Doc();
  try {
    let readable = true;
    try {
      Y.applyUpdate(doc, new Uint8Array(row.ydoc_state));
    } catch {
      readable = false;
    }
    if (!readable || isEmptySiteDoc(doc)) {
      await em.execute(`DELETE FROM site_live_documents WHERE tenant_id = ?::uuid`, [tenant]);
      return true;
    }
    const base = scrub(row.draft_base);
    const inPlace = scrubSiteDoc(doc, scrub);
    if (!inPlace && jsonEqual(base, row.draft_base)) return false;
    // Garbage-collected as the edit is applied: the stored bytes no longer carry the words.
    const state = Y.encodeStateAsUpdate(doc);
    await em.execute(
      `UPDATE site_live_documents SET ydoc_state = ?, size_bytes = ?, draft_base = ?::jsonb
        WHERE tenant_id = ?::uuid`,
      [Buffer.from(state), state.length, JSON.stringify(base), tenant],
    );
    return true;
  } finally {
    doc.destroy();
  }
}
