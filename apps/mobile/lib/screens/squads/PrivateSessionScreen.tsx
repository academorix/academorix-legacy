/**
 * Private session booking screen for athletes/families.
 * Shows coach availability, pricing, and make-up credit option.
 */
import React, { useState } from "react";
import { View, Text, ScrollView, Pressable, Alert } from "react-native";
import { Card, Button, Chip, Separator, Switch } from "heroui-native";
import { useQuery, useMutation } from "@tanstack/react-query";
import { format } from "date-fns";
import { sport, type Id,formatMoney } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { useApi, useTeam } from "@academorix/api/react";
import { router } from "expo-router";

interface PrivateSessionBookingScreenProps {
  route: { params: { teamId: string; athleteId?: string } };
}

export function PrivateSessionBookingScreen({ route }: PrivateSessionBookingScreenProps) {
  const { teamId, athleteId } = route.params;
  const api = useApi();

  const [selectedDuration, setSelectedDuration] = useState<number>(60);
  const [useMakeUpCredit, setUseMakeUpCredit] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const { data: team } = useTeam(teamId as Id<"team">);

  const sportConfig = sport(team?.team?.sportKey ?? "football");

  const handleBook = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      "Private Sessions",
      "Private session booking requires calendar integration and payment processing features.",
      [{ text: "OK" }]
    );
  };

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="p-4 gap-6">
      {/* Header */}
      <Text className="text-2xl font-heading-bold text-foreground">Book Private Session</Text>

      {/* Session type */}
      <Card className="p-6 bg-card">
        <Text className="text-lg font-heading-semibold text-foreground mb-3">Session Type</Text>
        <View className="flex-row gap-2">
          {[60, 90, 120].map((mins) => (
            <Chip
              key={mins}
              variant={selectedDuration === mins ? "solid" : "bordered"}
              onPress={() => setSelectedDuration(mins)}
            >
              {mins} min
            </Chip>
          ))}
        </View>
        <Text className="text-sm text-muted mt-4">
          Pricing and availability require payment integration.
        </Text>
      </Card>

      {/* Calendar placeholder */}
      <Card className="p-6 bg-card">
        <Text className="text-lg font-heading-semibold text-foreground mb-3">Select Date</Text>
        <Text className="text-sm text-muted">
          Calendar selection requires date picker component integration.
        </Text>
      </Card>

      {/* Make-up credit option */}
      <Card className="p-6 bg-card">
        <View className="flex-row items-center justify-between">
          <View className="flex-1">
            <Text className="text-base font-semibold text-foreground">Use Make-up Credit</Text>
            <Text className="text-sm text-muted">Credit system requires billing integration</Text>
          </View>
          <Switch
            isSelected={useMakeUpCredit}
            onValueChange={setUseMakeUpCredit}
          />
        </View>
      </Card>

      {/* Book button */}
      <Button size="lg" onPress={handleBook}>
        Book Session
      </Button>
    </ScrollView>
  );
}
