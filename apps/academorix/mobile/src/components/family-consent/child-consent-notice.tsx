import { useFamilyConsentStatus } from "@academorix/api/react";
import { familyConsentChildView } from "@academorix/domain";
import { router } from "expo-router";
import { Lock } from "lucide-react-native";

import { Callout } from "@/src/components/safety/callout";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { FAMILY_CONSENT_ROUTE } from "@/src/functions/family-consent.function";

/**
 * Where video analysis, Academorix AI or wearables would work on one child: while the family
 * consent does not stand for that child (the server's `children[].unlocked`), say why the feature
 * is off and, when the caller can give it, open the consent step. Renders nothing when the
 * features are on, or when the caller is not the child's guardian (staff see the feature's own
 * refusal from the server). No child's name: the screen around it already says whose it is.
 */
export function FamilyConsentChildNotice({
  athleteId,
  testID = "familyConsent.childNotice",
}: {
  athleteId: string;
  testID?: string;
}) {
  const { t } = useI18n();
  const tn = useTn();
  const status = useFamilyConsentStatus();
  const view = familyConsentChildView(status.data, athleteId);
  if (view === "on" || view === "not_family") return null;
  const give = view === "give";
  return (
    <Callout
      tone="warning"
      icon={Lock}
      title={tn("familyConsent.child.offTitle")}
      testID={testID}
      onPress={give ? () => router.push(FAMILY_CONSENT_ROUTE) : undefined}
      accessibilityHint={give ? t("familyConsent.child.giveAction") : undefined}
    >
      {view === "give"
        ? tn("familyConsent.child.give")
        : view === "waiting"
          ? tn("familyConsent.child.waiting")
          : tn("familyConsent.child.readOnly")}
    </Callout>
  );
}

/** True while the family consent keeps the gated features off for this child (the server's answer). */
export function useFamilyConsentLocked(athleteId: string): boolean {
  const status = useFamilyConsentStatus();
  const view = familyConsentChildView(status.data, athleteId);
  return view !== "on" && view !== "not_family";
}
