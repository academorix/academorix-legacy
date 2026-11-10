import { defineEntityIds, definePublicIds, defineTenantContext } from "@academorix/db";
import { ID_PREFIX } from "@academorix/domain";

/*
 * The backend's database surface: everything `@academorix/db` exports, plus the id-aware helpers
 * bound to this product's id table (`ID_PREFIX`). The shared package names no id kind, so the
 * binding lives here and services import their database helpers from this file.
 *
 *   toPublicId / fromPublicId / tryFromPublicId / newPublicId   public ids (`ath_…`)
 *   publicIdPk / publicIdRef / tenantColumns / scopedColumns    entity columns
 *   withTenant / withScope                                      the application half of isolation
 */
export * from "@academorix/db";

export const { toPublicId, fromPublicId, tryFromPublicId, newPublicId } =
  definePublicIds(ID_PREFIX);

export const { publicIdPk, publicIdRef, tenantColumns, scopedColumns } = defineEntityIds(
  ID_PREFIX,
  { tenant: "tenant", scope: "scope" },
);

export const { withTenant, withScope } = defineTenantContext(ID_PREFIX.tenant);
