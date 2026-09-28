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

export const ENTITIES = [CategoryRow, VendorRow, ExpenseRow, PayProfileRow, PayRunRow];

export type Category = InferEntity<typeof CategoryRow>;
export type Vendor = InferEntity<typeof VendorRow>;
export type Expense = InferEntity<typeof ExpenseRow>;
export type PayProfile = InferEntity<typeof PayProfileRow>;
export type PayRun = InferEntity<typeof PayRunRow>;
