import { defineEntity, p } from "@mikro-orm/core";

/*
 * oversight's tables (migrations 1 and 2). Every one is authority-owned under RLS on `authority_id`
 * (`app.authority_id`, see authority-context.ts); the store writes through `em.execute` inside
 * `withAuthority`. Register references, office / area ids, sport keys, licence words, dates and
 * counts of academies only: no person and no name.
 */

const ts = () => p.datetime().columnType("timestamptz");
const textArray = () => p.array().columnType("text[]");

/** One academy on an authority's licence register. */
export const RegisterAcademyRow = defineEntity({
  name: "RegisterAcademyRow",
  tableName: "academy_register",
  properties: {
    authorityId: p.text().primary(),
    academyRef: p.text().primary(),
    officeIds: textArray(),
    areaPaths: textArray(),
    sports: textArray(),
    licenceStatus: p.text(),
    licenceExpiresOn: p.date().nullable(),
    reportsThrough: p.text(),
    lastReportedOn: p.date().nullable(),
    updatedAt: ts(),
  },
});

/** One precomputed cell of an authority's figures: the counts of academies with one reach signature. */
export const FigureCellRow = defineEntity({
  name: "FigureCellRow",
  tableName: "authority_figure_cells",
  properties: {
    authorityId: p.text().primary(),
    cell: p.text().primary(),
    officeIds: textArray(),
    areaPaths: textArray(),
    sports: textArray(),
    academies: p.integer(),
    licensed: p.integer(),
    lapsed: p.integer(),
    pausedOrSuspended: p.integer(),
    revoked: p.integer(),
    applicants: p.integer(),
    expiringIn30Days: p.integer().fieldName("expiring_in_30_days"),
    reportingThroughAcademorix: p.integer(),
    lateLastNight: p.integer(),
    workedOutAt: ts(),
  },
});

/** When an authority's figures were last worked out. */
export const FigureRunRow = defineEntity({
  name: "FigureRunRow",
  tableName: "authority_figure_runs",
  properties: {
    authorityId: p.text().primary(),
    workedOutAt: ts(),
    registerRows: p.integer(),
    cells: p.integer(),
  },
});

/**
 * One line of an authority's audit log (migration 2, ADR 0065): append-only, hash-chained per
 * authority. Ids, words and codes only; written by audit-store.ts through `em.execute`.
 */
export const AuthorityAuditLineRow = defineEntity({
  name: "AuthorityAuditLineRow",
  tableName: "authority_audit_lines",
  properties: {
    authorityId: p.text().primary(),
    seq: p.bigint("number").primary(),
    at: ts(),
    actorKind: p.text(),
    actorUserId: p.text().nullable(),
    actorRole: p.text().nullable(),
    kind: p.text(),
    whatKey: p.text(),
    whatParams: p.json(),
    detailKey: p.text().nullable(),
    detailParams: p.json(),
    academyKind: p.text().nullable(),
    academyRef: p.text().nullable(),
    reference: p.text().nullable(),
    prevHash: p.text(),
    hash: p.text(),
  },
});

export const ENTITIES = [RegisterAcademyRow, FigureCellRow, FigureRunRow, AuthorityAuditLineRow];
