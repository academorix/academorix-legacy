import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
  tenantFilters,
} from "@academorix/db";
import type { BankDetails, FileRef, Payslip, PayAdjustment } from "@academorix/domain";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

const ts = () => p.datetime().columnType("timestamptz");
const tsNull = () => p.datetime().columnType("timestamptz").nullable();
const minor = () => p.bigint("number");
const textArray = () => p.array().columnType("text[]").defaultRaw("'{}'");

export const CategoryRow = defineEntity({
  name: "CategoryRow",
  tableName: "expense_categories",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("expenseCategory"),
    ...tenantColumns(),
    code: p.text(),
    name: p.text(),
    vatReclaimable: p.boolean(),
    archived: p.boolean(),
  },
});

export const VendorRow = defineEntity({
  name: "VendorRow",
  tableName: "vendors",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("vendor"),
    ...tenantColumns(),
    name: p.text(),
    taxNumber: p.text().nullable(),
    defaultCategoryId: publicIdRef("expenseCategory").nullable(),
    archived: p.boolean(),
    /** `finance_document` file ids (contract, trade licence), owned by the vendor. */
    documentFileIds: textArray(),
  },
});

export const ExpenseRow = defineEntity({
  name: "ExpenseRow",
  tableName: "expenses",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("expense"),
    ...scopedColumns(),
    number: p.text(),
    categoryId: publicIdRef("expenseCategory"),
    categoryCode: p.text(),
    payeeKind: p.text(),
    payeeId: p.text(),
    payeeUserId: publicIdRef("user").nullable(),
    description: p.text(),
    incurredOn: p.date(),
    currency: p.text(),
    netMinor: minor(),
    vatMinor: minor(),
    vatRateBps: p.integer(),
    vatReclaimable: p.boolean(),
    totalMinor: minor(),
    receipt: p.json<FileRef>().nullable(),
    status: p.text(),
    submittedBy: publicIdRef("user"),
    submittedAt: ts(),
    decidedBy: publicIdRef("user").nullable(),
    decidedAt: tsNull(),
    decisionNote: p.text().nullable(),
    paidBy: publicIdRef("user").nullable(),
    paidAt: tsNull(),
    /** rex_… — the recurring template that raised it (plain string id). */
    recurringId: p.text().nullable(),
  },
});

/** A recurring expense template (rent, utilities…). `id` is a plain string public id (rex_…). */
export const RecurringRow = defineEntity({
  name: "RecurringRow",
  tableName: "recurring_expenses",
  filters: scopedFilters(),
  properties: {
    id: p.text().primary(),
    ...scopedColumns(),
    categoryId: publicIdRef("expenseCategory"),
    payeeKind: p.text(),
    payeeId: p.text(),
    payeeUserId: publicIdRef("user").nullable(),
    description: p.text(),
    currency: p.text(),
    totalMinor: minor(),
    vatRateBps: p.integer(),
    cadence: p.text(),
    startsOn: p.date(),
    endsOn: p.date().nullable(),
    generated: p.integer(),
    active: p.boolean(),
    createdBy: publicIdRef("user"),
    updatedAt: ts(),
    /** `finance_document` file ids (the contract / lease), owned by the template. */
    documentFileIds: textArray(),
  },
});

/** A budget cell: branch × category × month (row 2.60b). `id` is a plain string (bud_…). */
export const BudgetRow = defineEntity({
  name: "BudgetRow",
  tableName: "budgets",
  filters: scopedFilters(),
  properties: {
    id: p.text().primary(),
    ...scopedColumns(),
    categoryId: publicIdRef("expenseCategory"),
    categoryCode: p.text(),
    period: p.text(),
    currency: p.text(),
    amountMinor: minor(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

export const PayProfileRow = defineEntity({
  name: "PayProfileRow",
  tableName: "pay_profiles",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("payProfile"),
    ...scopedColumns(),
    staffId: publicIdRef("staff"),
    userId: publicIdRef("user").nullable(),
    displayName: p.text(),
    currency: p.text(),
    startsOn: p.date(),
    endsOn: p.date().nullable(),
    salaryMonthlyMinor: minor(),
    allowances: p.json<{ label: string; monthlyMinor: number }[]>(),
    perSessionMinor: minor(),
    perMatchMinor: p.bigint("number").nullable(),
    assistantRateBps: p.integer(),
    commissionBps: p.integer(),
    bank: p.json<BankDetails>().nullable(),
    wpsPersonId: p.text().nullable(),
    active: p.boolean(),
    updatedAt: ts(),
  },
});

export const PayRunRow = defineEntity({
  name: "PayRunRow",
  tableName: "pay_runs",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("payRun"),
    ...tenantColumns(),
    number: p.text(),
    periodStart: p.date(),
    periodEnd: p.date(),
    currency: p.text(),
    status: p.text(),
    payslips: p.json<Payslip[]>(),
    adjustments: p.json<PayAdjustment[]>(),
    preparedBy: publicIdRef("user"),
    preparedAt: ts(),
    approvedBy: publicIdRef("user").nullable(),
    approvedAt: tsNull(),
    exportedBy: publicIdRef("user").nullable(),
    exportedAt: tsNull(),
    paidBy: publicIdRef("user").nullable(),
    paidAt: tsNull(),
  },
});

/*
 * The staff file (3_staff_file.up.sql): HR documents, experience, benefits and achievements of a
 * staff member. Academy-level (tenant filter only); archived, never deleted.
 */
const fileTail = () => ({
  archived: p.boolean(),
  recordedBy: publicIdRef("user"),
  updatedAt: ts(),
});

export const StaffDocumentRow = defineEntity({
  name: "StaffDocumentRow",
  tableName: "staff_documents",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("staffDocument"),
    ...tenantColumns(),
    staffId: publicIdRef("staff"),
    kind: p.text(),
    title: p.text(),
    numberLast4: p.text().nullable(),
    issuedOn: p.date().nullable(),
    expiresOn: p.date().nullable(),
    fileId: publicIdRef("file").nullable(),
    ...fileTail(),
  },
});

export const StaffExperienceRow = defineEntity({
  name: "StaffExperienceRow",
  tableName: "staff_experience",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("staffExperience"),
    ...tenantColumns(),
    staffId: publicIdRef("staff"),
    organisation: p.text(),
    role: p.text(),
    startsOn: p.date(),
    endsOn: p.date().nullable(),
    summary: p.text(),
    ...fileTail(),
  },
});

export const StaffBenefitRow = defineEntity({
  name: "StaffBenefitRow",
  tableName: "staff_benefits",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("staffBenefit"),
    ...tenantColumns(),
    staffId: publicIdRef("staff"),
    kind: p.text(),
    provider: p.text(),
    currency: p.text(),
    annualMinor: p.bigint("number").nullable(),
    quantity: p.integer().nullable(),
    renewsOn: p.date().nullable(),
    notes: p.text(),
    ...fileTail(),
  },
});

export const StaffAchievementRow = defineEntity({
  name: "StaffAchievementRow",
  tableName: "staff_achievements",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("staffAchievement"),
    ...tenantColumns(),
    staffId: publicIdRef("staff"),
    kind: p.text(),
    title: p.text(),
    achievedOn: p.date(),
    details: p.text(),
    teamId: publicIdRef("team").nullable(),
    ...fileTail(),
  },
});

/**
 * The journey behind a mileage expense (ACA-1507, flag `finance.mileageClaims`): two named places,
 * one way in whole metres, there and back or not, and the academy's rate a km when it was claimed.
 * Never a coordinate or a route. Deleted with its expense.
 */
export const ExpenseMileageRow = defineEntity({
  name: "ExpenseMileageRow",
  tableName: "expense_mileage",
  filters: tenantFilters(),
  properties: {
    expenseId: publicIdPk("expense").fieldName("expense_id"),
    ...tenantColumns(),
    fromLabel: p.text(),
    toLabel: p.text(),
    fromVenueId: publicIdRef("resource").nullable(),
    toVenueId: publicIdRef("resource").nullable(),
    distanceM: p.integer(),
    returnTrip: p.boolean(),
    ratePerKmMinor: p.integer(),
    amountMinor: minor(),
    createdAt: ts(),
  },
});

export const ENTITIES = [
  CategoryRow,
  VendorRow,
  ExpenseRow,
  ExpenseMileageRow,
  RecurringRow,
  BudgetRow,
  PayProfileRow,
  PayRunRow,
  StaffDocumentRow,
  StaffExperienceRow,
  StaffBenefitRow,
  StaffAchievementRow,
];

export type Category = InferEntity<typeof CategoryRow>;
export type Vendor = InferEntity<typeof VendorRow>;
export type Expense = InferEntity<typeof ExpenseRow>;
export type ExpenseMileage = InferEntity<typeof ExpenseMileageRow>;
export type Recurring = InferEntity<typeof RecurringRow>;
export type Budget = InferEntity<typeof BudgetRow>;
export type PayProfile = InferEntity<typeof PayProfileRow>;
export type PayRun = InferEntity<typeof PayRunRow>;
export type StaffDocument = InferEntity<typeof StaffDocumentRow>;
export type StaffExperience = InferEntity<typeof StaffExperienceRow>;
export type StaffBenefit = InferEntity<typeof StaffBenefitRow>;
export type StaffAchievement = InferEntity<typeof StaffAchievementRow>;
