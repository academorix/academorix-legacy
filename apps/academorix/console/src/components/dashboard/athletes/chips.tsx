import { eligibilityDimensions } from "@academorix/domain";
import type {
  AthleteStatus,
  CheckState,
  DocumentStatus,
  EligibilityStatus,
  TransferStatus,
} from "@academorix/domain";
import {
  Archive,
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  CircleMinus,
  CirclePause,
  Clock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Chip } from "@heroui/react";

import { AttentionChip, EligibilityChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

/*
 * Athlete status vocabulary for the console: every state is an icon + a word (colour is
 * never the only signal). Status reads teal (success); warnings and dangers carry an icon.
 */

type Tone = "default" | "accent" | "success" | "warning" | "danger";
type Icon = typeof CircleInfo;
interface Look {
  tone: Tone;
  icon: Icon;
  label: AcademorixMessageKey;
}

function StatusChip({ tone, icon: I, label }: Look) {
  const t = useT();
  return (
    <Chip color={tone} size="sm" variant="soft">
      <I aria-hidden className="size-3" />
      <Chip.Label>{t(label)}</Chip.Label>
    </Chip>
  );
}

export const ATHLETE_STATUS: Readonly<Record<AthleteStatus, Look>> = {
  active: { tone: "success", icon: CircleCheck, label: "console.athletes.status.active" },
  suspended: { tone: "warning", icon: CirclePause, label: "console.athletes.status.suspended" },
  archived: { tone: "default", icon: Archive, label: "console.athletes.status.archived" },
};

export function AthleteStatusChip({ status }: { status: AthleteStatus }) {
  return <StatusChip {...ATHLETE_STATUS[status]} />;
}

/**
 * The athlete's character in a list row (ACA-3346, board AthleteCharactersConsole): "Chosen" or
 * "Not chosen yet", each an icon and a word. Only the family chooses it; staff only read this.
 */
export function CharacterChip({ chosen }: { chosen: boolean }) {
  const t = useT();
  const I = chosen ? CircleCheck : CircleMinus;
  return (
    <Chip color={chosen ? "success" : "default"} size="sm" variant="soft">
      <I aria-hidden className="size-3" />
      <Chip.Label>
        {t(
          chosen
            ? "console.people.athleteCharacter.chosen"
            : "console.people.athleteCharacter.notChosen",
        )}
      </Chip.Label>
    </Chip>
  );
}

export const ELIGIBILITY: Readonly<Record<EligibilityStatus, Look>> = {
  eligible: { tone: "success", icon: CircleCheck, label: "console.athletes.eligibility.eligible" },
  action_needed: {
    tone: "warning",
    icon: TriangleExclamation,
    label: "console.athletes.eligibility.actionNeeded",
  },
  ineligible: {
    tone: "danger",
    icon: CircleExclamation,
    label: "console.athletes.eligibility.ineligible",
  },
};

/** The catalog key for an eligibility state (or "not placed"); translate with `t()`. */
export const eligibilityLabel = (s: EligibilityStatus | null): AcademorixMessageKey =>
  s ? ELIGIBILITY[s].label : "console.athletes.eligibility.notPlaced";

/** Eligibility (may the athlete play?) and attention (must staff act?) as two chips (spec 051 D9). */
export function EligibilityBadge({ status }: { status: EligibilityStatus | null }) {
  const t = useT();
  const { eligibility, attention } = eligibilityDimensions(status);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <EligibilityChip
        label={status ? undefined : t("console.athletes.eligibility.notPlaced")}
        status={eligibility}
      />
      {attention ? <AttentionChip status={attention} /> : null}
    </span>
  );
}

const DOCUMENT: Readonly<Record<DocumentStatus | "missing", Look>> = {
  valid: { tone: "success", icon: CircleCheck, label: "console.athletes.document.valid" },
  expiring: { tone: "warning", icon: Clock, label: "console.athletes.document.expiring" },
  expired: {
    tone: "danger",
    icon: TriangleExclamation,
    label: "console.athletes.document.expired",
  },
  missing: { tone: "danger", icon: CircleExclamation, label: "console.athletes.document.missing" },
};

export function DocumentStatusChip({ status }: { status: DocumentStatus | "missing" }) {
  return <StatusChip {...DOCUMENT[status]} />;
}

const TRANSFER: Readonly<Record<TransferStatus, Look>> = {
  requested: { tone: "warning", icon: Clock, label: "console.athletes.transfer.status.requested" },
  approved: {
    tone: "accent",
    icon: CircleCheck,
    label: "console.athletes.transfer.status.approved",
  },
  rejected: {
    tone: "danger",
    icon: CircleExclamation,
    label: "console.athletes.transfer.status.rejected",
  },
  completed: {
    tone: "success",
    icon: CircleCheck,
    label: "console.athletes.transfer.status.completed",
  },
  cancelled: {
    tone: "default",
    icon: CircleInfo,
    label: "console.athletes.transfer.status.cancelled",
  },
};

export function TransferStatusChip({ status }: { status: TransferStatus }) {
  return <StatusChip {...TRANSFER[status]} />;
}

const CHECK: Readonly<Record<CheckState, Look>> = {
  pass: { tone: "success", icon: CircleCheck, label: "console.athletes.check.pass" },
  warn: { tone: "warning", icon: TriangleExclamation, label: "console.athletes.check.warn" },
  fail: { tone: "danger", icon: CircleExclamation, label: "console.athletes.check.fail" },
};

/** One eligibility check line: icon + word + the check's own label and detail. */
export function CheckLine({
  state,
  label,
  detail,
}: {
  state: CheckState;
  label: string;
  detail: string;
}) {
  const t = useT();
  const { icon: I, tone, label: word } = CHECK[state];
  const color =
    tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : "text-danger";
  return (
    <li className="flex items-start gap-2.5 py-2">
      <I aria-hidden className={`mt-0.5 size-4 shrink-0 ${color}`} />
      <div className="min-w-0">
        <p className="type-small font-medium">
          {label} <span className={`type-small ${color}`}>· {t(word)}</span>
        </p>
        <p className="type-small text-muted">{detail}</p>
      </div>
    </li>
  );
}
