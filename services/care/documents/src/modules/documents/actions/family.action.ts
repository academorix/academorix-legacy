// Academorix file contract:
// Purpose: family action, part of the documents module.
// Boundary: what family.action declares and nothing the rest of the documents module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { effectiveSignatureStatus } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { safety } from "~encore/clients";

import { guard } from "#lib/errors";
import type { ActionContext, Caller } from "#lib/kit/action";
import { DocRow, RequestRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type { QueueDocumentWire, SignatureRequestWire } from "../functions/wire.function";
import { careAthletes, queueRows, requestWire, today } from "../services/views.service";

/*
 * The family's view: `myDocuments` (generated; `prepareFamily` is what it reads from other services
 * before the connection is used) and the weekly digest's count, written by hand (internal, the
 * tenant comes in the body).
 */

/** What `myDocuments` reads from other services BEFORE the transaction: the caller's children and their care context. */
export async function prepareFamily(_a: Caller) {
  const rel = await safety.relations();
  const kids = await careAthletes(rel.childIds);
  return { rel, kids };
}

export async function myDocumentsHandler(
  { a, em }: ActionContext,
  { rel, kids }: Awaited<ReturnType<typeof prepareFamily>>,
): Promise<{
  children: { athleteId: string; name: string; documents: QueueDocumentWire[] }[];
  signatures: SignatureRequestWire[];
  actionCount: number;
}> {
  const docs = rel.childIds.length
    ? await em.find(DocRow, {
        athleteId: { $in: rel.childIds as never[] },
        state: { $ne: "archived" },
      })
    : [];
  const rows = await queueRows(docs, a);
  const reqs = await em.find(
    RequestRow,
    { signerUserIds: { $contains: [a.userID] } },
    { orderBy: { requestedAt: "desc" } },
  );
  const signatures = [];
  for (const r of reqs) signatures.push(await requestWire(em, a, r));
  return {
    children: rel.childIds.map((id) => {
      const x = kids.get(id);
      return {
        athleteId: id,
        name: x ? `${x.firstName} ${x.lastName}` : "Athlete",
        documents: rows.filter((d) => d.athleteId === id),
      };
    }),
    signatures,
    actionCount:
      rows.filter((d) => d.state === "rejected").length +
      signatures.filter((s) => s.signBlocked === null).length,
  };
}

/**
 * Internal (the weekly family digest, spec 057 V.42): how many forms each guardian still has to
 * sign in one academy — counts only, no titles or children's names.
 */
export const pendingSignatureCountsInternal = api(
  { expose: false, method: "POST", path: "/internal/documents/pending-signatures" },
  async (req: { tenantId: string }): Promise<{ counts: { userId: string; pending: number }[] }> =>
    guard(async () => {
      const day = today();
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.find(RequestRow, { status: "pending" }),
      );
      const by = new Map<string, number>();
      for (const r of rows) {
        const live = effectiveSignatureStatus(
          { status: r.status as never, dueOn: r.dueOn ?? null, validUntil: r.validUntil ?? null },
          day,
        );
        if (live !== "pending") continue;
        for (const u of r.signerUserIds) by.set(u, (by.get(u) ?? 0) + 1);
      }
      return { counts: [...by].map(([userId, pending]) => ({ userId, pending })) };
    }),
);
