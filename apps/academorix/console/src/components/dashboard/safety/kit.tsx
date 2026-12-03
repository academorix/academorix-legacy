import { isApiError } from "@academorix/api";
import {
  ACCESS_RESOURCE_LABELS,
  AUTONOMY_LABELS,
  CONCERN_CATEGORIES,
  CONSENT_CENTER_LABELS,
  CREDENTIAL_LABELS,
  EMERGENCY_KIND_LABELS,
  INCIDENT_KIND_LABELS,
  type AccessResource,
  type AutonomyLevel,
  type ConcernCategory,
  type ConcernSeverity,
  type ConsentCenterKind,
  type CredentialKind,
  type CredentialStatus,
  type EmergencyKind,
  type IncidentKind,
  type IncidentStatus,
  type SafeguardingStatus,
} from "@academorix/domain";
import {
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  CircleXmark,
  Clock,
  Lock,
  ShieldCheck,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Chip } from "@heroui/react";
import { FillMeter } from "@/components/platform/fill-meter";
import { useMemo } from "react";

import { useT } from "@/components/i18n/i18n";

import { formatShortDate, formatTime } from "../format";
import { Notice } from "@/components/platform";

/*
 * Shared pieces for the guardian safety & compliance pages: status chips (icon + word —
 * colour is never the only signal), the restricted-access banner and state, and a
 * date-time formatter.
 */

type Tone = "default" | "accent" | "success" | "warning" | "danger";
type Icon = typeof CircleInfo;

export function ToneChip({ tone, icon: I, label }: { tone: Tone; icon: Icon; label: string }) {
  return (
    <Chip color={tone} size="sm" variant="soft">
      <I aria-hidden className="size-3" />
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  );
}

/** "12 Sep · 17:04". */
export const formatWhen = (iso: string) => `${formatShortDate(iso)} · ${formatTime(iso)}`;

// --- safeguarding -----------------------------------------------------------------------

export const SEVERITY_LABEL: Record<ConcernSeverity, string> = {
  immediate_risk: "Immediate risk",
  high: "High",
  medium: "Medium",
  low: "Low",
};

const SEVERITY: Record<ConcernSeverity, { tone: Tone; icon: Icon }> = {
  immediate_risk: { tone: "danger", icon: TriangleExclamation },
  high: { tone: "danger", icon: CircleExclamation },
  medium: { tone: "warning", icon: CircleInfo },
  low: { tone: "default", icon: CircleInfo },
};

export function SeverityChip({ severity }: { severity: ConcernSeverity }) {
  const labels = useSafetyLabels();
  return <ToneChip {...SEVERITY[severity]} label={labels.severity(severity)} />;
}

export const CASE_STATUS_LABEL: Record<SafeguardingStatus, string> = {
  new: "New",
  triage: "Triage",
  investigating: "Investigating",
  referred: "Referred",
  closed: "Closed",
};

const CASE_STATUS: Record<SafeguardingStatus, { tone: Tone; icon: Icon }> = {
  new: { tone: "accent", icon: CircleInfo },
  triage: { tone: "warning", icon: Clock },
  investigating: { tone: "warning", icon: Clock },
  referred: { tone: "accent", icon: CircleExclamation },
  closed: { tone: "default", icon: CircleCheck },
};

export function CaseStatusChip({ status }: { status: SafeguardingStatus }) {
  const labels = useSafetyLabels();
  return <ToneChip {...CASE_STATUS[status]} label={labels.caseStatus(status)} />;
}

/** The persistent banner on every safeguarding surface. */
export function RestrictedBanner({ className }: { className?: string }) {
  const t = useT();
  return (
    <Notice className={className} icon={Lock} kind="warning">
      <span>
        <strong className="font-semibold">{t("console.care.safety.kit.restricted")}</strong>{" "}
        {t("console.care.safety.kit.restrictedBanner")}
      </span>
    </Notice>
  );
}

// A permission_denied safeguarding read draws `SafeguardingRestricted` (./restricted-state.tsx,
// ACA-3192): one restricted state for the queue, a case and the route gate.

export const isDenied = (e: unknown) => isApiError(e, "permission_denied");

// --- credentials --------------------------------------------------------------------------

export const CREDENTIAL_STATUS_LABEL: Record<CredentialStatus, string> = {
  valid: "Valid",
  expiring: "Expiring",
  expired: "Expired",
  missing: "Missing",
  unverified: "Unverified",
};

const CREDENTIAL: Record<CredentialStatus, { tone: Tone; icon: Icon }> = {
  valid: { tone: "success", icon: CircleCheck },
  expiring: { tone: "warning", icon: Clock },
  expired: { tone: "danger", icon: CircleXmark },
  missing: { tone: "danger", icon: CircleExclamation },
  unverified: { tone: "default", icon: CircleInfo },
};

export function CredentialChip({ status }: { status: CredentialStatus }) {
  const labels = useSafetyLabels();
  return <ToneChip {...CREDENTIAL[status]} label={labels.credentialStatus(status)} />;
}

export function VerifiedBadge() {
  const t = useT();
  return (
    <ToneChip
      icon={ShieldCheck}
      label={t("console.care.safety.kit.verifiedCoach")}
      tone="success"
    />
  );
}

// --- incidents -----------------------------------------------------------------------------

export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = {
  awaiting_sign_off: "Awaiting sign-off",
  signed_off: "Signed off",
  disputed: "Disputed",
};

const INCIDENT: Record<IncidentStatus, { tone: Tone; icon: Icon }> = {
  awaiting_sign_off: { tone: "warning", icon: Clock },
  signed_off: { tone: "success", icon: CircleCheck },
  disputed: { tone: "danger", icon: CircleExclamation },
};

export function IncidentStatusChip({ status }: { status: IncidentStatus }) {
  const labels = useSafetyLabels();
  return <ToneChip {...INCIDENT[status]} label={labels.incidentStatus(status)} />;
}

/**
 * The status / severity words above, from the catalog — the English maps stay as fallbacks
 * (and for module-level column definitions that cannot call hooks).
 */
export function useSafetyLabels() {
  const t = useT();
  return useMemo(
    () => ({
      severity: (s: ConcernSeverity) =>
        t.dynamic(`console.care.safety.kit.severity.${s}`, SEVERITY_LABEL[s]),
      caseStatus: (s: SafeguardingStatus) =>
        t.dynamic(`console.care.safety.kit.caseStatus.${s}`, CASE_STATUS_LABEL[s]),
      credentialStatus: (s: CredentialStatus) =>
        t.dynamic(`console.care.safety.kit.credentialStatus.${s}`, CREDENTIAL_STATUS_LABEL[s]),
      incidentStatus: (s: IncidentStatus) =>
        t.dynamic(`console.care.safety.kit.incidentStatus.${s}`, INCIDENT_STATUS_LABEL[s]),
      credentialKind: (k: CredentialKind) =>
        t.dynamic(`console.care.safety.kit.credentialKind.${k}`, CREDENTIAL_LABELS[k]),
      incidentKind: (k: IncidentKind) =>
        t.dynamic(`console.care.safety.kit.incidentKind.${k}`, INCIDENT_KIND_LABELS[k]),
      emergencyKind: (k: EmergencyKind) =>
        t.dynamic(`console.care.safety.kit.emergencyKind.${k}`, EMERGENCY_KIND_LABELS[k]),
      accessResource: (r: AccessResource) =>
        t.dynamic(`console.care.safety.kit.accessResource.${r}`, ACCESS_RESOURCE_LABELS[r]),
      // ACA-3163: the community video kind's words live in the console's `community` locale
      // namespace (en + ar; the description is a marked placeholder until the owner signs it).
      consentKind: (k: ConsentCenterKind) =>
        k === "community_video"
          ? t("console.community.videoConsent.kindLabel")
          : t.dynamic(`console.care.safety.kit.consentKind.${k}`, CONSENT_CENTER_LABELS[k].label),
      consentKindDescription: (k: ConsentCenterKind) =>
        k === "community_video"
          ? t("console.community.videoConsent.kindDescription")
          : t.dynamic(
              `console.care.safety.kit.consentKindDescription.${k}`,
              CONSENT_CENTER_LABELS[k].description,
            ),
      concernCategory: (c: ConcernCategory) =>
        t.dynamic(`console.care.safety.kit.concernCategory.${c}`, CONCERN_CATEGORIES[c]),
      autonomy: (l: AutonomyLevel) =>
        t.dynamic(`console.care.safety.kit.autonomy.${l}`, AUTONOMY_LABELS[l].label),
      autonomyDescription: (l: AutonomyLevel) =>
        t.dynamic(
          `console.care.safety.kit.autonomyDescription.${l}`,
          AUTONOMY_LABELS[l].description,
        ),
    }),
    [t],
  );
}

/** A labelled meter: "12 of 20 acknowledged". */
export function ProgressMeter({
  value,
  total,
  label,
  valueText,
  tone = "mark",
}: {
  value: number;
  total: number;
  label: string;
  valueText: string;
  tone?: "mark" | "success" | "warning";
}) {
  // Nothing to acknowledge reads as complete (a full bar), as before.
  return (
    <FillMeter
      label={label}
      max={total || 1}
      tone={tone}
      value={total ? value : 1}
      valueText={valueText}
    />
  );
}
