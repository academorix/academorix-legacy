import { stableErrorCode } from "@academorix/api";
import { useConsentCenter, useFamilySafety, useSetConsent } from "@academorix/api/react";
import { consentTextVersion, type Id } from "@academorix/domain";
import { Button } from "heroui-native";
import { Video } from "lucide-react-native";
import { Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { Callout } from "@/src/components/safety/callout";
import { BusyButton } from "@/src/components/ui/busy-button";
import * as Haptics from "@/src/functions/haptics.function";
import { useToast } from "@/src/functions/toast.function";

import { communityVideoAskNeeded } from "./video-consent-ask-model";

/**
 * ACA-3163 (CTO ruling 2 Dec, FIG-88): the one-time community video ask. Community live, clips and
 * replays show a child only with a `community_video` yes in force (its own wording version; the
 * coaching `video` answer never counts). A guardian who opens community video is asked, once per
 * child, right here: one card per child they may decide for whose answer is missing (or was given
 * to older words). Answering either way records the decision in the Consent Centre (who, when and
 * the wording version, like every other kind) and the card goes; it can be changed there at any time.
 * Never an app-wide block: the screen stays usable, and a member with no children sees nothing.
 * The kind is asked only where the academy has community video (the server's `visibleKinds`).
 */
export function CommunityVideoConsentAsk() {
  const family = useFamilySafety();
  const children = family.data?.children ?? [];
  if (!children.length) return null;
  return (
    <View className="gap-3" testID="community.videoConsent.ask">
      {children.map((c) => (
        <ChildAsk key={c.athleteId} athleteId={c.athleteId as Id<"athlete">} name={c.name} />
      ))}
    </View>
  );
}

function ChildAsk({ athleteId, name }: { athleteId: Id<"athlete">; name: string }) {
  const { t } = useI18n();
  const tn = useTn();
  const q = useConsentCenter(athleteId);
  const set = useSetConsent();
  const { toast } = useToast();
  const d = q.data;
  if (!d || !communityVideoAskNeeded(d)) return null;
  const first = name.split(" ")[0] ?? name;
  const answer = (granted: boolean) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    set.mutate(
      // The wording version this build shows: a yes to words the server has since changed is
      // refused (the Consent Centre's rule), never stamped with newer words unseen.
      {
        athleteId,
        kind: "community_video",
        granted,
        shownTextVersion: consentTextVersion("community_video"),
      },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: granted
              ? t("mobile.safety.consents.given")
              : t("mobile.safety.consents.turnedOff"),
          });
        },
        onError: (e) => {
          if (stableErrorCode(e) === "safety_consent_wording_changed") void q.refetch();
          toastFailure(toast, t("mobile.safety.common.couldntSave"), e);
        },
      },
    );
  };
  return (
    <Callout
      tone="info"
      icon={Video}
      title={tn("mobile.community.videoConsent.askTitle")}
      testID={`community.videoConsent.ask.${athleteId}`}
    >
      <View className="gap-3">
        <Text className="font-body text-sm text-foreground">
          {tn("mobile.community.videoConsent.askBody", { first })}
        </Text>
        <Text className="font-body text-sm text-muted">
          {tn("mobile.community.videoConsent.description")}
        </Text>
        <View className="flex-row gap-2">
          <BusyButton
            busy={set.isPending}
            testID="community.videoConsent.allow"
            variant="primary"
            size="sm"
            onPress={() => answer(true)}
            accessibilityLabel={t("mobile.community.videoConsent.allowA11y", { first })}
          >
            <Button.Label className="font-body-semibold">
              {tn("mobile.community.videoConsent.allow")}
            </Button.Label>
          </BusyButton>
          <BusyButton
            busy={set.isPending}
            testID="community.videoConsent.decline"
            variant="secondary"
            size="sm"
            onPress={() => answer(false)}
            accessibilityLabel={t("mobile.community.videoConsent.declineA11y", { first })}
          >
            <Button.Label className="font-body-semibold">
              {tn("mobile.community.videoConsent.decline")}
            </Button.Label>
          </BusyButton>
        </View>
      </View>
    </Callout>
  );
}
