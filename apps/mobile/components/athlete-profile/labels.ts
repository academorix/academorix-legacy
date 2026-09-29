import type {
  CheckState,
  CommunicationChannel,
  ConsentKind,
  DocumentStatus,
  DocumentType,
  EligibilityStatus,
  Relationship,
} from "@academorix/domain";

import type { Tone } from "@/components/ui/pill";

/** Status is always icon + word (Pill carries the icon); tone never the only signal. */
export const DOCUMENT_STATUS: Record<DocumentStatus, { label: string; tone: Tone }> = {
  valid: { label: "Valid", tone: "success" },
  expiring: { label: "Expiring", tone: "warning" },
  expired: { label: "Expired", tone: "danger" },
};

export function documentStatusLabel(status: DocumentStatus, daysToExpiry: number | null): string {
  if (status === "expiring" && daysToExpiry !== null)
    return daysToExpiry === 0
      ? "Expires today"
      : `Expires in ${daysToExpiry} day${daysToExpiry === 1 ? "" : "s"}`;
  return DOCUMENT_STATUS[status].label;
}

export const ELIGIBILITY: Record<EligibilityStatus, { label: string; tone: Tone }> = {
  eligible: { label: "Eligible", tone: "success" },
  action_needed: { label: "Action needed", tone: "warning" },
  ineligible: { label: "Not eligible", tone: "danger" },
};

export const CHECK: Record<CheckState, { label: string; tone: Tone }> = {
  pass: { label: "OK", tone: "success" },
  warn: { label: "Check", tone: "warning" },
  fail: { label: "Missing", tone: "danger" },
};

export const CONSENTS: readonly { kind: ConsentKind; title: string; description: string }[] = [
  {
    kind: "photo",
    title: "Photos & video",
    description: "Team photos and match footage the academy shares",
  },
  {
    kind: "medical",
    title: "Emergency medical care",
    description: "Staff may arrange first aid and emergency treatment",
  },
  {
    kind: "transport",
    title: "Academy transport",
    description: "Travel to away fixtures and events with staff",
  },
];

export const CHANNELS: readonly { key: CommunicationChannel; label: string }[] = [
  { key: "push", label: "App notifications" },
  { key: "email", label: "Email" },
  { key: "sms", label: "SMS" },
  { key: "whatsapp", label: "WhatsApp" },
];
export const channelLabel = (c: CommunicationChannel) => CHANNELS.find((x) => x.key === c)!.label;

export const RELATIONSHIP: Record<Relationship, string> = {
  mother: "Mother",
  father: "Father",
  grandparent: "Grandparent",
  guardian: "Legal guardian",
  other_relative: "Other relative",
  carer: "Carer",
  other: "Contact",
};

export const DOCUMENT_TYPE_OPTIONS: readonly { type: DocumentType; label: string }[] = [
  { type: "passport", label: "Passport" },
  { type: "national_id", label: "National ID" },
  { type: "birth_certificate", label: "Birth certificate" },
  { type: "medical_form", label: "Medical form" },
  { type: "photo_consent", label: "Photo consent" },
  { type: "other", label: "Other" },
];
