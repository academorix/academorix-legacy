import {
  formatDisplayId,
  parseDisplayId,
  RECORD_TYPES,
  recordTypeOf,
  type RecordType,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { randomUUID } from "node:crypto";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { RecordQrRow, RecordRefRow } from "./entities";
import { getOrm } from "./orm";
import { verifyQrToken } from "./secrets";
import type { RecordRefWire } from "./wire";

/*
 * Record identity (spec 056 §16, D8):
 *
 *   PUT  /records/refs                  the display ids of up to 100 records, assigned on first
 *                                       show (per-tenant, per-type sequence, never reused).
 *                                       Naturally idempotent: a record keeps its number.
 *   GET  /records/refs/:displayId       resolve ATH-000123 (URLs, ⌘K, search) → the public id.
 *   GET  /records/qr-tokens?publicId=   a record's active QR tokens.
 *   POST /records/qr-tokens             issue one (Idempotency-Key). The token carries no id.
 *   PUT  /records/qr-tokens/:id/revoke  revoke one; it stops resolving at once.
 *   POST /records/qr-resolve            a scanned token → the record (same academy only).
 *
 * `GET /records/refs/:displayId`, the QR list, issue and revoke are generated (service.declaration.ts;
 * their functions are in record-handlers.ts); the other three stay here by hand. The wire types
 * are in wire.ts.
 *
 * Display ids are for any console member (`console.access`); QR tokens for the academy
 * workspace (`console.workspace`). A display id says nothing about the record itself — the
 * owning screen still decides whether the caller may open it.
 */

/** The record type of a public id, or invalid_argument (a malformed id never reaches a query). */
export function recordOf(publicId: string): RecordType {
  const type = recordTypeOf(publicId);
  if (!type) throw coded.invalidArgument("activity_not_record_id", "not a record id");
  fromPublicId(RECORD_TYPES[type].kind, publicId);
  return type;
}

/** Display ids for these records, assigning the missing ones (inside the caller's tenant). */
export async function ensureRefs(
  em: EntityManager,
  tenantId: string,
  publicIds: readonly string[],
): Promise<Map<string, RecordRefWire>> {
  const wanted = [...new Set(publicIds)];
  const out = new Map<string, RecordRefWire>();
  const put = (r: { recordType: string; publicId: string; seq: number }) =>
    out.set(r.publicId, {
      type: r.recordType,
      publicId: r.publicId,
      displayId: formatDisplayId(r.recordType as RecordType, r.seq),
    });
  if (!wanted.length) return out;
  for (const r of await em.find(RecordRefRow, { publicId: { $in: wanted } })) put(r);
  const missing = wanted.filter((id) => !out.has(id));
  const byType = new Map<RecordType, string[]>();
  for (const id of missing) byType.set(recordOf(id), [...(byType.get(recordOf(id)) ?? []), id]);
  for (const [type, ids] of byType) {
    // One writer per (tenant, type) at a time: the sequence has no gaps from races.
    await em.execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [
      `record_refs:${tenantId}:${type}`,
    ]);
    for (const r of await em.find(RecordRefRow, { publicId: { $in: ids } })) put(r);
    const rows = await em.execute<{ max: number | null }[]>(
      "SELECT max(seq) AS max FROM record_refs WHERE record_type = ?",
      [type],
    );
    let seq = rows[0]?.max ?? 0;
    for (const publicId of ids.filter((id) => !out.has(id))) {
      const row = em.create(RecordRefRow, {
        id: randomUUID(),
        tenantId: tenantId as never,
        recordType: type,
        publicId,
        seq: ++seq,
        createdAt: new Date(),
      });
      put(row);
    }
    await em.flush();
  }
  return out;
}

export const recordRefs = api(
  { expose: true, auth: true, method: "PUT", path: "/records/refs" },
  async (req: { publicIds: string[] }): Promise<{ refs: RecordRefWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "console.access", null);
      if (req.publicIds.length > 100)
        throw coded.invalidArgument("activity_at_most_100_records", "at most 100 records");
      for (const id of req.publicIds) recordOf(id);
      const refs = await withTenant(await getOrm(), a, (em) =>
        ensureRefs(em, a.tenantID, req.publicIds),
      );
      return { refs: req.publicIds.map((id) => refs.get(id)!).filter(Boolean) };
    }),
);

/**
 * Internal: which of these display ids exist in the caller's academy (lookup only, never
 * assigns). An owner service checks the ids an import file carries (people, athlete import).
 */
export const lookupRecordRefs = api(
  { expose: false, auth: true, method: "POST", path: "/internal/records/refs/lookup" },
  async (req: { displayIds: string[] }): Promise<{ refs: RecordRefWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.displayIds.length > 1000)
        throw coded.invalidArgument("activity_at_most_1000_ids", "at most 1000 ids");
      const parsed = req.displayIds.flatMap((d) => {
        const p = parseDisplayId(d);
        return p ? [p] : [];
      });
      if (!parsed.length) return { refs: [] };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(RecordRefRow, {
          $or: parsed.map((p) => ({ recordType: p.type, seq: p.seq })),
        }),
      );
      return {
        refs: rows.map((r) => ({
          type: r.recordType,
          publicId: r.publicId,
          displayId: formatDisplayId(r.recordType as RecordType, r.seq),
        })),
      };
    }),
);

// --- QR tokens (the three that fit the generated shape are in record-handlers.ts) -----------------

export const resolveRecordQr = api(
  { expose: true, auth: true, method: "POST", path: "/records/qr-resolve" },
  async (req: { token: string }): Promise<RecordRefWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "console.access", null);
      // A forged, foreign-academy or revoked token answers the same: not found.
      const id = verifyQrToken(a.tenantID, req.token ?? "");
      if (!id) throw coded.notFound("activity_qr_code_not_recognised", "QR code not recognised");
      return withTenant(await getOrm(), a, async (em) => {
        const row = await em.findOne(RecordQrRow, { id: id as never, revokedAt: null });
        if (!row) throw coded.notFound("activity_qr_code_not_recognised", "QR code not recognised");
        return (await ensureRefs(em, a.tenantID, [row.publicId])).get(row.publicId)!;
      });
    }),
);
