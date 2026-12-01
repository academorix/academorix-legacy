import {
  formatDisplayId,
  parseDisplayId,
  RECORD_TYPES,
  recordTypeOf,
  type RecordType,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { randomUUID } from "node:crypto";

import type { AuthData } from "#lib/auth-data";
import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../../activity/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { RecordQrRow, RecordRefRow, type RecordQr } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { signQrToken, verifyQrToken } from "../services/secrets.service";
import { callerName } from "../../activity/functions/caller-name";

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
 * Display ids are for any console member (`console.access`); QR tokens for the academy
 * workspace (`console.workspace`). A display id says nothing about the record itself — the
 * owning screen still decides whether the caller may open it.
 */

export interface RecordRefWire {
  type: string;
  publicId: string;
  displayId: string;
}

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
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/records/refs" },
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

export const resolveRecordRef = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/records/refs/:displayId" },
  async ({ displayId }: { displayId: string }): Promise<RecordRefWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "console.access", null);
      const parsed = parseDisplayId(displayId);
      if (!parsed) throw coded.invalidArgument("activity_not_display_id", "not a display id");
      const row = await withTenant(await getOrm(), a, (em) =>
        em.findOne(RecordRefRow, { recordType: parsed.type, seq: parsed.seq }),
      );
      if (!row) throw coded.notFound("activity_record_not_found", "record not found");
      return {
        type: row.recordType,
        publicId: row.publicId,
        displayId: formatDisplayId(parsed.type, parsed.seq),
      };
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

// --- QR tokens -------------------------------------------------------------------------------------

export interface RecordQrWire {
  id: string;
  /** What the QR code encodes. Opaque: no record id, no personal data. */
  token: string;
  type: string;
  publicId: string;
  displayId: string;
  createdAt: string;
  createdByName: string;
}

const qrWire = (t: string, r: RecordQr, displayId: string): RecordQrWire => ({
  id: r.id,
  token: signQrToken(t, r.id),
  type: r.recordType,
  publicId: r.publicId,
  displayId,
  createdAt: r.createdAt.toISOString(),
  createdByName: r.createdByName,
});

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

export const recordQrTokens = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/records/qr-tokens" },
  async (q: { publicId: Query<string, "publicId"> }): Promise<{ tokens: RecordQrWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "console.workspace", null);
      recordOf(q.publicId);
      return withTenant(await getOrm(), a, async (em) => {
        const ref = (await ensureRefs(em, a.tenantID, [q.publicId])).get(q.publicId)!;
        const rows = await em.find(
          RecordQrRow,
          { publicId: q.publicId, revokedAt: null },
          { orderBy: { createdAt: "desc" } },
        );
        return { tokens: rows.map((r) => qrWire(a.tenantID, r, ref.displayId)) };
      });
    }),
);

export const issueRecordQr = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/records/qr-tokens" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    publicId: string;
  }): Promise<RecordQrWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "console.workspace", null);
      const type = recordOf(req.publicId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "issueRecordQr",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const ref = (await ensureRefs(em, a.tenantID, [req.publicId])).get(req.publicId)!;
            const row = em.create(RecordQrRow, {
              id: newPublicId("recordQr"),
              tenantId: a.tenantID as never,
              recordType: type,
              publicId: req.publicId,
              createdBy: a.userID as never,
              createdByName: await callerName(a),
              createdAt: new Date(),
              revokedAt: null,
              revokedBy: null,
            });
            await em.flush();
            return qrWire(a.tenantID, row, ref.displayId);
          });
          await recordAudit(a, a.tenantID, {
            action: "record_qr.issued",
            scopePath: rootOf(a),
            target: { type: "record_qr", id: out.id, parent: { type, id: req.publicId } },
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

export const revokeRecordQr = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/records/qr-tokens/:id/revoke",
  },
  async (req: { id: string; idempotencyKey: Header<"Idempotency-Key"> }): Promise<RecordQrWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "console.workspace", null);
      fromPublicId("recordQr", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "revokeRecordQr",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the not-found is the QR code's own existence.
          const { wire, changed } = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(RecordQrRow, { id: req.id as never });
            if (!row) throw coded.notFound("activity_qr_code_not_found", "QR code not found");
            const revoking = !row.revokedAt;
            if (revoking) {
              row.revokedAt = new Date();
              row.revokedBy = await callerName(a);
              await em.flush();
            }
            const ref = (await ensureRefs(em, a.tenantID, [row.publicId])).get(row.publicId)!;
            return { wire: qrWire(a.tenantID, row, ref.displayId), changed: revoking };
          });
          if (changed)
            await recordAudit(a, a.tenantID, {
              action: "record_qr.revoked",
              scopePath: rootOf(a),
              target: {
                type: "record_qr",
                id: wire.id,
                parent: { type: wire.type, id: wire.publicId },
              },
              idempotencyKey: req.idempotencyKey,
            });
          return wire;
        },
      );
    }),
);

export const resolveRecordQr = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/records/qr-resolve" },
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
