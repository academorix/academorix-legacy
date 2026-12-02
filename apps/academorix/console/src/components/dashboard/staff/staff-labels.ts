import type { StaffBenefitKind, StaffDocumentKind, StaffExpiryStatus } from "@academorix/api";
import type { StaffTitle } from "@academorix/domain";
import { CircleCheck, CircleInfo, CircleXmark, Clock } from "@gravity-ui/icons";
import { useMemo } from "react";

import { useT } from "@/components/i18n/i18n";

import type { ChipTone } from "../tone-chip";

/** Catalog words for the staff file (kinds, titles, expiry status) — one place, every locale. */
export function useStaffLabels() {
  const t = useT();
  return useMemo(
    () => ({
      title: (x: StaffTitle | string) =>
        ({
          head_coach: t("console.staff.title.head_coach"),
          coach: t("console.staff.title.coach"),
          assistant_coach: t("console.staff.title.assistant_coach"),
          front_desk: t("console.staff.title.front_desk"),
          admin: t("console.staff.title.admin"),
        })[x] ?? x,
      documentKind: (k: StaffDocumentKind | string) =>
        ({
          passport: t("console.staff.file.documentKind.passport"),
          visa: t("console.staff.file.documentKind.visa"),
          work_permit: t("console.staff.file.documentKind.work_permit"),
          national_id: t("console.staff.file.documentKind.national_id"),
          cv: t("console.staff.file.documentKind.cv"),
          contract: t("console.staff.file.documentKind.contract"),
          certificate: t("console.staff.file.documentKind.certificate"),
          other: t("console.staff.file.documentKind.other"),
        })[k] ?? k,
      benefitKind: (k: StaffBenefitKind | string) =>
        ({
          health_insurance: t("console.staff.file.benefitKind.health_insurance"),
          life_insurance: t("console.staff.file.benefitKind.life_insurance"),
          flights: t("console.staff.file.benefitKind.flights"),
          annual_leave: t("console.staff.file.benefitKind.annual_leave"),
          housing: t("console.staff.file.benefitKind.housing"),
          transport: t("console.staff.file.benefitKind.transport"),
          education: t("console.staff.file.benefitKind.education"),
          other: t("console.staff.file.benefitKind.other"),
        })[k] ?? k,
      expiry: (s: StaffExpiryStatus) =>
        ({
          valid: t("console.staff.file.expiry.valid"),
          expiring: t("console.staff.file.expiry.expiring"),
          expired: t("console.staff.file.expiry.expired"),
          none: t("console.staff.file.expiry.none"),
        })[s],
    }),
    [t],
  );
}

export const EXPIRY_TONE: Readonly<Record<StaffExpiryStatus, ChipTone>> = {
  valid: "success",
  expiring: "warning",
  expired: "danger",
  // "No expiry": the document never runs out, so neutral; the icon and word carry it.
  none: "default",
};

/** An icon per expiry state, so the chip never relies on colour alone (S7). */
export const EXPIRY_ICON: Readonly<Record<StaffExpiryStatus, typeof CircleInfo>> = {
  valid: CircleCheck,
  expiring: Clock,
  expired: CircleXmark,
  none: CircleInfo,
};
