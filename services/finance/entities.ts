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

export const ENTITIES = [
  CategoryRow,
  VendorRow,
  ExpenseRow,
  RecurringRow,
  PayProfileRow,
  PayRunRow,
];

export type Category = InferEntity<typeof CategoryRow>;
export type Vendor = InferEntity<typeof VendorRow>;
export type Expense = InferEntity<typeof ExpenseRow>;
export type Recurring = InferEntity<typeof RecurringRow>;
export type PayProfile = InferEntity<typeof PayProfileRow>;
export type PayRun = InferEntity<typeof PayRunRow>;
