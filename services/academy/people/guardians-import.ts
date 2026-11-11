import { fullName, guardianImportDisplayIds, validateGuardianImport } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { activity } from "~encore/clients";

import { can, tenantCaller } from "../../lib/authz";
import { coded, guard, rowFailureReason } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { athleteReach, visibleAthletes } from "./access";
import { idempotencyStore } from "./cache";
import { GuardianLinkRow, GuardianRow } from "./entities";
import { checkLinkInput, saveGuardianLinkAs } from "./guardians";
import { getOrm } from "./orm";

/*
 * `POST /people/guardians/import` (row 12.28) — the guardian CSV behind the console's
 * ImportDrawer. Dry run = the per-row report (`validateGuardianImport` against the athletes the
 * caller may manage guardians of and their current links); a commit links every valid row
 * through the same path as "Link guardian" (invite, audit, consent defaults). The whole commit
 * is idempotent on its key, and a retry after a partial failure is safe too: rows already linked
 * now read as duplicates.
 */

const MAX_CSV_BYTES = 500_000;

interface ImportGuardiansRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  csv: string;
  dryRun: boolean;
  /**
   * Hold the families' invite emails (J6): links are created pending and no email goes out
   * until staff run "send invites" (`POST /people/invites/send-held`).
   */
  holdInvites?: boolean;
}

export interface GuardianImportRowWire {
  line: number;
  raw: Record<string, string>;
  errors: { field: string; message: string }[];
  warnings: string[];
}

export interface GuardianImportResultWire {
  dryRun: boolean;
  total: number;
  valid: number;
  invalid: number;
  fileErrors: string[];
  ignoredColumns: string[];
  rows: GuardianImportRowWire[];
  /** `athleteId:userId` of each link a commit made (empty on a dry run). */
  created: string[];
  /** Rows not created, each with a reason safe to show (empty on a dry run). */
  failed: { line: number; reason: string }[];
}

export const importGuardians = api(
  { expose: true, auth: true, method: "POST", path: "/people/guardians/import" },
  async (req: ImportGuardiansRequest): Promise<GuardianImportResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.csv.length > MAX_CSV_BYTES)
        throw coded.invalidArgument(
          "people_file_is_too_large_500",
          "the file is too large (500 KB max)",
        );
      const run = async (): Promise<GuardianImportResultWire> => {
        const orm = await getOrm();
        const ids = guardianImportDisplayIds(req.csv);
        const displayIds = new Map(
          ids.length
            ? (await activity.lookupRecordRefs({ displayIds: ids })).refs.map((r) => [
                r.displayId,
                r.publicId,
              ])
            : [],
        );
        const { athletes, linked } = await withTenant(orm, a, async (em) => {
          const athletes = (await visibleAthletes(em, a, athleteReach(a), {})).filter(
            (x) => x.status !== "archived" && can(a, "guardians.manage", x.scopePath),
          );
          if (!athletes.length)
            throw coded.permissionDenied(
              "people_missing_permission_guardians_manage",
              "missing permission guardians.manage",
            );
          const links = await em.find(GuardianLinkRow, {
            athleteId: { $in: athletes.map((x) => x.id) as never[] },
          });
          const userIds = [...new Set(links.map((l) => l.userId as string))];
          const guardians = userIds.length
            ? await em.find(GuardianRow, { userId: { $in: userIds as never[] } })
            : [];
          const email = new Map(guardians.map((g) => [g.userId as string, g.email]));
          return {
            athletes: athletes.map((x) => ({ id: x.id as string, name: fullName(x) })),
            linked: links.map((l) => ({
              athleteId: l.athleteId as string,
              email: email.get(l.userId as string) ?? "",
            })),
          };
        });
        const report = validateGuardianImport(req.csv, { athletes, displayIds, linked });
        const wire = {
          total: report.total,
          valid: report.valid,
          invalid: report.invalid,
          fileErrors: [...report.fileErrors],
          ignoredColumns: [...report.ignoredColumns],
          rows: report.rows.map((r) => ({
            line: r.line,
            raw: r.raw as Record<string, string>,
            errors: r.errors.map((e) => ({ field: e.field, message: e.message })),
            warnings: r.warnings.map((w) => w.message),
          })),
        };
        if (req.dryRun) return { ...wire, dryRun: true, created: [], failed: [] };
        if (report.fileErrors.length)
          throw coded.failedPrecondition("people_failed_precondition", report.fileErrors[0]!);
        if (!report.valid)
          throw coded.failedPrecondition(
            "people_no_valid_rows_to_import",
            "No valid rows to import",
          );
        const created: string[] = [];
        const failed: { line: number; reason: string }[] = [];
        // Each row stands alone; a retry of the file is safe (an existing link is a no-op).
        for (const r of report.rows) {
          if (!r.row) continue;
          try {
            const input = {
              idempotencyKey: `${req.idempotencyKey}:${r.line}`,
              athleteId: r.row.athleteId,
              guardian: {
                firstName: r.row.firstName,
                lastName: r.row.lastName,
                email: r.row.email,
                phone: r.row.phone,
              },
              relationship: r.row.relationship,
              isPrimary: r.row.isPrimary || undefined,
              canPickUp: r.row.canPickUp,
            };
            checkLinkInput(input);
            const g = await saveGuardianLinkAs(a, input, {
              holdInvites: req.holdInvites === true,
            });
            created.push(`${r.row.athleteId}:${g.userId}`);
          } catch (e) {
            failed.push({ line: r.line, reason: rowFailureReason(e, "importGuardians row") });
          }
        }
        return { ...wire, dryRun: false, created, failed };
      };
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            { tenant: a.tenantID, op: "importGuardians", key: req.idempotencyKey },
            run,
          );
    }),
);
