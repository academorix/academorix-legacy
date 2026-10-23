import {
  useAcceptFamilyInvite,
  useDeclineFamilyInvite,
  useFamilyInvitePreview,
} from "@academorix/api/react";
import * as Haptics from "@/lib/haptics";
import { normalizeReferralCode } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useEffect } from "react";
import { Text } from "react-native";

import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";
import { savePendingReferral } from "@/lib/referral";
import { useSession } from "@/lib/session";

/**
 * A family invite opened in the app (`https://academorix.com/join/<token>`). The preview is
 * public (academy name + masked address, never a child's data). Accepting needs the account the
 * invite was made for; anyone else gets "not found" from the server. "This isn't me" revokes the
 * invite and removes the pending links made for that address. An unknown, expired or used link
 * answers not-found with no reason.
 *
 * A friend's referral link (`/join/<academy>?ref=<code>`, row 15.25) is not an invite: the code is
 * kept on the device and sent with the family's first place request.
 */
export default function JoinScreen() {
  const { token, ref } = useLocalSearchParams<{ token: string; ref?: string }>();
  // A malformed `?ref=` (hand-typed deep link) falls back to the plain invite screen.
  const code = normalizeReferralCode(ref);
  if (code) return <ReferralWelcome code={code} />;
  return <InviteScreen token={token} />;
}

function ReferralWelcome({ code }: { code: string }) {
  const { status } = useSession();
  const { t } = useI18n();
  useEffect(() => void savePendingReferral(code), [code]);
  return (
    <Screen>
      <Stack.Screen options={{ title: t("mobile.join.title") }} />
      <Text accessibilityRole="header" className="font-heading text-2xl text-foreground">
        {t("mobile.join.referral.heading")}
      </Text>
      <Text className="font-body text-base text-muted">{t("mobile.join.referral.body")}</Text>
      {status === "signedIn" ? (
        <Button onPress={() => router.replace("/enrollment/register")}>
          <Button.Label>{t("mobile.join.referral.requestPlace")}</Button.Label>
        </Button>
      ) : (
        <Button onPress={() => router.push("/sign-in")}>
          <Button.Label>{t("mobile.join.signIn")}</Button.Label>
        </Button>
      )}
    </Screen>
  );
}

function InviteScreen({ token }: { token: string }) {
  const q = useFamilyInvitePreview(token);
  const { status } = useSession();
  const accept = useAcceptFamilyInvite();
  const decline = useDeclineFamilyInvite();
  const { t } = useI18n();
  const busy = accept.isPending || decline.isPending;
  const failed = accept.isError || decline.isError;

  const onAccept = (id: string) =>
    accept.mutate(
      { id },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          router.replace("/");
        },
      },
    );
  const onDecline = (id: string) =>
    decline.mutate({ id }, { onSuccess: () => router.replace("/") });

  return (
    <Screen>
      <Stack.Screen options={{ title: t("mobile.join.title") }} />
      {q.isError ? (
        <Empty illustration="team-pennant" title={t("mobile.join.invalid")} />
      ) : (
        <QueryState query={q}>
          {(inv) => (
            <>
              <Text accessibilityRole="header" className="font-heading text-2xl text-foreground">
                {t("mobile.join.heading", { academy: inv.academyName })}
              </Text>
              <Text className="font-body text-base text-muted">
                {t("mobile.join.for", { email: inv.maskedEmail })}
              </Text>
              {status === "signedIn" ? (
                <>
                  <Button isDisabled={busy} onPress={() => onAccept(inv.inviteId)}>
                    <Button.Label>{t("mobile.join.accept")}</Button.Label>
                  </Button>
                  <Button
                    variant="secondary"
                    isDisabled={busy}
                    onPress={() => onDecline(inv.inviteId)}
                  >
                    <Button.Label>{t("mobile.join.notMe")}</Button.Label>
                  </Button>
                </>
              ) : (
                <>
                  <Text className="font-body text-sm text-muted">
                    {t("mobile.join.signInFirst")}
                  </Text>
                  <Button onPress={() => router.push("/sign-in")}>
                    <Button.Label>{t("mobile.join.signIn")}</Button.Label>
                  </Button>
                </>
              )}
              {failed ? (
                <Text accessibilityLiveRegion="polite" className="font-body text-sm text-danger">
                  {t("mobile.join.failed")}
                </Text>
              ) : null}
            </>
          )}
        </QueryState>
      )}
    </Screen>
  );
}
