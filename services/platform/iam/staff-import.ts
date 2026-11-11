import { businessTypeOf, STAFF_IMPORT_ROLES, validateStaffImport } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard, rowFailureReason } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import { assertInviteRoom, escalationsOf, inviteStaffAs } from "./invites";
import { getOrm } from "./orm";

/*
 * `POST /iam/invites/import` (row 12.28) — the staff CSV behind the console's ImportDrawer: one
 * invite per row. Dry run = the per-row report (`validateStaffImport` against the roles the
 * academy's business type grants and the addresses that already hold an open invite) plus a
 * file error when the plan has no room for that many staff logins; a commit sends every valid
 * row through the same path as "Invite staff". The whole commit is idempotent on its key, and a
 * retry after a partial failure is safe too: rows already invited now read as open invites.
 */

const MAX_CSV_BYTES = 200_000;

interface ImportStaffInvitesRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  csv: string;
  dryRun: boolean;
}

export interface StaffImportRowWire {
  line: number;
  raw: Record<string, string>;
  errors: { field: string; message: string }[];
}

export interface StaffImportResultWire {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  fileErrors: string[];
  ignoredColumns: string[];
  rows: StaffImportRowWire[];
  /** Public invite ids created by a commit (empty on a dry run). */
  created: string[];
  /** Rows not created, each with a reason safe to show (empty on a dry run). */
  failed: { line: number; reason: string }[];
}

export const importStaffInvites = api(
  { expose: true, auth: true, method: "POST", path: "/iam/invites/import" },
  async (req: ImportStaffInvitesRequest): Promise<StaffImportResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.csv.length > MAX_CSV_BYTES)
        throw coded.invalidArgument(
          "iam_file_is_too_large_200_kb",
          "the file is too large (200 KB max)",
        );
      const run = async (): Promise<StaffImportResultWire> => {
        const root = await tenancy.rootScope();
        requirePermission(a, "iam.grants.manage", root.path);
        const profile = (await tenancy.academyProfile({ tenantId: a.tenantID })).academy;
        const allowed = businessTypeOf(profile?.businessType ?? "academy").defaultRoles;
        // Only roles the caller may give: one with a restricted permission they don't hold
        // (medical staff) is not offered, so no row fails half-way through a commit.
        const roles = STAFF_IMPORT_ROLES.filter(
          (r) =>
            // A branch manager needs a branch: invited one by one, not from a file.
            r !== "branch_manager" && allowed.includes(r) && escalationsOf(a, r, root).length === 0,
        );
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const { report, roomError } = await withTenant(await getOrm(), a, async (em) => {
          const open = await em.execute<{ email: string }[]>(
            `SELECT email FROM staff_invites
              WHERE tenant_id = ?::uuid AND status = 'pending' AND expires_at > now()`,
            [tenantUuid],
          );
          const r = validateStaffImport(req.csv, {
            roles,
            openInvites: open.map((x) => x.email),
          });
          // The plan-limit sentence ("Your plan includes 3 staff logins …") as a file error.
          const room = r.valid
            ? await assertInviteRoom(em, tenantUuid, r.valid).then(
                () => null,
                (e: unknown) => (e instanceof Error ? e.message : String(e)),
              )
            : null;
          return { report: r, roomError: room };
        });
        const wire = {
          total: report.total,
          valid: report.valid,
          invalid: report.invalid,
          fileErrors: [...report.fileErrors, ...(roomError ? [roomError] : [])],
          ignoredColumns: [...report.ignoredColumns],
          rows: report.rows.map((r) => ({
            line: r.line,
            raw: r.raw as Record<string, string>,
            errors: r.errors.map((e) => ({ field: e.field, message: e.message })),
          })),
        };
        if (req.dryRun) return { ...wire, dryRun: true, created: [], failed: [] };
        if (wire.fileErrors.length)
          throw coded.failedPrecondition("iam_failed_precondition", wire.fileErrors[0]!);
        if (!report.valid)
          throw coded.failedPrecondition("iam_no_valid_rows_to_import", "No valid rows to import");
        const created: string[] = [];
        const failed: { line: number; reason: string }[] = [];
        // Each row stands alone; an open invite for the address reads as a duplicate on a retry.
        for (const r of report.rows) {
          if (!r.row) continue;
          try {
            const invite = await inviteStaffAs(
              a,
              { email: r.row.email, name: r.row.name, role: r.row.role },
              `${req.idempotencyKey}:${r.line}`,
            );
            created.push(invite.id);
          } catch (e) {
            failed.push({ line: r.line, reason: rowFailureReason(e, "importStaffInvites row") });
          }
        }
        return { ...wire, dryRun: false, created, failed };
      };
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            { tenant: a.tenantID, op: "importStaffInvites", key: req.idempotencyKey },
            run,
          );
    }),
);
