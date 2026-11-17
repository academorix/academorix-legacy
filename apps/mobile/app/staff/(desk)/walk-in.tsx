import { useWalkInLookup } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { Description, Input, Label, Skeleton, TextField } from "heroui-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { DeskWalkInMatch } from "@/components/front-desk/desk-walk-in-match";
import { Empty } from "@/components/ui/empty";
import { Rise } from "@/components/ui/rise";
import { ToneGlow } from "@/components/ui/tone-glow";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useSharedDesk } from "@/lib/shared-desk";
import { deskActionAllowed } from "@/lib/shared-desk-policy";

/*
 * Walk-in lookup (spec 054 wave 2; board MobileStaffDesk frame 5): a family or athlete at the desk
 * without a booking. Type the last 4 or more digits of a phone number, or a name; each match offers
 * what the desk can do next (check the athlete in on today's session through the offline queue, or
 * take a payment). A tone pool sits behind the search field; the matches rise in as they arrive.
 */
export default function WalkInScreen() {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const lookup = useWalkInLookup(q);
  const policy = useSharedDesk();
  const reception = useCan("reception.checkin");
  const allowed = reception && deskActionAllowed(policy, "checkIn");
  if (!allowed)
    return (
      <View className="flex-1 bg-background">
        <Empty
          illustration="primer-kiosk"
          testID="desk.walkIn.noAccess"
          title={t("mobile.frontDesk.noAccessTitle")}
          description={t("mobile.frontDesk.noAccessDescription")}
        />
      </View>
    );
  const typed = q.trim().length >= 2;
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-background"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-4 px-5 pb-10 pt-4"
        keyboardShouldPersistTaps="handled"
      >
        <ToneGlow testID="desk.walkIn.glow" height={240} />
        <Rise index={0}>
          <TextField>
            <Label>{t("mobile.desk.walkIn.label")}</Label>
            <Input
              testID="desk.walkIn.input"
              value={q}
              onChangeText={setQ}
              autoFocus
              autoCorrect={false}
              returnKeyType="search"
              placeholder={t("mobile.desk.walkIn.placeholder")}
              accessibilityLabel={t("mobile.desk.walkIn.label")}
              className="font-body text-lg"
              style={{ minHeight: 52 }}
            />
            <Description>{t("mobile.desk.walkIn.hint")}</Description>
          </TextField>
        </Rise>
        {!typed ? (
          <Empty compact pictogram="athlete" title={t("mobile.desk.walkIn.start")} />
        ) : lookup.isError ? (
          <Text accessibilityRole="alert" className="font-body text-sm text-danger">
            {t("mobile.desk.walkIn.error")}
          </Text>
        ) : lookup.isPending ? (
          <View className="gap-3" testID="desk.walkIn.loading">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-20 rounded-lg" />
            ))}
          </View>
        ) : lookup.data && lookup.data.length === 0 ? (
          <Empty compact pictogram="athlete" title={t("mobile.desk.walkIn.none")} />
        ) : (
          <View className="gap-3" testID="desk.walkIn.results">
            {(lookup.data ?? []).map((m, i) => (
              <Rise key={`${m.kind}:${m.id}`} index={Math.min(i, 4)}>
                <DeskWalkInMatch m={m} />
              </Rise>
            ))}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
