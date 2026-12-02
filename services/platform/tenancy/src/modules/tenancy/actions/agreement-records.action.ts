import { fromPublicId, tryFromPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import {
  agreementArchive,
  agreementProof,
  isProofFormat,
  type AgreementArchiveWire,
  type AgreementProofWire,
  type AgreementRecordWire,
  type FoundingDpaRecord,
} from "../functions/agreement-proof.function";
import { recordAudit } from "../functions/audit-publish.function";
import { getOrm } from "../../../database/orm";
import {
  acceptanceOf,
  acceptancesOf,
  foundingAgreementOf,
  rootPathOf,
} from "../../requirements/services/requirements-store.service";

/*
 * The academy's agreement archive and proof export (Legal & Compliance Framework v2.2, T16). The rules
 * are pure, in agreement-proof.ts; this file is wiring.
 *
 *   GET /tenancy/agreements/acceptances       every acceptance, newest first, and the founding DPA
 *   GET /tenancy/agreements/acceptances/:id   one acceptance (another academy's id is not_found)
 *   GET /tenancy/agreements/proof             the same as a CSV or JSON proof file, audited
 *
 * Owners and admins only (`settings.tenant.edit`), never in a support session: the records hold the
 * members' typed names. Tenant and user come from AuthData; the reads run under the tenant's RLS
 * (`withTenant`, ENABLE + FORCE) and name the academy too, so another academy's acceptances are never
 * in an answer. The export audit records the format, the count, the acceptance ids and the file's
 * SHA-256: never a name, a role word or the file.
 */

const rootOf = (a: { grantedPaths: string[] }) => a.grantedPaths[0]?.split(".")[0] ?? null;

/** Owners and admins of the caller's academy, as themselves (not an operator in a support session). */
function ownerOrAdmin(): AuthData & { tenantID: string } {
  const a = tenantCaller();
  requirePermission(a, "settings.tenant.edit", rootOf(a));
  if (a.actingFor)
    throw coded.permissionDenied(
      "tenancy_requirements_not_in_support_session",
      "The agreement record can only be read by the academy's own owners and admins, not in a support session.",
    );
  return a;
}

/** The founding DPA as the academy record keeps it (migration 65); null when none was accepted. */
async function foundingDpaOf(tenantId: string): Promise<FoundingDpaRecord | null> {
  const [row] = await withGlobal(await getOrm(), (em) =>
    em.execute<{ version: string | null; accepted_at: Date | null; accepted_by: string | null }[]>(
      `SELECT dpa_version_accepted AS version, dpa_accepted_at AS accepted_at, dpa_accepted_by AS accepted_by
         FROM tenants WHERE id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  if (!row?.version) return null;
  return {
    version: row.version,
    acceptedAt: row.accepted_at ? new Date(row.accepted_at).toISOString() : null,
    acceptedByUserId: row.accepted_by,
  };
}

async function archiveOf(
  a: AuthData & { tenantID: string },
): Promise<{ archive: AgreementArchiveWire; path: string }> {
  const orm = await getOrm();
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const [local, founding, foundingDpa] = await Promise.all([
    withTenant(orm, a, async (em) => ({
      acceptances: await acceptancesOf(em, tenantUuid),
      path: await rootPathOf(em),
    })),
    foundingAgreementOf(a.tenantID),
    foundingDpaOf(a.tenantID),
  ]);
  return { archive: agreementArchive(local.acceptances, founding, foundingDpa), path: local.path };
}

/** `GET /tenancy/agreements/acceptances` — the archive: every acceptance the academy recorded. */
export const agreementAcceptances = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/tenancy/agreements/acceptances",
  },
  async (): Promise<AgreementArchiveWire> =>
    guard(async () => (await archiveOf(ownerOrAdmin())).archive),
);

function acceptanceNotFound(): never {
  throw coded.notFound(
    "tenancy_agreements_acceptance_not_found",
    "That agreement acceptance isn't in your academy's record.",
  );
}

/**
 * `GET /tenancy/agreements/acceptances/:id` — one acceptance as the archive shows it. An id that is
 * malformed, unknown or another academy's is `tenancy_agreements_acceptance_not_found` (the same
 * answer, so nothing says whether it exists elsewhere).
 */
export const agreementAcceptance = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/tenancy/agreements/acceptances/:id",
  },
  async ({ id }: { id: string }): Promise<AgreementRecordWire> =>
    guard(async () => {
      const a = ownerOrAdmin();
      const uuid = tryFromPublicId("agreementAcceptance", id);
      if (!uuid) acceptanceNotFound();
      const orm = await getOrm();
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const record = await withTenant(orm, a, (em) => acceptanceOf(em, tenantUuid, uuid));
      if (!record) acceptanceNotFound();
      // Its archive row: `inForce` is read against the academy's other acceptances.
      const { archive } = await archiveOf(a);
      return archive.acceptances.find((r) => r.id === record.id) ?? acceptanceNotFound();
    }),
);

interface ExportAgreementProofRequest {
  /** csv | json */
  format: string;
}

/**
 * `GET /tenancy/agreements/proof?format=csv|json` — the proof file (agreement-proof.ts). Each export is
 * audited with ids, the count and the file's SHA-256 only. An unknown format is
 * `tenancy_agreements_unknown_format`.
 */
export const exportAgreementProof = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/agreements/proof" },
  async (req: ExportAgreementProofRequest): Promise<AgreementProofWire> =>
    guard(async () => {
      const a = ownerOrAdmin();
      if (!isProofFormat(req.format))
        throw coded.invalidArgument(
          "tenancy_agreements_unknown_format",
          "Choose CSV or JSON for the agreement record.",
        );
      const { archive, path } = await archiveOf(a);
      const proof = agreementProof(req.format, archive, {
        academyId: a.tenantID,
        generatedAt: new Date().toISOString(),
      });
      await recordAudit(a, a.tenantID, {
        action: "agreement.proof_exported",
        scopePath: path,
        target: { type: "agreement", id: `${a.tenantID}:agreements`, label: proof.format },
        changes: [
          { field: "format", after: proof.format, class: "public" },
          { field: "count", after: proof.count, class: "public" },
          { field: "acceptance_ids", after: proof.ids, class: "public" },
          { field: "file_sha256", after: proof.sha256, class: "public" },
        ],
      });
      return proof;
    }),
);
