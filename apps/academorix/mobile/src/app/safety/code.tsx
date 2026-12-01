import { useCancelPickupCode, usePickupOverview } from "@academorix/api/react";
import { pickupQrPayload, type Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router, useLocalSearchParams } from "expo-router";
import { Button, useThemeColor } from "heroui-native";
import { Share2 } from "lucide-react-native";
import { Alert, ScrollView, Share, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { useToast } from "@/src/functions/toast.function";
import { useNow } from "@/src/components/coach/use-now";
import { toastFailure } from "@/src/components/commerce/feedback";
import { CODE_STATE, countdown } from "@/src/components/safety/labels";
import { CodeDisplay } from "@/src/components/ui/code-field";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { QueryPending } from "@/src/components/ui/screen";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { Eyebrow } from "@/src/components/ui/typography";
import { time } from "@/src/functions/format.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useI18n } from "@/src/components/i18n/i18n";

/** One pickup code, big and readable, with its expiry countdown, share and cancel. A formSheet. */
export default function PickupCodeSheet() {
  const { t } = useI18n();
  const { athleteId, code } = useLocalSearchParams<{ athleteId: Id<"athlete">; code: string }>();
  const q = usePickupOverview(athleteId);
  const cancel = useCancelPickupCode();
  const { toast } = useToast();
  const now = useNow(1_000);
  const c = q.data?.codes.find((x) => x.code === code);

  if (!q.data)
    return <QueryPending query={q} rows={2} title={t("mobile.queryState.title.pickup")} />;
  if (!c)
    return (
      <Empty
        calm
        illustration="security"
        testID="pickupCode.notFound"
        title={t("mobile.safety.code.notFound")}
        description={t("mobile.safety.code.notFoundHint")}
      />
    );

  const first = q.data.athleteName.split(" ")[0] ?? q.data.athleteName;
  const left = countdown(t, c.expiresAt, now);
  const live = c.state === "live" && !!left;
  const who = c.forName ?? t("mobile.safety.code.you");

  const share = () =>
    void Share.share({
      message: t("mobile.safety.code.shareMessage", {
        name: first,
        code: c.code,
        time: time(c.expiresAt),
      }),
    });

  const askCancel = () =>
    Alert.alert(t("mobile.safety.code.cancelTitle"), t("mobile.safety.code.cancelBody"), [
      { text: t("mobile.ui.reason.keep"), style: "cancel" },
      {
        text: t("mobile.safety.code.cancelCode"),
        style: "destructive",
        onPress: () =>
          cancel.mutate(
            { code: c.code },
            {
              onSuccess: () => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                toast.show({ variant: "success", label: t("mobile.safety.code.cancelled") });
                router.back();
              },
              onError: (e) => toastFailure(toast, t("mobile.safety.code.cancelFailed"), e),
            },
          ),
      },
    ]);

  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="items-center gap-6 px-5 pb-10 pt-8"
    >
      <View className="items-center gap-1">
        <Eyebrow>{t("mobile.safety.code.eyebrow", { name: first })}</Eyebrow>
        <Text className="font-body text-sm text-muted">
          {t("mobile.safety.code.forWho", { who })}
        </Text>
      </View>

      {/* The one shown code: calm, so its characters are there at once. A code that no longer works
          is dimmed and the state word under it says why (never colour alone). */}
      <View
        className={`w-full items-center rounded-md border border-border bg-surface px-4 py-6 ${live ? "" : "opacity-50"}`}
      >
        <CodeDisplay
          calm
          testID="pickupCode.value"
          code={c.code}
          label={t("mobile.safety.verify.codeLabel")}
        />
      </View>

      {live ? (
        // The coach can scan this instead of typing the digits. It carries the code only.
        <View
          accessible
          accessibilityLabel={t("mobile.safety.code.qrA11y")}
          className="rounded-md bg-white p-4"
        >
          <QRCode
            value={pickupQrPayload(c.code)}
            size={184}
            color="#000000"
            backgroundColor="#FFFFFF"
            ecl="M"
          />
        </View>
      ) : null}

      <View className="items-center gap-2">
        {c.state === "used" ? <UsedTick label={t(CODE_STATE.used.labelKey)} /> : null}
        <Pill label={t(CODE_STATE[c.state].labelKey)} tone={CODE_STATE[c.state].tone} />
        <Text
          accessibilityLiveRegion="polite"
          className="font-body-semibold text-base text-foreground"
        >
          {live
            ? t("mobile.safety.code.expiresIn", { left })
            : t("mobile.safety.code.notUsable", {
                state: t(CODE_STATE[c.state].labelKey).toLowerCase(),
              })}
        </Text>
        <Text className="text-center font-body text-sm text-muted">
          {t("mobile.safety.code.oneUse", { name: first })}
        </Text>
      </View>

      {live ? (
        <View className="w-full gap-3">
          <Button
            testID="pickupCode.share"
            size="lg"
            onPress={share}
            accessibilityLabel={t("mobile.safety.code.shareA11y", { who })}
          >
            <Icon as={Share2} size={18} color="accent-foreground" />
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.code.shareCode")}
            </Button.Label>
          </Button>
          <Button
            testID="pickupCode.cancel"
            variant="danger-soft"
            isDisabled={cancel.isPending}
            onPress={askCancel}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.code.cancelCode")}
            </Button.Label>
          </Button>
        </View>
      ) : null}
    </ScrollView>
  );
}

/** A spent code's tick is in the muted colour: it reads "done", not the accent "verified". */
function UsedTick({ label }: { label: string }) {
  const ink = useThemeColor("muted");
  return <SuccessTick size={48} color={ink} label={label} testID="pickupCode.used" />;
}
