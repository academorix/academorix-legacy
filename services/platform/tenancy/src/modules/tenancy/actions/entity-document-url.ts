import { withTenant } from "@academorix/db";
import { api, APIError, ErrCode } from "encore.dev/api";
import { files } from "~encore/clients";

import { requirePermission, tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { BusinessEntityRow, TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { tenantById } from "../services/tree";

/**
 * `GET /account/entities/:entityId/documents/:fileId` — a signed GET URL for one of a business
 * entity's legal documents (row 12.33). The entity belongs to the account, so every academy of
 * the account lists its documents, but platform/files keeps each file under the academy that
 * uploaded it. Owners / admins (`settings.tenant.view`) of any academy of the account: the entity
 * must be visible to the caller and list the file; files answers as the uploading academy,
 * matched by owner (the entity) and purpose.
 */
export const entityDocumentUrl = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/account/entities/:entityId/documents/:fileId",
  },
  async (req: { entityId: string; fileId: string }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.view", null);
      const tenantIds = await withTenant(await getOrm(), a, async (em) => {
        const e = await em.findOne(BusinessEntityRow, { id: req.entityId as never });
        if (!e || !(e.documents ?? []).some((d) => d.id === req.fileId))
          throw coded.notFound("tenancy_document_not_found", "document not found");
        const t = await tenantById(em, a.tenantID);
        const rows = await em.find(
          TenantRow,
          { accountId: t.accountId as never },
          { fields: ["id"] },
        );
        // The caller's own academy first: it uploaded most of them.
        return [a.tenantID, ...rows.map((r) => r.id as string).filter((id) => id !== a.tenantID)];
      });
      for (const tenantID of tenantIds) {
        try {
          return await files.ownedFileUrl(
            { fileId: req.fileId, ownerId: req.entityId, purpose: "entity_document" },
            { authData: authAs({ tenantID, name: "Tenancy" }) },
          );
        } catch (e) {
          if (!(e instanceof APIError) || e.code !== ErrCode.NotFound) throw e;
        }
      }
      throw coded.notFound("tenancy_document_not_found", "document not found");
    }),
);
