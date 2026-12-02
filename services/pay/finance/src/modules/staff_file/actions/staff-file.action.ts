import { fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { files, payroll } from "~encore/clients";

import { academyRootOf, can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { presentExpenses } from "../../finance/actions/api.action";
import {
  ExpenseRow,
  PayProfileRow,
  PayRunRow,
  StaffAchievementRow,
  StaffBenefitRow,
  StaffDocumentRow,
  StaffExperienceRow,
  type StaffBenefit,
  type StaffDocument,
} from "../../../database/entities/entities";
import { writeOp, type Caller, type Tx } from "../../finance/actions/op.action";
import { getOrm } from "../../../database/orm";
import { loadDirectory, money, profileView } from "../../finance/services/present.service";
import type {
  StaffAchievementWire,
  StaffBenefitWire,
  StaffDocumentWire,
  StaffExperienceWire,
  StaffExpiryWire,
  StaffFileWire,
  StaffPayslipWire,
} from "../../finance/functions/wire.function";
import { gate } from "../../finance/functions/gate.function";
import { payrollCarved } from "../../finance/functions/payroll-carve.function";

/*
 * The staff file (spec 056 §13 — Staff 360 / Coach 360). One read assembles what the console shows
 * about a staff member: HR documents, experience, benefits, achievements / milestones, the pay
 * profile (compensation, masked bank), their payslips from pay runs and the expenses paid to or
 * submitted by them. What a caller sees is decided here, never on the client:
 *   - experience + achievements: structure.view or payroll.view (career, shown to academy admins)
 *   - documents, benefits, compensation, payslips: payroll.view (HR / pay PII)
 *   - expenses: expenses.view
 * Writes are idempotent (`writeOp`: durable key + audit in one transaction): documents + benefits
 * need payroll.manage, experience + achievements structure.edit. Entries are
 * archived, never deleted. A document's number is kept as its last 4 characters only; its scan is
 * the caller's own clean `staff_document` upload, attached to the staff member (files readers:
 * payroll.view).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export const STAFF_DOCUMENT_KINDS = [
  "passport",
  "visa",
  "work_permit",
  "national_id",
  "cv",
  "contract",
  "certificate",
  "other",
] as const;
export const STAFF_BENEFIT_KINDS = [
  "health_insurance",
  "life_insurance",
  "flights",
  "annual_leave",
  "housing",
  "transport",
  "education",
  "other",
] as const;
export const STAFF_ACHIEVEMENT_KINDS = ["achievement", "milestone"] as const;
const SECTIONS = ["documents", "experience", "benefits", "achievements"] as const;

/** Dates inside this window count as "expiring". */
const EXPIRY_WINDOW_DAYS = 60;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TEXT = 2_000;

const me = (): Caller => tenantCaller();
const read = async <T>(a: Caller, fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), a, fn);
const readScoped = async <T>(a: Caller, fn: (em: EntityManager) => Promise<T>) =>
  withScope(await getOrm(), a, (em) => fn(em));

export function expiryStatus(date: string | null, today: string): string {
  if (!date) return "none";
  if (date < today) return "expired";
  const soon = new Date(`${today}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + EXPIRY_WINDOW_DAYS);
  return date <= soon.toISOString().slice(0, 10) ? "expiring" : "valid";
}

const todayIso = () => new Date().toISOString().slice(0, 10);

function isoDate(v: string | null | undefined, what: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (!DATE.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)))
    throw coded.invalidArgument("finance_enter", `Enter ${what} as a date`);
  return v;
}

function text(v: string | undefined, what: string, required = true): string {
  const s = (v ?? "").trim();
  if (required && !s) throw coded.invalidArgument("finance_enter_2", `Enter ${what}`);
  if (s.length > MAX_TEXT)
    throw coded.invalidArgument("finance_staff_file_invalid_input", `${what} is too long`);
  return s;
}

function oneOf<T extends string>(v: string, list: readonly T[], what: string): T {
  if (!(list as readonly string[]).includes(v))
    throw coded.invalidArgument("finance_choose", `Choose ${what}`);
  return v as T;
}

/**
 * A staff member the academy knows: in tenancy's directory, or one finance already pays. With
 * `carve.payroll.enabled` on, the pay profile lives in the payroll service (ACA-2800) and its
 * summary comes from there (`row` is then null and `pay` carries the compensation and payslips).
 */
async function knownStaff(a: Caller, staffId: string) {
  fromPublicId("staff", staffId);
  const d = await loadDirectory();
  const entry = d.staffEntry(staffId);
  const carved = await payrollCarved();
  const pay = carved ? await payroll.staffPay({ staffId }) : null;
  const row = carved
    ? null
    : await read(a, (em) =>
        em.findOne(PayProfileRow, { staffId: staffId as never }, { filters: { scope: false } }),
      );
  const profile = pay
    ? pay.profile
    : row
      ? {
          userId: (row.userId as string | null) ?? null,
          displayName: row.displayName,
          currency: row.currency,
        }
      : null;
  if (!entry && !profile)
    throw coded.notFound("finance_staff_member_not_found", "staff member not found");
  return { d, entry, profile, row, pay };
}

const canCareer = (a: Caller) => can(a, "structure.view", null) || can(a, "payroll.view", null);
/**
 * Career entries (experience, achievements) are the academy's HR record of a staff member, who
 * has no node of their own here: they are edited on the academy root, never from a branch grant
 * (ACA-2649).
 */
const canEditCareer = (a: Caller) => can(a, "structure.edit", academyRootOf(a));

// --- views ---------------------------------------------------------------------------------------

async function documentViews(rows: StaffDocument[], today: string): Promise<StaffDocumentWire[]> {
  const ids = rows.flatMap((r) => (r.fileId ? [r.fileId as string] : []));
  const info = ids.length ? (await files.fileInfo({ fileIds: ids })).files : [];
  const byId = new Map(info.map((f) => [f.id, f]));
  return rows.map((r) => {
    const f = r.fileId ? byId.get(r.fileId as string) : undefined;
    return {
      id: r.id as string,
      kind: r.kind,
      title: r.title,
      numberLast4: r.numberLast4 ?? null,
      issuedOn: r.issuedOn ?? null,
      expiresOn: r.expiresOn ?? null,
      status: expiryStatus(r.expiresOn ?? null, today),
      file: f ? { id: f.id, name: f.name, mime: f.mime } : null,
      updatedAt: r.updatedAt.toISOString(),
    };
  });
}

const benefitView = (r: StaffBenefit, today: string): StaffBenefitWire => ({
  id: r.id as string,
  kind: r.kind,
  provider: r.provider,
  annual:
    r.annualMinor === null || r.annualMinor === undefined ? null : money(r.annualMinor, r.currency),
  quantity: r.quantity ?? null,
  renewsOn: r.renewsOn ?? null,
  status: expiryStatus(r.renewsOn ?? null, today),
  notes: r.notes,
});

/** `GET /finance/staff/:staffId/file` — the staff file, filtered by what the caller may see. */
export const staffFile = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/finance/staff/:staffId/file",
    sensitive: true,
  },
  async ({ staffId }: { staffId: string }): Promise<StaffFileWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("staff", a.tenantID);
      if (!canCareer(a))
        throw coded.permissionDenied(
          "finance_missing_permission_structure_view",
          "missing permission structure.view",
        );
      const { d, entry, profile, row, pay } = await knownStaff(a, staffId);
      const viewPay = can(a, "payroll.view", null);
      const viewExpenses = can(a, "expenses.view", null);
      const today = todayIso();
      const live = { staffId: staffId as never, archived: false };
      const rows = await read(a, async (em) => ({
        documents: viewPay
          ? await em.find(StaffDocumentRow, live, { orderBy: { expiresOn: "asc", title: "asc" } })
          : [],
        experience: await em.find(StaffExperienceRow, live, { orderBy: { startsOn: "desc" } }),
        benefits: viewPay ? await em.find(StaffBenefitRow, live, { orderBy: { kind: "asc" } }) : [],
        achievements: await em.find(StaffAchievementRow, live, {
          orderBy: { achievedOn: "desc" },
        }),
        runs:
          viewPay && !pay ? await em.find(PayRunRow, {}, { orderBy: { periodStart: "desc" } }) : [],
      }));
      const userId = entry?.userId ?? profile?.userId ?? null;
      const expenseRows = viewExpenses
        ? await readScoped(a, (em) =>
            em.find(
              ExpenseRow,
              {
                $or: [
                  { payeeKind: "staff", payeeId: staffId },
                  ...(userId ? [{ submittedBy: userId as never }] : []),
                ],
              },
              { orderBy: { incurredOn: "desc" }, limit: 100 },
            ),
          )
        : [];
      const documents = await documentViews(rows.documents, today);
      const benefits = rows.benefits.map((b) => benefitView(b, today));
      const payslips: StaffPayslipWire[] = (pay ? [] : rows.runs).flatMap((r) =>
        r.payslips
          .filter((s) => s.staffId === staffId)
          .map((s) => ({
            runId: r.id as string,
            number: r.number,
            period: { start: r.periodStart, end: r.periodEnd },
            status: r.status,
            gross: money(s.grossMinor, s.currency),
            deductions: money(s.deductionsMinor, s.currency),
            net: money(s.netMinor, s.currency),
          })),
      );
      const expiries: StaffExpiryWire[] = [
        ...documents.flatMap((x) =>
          x.expiresOn
            ? [
                {
                  source: "document",
                  id: x.id,
                  label: x.title,
                  date: x.expiresOn,
                  status: x.status,
                },
              ]
            : [],
        ),
        ...benefits.flatMap((x) =>
          x.renewsOn
            ? [{ source: "benefit", id: x.id, label: x.kind, date: x.renewsOn, status: x.status }]
            : [],
        ),
      ].sort((x, y) => x.date.localeCompare(y.date));
      return {
        staffId,
        name: entry?.name ?? profile?.displayName ?? "",
        title: entry?.title ?? "",
        currency: profile?.currency ?? d.currency,
        can: {
          viewPay,
          viewExpenses,
          manageRecords: can(a, "payroll.manage", null),
          editCareer: canEditCareer(a),
        },
        documents,
        experience: rows.experience.map((x): StaffExperienceWire => ({
          id: x.id as string,
          organisation: x.organisation,
          role: x.role,
          startsOn: x.startsOn,
          endsOn: x.endsOn ?? null,
          summary: x.summary,
        })),
        benefits,
        achievements: rows.achievements.map((x): StaffAchievementWire => ({
          id: x.id as string,
          kind: x.kind,
          title: x.title,
          achievedOn: x.achievedOn,
          details: x.details,
          teamId: (x.teamId as string | null) ?? null,
        })),
        compensation: pay ? pay.compensation : viewPay && row ? profileView(row, d) : null,
        payslips: pay ? pay.payslips : payslips,
        expenses: expenseRows.length ? await presentExpenses(a, expenseRows) : [],
        expiries,
      };
    }),
);

// --- writes --------------------------------------------------------------------------------------

/** The entry being edited must belong to this staff member and not be archived. */
function mine<T extends { staffId: unknown; archived: boolean }>(
  row: T | null,
  staffId: string,
): T {
  if (!row || row.staffId !== staffId || row.archived)
    throw coded.notFound("finance_staff_file_entry_not_found", "staff file entry not found");
  return row;
}

async function auditSaved(tx: Tx, staffId: string, label: string, section: string, id: string) {
  await tx.audit({
    action: "staff_record.saved",
    scopePath: tx.a.grantedPaths[0] ?? "",
    target: { type: "staff", id: staffId, label },
    changes: [
      { field: "section", after: section, class: "internal" },
      { field: "entryId", after: id, class: "internal" },
    ],
  });
}

interface SaveStaffDocumentRequest extends Idem {
  staffId: string;
  /** Omit to add. */
  id?: string;
  kind: string;
  title: string;
  /** The last 4 characters of the number, or null. */
  numberLast4: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  /** A clean `staff_document` upload by the caller, or null for none. Omit to keep. */
  fileId?: string | null;
}

/** `POST /finance/staff/:staffId/documents` — add or edit an HR document (payroll.manage). */
export const saveStaffDocument = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/finance/staff/:staffId/documents",
  },
  async (req: SaveStaffDocumentRequest): Promise<StaffDocumentWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("staff", a.tenantID);
      requirePermission(a, "payroll.manage", null);
      const { entry, profile } = await knownStaff(a, req.staffId);
      if (req.id) fromPublicId("staffDocument", req.id);
      const kind = oneOf(req.kind, STAFF_DOCUMENT_KINDS, "the document type");
      const title = text(req.title, "a document name");
      const issuedOn = isoDate(req.issuedOn, "the issue date");
      const expiresOn = isoDate(req.expiresOn, "the expiry date");
      if (issuedOn && expiresOn && expiresOn <= issuedOn)
        throw coded.invalidArgument(
          "finance_expiry_must_be_after_issue",
          "The expiry must be after the issue date",
        );
      if (req.numberLast4 !== null && !/^[A-Za-z0-9]{4}$/.test(req.numberLast4))
        throw coded.invalidArgument(
          "finance_enter_only_last_4_characters",
          "Enter only the last 4 characters of the number",
        );
      if (req.fileId) fromPublicId("file", req.fileId);
      const id = await writeOp(
        a,
        { op: "saveStaffDocument", key: req.idempotencyKey, request: req },
        async (tx) => {
          const row = req.id
            ? mine(await tx.em.findOne(StaffDocumentRow, { id: req.id as never }), req.staffId)
            : null;
          const fileId = req.fileId === undefined ? (row?.fileId ?? null) : req.fileId;
          if (fileId && fileId !== row?.fileId) {
            const [f] = (await files.fileInfo({ fileIds: [fileId as string] })).files;
            if (!f || f.uploadedBy !== a.userID)
              throw coded.notFound("finance_file_not_found", "file not found");
            if (f.purpose !== "staff_document")
              throw coded.invalidArgument(
                "finance_upload_scan_as_staff_document",
                "Upload the scan as a staff document",
              );
            await files.attachFiles({
              fileIds: [fileId as string],
              ownerId: req.staffId,
              readers: [],
            });
          }
          const fields = {
            kind,
            title,
            numberLast4: req.numberLast4 ? req.numberLast4.toUpperCase() : null,
            issuedOn,
            expiresOn,
            fileId: fileId as never,
            recordedBy: a.userID as never,
            updatedAt: tx.now,
          };
          let r = row;
          if (r) Object.assign(r, fields);
          else
            r = tx.em.create(StaffDocumentRow, {
              id: newPublicId("staffDocument") as never,
              tenantId: a.tenantID as never,
              staffId: req.staffId as never,
              archived: false,
              ...fields,
            });
          await auditSaved(
            tx,
            req.staffId,
            entry?.name ?? profile?.displayName ?? "",
            "documents",
            r.id as string,
          );
          return r.id as string;
        },
      );
      const r = await read(a, (em) => em.findOne(StaffDocumentRow, { id: id as never }));
      if (!r)
        throw coded.notFound("finance_staff_file_entry_not_found", "staff file entry not found");
      return (await documentViews([r], todayIso()))[0]!;
    }),
);

interface SaveStaffExperienceRequest extends Idem {
  staffId: string;
  id?: string;
  organisation: string;
  role: string;
  startsOn: string;
  /** null = current role. */
  endsOn: string | null;
  summary: string;
}

/** `POST /finance/staff/:staffId/experience` — add or edit a career entry. */
export const saveStaffExperience = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/finance/staff/:staffId/experience",
  },
  async (req: SaveStaffExperienceRequest): Promise<StaffExperienceWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("staff", a.tenantID);
      if (!canEditCareer(a))
        throw coded.permissionDenied(
          "finance_missing_permission_structure_edit",
          "missing permission structure.edit",
        );
      const { entry, profile } = await knownStaff(a, req.staffId);
      if (req.id) fromPublicId("staffExperience", req.id);
      const organisation = text(req.organisation, "the organisation");
      const role = text(req.role, "the role");
      const startsOn = isoDate(req.startsOn, "the start date");
      if (!startsOn)
        throw coded.invalidArgument(
          "finance_enter_start_date_as_date",
          "Enter the start date as a date",
        );
      if (startsOn > todayIso())
        throw coded.invalidArgument(
          "finance_start_date_cannot_be",
          "The start date can't be in the future",
        );
      const endsOn = isoDate(req.endsOn, "the end date");
      if (endsOn && endsOn < startsOn)
        throw coded.invalidArgument(
          "finance_end_date_must_be",
          "The end date must be on or after the start date",
        );
      const summary = text(req.summary, "a summary", false);
      const out = await writeOp(
        a,
        { op: "saveStaffExperience", key: req.idempotencyKey, request: req },
        async (tx) => {
          const row = req.id
            ? mine(await tx.em.findOne(StaffExperienceRow, { id: req.id as never }), req.staffId)
            : null;
          const fields = {
            organisation,
            role,
            startsOn,
            endsOn,
            summary,
            recordedBy: a.userID as never,
            updatedAt: tx.now,
          };
          let r = row;
          if (r) Object.assign(r, fields);
          else
            r = tx.em.create(StaffExperienceRow, {
              id: newPublicId("staffExperience") as never,
              tenantId: a.tenantID as never,
              staffId: req.staffId as never,
              archived: false,
              ...fields,
            });
          await auditSaved(
            tx,
            req.staffId,
            entry?.name ?? profile?.displayName ?? "",
            "experience",
            r.id as string,
          );
          return { id: r.id as string, organisation, role, startsOn, endsOn, summary };
        },
      );
      return out;
    }),
);

interface SaveStaffBenefitRequest extends Idem {
  staffId: string;
  id?: string;
  kind: string;
  provider: string;
  /** Yearly value in minor units, or null. */
  annualMinor: number | null;
  /** Leave days, flights per year …, or null. */
  quantity: number | null;
  renewsOn: string | null;
  notes: string;
  /** Defaults to the pay profile's currency, then the academy's. */
  currency?: string;
}

/** `POST /finance/staff/:staffId/benefits` — add or edit a benefit (payroll.manage). */
export const saveStaffBenefit = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/finance/staff/:staffId/benefits",
  },
  async (req: SaveStaffBenefitRequest): Promise<StaffBenefitWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("staff", a.tenantID);
      requirePermission(a, "payroll.manage", null);
      const { d, entry, profile } = await knownStaff(a, req.staffId);
      if (req.id) fromPublicId("staffBenefit", req.id);
      const kind = oneOf(req.kind, STAFF_BENEFIT_KINDS, "the benefit");
      const provider = text(req.provider, "the provider", false);
      const notes = text(req.notes, "notes", false);
      if (req.annualMinor !== null && (!Number.isInteger(req.annualMinor) || req.annualMinor < 0))
        throw coded.invalidArgument(
          "finance_enter_yearly_value_as_positive",
          "Enter the yearly value as a positive amount",
        );
      if (
        req.quantity !== null &&
        (!Number.isInteger(req.quantity) || req.quantity < 0 || req.quantity > 366)
      )
        throw coded.invalidArgument(
          "finance_enter_whole_number_between_0",
          "Enter a whole number between 0 and 366",
        );
      const renewsOn = isoDate(req.renewsOn, "the renewal date");
      const currency = req.currency ?? profile?.currency ?? d.currency;
      if (!/^[A-Z]{3}$/.test(currency))
        throw coded.invalidArgument("finance_choose_currency", "Choose the currency");
      const id = await writeOp(
        a,
        { op: "saveStaffBenefit", key: req.idempotencyKey, request: req },
        async (tx) => {
          const row = req.id
            ? mine(await tx.em.findOne(StaffBenefitRow, { id: req.id as never }), req.staffId)
            : null;
          const fields = {
            kind,
            provider,
            currency,
            annualMinor: req.annualMinor,
            quantity: req.quantity,
            renewsOn,
            notes,
            recordedBy: a.userID as never,
            updatedAt: tx.now,
          };
          let r = row;
          if (r) Object.assign(r, fields);
          else
            r = tx.em.create(StaffBenefitRow, {
              id: newPublicId("staffBenefit") as never,
              tenantId: a.tenantID as never,
              staffId: req.staffId as never,
              archived: false,
              ...fields,
            });
          await auditSaved(
            tx,
            req.staffId,
            entry?.name ?? profile?.displayName ?? "",
            "benefits",
            r.id as string,
          );
          return r.id as string;
        },
      );
      const r = await read(a, (em) => em.findOne(StaffBenefitRow, { id: id as never }));
      if (!r)
        throw coded.notFound("finance_staff_file_entry_not_found", "staff file entry not found");
      return benefitView(r, todayIso());
    }),
);

interface SaveStaffAchievementRequest extends Idem {
  staffId: string;
  id?: string;
  kind: string;
  title: string;
  achievedOn: string;
  details: string;
  teamId: string | null;
}

/** `POST /finance/staff/:staffId/achievements` — record an achievement or milestone. */
export const saveStaffAchievement = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/finance/staff/:staffId/achievements",
  },
  async (req: SaveStaffAchievementRequest): Promise<StaffAchievementWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("staff", a.tenantID);
      if (!canEditCareer(a))
        throw coded.permissionDenied(
          "finance_missing_permission_structure_edit",
          "missing permission structure.edit",
        );
      const { entry, profile } = await knownStaff(a, req.staffId);
      if (req.id) fromPublicId("staffAchievement", req.id);
      if (req.teamId) fromPublicId("team", req.teamId);
      const kind = oneOf(req.kind, STAFF_ACHIEVEMENT_KINDS, "achievement or milestone");
      const title = text(req.title, "a title");
      const details = text(req.details, "details", false);
      const achievedOn = isoDate(req.achievedOn, "the date");
      if (!achievedOn)
        throw coded.invalidArgument("finance_enter_date_as_date", "Enter the date as a date");
      if (achievedOn > todayIso())
        throw coded.invalidArgument("finance_date_cannot_be", "The date can't be in the future");
      return writeOp(
        a,
        { op: "saveStaffAchievement", key: req.idempotencyKey, request: req },
        async (tx) => {
          const row = req.id
            ? mine(await tx.em.findOne(StaffAchievementRow, { id: req.id as never }), req.staffId)
            : null;
          const fields = {
            kind,
            title,
            achievedOn,
            details,
            teamId: req.teamId as never,
            recordedBy: a.userID as never,
            updatedAt: tx.now,
          };
          let id: string;
          if (row) {
            Object.assign(row, fields);
            id = row.id as string;
          } else {
            id = newPublicId("staffAchievement");
            tx.em.create(StaffAchievementRow, {
              id: id as never,
              tenantId: a.tenantID as never,
              staffId: req.staffId as never,
              archived: false,
              ...fields,
            });
          }
          await auditSaved(
            tx,
            req.staffId,
            entry?.name ?? profile?.displayName ?? "",
            "achievements",
            id,
          );
          return { id, kind, title, achievedOn, details, teamId: req.teamId };
        },
      );
    }),
);

/**
 * `PUT /finance/staff/:staffId/file/:section/:entryId/archive` — archive an entry (documents +
 * benefits: payroll.manage; experience + achievements: structure.edit). A second
 * call is a no-op.
 */
export const archiveStaffFileEntry = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/finance/staff/:staffId/file/:section/:entryId/archive",
  },
  async (
    req: Idem & { staffId: string; section: string; entryId: string },
  ): Promise<{ archived: boolean }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("staff", a.tenantID);
      const section = oneOf(req.section, SECTIONS, "the section");
      if (section === "documents" || section === "benefits")
        requirePermission(a, "payroll.manage", null);
      else if (!canEditCareer(a))
        throw coded.permissionDenied(
          "finance_missing_permission_structure_edit",
          "missing permission structure.edit",
        );
      fromPublicId("staff", req.staffId);
      const entity = {
        documents: StaffDocumentRow,
        experience: StaffExperienceRow,
        benefits: StaffBenefitRow,
        achievements: StaffAchievementRow,
      }[section];
      fromPublicId(
        (
          {
            documents: "staffDocument",
            experience: "staffExperience",
            benefits: "staffBenefit",
            achievements: "staffAchievement",
          } as const
        )[section],
        req.entryId,
      );
      return writeOp(
        a,
        { op: "archiveStaffFileEntry", key: req.idempotencyKey, request: req },
        async (tx) => {
          const row = (await tx.em.findOne(entity as typeof StaffDocumentRow, {
            id: req.entryId as never,
          })) as { staffId: unknown; archived: boolean } | null;
          if (!row || row.staffId !== req.staffId)
            throw coded.notFound(
              "finance_staff_file_entry_not_found",
              "staff file entry not found",
            );
          if (row.archived) return { archived: true };
          row.archived = true;
          await tx.audit({
            action: "staff_record.archived",
            scopePath: a.grantedPaths[0] ?? "",
            target: { type: "staff", id: req.staffId, label: "" },
            changes: [
              { field: "section", after: section, class: "internal" },
              { field: "entryId", after: req.entryId, class: "internal" },
            ],
          });
          return { archived: true };
        },
      );
    }),
);
