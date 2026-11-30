import { useFamilyConsentStatus } from "@academorix/api/react";
import { router, usePathname } from "expo-router";
import { useEffect } from "react";

import {
  FAMILY_CONSENT_ROUTE,
  familyConsentReadOnlySeen,
  needsFamilyConsentStep,
} from "@/src/functions/family-consent.function";

/**
 * First-use family consent (owner decision of 27 Nov 2026): while the server says this member, as
 * a parent or guardian here, must answer (`blocking`), any screen sends them to the consent step.
 * The entry route asks first in the first run (src/app/index.tsx); this covers what happens later: a
 * new consent version, a withdrawal, an academy switch, a link opened from a notification. Members
 * with no child here never move. Mounted beside MemberConfigSync while signed in; renders nothing.
 */
export function FamilyConsentGuard() {
  const status = useFamilyConsentStatus();
  const pathname = usePathname();
  const go = needsFamilyConsentStep(status.data, pathname, familyConsentReadOnlySeen());
  useEffect(() => {
    if (go) router.replace(FAMILY_CONSENT_ROUTE);
  }, [go]);
  return null;
}
