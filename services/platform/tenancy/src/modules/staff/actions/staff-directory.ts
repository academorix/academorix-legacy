import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";

/*
 * Internal (added for finance's pickers and payslips): the active staff of the CALLER's academy —
 * id, user id, display name and job title. No contact details (email / phone stay in
 * `GET /tenancy/staff`, which needs structure.view). Tenant from AuthData; RLS scopes the read.
 */

export interface StaffDirectoryEntryWire {
  staffId: string;
  userId: string | null;
  name: string;
  /** Human title ("Head coach", "Front desk", …). */
  title: string;
}

const TITLE_LABEL: Record<string, string> = {
  head_coach: "Head coach",
  coach: "Coach",
  assistant_coach: "Assistant coach",
  front_desk: "Front desk",
  admin: "Admin",
};

interface Profile {
  staffId: string;
  userId: string | null;
  name: string;
  title: string;
  status?: string;
}

/** `POST /internal/tenancy/structure/staff-directory` */
export const staffDirectory = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/tenancy/structure/staff-directory",
  },
  async (): Promise<{ staff: StaffDirectoryEntryWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ profile: Profile }[]>(
          `SELECT profile FROM structure_staff WHERE tenant_id = ?::uuid`,
          [tenantUuid],
        ),
      );
      return {
        staff: rows
          .map((r) => r.profile)
          .filter((p) => (p.status ?? "active") === "active")
          .sort((x, y) => x.name.localeCompare(y.name))
          .map((p) => ({
            staffId: p.staffId,
            userId: p.userId ?? null,
            name: p.name,
            title: TITLE_LABEL[p.title] ?? p.title,
          })),
      };
    }),
);
