import { useCancelPickupCode, usePickupOverview } from "@academorix/api/react";
import { pickupQrPayload, type Id } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, useToast } from "heroui-native";
import { Share2 } from "lucide-react-native";
import { Alert, ScrollView, Share, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { useNow } from "@/components/coach/use-now";
import { CODE_STATE, countdown, errorText } from "@/components/safety/labels";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { ListSkeleton } from "@/components/ui/screen";
import { DataNum, Eyebrow, Title } from "@/components/ui/typography";
import { time } from "@/lib/format";
import { verticalScrollProps } from "@/lib/scroll";
import { useI18n } from "@/lib/i18n";

/** One pickup code, big and readable, with its expiry countdown, share and cancel. A formSheet. */
export default function PickupCodeSheet() {
  const { t } = useI18n();
  // The 6 digits come only with the issuing response (`code` param); the overview lists codes by
  // id with a mask, so the sheet finds the code by id and shows digits + QR only when it has them.
  const { athleteId, codeId, code } = useLocalSearchParams<{
    athleteId: Id<"athlete">;
    codeId?: string;
    code?: string;
  }>();
  const q = usePickupOverview(athleteId);
  const cancel = useCancelPickupCode();
  const { toast } = useToast();
  const now = useNow(1_000);
  const c = q.data?.codes.find((x) => (codeId ? x.codeId === codeId : x.code === code));
  const digits = code && /^\d+$/.test(code) ? code : null;

  if (!q.data) return <ListSkeleton rows={2} />;
  if (!c)
    return (
      <View className="flex-1 items-center justify-center gap-2 px-6">
        <Title>{t("mobile.safety.code.notFound")}</Title>
        <Text className="text-center font-body text-muted">
          {t("mobile.safety.code.notFoundHint")}
        </Text>
      </View>
    );

  const first = q.data.athleteName.split(" ")[0] ?? q.data.athleteName;
  const left = countdown(t, c.expiresAt, now);
  const live = c.state === "live" && !!left;
  const who = c.forName ?? t("mobile.safety.code.you");

  const share = () =>
    void Share.share({
      message: t("mobile.safety.code.shareMessage", {
        name: first,
        code: digits ?? c.code, // share is offered only with digits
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
          cancel.mutate(c.codeId ? { codeId: c.codeId } : { code: digits ?? c.code }, {
            onSuccess: () => {
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              toast.show({ variant: "success", label: t("mobile.safety.code.cancelled") });
              router.back();
            },
            onError: (e) =>
              toast.show({
                variant: "danger",
                label: t("mobile.safety.code.cancelFailed"),
                description: errorText(t, e),
              }),
          }),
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

      <View
        accessible
        accessibilityLabel={t("mobile.safety.code.codeA11y", {
          digits: (digits ?? c.code).split("").join(" "),
        })}
        className="w-full items-center rounded-md border border-border bg-surface px-4 py-6"
      >
        <DataNum
          className={`text-6xl leading-[72px] tracking-[10px] ${live ? "" : "line-through opacity-50"}`}
        >
          {digits ?? c.code}
        </DataNum>
      </View>

      {live && digits ? (
        // The coach can scan this instead of typing the digits. It carries the code only.
        <View
          accessible
          accessibilityLabel={t("mobile.safety.code.qrA11y")}
          className="rounded-md bg-white p-4"
        >
          <QRCode
            value={pickupQrPayload(digits)}
            size={184}
            color="#000000"
            backgroundColor="#FFFFFF"
            ecl="M"
          />
        </View>
      ) : null}

      <View className="items-center gap-2">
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
          {digits ? (
            <Button
              size="lg"
              onPress={share}
              accessibilityLabel={t("mobile.safety.code.shareA11y", { who })}
            >
              <Icon as={Share2} size={18} color="accent-foreground" />
              <Button.Label className="font-body-semibold">
                {t("mobile.safety.code.shareCode")}
              </Button.Label>
            </Button>
          ) : null}
          <Button variant="danger-soft" isDisabled={cancel.isPending} onPress={askCancel}>
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.code.cancelCode")}
            </Button.Label>
          </Button>
        </View>
      ) : null}
    </ScrollView>
  );
}
