import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
  tenantFilters,
} from "@academorix/db";
import type { BankDetails, Payslip, PayAdjustment } from "@academorix/domain";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * payroll's entities (ACA-2800), moved unchanged from finance's entities.ts. The per-academy copy
 * record (`payroll_copies`) and the write infrastructure (idempotency, outbox, ledger postings)
 * are raw SQL, so they are not entities.
 */

const ts = () => p.datetime().columnType("timestamptz");
const tsNull = () => p.datetime().columnType("timestamptz").nullable();
const minor = () => p.bigint("number");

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

export const ENTITIES = [PayProfileRow, PayRunRow];

export type PayProfile = InferEntity<typeof PayProfileRow>;
export type PayRun = InferEntity<typeof PayRunRow>;
