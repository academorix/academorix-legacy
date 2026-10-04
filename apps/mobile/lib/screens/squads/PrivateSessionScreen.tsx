/**
 * Private session booking screen for athletes/families.
 * Shows coach availability, pricing, and make-up credit option.
 */
import React, { useState } from "react";
import { View, Text, ScrollView, Pressable, Alert } from "react-native";
import { Card, Button, Chip, Separator, Switch } from "heroui-native";
import { useQuery, useMutation } from "@tanstack/react-query";
import { format } from "date-fns";
import { sport, type Id, formatMoney } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { useApi, useTeam } from "@academorix/api/react";
import { useI18n } from "@/lib/i18n";
import { router } from "expo-router";

interface PrivateSessionBookingScreenProps {
  route: { params: { teamId: string; athleteId?: string } };
}

export function PrivateSessionBookingScreen({ route }: PrivateSessionBookingScreenProps) {
  const { teamId, athleteId } = route.params;
  const api = useApi();
  const { t } = useI18n();

  const [selectedDuration, setSelectedDuration] = useState<number>(60);
  const [useMakeUpCredit, setUseMakeUpCredit] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const { data: team } = useTeam(teamId as Id<"team">);

  const sportConfig = sport(team?.team?.sportKey ?? "football");

  const handleBook = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      t("mobile.squads.privateSession.alertTitle"),
      t("mobile.squads.privateSession.alertBody"),
      [{ text: t("common.ok") }],
    );
  };

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="p-4 gap-6">
      {/* Header */}
      <Text className="text-2xl font-heading-bold text-foreground">
        {t("mobile.squads.privateSession.title")}
      </Text>

      {/* Session type */}
      <Card className="p-6 bg-card">
        <Text className="text-lg font-heading-semibold text-foreground mb-3">
          {t("mobile.squads.privateSession.sessionType")}
        </Text>
        <View className="flex-row gap-2">
          {[60, 90, 120].map((mins) => (
            <Chip
              key={mins}
              variant={selectedDuration === mins ? "solid" : "bordered"}
              onPress={() => setSelectedDuration(mins)}
            >
              {t("mobile.squads.privateSession.durationMin", { n: mins })}
            </Chip>
          ))}
        </View>
        <Text className="text-sm text-muted mt-4">
          {t("mobile.squads.privateSession.pricingNote")}
        </Text>
      </Card>

      {/* Calendar placeholder */}
      <Card className="p-6 bg-card">
        <Text className="text-lg font-heading-semibold text-foreground mb-3">
          {t("mobile.squads.privateSession.selectDate")}
        </Text>
        <Text className="text-sm text-muted">{t("mobile.squads.privateSession.calendarNote")}</Text>
      </Card>

      {/* Make-up credit option */}
      <Card className="p-6 bg-card">
        <View className="flex-row items-center justify-between">
          <View className="flex-1">
            <Text className="text-base font-semibold text-foreground">
              {t("mobile.squads.privateSession.useCredit")}
            </Text>
            <Text className="text-sm text-muted">
              {t("mobile.squads.privateSession.creditNote")}
            </Text>
          </View>
          <Switch isSelected={useMakeUpCredit} onValueChange={setUseMakeUpCredit} />
        </View>
      </Card>

      {/* Book button */}
      <Button size="lg" onPress={handleBook}>
        {t("mobile.squads.privateSession.book")}
      </Button>
    </ScrollView>
  );
}
