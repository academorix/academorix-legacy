import { isApiError } from "@academorix/api";
import { useFamilyEnrollment, useRespondOffer } from "@academorix/api/react";
import { formatMoney, type OfferId } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Label, TextArea, TextField, useToast } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Pill } from "@/components/ui/pill";
import { ListSkeleton } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";
import { DataNum, Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";

/**
 * Answer a place offer (a native formSheet). Accepting places the child and issues the first
 * invoice — paying it confirms the place, so the sheet goes straight to the pay sheet.
 * Declining frees the place for the next family; a short reason is optional.
 */
export default function OfferSheet() {
  const { id } = useLocalSearchParams<{ id: OfferId }>();
  const q = useFamilyEnrollment();
  const respond = useRespondOffer();
  const { toast } = useToast();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const o = q.data?.offers.find((x) => x.id === id);

  if (q.isPending) return <ListSkeleton rows={3} />;
  if (!o)
    return (
      <View className="gap-2 px-5 pt-6">
        <Title>Offer</Title>
        <Text className="font-body text-sm text-muted">This offer is no longer available.</Text>
      </View>
    );

  const answer = async (accept: boolean) => {
    try {
      const r = await respond.mutateAsync({
        offerId: o.id as OfferId,
        accept,
        reason: accept ? undefined : reason.trim() || undefined,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (accept && r.payLink) {
        toast.show({
          variant: "success",
          label: `${o.child.firstName} has a place on ${o.teamName}`,
          description: "Pay the first invoice to confirm it.",
        });
        router.replace(`/pay/${r.payLink.invoiceId}`);
      } else {
        toast.show({ variant: "default", label: accept ? "Place accepted" : "Offer declined" });
        router.back();
      }
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: "Couldn't send your answer",
        description: isApiError(e) ? e.message : "Try again.",
      });
    }
  };

  const open = o.state === "sent" && o.can.respond;
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="gap-4 px-5 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
    >
      <View className="gap-1">
        <Title>A place for {o.child.firstName}</Title>
        <Text className="font-body text-sm text-muted">{o.teamName}</Text>
      </View>
      <Card className="gap-2">
        {o.countdown ? (
          <View className="flex-row items-baseline gap-1.5">
            <DataNum className="text-2xl">{o.countdown.label}</DataNum>
            <Text className="font-body text-sm text-muted">left to answer</Text>
          </View>
        ) : (
          <Pill
            label={o.state === "expired" ? "Expired" : "Answered"}
            tone={o.state === "expired" ? "danger" : "neutral"}
          />
        )}
        {o.countdown?.urgent ? <Pill label="Last day to answer" tone="warning" /> : null}
        <Text className="font-body text-sm text-muted">
          Answer by{" "}
          {new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(
            new Date(o.expiresAt),
          )}
          . If there's no answer by then, the place goes to the next child on the waitlist.
        </Text>
        {o.plan ? (
          <Text className="font-body text-sm text-foreground">
            Membership: {o.plan.name} · {formatMoney(o.plan.price)} + VAT. The first invoice is
            issued when you accept.
          </Text>
        ) : null}
      </Card>
      {open && !declining ? (
        <View className="gap-2">
          <Button size="lg" isDisabled={respond.isPending} onPress={() => void answer(true)}>
            {respond.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">Accept the place</Button.Label>
          </Button>
          <Button
            size="lg"
            variant="tertiary"
            isDisabled={respond.isPending}
            onPress={() => setDeclining(true)}
          >
            <Button.Label>Decline</Button.Label>
          </Button>
        </View>
      ) : null}
      {open && declining ? (
        <View className="gap-3">
          <TextField>
            <Label>Reason (optional)</Label>
            <TextArea
              value={reason}
              onChangeText={setReason}
              placeholder="Helps the academy plan"
              numberOfLines={3}
              maxLength={500}
            />
          </TextField>
          <Button
            size="lg"
            variant="danger"
            isDisabled={respond.isPending}
            onPress={() => void answer(false)}
          >
            {respond.isPending ? <ButtonSpinner /> : null}
            <Button.Label>Decline the place</Button.Label>
          </Button>
          <Button variant="ghost" onPress={() => setDeclining(false)}>
            <Button.Label>Back</Button.Label>
          </Button>
        </View>
      ) : null}
    </ScrollView>
  );
}
