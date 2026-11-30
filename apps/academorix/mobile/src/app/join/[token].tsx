import {
  useAcceptFamilyInvite,
  useDeclineFamilyInvite,
  useFamilyInvitePreview,
} from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { normalizeReferralCode } from "@academorix/domain";
import { Image } from "expo-image";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, Skeleton } from "heroui-native";
import { CircleAlert } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { acceptPlan, invitePreviewFailure } from "@/src/components/enrollment/invite-preview-model";
import { GoalDateField } from "@/src/components/goals/goal-date-field";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { savePendingReferral } from "@/src/functions/referral.function";
import { useSession } from "@/src/components/session/session";
import { useToast } from "@/src/functions/toast.function";

/**
 * A family invite opened in the app (`https://academorix.com/join/<token>`). The preview is
 * public (academy name + masked address, never a child's data). Accepting needs the account the
 * invite was made for; anyone else gets "not found" from the server. "This isn't me" revokes the
 * invite and removes the pending links made for that address. An unknown, expired or used link
 * answers not-found with no reason.
 *
 * A friend's referral link (`/join/<academy>?ref=<code>`, row 15.25) is not an invite: the code is
 * kept on the device and sent with the family's first place request.
 *
 * The look (mobile revamp B3, `MobileArrivalInvite` frames 2, 3, 4, 12): the accent tone pool, a
 * poster with the academy's name, the academy's card (its logo and the masked address), what accepting
 * does in words, one accent action. The server answers an expired invitation as "not found" with no
 * reason, so frames 12 and 15 are one drawn state that says both. Accepting records nothing about terms
 * today (the accept call carries only the idempotency key and an optional date of birth).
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
  const signedIn = status === "signedIn";
  return (
    <View className="flex-1 bg-background">
      <ToneGlow testID="join.glow" height={260} />
      <Screen className="flex-1 bg-transparent" testID="join.referral">
        <Stack.Screen options={{ title: t("mobile.join.title") }} />
        <HeroPoster
          index={0}
          testID="join.referral.poster"
          eyebrow={t("mobile.join.referral.eyebrow")}
          title={t("mobile.join.referral.heading")}
        />
        <Rise index={1}>
          <Text className="font-body text-base text-muted">{t("mobile.join.referral.body")}</Text>
        </Rise>
        <Rise index={2}>
          {signedIn ? (
            <Button
              size="lg"
              testID="join.referral.requestPlace"
              accessibilityLabel={t("mobile.join.referral.requestPlace")}
              onPress={() => router.replace("/enrollment/register")}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.join.referral.requestPlace")}
              </Button.Label>
            </Button>
          ) : (
            <Button
              size="lg"
              testID="join.referral.signIn"
              accessibilityLabel={t("mobile.join.signIn")}
              onPress={() => router.push("/sign-in")}
            >
              <Button.Label className="font-body-semibold">{t("mobile.join.signIn")}</Button.Label>
            </Button>
          )}
        </Rise>
      </Screen>
    </View>
  );
}

/** The invitation's own shape while it loads (frame 3), so nothing jumps when it arrives. */
function InviteSkeleton() {
  const { t } = useI18n();
  return (
    <View
      testID="join.loading"
      accessible
      accessibilityLabel={t("console.state.loading")}
      accessibilityLiveRegion="polite"
      className="gap-5"
    >
      <Skeleton className="h-48 w-full rounded-xl" />
      <Skeleton className="h-24 w-full rounded-lg" />
      <Skeleton className="h-12 w-full rounded-xl" />
    </View>
  );
}

function InviteScreen({ token }: { token: string }) {
  const q = useFamilyInvitePreview(token);
  const online = useIsOnline();
  const { status } = useSession();
  // An adult athlete's own invitation is confirmed with their date of birth (F14).
  const [dateOfBirth, setDateOfBirth] = useState<string | null>(null);
  const accept = useAcceptFamilyInvite();
  const decline = useDeclineFamilyInvite();
  const { t } = useI18n();
  const { toast } = useToast();
  const busy = accept.isPending || decline.isPending;
  const failed = accept.isError || decline.isError;

  // The one failure path (rule 4): the server's message as the toast text; "aborted" (the invite
  // changed meanwhile) reads as the changed-meanwhile line, and the error haptic is in it. The
  // invite answers carry no reason beyond not-found, so the server's words reveal nothing more.
  const onError = (e: unknown) => toastFailure(toast, t("mobile.join.failed"), e);
  const onAccept = (id: string, extra: { dateOfBirth?: string }) =>
    accept.mutate(
      { id, ...extra },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          router.replace("/");
        },
        onError,
      },
    );
  const onDecline = (id: string) =>
    decline.mutate({ id }, { onSuccess: () => router.replace("/"), onError });

  return (
    <View className="flex-1 bg-background">
      <ToneGlow testID="join.glow" height={260} />
      <Screen className="flex-1 bg-transparent" testID="join.screen">
        <Stack.Screen options={{ title: t("mobile.join.title") }} />
        {q.isError && invitePreviewFailure(q.error, online) === "invalid" ? (
          <Empty
            testID="join.invalid"
            illustration="team-pennant"
            title={t("mobile.join.invalid")}
            description={t("mobile.join.invalidHint")}
            // have-invite is for signed-out people; a signed-in person has nothing to retype here.
            {...(status !== "signedIn"
              ? {
                  actionLabel: t("mobile.join.tryAnother"),
                  actionTestID: "join.tryAnother",
                  onAction: () => router.replace("/have-invite"),
                }
              : {})}
          />
        ) : (
          // A timeout, a server error or no connection is not a verdict on the link: "Couldn't load
          // this invitation" with Try again (F13).
          <QueryState
            query={q}
            skeleton={<InviteSkeleton />}
            title={t("mobile.queryState.title.invite")}
          >
            {(inv) => {
              const plan = acceptPlan(inv.kind, dateOfBirth);
              return (
                <>
                  <HeroPoster
                    index={0}
                    testID="join.poster"
                    eyebrow={t(
                      inv.kind === "athlete_self"
                        ? "mobile.join.kind.athlete"
                        : "mobile.join.kind.guardian",
                    )}
                    title={t("mobile.join.heading", { academy: inv.academyName })}
                  />

                  <Rise index={1}>
                    <View
                      testID="join.card"
                      className="flex-row items-center gap-4 rounded-lg border border-border bg-surface p-4"
                    >
                      {inv.academyLogoUrl ? (
                        <Image
                          source={{ uri: inv.academyLogoUrl }}
                          contentFit="contain"
                          accessible
                          accessibilityLabel={t("mobile.join.logo", { academy: inv.academyName })}
                          style={{ width: 56, height: 56, borderRadius: 12 }}
                        />
                      ) : null}
                      <View className="min-w-0 flex-1 gap-1">
                        <Text className="font-body-semibold text-base text-foreground">
                          {inv.academyName}
                        </Text>
                        <Text className="font-body text-sm text-muted">
                          {t("mobile.join.for", { email: inv.maskedEmail })}
                        </Text>
                      </View>
                    </View>
                  </Rise>

                  <Rise index={2}>
                    <Text className="font-body text-base text-muted">
                      {t(
                        inv.kind === "athlete_self"
                          ? "mobile.join.explain.athlete"
                          : "mobile.join.explain.guardian",
                        { academy: inv.academyName },
                      )}
                    </Text>
                  </Rise>

                  <Rise index={3} className="gap-3">
                    {status === "signedIn" ? (
                      <>
                        {plan.needsDateOfBirth ? (
                          <DateOfBirthField value={dateOfBirth} onChange={setDateOfBirth} />
                        ) : null}
                        <Button
                          size="lg"
                          testID="join.accept"
                          accessibilityLabel={t("mobile.join.accept")}
                          isDisabled={busy || !plan.canAccept}
                          onPress={() => onAccept(inv.inviteId, plan.extra)}
                        >
                          {accept.isPending ? <ButtonSpinner /> : null}
                          <Button.Label className="font-body-semibold">
                            {t("mobile.join.accept")}
                          </Button.Label>
                        </Button>
                        <Button
                          size="lg"
                          variant="secondary"
                          testID="join.notMe"
                          accessibilityLabel={t("mobile.join.notMe")}
                          isDisabled={busy}
                          onPress={() => onDecline(inv.inviteId)}
                        >
                          <Button.Label className="font-body-semibold">
                            {t("mobile.join.notMe")}
                          </Button.Label>
                        </Button>
                      </>
                    ) : (
                      <>
                        <Text className="font-body text-sm text-muted">
                          {t("mobile.join.signInFirst")}
                        </Text>
                        <Button
                          size="lg"
                          testID="join.signIn"
                          accessibilityLabel={t("mobile.join.signIn")}
                          onPress={() => router.push("/sign-in")}
                        >
                          <Button.Label className="font-body-semibold">
                            {t("mobile.join.signIn")}
                          </Button.Label>
                        </Button>
                      </>
                    )}
                  </Rise>

                  {failed ? (
                    <View
                      testID="join.failed"
                      accessibilityLiveRegion="polite"
                      className="flex-row items-start gap-2"
                    >
                      <Icon as={CircleAlert} size={18} color="danger" />
                      <Text className="flex-1 font-body text-sm text-danger">
                        {t(
                          plan.needsDateOfBirth && accept.isError
                            ? "mobile.join.dobFailed"
                            : "mobile.join.failed",
                        )}
                      </Text>
                    </View>
                  ) : null}
                </>
              );
            }}
          </QueryState>
        )}
      </Screen>
    </View>
  );
}

/** Today as YYYY-MM-DD in the device's calendar (never `toISOString`, which can shift a day). */
function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The date of birth an athlete's own invitation asks for: empty until chosen, then the calendar. */
function DateOfBirthField({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (isoDate: string) => void;
}) {
  const { t } = useI18n();
  // The calendar opens at a neutral start, but nothing is an answer until the person picks a date:
  // the start is never sent as their date of birth and never enables Accept.
  const [open, setOpen] = useState(false);
  return (
    <View testID="join.dob" className="gap-2">
      <Text className="font-body text-sm text-muted">{t("mobile.join.dob.hint")}</Text>
      {!open && value === null ? (
        <Button
          variant="secondary"
          testID="join.dob.choose"
          accessibilityLabel={t("mobile.join.dob.chooseA11y")}
          onPress={() => setOpen(true)}
        >
          <Button.Label className="font-body-semibold">{t("mobile.join.dob.choose")}</Button.Label>
        </Button>
      ) : (
        <GoalDateField
          label={t("mobile.join.dob.label")}
          value={value ?? calendarStart()}
          onChange={onChange}
          maximumDate={today()}
        />
      )}
    </View>
  );
}

/** Where the calendar opens before a pick: thirty years back, a start and never an answer. */
function calendarStart(): string {
  return `${new Date().getFullYear() - 30}-01-01`;
}
