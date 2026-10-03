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

/** One pickup code, big and readable, with its expiry countdown, share and cancel. A formSheet. */
export default function PickupCodeSheet() {
  const { athleteId, code } = useLocalSearchParams<{ athleteId: Id<"athlete">; code: string }>();
  const q = usePickupOverview(athleteId);
  const cancel = useCancelPickupCode();
  const { toast } = useToast();
  const now = useNow(1_000);
  const c = q.data?.codes.find((x) => x.code === code);

  if (!q.data) return <ListSkeleton rows={2} />;
  if (!c)
    return (
      <View className="flex-1 items-center justify-center gap-2 px-6">
        <Title>Code not found</Title>
        <Text className="text-center font-body text-muted">It may have been cancelled.</Text>
      </View>
    );

  const first = q.data.athleteName.split(" ")[0] ?? q.data.athleteName;
  const left = countdown(c.expiresAt, now);
  const live = c.state === "live" && !!left;
  const who = c.forName ?? "you";

  const share = () =>
    void Share.share({
      message: `Pickup code for ${first}: ${c.code}. Show it to the coach at the gate. Valid until ${time(c.expiresAt)} today, one use only.`,
    });

  const askCancel = () =>
    Alert.alert("Cancel this code?", "It stops working at the gate straight away.", [
      { text: "Keep", style: "cancel" },
      {
        text: "Cancel code",
        style: "destructive",
        onPress: () =>
          cancel.mutate(
            { code: c.code },
            {
              onSuccess: () => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                toast.show({ variant: "success", label: "Code cancelled" });
                router.back();
              },
              onError: (e) =>
                toast.show({
                  variant: "danger",
                  label: "Couldn't cancel",
                  description: errorText(e),
                }),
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
        <Eyebrow>Pickup code · {first}</Eyebrow>
        <Text className="font-body text-sm text-muted">For {who}</Text>
      </View>

      <View
        accessible
        accessibilityLabel={`Code ${c.code.split("").join(" ")}`}
        className="w-full items-center rounded-md border border-border bg-surface px-4 py-6"
      >
        <DataNum
          className={`text-6xl leading-[72px] tracking-[10px] ${live ? "" : "line-through opacity-50"}`}
        >
          {c.code}
        </DataNum>
      </View>

      {live ? (
        // The coach can scan this instead of typing the digits. It carries the code only.
        <View
          accessible
          accessibilityLabel="QR code for the pickup code, for the coach to scan"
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
        <Pill label={CODE_STATE[c.state].label} tone={CODE_STATE[c.state].tone} />
        <Text
          accessibilityLiveRegion="polite"
          className="font-body-semibold text-base text-foreground"
        >
          {live ? `Expires in ${left}` : `Not usable · ${CODE_STATE[c.state].label.toLowerCase()}`}
        </Text>
        <Text className="text-center font-body text-sm text-muted">
          One use only. The coach scans or enters it at the gate and you're told the moment {first}{" "}
          is collected.
        </Text>
      </View>

      {live ? (
        <View className="w-full gap-3">
          <Button size="lg" onPress={share} accessibilityLabel={`Share the code with ${who}`}>
            <Icon as={Share2} size={18} color="accent-foreground" />
            <Button.Label className="font-body-semibold">Share code</Button.Label>
          </Button>
          <Button variant="danger-soft" isDisabled={cancel.isPending} onPress={askCancel}>
            <Button.Label className="font-body-semibold">Cancel code</Button.Label>
          </Button>
        </View>
      ) : null}
    </ScrollView>
  );
}
