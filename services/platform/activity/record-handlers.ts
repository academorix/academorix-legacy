import { formatDisplayId, parseDisplayId, type RecordType } from "@academorix/domain";
import { fromPublicId, newPublicId } from "@academorix/db";

import type { AuthData } from "../../lib/auth-data";
import { coded } from "../../lib/errors";
import type { ActionContext, ActionResult } from "../../lib/kit/action";
import { RecordQrRow, RecordRefRow, type RecordQr } from "./entities";
import { ensureRefs, recordOf } from "./records";
import { signQrToken } from "./secrets";
import type { RecordQrWire, RecordRefWire } from "./wire";

/*
 * The plain functions the generated wrappers call (service.declaration.ts): the display-id lookup
 * and the three QR token endpoints that fit the generated shape. The permission, the replay, the
 * transaction and the audit line are the wrapper's; the logic is what these four endpoints had
 * by hand. The three that stay by hand (`recordRefs`, `lookupRecordRefs`, `resolveRecordQr`) are
 * in records.ts.
 */

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

const qrWire = (t: string, r: RecordQr, displayId: string): RecordQrWire => ({
  id: r.id,
  token: signQrToken(t, r.id),
  type: r.recordType,
  publicId: r.publicId,
  displayId,
  createdAt: r.createdAt.toISOString(),
  createdByName: r.createdByName,
});

/** Input check of `resolveRecordRef`: the display id must parse (after the permission, before the transaction). */
export function prepareResolveRecordRef(req: { displayId: string }) {
  const parsed = parseDisplayId(req.displayId);
  if (!parsed) throw coded.invalidArgument("activity_not_display_id", "not a display id");
  return parsed;
}

/** Body of `resolveRecordRef`: ATH-000123 -> the record's public id. */
export async function resolveRecordRefHandler(
  { em }: ActionContext,
  _req: { displayId: string },
  parsed: { type: RecordType; seq: number },
): Promise<RecordRefWire> {
  const row = await em.findOne(RecordRefRow, { recordType: parsed.type, seq: parsed.seq });
  if (!row) throw coded.notFound("activity_record_not_found", "record not found");
  return {
    type: row.recordType,
    publicId: row.publicId,
    displayId: formatDisplayId(parsed.type, parsed.seq),
  };
}

/** Input check of `recordQrTokens`: the id must be a record's public id. */
export function prepareRecordQrTokens(req: { publicId: string }): RecordType {
  return recordOf(req.publicId);
}

/** Body of `recordQrTokens`: a record's active QR tokens, newest first. */
export async function recordQrTokensHandler(
  { a, em }: ActionContext,
  req: { publicId: string },
  _type: RecordType,
): Promise<{ tokens: RecordQrWire[] }> {
  const ref = (await ensureRefs(em, a.tenantID, [req.publicId])).get(req.publicId)!;
  const rows = await em.find(
    RecordQrRow,
    { publicId: req.publicId, revokedAt: null },
    { orderBy: { createdAt: "desc" } },
  );
  return { tokens: rows.map((r) => qrWire(a.tenantID, r, ref.displayId)) };
}

/** Input check of `issueRecordQr`: the id must be a record's public id; the type is the handler's. */
export function prepareIssueRecordQr(req: { publicId: string }): RecordType {
  return recordOf(req.publicId);
}

/** Body of `issueRecordQr`: one new token for the record; the audit line carries ids only. */
export async function issueRecordQrHandler(
  { a, em }: ActionContext,
  req: { publicId: string },
  type: RecordType,
): Promise<ActionResult<RecordQrWire>> {
  const ref = (await ensureRefs(em, a.tenantID, [req.publicId])).get(req.publicId)!;
  const row = em.create(RecordQrRow, {
    id: newPublicId("recordQr"),
    tenantId: a.tenantID as never,
    recordType: type,
    publicId: req.publicId,
    createdBy: a.userID as never,
    createdByName: a.displayName,
    createdAt: new Date(),
    revokedAt: null,
    revokedBy: null,
  });
  await em.flush();
  const out = qrWire(a.tenantID, row, ref.displayId);
  return {
    out,
    audit: {
      scopePath: rootOf(a),
      target: { type: "record_qr", id: out.id, parent: { type, id: req.publicId } },
    },
  };
}

/** Input check of `revokeRecordQr`: the id must be a QR token's public id. */
export function prepareRevokeRecordQr(req: { id: string }): void {
  fromPublicId("recordQr", req.id);
}

/** Body of `revokeRecordQr`: revoke one token; the audit line only when it was still active. */
export async function revokeRecordQrHandler(
  { a, em }: ActionContext,
  req: { id: string },
  _checked?: void,
): Promise<ActionResult<RecordQrWire>> {
  const row = await em.findOne(RecordQrRow, { id: req.id as never });
  if (!row) throw coded.notFound("activity_qr_code_not_found", "QR code not found");
  const revoking = !row.revokedAt;
  if (revoking) {
    row.revokedAt = new Date();
    row.revokedBy = a.displayName;
    await em.flush();
  }
  const ref = (await ensureRefs(em, a.tenantID, [row.publicId])).get(row.publicId)!;
  const wire = qrWire(a.tenantID, row, ref.displayId);
  return {
    out: wire,
    audit: revoking
      ? {
          scopePath: rootOf(a),
          target: {
            type: "record_qr",
            id: wire.id,
            parent: { type: wire.type, id: wire.publicId },
          },
        }
      : null,
  };
}
