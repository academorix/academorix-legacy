import type { CommunityHoldReason, CommunityReportReason } from "@academorix/domain";

import type { AcademorixMessageKey } from "@/src/types/message.type";

export const HOLD_TEXT: Record<CommunityHoldReason, AcademorixMessageKey> = {
  pre_moderation: "mobile.community.hold.pre_moderation",
  minor_author: "mobile.community.hold.minor_author",
  filter: "mobile.community.hold.filter",
  reports: "mobile.community.hold.reports",
  child_safety: "mobile.community.hold.child_safety",
  consent_withdrawn: "mobile.community.hold.consent_withdrawn",
  member_left: "mobile.community.hold.member_left",
  image_scan: "mobile.community.hold.image_scan",
};

export const REASON_TEXT: Record<CommunityReportReason, AcademorixMessageKey> = {
  inappropriate: "mobile.community.reason.inappropriate",
  child_safety: "mobile.community.reason.child_safety",
  no_photo_consent: "mobile.community.reason.no_photo_consent",
  bullying: "mobile.community.reason.bullying",
  spam: "mobile.community.reason.spam",
  other: "mobile.community.reason.other",
};

export const REASON_HELP: Record<CommunityReportReason, AcademorixMessageKey> = {
  inappropriate: "mobile.community.reason.inappropriate.help",
  child_safety: "mobile.community.reason.child_safety.help",
  no_photo_consent: "mobile.community.reason.no_photo_consent.help",
  bullying: "mobile.community.reason.bullying.help",
  spam: "mobile.community.reason.spam.help",
  other: "mobile.community.reason.other.help",
};
