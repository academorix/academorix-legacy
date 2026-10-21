import type {
  CheckState,
  CommunicationChannel,
  ConsentKind,
  DocumentStatus,
  DocumentType,
  AttentionDimension,
  EligibilityDimension,
  EligibilityStatus,
  Relationship,
} from "@academorix/domain";
import { eligibilityDimensions } from "@academorix/domain";

import type { Tone } from "@/components/ui/pill";
import type { AcademorixMessageKey, T } from "@/lib/message";

type Labelled = { labelKey: AcademorixMessageKey; tone: Tone };

/** Status is always icon + word (Pill carries the icon); tone never the only signal. */
export const DOCUMENT_STATUS: Record<DocumentStatus, Labelled> = {
  valid: { labelKey: "mobile.labels.document.valid", tone: "success" },
  expiring: { labelKey: "mobile.labels.document.expiring", tone: "warning" },
  expired: { labelKey: "mobile.labels.state.expired", tone: "danger" },
};

export function documentStatusLabel(
  t: T,
  status: DocumentStatus,
  daysToExpiry: number | null,
): string {
  if (status === "expiring" && daysToExpiry !== null)
    return daysToExpiry === 0
      ? t("mobile.labels.document.expiresToday")
      : t("mobile.labels.document.expiresIn", { days: daysToExpiry });
  return t(DOCUMENT_STATUS[status].labelKey);
}

/** Eligibility (may the athlete play?) and attention (must staff act?) are separate (spec 051 D9). */
const ELIGIBILITY_DIMENSION: Record<EligibilityDimension, Labelled> = {
  eligible: { labelKey: "status.eligibility.eligible", tone: "success" },
  partial: { labelKey: "status.eligibility.partial", tone: "warning" },
  ineligible: { labelKey: "status.eligibility.ineligible", tone: "danger" },
  unknown: { labelKey: "status.eligibility.unknown", tone: "neutral" },
};
const ATTENTION_DIMENSION: Record<AttentionDimension, Labelled> = {
  action_required: { labelKey: "status.attention.action_required", tone: "warning" },
  blocked: { labelKey: "status.attention.blocked", tone: "danger" },
};

/** The eligibility pill plus, when staff must act, the attention pill. */
export function eligibilityPills(status: EligibilityStatus): Labelled[] {
  const { eligibility, attention } = eligibilityDimensions(status);
  const pills = [ELIGIBILITY_DIMENSION[eligibility]];
  if (attention) pills.push(ATTENTION_DIMENSION[attention]);
  return pills;
}

export const CHECK: Record<CheckState, Labelled> = {
  pass: { labelKey: "mobile.labels.check.pass", tone: "success" },
  warn: { labelKey: "mobile.labels.check.warn", tone: "warning" },
  fail: { labelKey: "mobile.labels.check.fail", tone: "danger" },
};

export const CONSENTS: readonly {
  kind: ConsentKind;
  titleKey: AcademorixMessageKey;
  descriptionKey: AcademorixMessageKey;
}[] = [
  {
    kind: "photo",
    titleKey: "mobile.labels.consent.photo.title",
    descriptionKey: "mobile.labels.consent.photo.description",
  },
  {
    kind: "medical",
    titleKey: "mobile.labels.consent.medical.title",
    descriptionKey: "mobile.labels.consent.medical.description",
  },
  {
    kind: "transport",
    titleKey: "mobile.labels.consent.transport.title",
    descriptionKey: "mobile.labels.consent.transport.description",
  },
];

export const CHANNELS: readonly { key: CommunicationChannel; labelKey: AcademorixMessageKey }[] = [
  { key: "push", labelKey: "mobile.labels.channel.push" },
  { key: "email", labelKey: "mobile.labels.channel.email" },
  { key: "sms", labelKey: "mobile.labels.channel.sms" },
  { key: "whatsapp", labelKey: "mobile.labels.channel.whatsapp" },
];
export const channelLabel = (t: T, c: CommunicationChannel) =>
  t(CHANNELS.find((x) => x.key === c)!.labelKey);

export const RELATIONSHIP_KEY: Record<Relationship, AcademorixMessageKey> = {
  mother: "mobile.labels.relation.mother",
  father: "mobile.labels.relation.father",
  grandparent: "mobile.labels.relation.grandparent",
  guardian: "mobile.labels.relation.guardian",
  other_relative: "mobile.labels.relation.otherRelative",
  carer: "mobile.labels.relation.carer",
  other: "mobile.labels.relation.other",
};

export const DOCUMENT_TYPE_OPTIONS: readonly {
  type: DocumentType;
  labelKey: AcademorixMessageKey;
}[] = [
  { type: "passport", labelKey: "mobile.labels.documentType.passport" },
  { type: "national_id", labelKey: "mobile.labels.documentType.nationalId" },
  { type: "emirates_id", labelKey: "mobile.labels.documentType.emiratesId" },
  { type: "gcc_id", labelKey: "mobile.labels.documentType.gccId" },
  { type: "birth_certificate", labelKey: "mobile.labels.documentType.birthCertificate" },
  { type: "medical_form", labelKey: "mobile.labels.documentType.medicalForm" },
  { type: "photo_consent", labelKey: "mobile.labels.documentType.photoConsent" },
  { type: "other", labelKey: "mobile.labels.documentType.other" },
];
