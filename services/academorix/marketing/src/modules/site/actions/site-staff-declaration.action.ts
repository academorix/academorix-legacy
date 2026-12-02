import {
  sameDeclarationDay,
  toStaffDeclarationStatus,
  type StaffDeclarationConfirmed,
  type StaffDeclarationStatus,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { config } from "~encore/clients";

import { requirePermission } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit } from "#lib/rate-limit";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import {
  inTenant,
  me,
  namesOf,
  rootOf,
  type Caller,
} from "../../campaigns/services/shared.service";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The staff declaration of the Website editor's Coaches section (sites revamp, finding 49): only
 * adult staff (18 or over) may appear on a public page, and the person in charge confirms it
 * before the section can show anyone. The tick was a screen gate only; this records it.
 *
 * It is an academy-level SELF-DECLARATION, not an age check: no staff date of birth is held in this
 * service (or checked against it), the confirmation says "the academy declares that only adult
 * staff appear", the row is never removed once made (only `confirmed_by` is cleared on an account's
 * erasure), and it is enforced on the server (publish, schedule and the public coach read) so that
 * a screen cannot skip it.
 *
 *   POST /marketing/site/v2/coaches/declaration   confirm (who and when come from the session and
 *                                                 the server's clock; the client sends nothing)
 *   GET  /marketing/site/v2/coaches/declaration   whether the academy confirmed, when, and by whom
 *                                                 (the name read now from identity; null when the
 *                                                 account is erased or unknown)
 *
 * The fact is an audit event (`site.staff_declaration_confirmed`, a safeguarding record: actor and
 * time) and the academy's latest confirmation in `site_staff_declarations` (migration 40, RLS ENABLE
 * + FORCE), which lets the editor say "Confirmed by {name}" after a reload. It is NEVER written into
 * the site document: the published document is public and no member id or name may go into it.
 *
 * Tenant, actor and role from the session (`site.content.edit` behind `sites.builder`, the same as
 * the editor's other writes); nothing free-text from the client. At most one confirmation per
 * academy per UTC day: a second one that day answers the first one's time and records nothing
 * more. The member's id in the row is cleared when their account is erased (`site-asks-erasure.ts`).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** Per academy: a runaway client only (a person confirms once). */
const DECLARE_RULE = { bucket: "site-staff-declaration", max: 30, windowMs: 3_600_000 };

const editor = (): Caller => {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  return a;
};

async function requireBuilder(): Promise<void> {
  if (!(await config.capabilityFlag({ key: "sites.builder" })).on)
    throw coded.failedPrecondition(
      "marketing_website_editor_is_not_available",
      "The Website editor isn't available for this academy",
    );
}

const iso = (d: Date | string) => new Date(d).toISOString();

/**
 * `POST /marketing/site/v2/coaches/declaration` — the person in charge confirms that only adult
 * staff appear on the public page. Answers when (the server's clock).
 */
export const confirmStaffDeclaration = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/v2/coaches/declaration",
  },
  async (req: Idem): Promise<StaffDeclarationConfirmed> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      await hit(sendLimits, DECLARE_RULE, a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "confirmStaffDeclaration",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await inTenant(a, async (em) => {
            const t = tid(em);
            const prev = await em.execute<{ confirmed_by: string | null; confirmed_at: Date }[]>(
              `SELECT confirmed_by::text AS confirmed_by, confirmed_at
                 FROM site_staff_declarations WHERE tenant_id = ?::uuid FOR UPDATE`,
              [t],
            );
            const last = prev[0];
            // Already confirmed today (by a member who is still here): nothing more to record.
            if (last && last.confirmed_by && sameDeclarationDay(last.confirmed_at, now))
              return { confirmedAt: iso(last.confirmed_at), recorded: false };
            const rows = await em.execute<{ confirmed_at: Date }[]>(
              `INSERT INTO site_staff_declarations (tenant_id, confirmed_by, confirmed_at)
               VALUES (?::uuid, ?::uuid, now())
               ON CONFLICT (tenant_id) DO UPDATE
                 SET confirmed_by = EXCLUDED.confirmed_by, confirmed_at = now(),
                     times = site_staff_declarations.times + 1
               RETURNING confirmed_at`,
              [t, fromPublicId("user", a.userID)],
            );
            return { confirmedAt: iso(rows[0]!.confirmed_at), recorded: true };
          });
          if (out.recorded)
            await recordAudit(a, a.tenantID, {
              action: "site.staff_declaration_confirmed",
              scopePath: rootOf(a),
              target: { type: "site", id: "website", label: "Website" },
              changes: [{ field: "adultStaffOnly", before: false, after: true, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
          return { confirmedAt: out.confirmedAt };
        },
      );
    }),
);

/** `GET /marketing/site/v2/coaches/declaration` — the academy's latest confirmation, if any. */
export const staffDeclarationStatus = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/site/v2/coaches/declaration",
  },
  async (): Promise<StaffDeclarationStatus> =>
    guard(async () => {
      const a = editor();
      await requireBuilder();
      const rows = await inTenant(a, (em) =>
        em.execute<{ confirmed_by: string | null; confirmed_at: Date }[]>(
          `SELECT confirmed_by::text AS confirmed_by, confirmed_at
             FROM site_staff_declarations WHERE tenant_id = ?::uuid`,
          [tid(em)],
        ),
      );
      const row = rows[0];
      if (!row) return toStaffDeclarationStatus(null, null);
      const names = row.confirmed_by
        ? await namesOf([toPublicId("user", row.confirmed_by)])
        : new Map<string, string>();
      const name = row.confirmed_by
        ? (names.get(toPublicId("user", row.confirmed_by)) ?? null)
        : null;
      return toStaffDeclarationStatus({ confirmedAt: row.confirmed_at }, name);
    }),
);
