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
import { Card, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { useMemo, type ReactNode } from "react";

import { useT } from "@/lib/i18n";

import { formatShortDate, formatTime } from "../format";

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
    <p
      className={clsx(
        "type-small flex items-start gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-warning-soft-foreground",
        className,
      )}
      role="note"
    >
      <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>
        <strong className="font-semibold">{t("console.care.safety.kit.restricted")}</strong>{" "}
        {t("console.care.safety.kit.restrictedBanner")}
      </span>
    </p>
  );
}

/** A permission_denied read, rendered as a calm restricted state (not an error). */
export function RestrictedState({ error, children }: { error: unknown; children?: ReactNode }) {
  const t = useT();
  const message = isApiError(error) ? error.message : null;
  return (
    <Card className="items-center gap-3 px-4 py-10 text-center" role="status">
      <Lock aria-hidden className="size-6 text-muted" />
      <p className="font-semibold">{t("console.care.safety.kit.restricted")}</p>
      {message ? <p className="type-small max-w-md text-muted">{message}</p> : null}
      <p className="type-small max-w-md text-muted">
        {children ?? t("console.care.safety.kit.restrictedBody")}
      </p>
    </Card>
  );
}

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
      consentKind: (k: ConsentCenterKind) =>
        t.dynamic(`console.care.safety.kit.consentKind.${k}`, CONSENT_CENTER_LABELS[k].label),
      consentKindDescription: (k: ConsentCenterKind) =>
        t.dynamic(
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
  const pct = total ? Math.min(100, Math.round((value / total) * 100)) : 100;
  return (
    <span
      aria-label={label}
      aria-valuemax={total}
      aria-valuemin={0}
      aria-valuenow={value}
      aria-valuetext={valueText}
      className="block h-2 overflow-hidden rounded-full bg-surface-secondary"
      role="meter"
    >
      <span
        className={clsx(
          "block h-full rounded-full transition-[width] duration-500",
          tone === "success" ? "bg-success" : tone === "warning" ? "bg-warning" : "bg-(--mark)",
        )}
        style={{ width: `${pct}%` }}
      />
    </span>
  );
}
