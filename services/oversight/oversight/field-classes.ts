import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of oversight's entities (read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`; nothing reads it at run time). Nothing here is personal: register
 * references, office / area ids, sport keys, licence words, dates and counts of academies.
 */
export const FIELD_CLASSES = defineFieldClasses({
  RegisterAcademyRow: {
    authorityId: "internal",
    academyRef: "internal",
    officeIds: "internal",
    areaPaths: "internal",
    sports: "internal",
    licenceStatus: "internal",
    licenceExpiresOn: "internal",
    reportsThrough: "internal",
    lastReportedOn: "internal",
    updatedAt: "internal",
  },
  FigureCellRow: {
    authorityId: "internal",
    cell: "internal",
    officeIds: "internal",
    areaPaths: "internal",
    sports: "internal",
    academies: "internal",
    licensed: "internal",
    lapsed: "internal",
    pausedOrSuspended: "internal",
    revoked: "internal",
    applicants: "internal",
    expiringIn30Days: "internal",
    reportingThroughAcademorix: "internal",
    lateLastNight: "internal",
    workedOutAt: "internal",
  },
  FigureRunRow: {
    authorityId: "internal",
    workedOutAt: "internal",
    registerRows: "internal",
    cells: "internal",
  },
});
