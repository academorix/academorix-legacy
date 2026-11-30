import type {
  CredentialStatus,
  PremisesStatus,
  RequirementStatus,
  StandardSource,
  StandardStatus,
  StandardValue,
} from "@academorix/oversight-api";
import {
  CircleCheck,
  CircleDashed,
  CircleExclamation,
  CircleMinus,
  CircleQuestion,
  CircleXmark,
  Clock,
  Magnifier,
} from "@gravity-ui/icons";
import type { ComponentType, SVGProps } from "react";

import { RateValue } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * Status chips and value words of an academy's page (design canvas, boards CcAcademy,
 * CcScorecard and CcAcademyPeople). Every status is an icon and a word. A value is printed as
 * the server sent it: a count of adults, teams or documents, or a rate that may be "too few".
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
type Tone = "success" | "warning" | "danger" | "accent" | "default";
type Look = { tone: Tone; icon: Icon };

const CREDENTIAL: Record<CredentialStatus, Look> = {
  valid: { tone: "success", icon: CircleCheck },
  expiring: { tone: "warning", icon: Clock },
  expired: { tone: "danger", icon: CircleXmark },
  missing: { tone: "danger", icon: CircleMinus },
  in_review: { tone: "accent", icon: Magnifier },
  unverified: { tone: "warning", icon: CircleQuestion },
  not_required: { tone: "default", icon: CircleDashed },
};

export function CredentialChip({ status }: { status: CredentialStatus }) {
  const { t } = useI18n();
  return (
    <StatusChip
      icon={CREDENTIAL[status].icon}
      label={t(`oversight.credentialStatus.${status}`)}
      tone={CREDENTIAL[status].tone}
    />
  );
}

const REQUIREMENT: Record<RequirementStatus, Look> = {
  approved: { tone: "success", icon: CircleCheck },
  needs_academy: { tone: "warning", icon: CircleExclamation },
  in_review: { tone: "accent", icon: Magnifier },
  not_yet: { tone: "default", icon: CircleDashed },
};

export function RequirementChip({ status }: { status: RequirementStatus }) {
  const { t } = useI18n();
  return (
    <StatusChip
      icon={REQUIREMENT[status].icon}
      label={t(`oversight.requirement.status.${status}`)}
      tone={REQUIREMENT[status].tone}
    />
  );
}

const PREMISES: Record<PremisesStatus, Look> = {
  approved: { tone: "success", icon: CircleCheck },
  in_review: { tone: "accent", icon: Magnifier },
  missing: { tone: "danger", icon: CircleMinus },
};

export function PremisesChip({ status }: { status: PremisesStatus }) {
  const { t } = useI18n();
  return (
    <StatusChip
      icon={PREMISES[status].icon}
      label={t(`oversight.premises.${status}`)}
      tone={PREMISES[status].tone}
    />
  );
}

const STANDARD: Record<StandardStatus, Look> = {
  met: { tone: "success", icon: CircleCheck },
  partly: { tone: "warning", icon: CircleExclamation },
  not_met: { tone: "danger", icon: CircleXmark },
  self_declared: { tone: "default", icon: CircleQuestion },
  in_review: { tone: "accent", icon: Magnifier },
  not_applicable: { tone: "default", icon: CircleDashed },
};

/** What a standard measured, as the server sent it. */
export function StandardValueText({ value }: { value: StandardValue }) {
  const { t } = useI18n();
  const { n } = useFmt();
  switch (value.kind) {
    case "of":
      return (
        <>{t(`oversight.scorecard.of.${value.unit}`, { met: n(value.met), total: n(value.of) })}</>
      );
    case "rate":
      return <RateValue value={value.rate} />;
    case "per100":
      return <>{t("oversight.scorecard.per100", { value: n(value.value) })}</>;
    case "status":
      return (
        <StatusChip
          icon={STANDARD[value.status].icon}
          label={t(`oversight.standardStatus.${value.status}`)}
          tone={STANDARD[value.status].tone}
        />
      );
  }
}

/** "System figure · checked 14 Nov 2026". */
export function useSourceLine() {
  const { t } = useI18n();
  const { date } = useFmt();
  return (source: StandardSource, verifiedOn: string) =>
    `${t(`oversight.source.${source}`)} · ${t("oversight.scorecard.verifiedOn", { date: date(verifiedOn) })}`;
}
