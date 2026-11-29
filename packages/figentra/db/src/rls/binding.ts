import { ID_PREFIX } from "@academorix/domain";

import { defineTenantContext } from "./context";
import { defineEntityIds } from "../core/entity";
import { definePublicIds } from "../ids/public-id";

/*
 * The product binding: the only file in this package that names a product's id table.
 * Everything under `@academorix/db/core` takes the prefix map instead; when the package is
 * extracted (row 14.10) this file moves to the product and the root export goes with it.
 */

export const { toPublicId, fromPublicId, tryFromPublicId, newPublicId } =
  definePublicIds(ID_PREFIX);

export const { publicIdPk, publicIdRef, tenantColumns, scopedColumns } = defineEntityIds(
  ID_PREFIX,
  { tenant: "tenant", scope: "scope" },
);

export const { withTenant, withScope } = defineTenantContext(ID_PREFIX.tenant);
