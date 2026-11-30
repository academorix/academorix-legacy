import type { CaseCategory, PersonLinkStatus, ShareField } from "@academorix/domain";

import type { AcademorixMessageKey } from "../types/message.type";

/** Catalog keys for the Academorix ID link screens and the help-request screens. */

export const PERSON_LINK_STATUS_KEY: Record<PersonLinkStatus, AcademorixMessageKey> = {
  pending: "mobile.idLink.status.pending",
  approved: "mobile.idLink.status.approved",
  declined: "mobile.idLink.status.declined",
  withdrawn: "mobile.idLink.status.withdrawn",
  revoked: "mobile.idLink.status.revoked",
  expired: "mobile.idLink.status.expired",
};

export const SHARE_FIELD_KEY: Record<ShareField, AcademorixMessageKey> = {
  name: "mobile.idLink.field.name",
  dateOfBirth: "mobile.idLink.field.dateOfBirth",
  photo: "mobile.idLink.field.photo",
  sportHistory: "mobile.idLink.field.sportHistory",
  certificates: "mobile.idLink.field.certificates",
};

export const NEVER_SHARED_KEY: Record<"medical" | "safeguarding", AcademorixMessageKey> = {
  medical: "mobile.idLink.never.medical",
  safeguarding: "mobile.idLink.never.safeguarding",
};

export const CASE_CATEGORY_KEY: Record<CaseCategory, AcademorixMessageKey> = {
  billing: "mobile.cases.category.billing",
  session_quality: "mobile.cases.category.session_quality",
  coach_conduct: "mobile.cases.category.coach_conduct",
  facilities: "mobile.cases.category.facilities",
  scheduling: "mobile.cases.category.scheduling",
  other: "mobile.cases.category.other",
};
