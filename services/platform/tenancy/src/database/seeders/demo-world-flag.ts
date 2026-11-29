import { withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../../../../lib/errors";
import { DEMO_WORLD_FLAG } from "./dev-seed";
import { TenantRow } from "../entities/entities";
import { getOrm } from "../orm";

/**
 * `POST /internal/tenancy/demo-world-tenant` — whether the academy is one the demo seed created
 * (`tenants.flags.demoWorld`, set when the seed makes it). Only that flag counts: a real academy, or
 * one made by hand, answers false. Services that keep stand-in data for the demo academies (the
 * website's demo verification marks) ask this before they write, on top of the environment's name.
 * Private; an unknown academy answers false.
 */
export const demoWorldTenant = api(
  { expose: false, method: "POST", path: "/internal/tenancy/demo-world-tenant" },
  async (req: { tenantId: string }): Promise<{ demoWorld: boolean }> =>
    guard(async () => {
      const row = await withGlobal(await getOrm(), (em) =>
        em.findOne(TenantRow, { id: req.tenantId }, { fields: ["id", "flags"] }),
      );
      return { demoWorld: row?.flags?.[DEMO_WORLD_FLAG] === true };
    }),
);
