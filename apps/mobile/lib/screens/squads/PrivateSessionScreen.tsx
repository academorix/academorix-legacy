/**
 * Private session booking screen for athletes/families.
 * Shows coach availability, pricing, and make-up credit option.
 */
import React, { useState } from "react";
import { View, Text, ScrollView, Pressable, Alert } from "react-native";
import {
  Card,
  Button,
  Avatar,
  Divider,
  Chip,
  Modal,
  Switch,
} from "heroui-native";
import { useQuery, useMutation } from "@tanstack/react-query";
import { format } from "date-fns";
import { sport } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { useApi } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router } from "expo-router";

interface PrivateSessionBookingScreenProps {
  route: { params: { teamId: string; athleteId?: string } };
}

export function PrivateSessionBookingScreen({ route }: PrivateSessionBookingScreenProps) {
  const { teamId, athleteId } = route.params;
  const api = useApi();

  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [selectedCoach, setSelectedCoach] = useState<Id<"staff"> | null>(null);
  const [selectedDuration, setSelectedDuration] = useState<number>(60);
  const [useMakeUpCredit, setUseMakeUpCredit] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const { data: team } = useQuery({
    queryKey: ["team", teamId],
    queryFn: () => api.getTeam(teamId as Id<"team">),
  });

  const { data: pricing } = useQuery({
    queryKey: ["private-session-pricing", team?.sportKey],
    enabled: !!team?.sportKey,
    queryFn: () => api.getPrivateSessionPricing(team.sportKey!),
  });

  const { data: availability } = useQuery({
    queryKey: ["coach-availability", selectedDate, teamId],
    enabled: !!selectedDate,
    queryFn: () => api.getCoachAvailability(teamId, format(selectedDate!, "yyyy-MM-dd")),
  });

  const { data: credits } = useQuery({
    queryKey: ["make-up-credits", athleteId],
    enabled: !!athleteId,
    queryFn: () => api.getMakeUpCredits(athleteId as Id<"athlete">),
  });

  const bookSession = useMutation({
    mutationFn: () =>
      api.bookPrivateSession({
        teamId: teamId as Id<"team">,
        athleteIds: athleteId ? [athleteId as Id<"athlete">] : [],
        coachStaffId: selectedCoach!,
        resourceId: null,
        startsAt:
          selectedDate && selectedTime
            ? `${format(selectedDate, "yyyy-MM-dd")}T${selectedTime}:00Z`
            : "",
        endsAt:
          selectedDate && selectedTime
            ? `${format(selectedDate, "yyyy-MM-dd")}T${String(parseInt(selectedTime.split(":")[0]) + selectedDuration / 60).padStart(2, "0")}:${selectedTime.split(":")[1]}:00Z`
            : "",
        notes: null,
        type: useMakeUpCredit ? "make_up" : "1on1",
        creditGrantId: useMakeUpCredit ? credits?.[0]?.id : null,
      }),
    onSuccess: () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setShowConfirmModal(false);
      router.back();
    },
    onError: (error) => {
      Alert.alert("Booking Failed", error.message);
    },
  });

  const sportConfig = sport(team?.sportKey);

  const selectedPricing = pricing?.find((p: any) => p.durationMinutes === selectedDuration);
  const availableCredits = credits?.filter((c: any) => !c.usedAt && new Date(c.expiresAt) > new Date());

  const canBook =
    selectedDate &&
    selectedTime &&
    selectedCoach &&
    (useMakeUpCredit ? availableCredits && availableCredits.length > 0 : true);

  const handleBook = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setShowConfirmModal(true);
  };

  const confirmBooking = () => {
    bookSession.mutate();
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
        {selectedPricing && (
          <Text className="text-2xl font-heading-bold text-accent mt-3">
            {formatMoney(selectedPricing.priceMinorUnits, selectedPricing.currency)}
          </Text>
        )}
      </Card>

      {/* Date picker */}
      <Card className="p-6 bg-card">
        <Text className="text-lg font-heading-semibold text-foreground mb-3">Select Date</Text>
        <Calendar
          value={selectedDate}
          onChange={setSelectedDate}
          minDate={new Date()}
          maxDate={new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)}
        />
      </Card>

      {/* Coach availability */}
      {selectedDate && availability && (
        <Card className="p-6 bg-card">
          <Text className="text-lg font-heading-semibold text-foreground mb-3">
            Available Coaches
          </Text>
          {availability.map((slot: any) => (
            <Pressable
              key={slot.coachStaffId}
              onPress={() => setSelectedCoach(slot.coachStaffId)}
              className={`flex-row items-center gap-3 p-3 rounded-lg mb-2 ${
                selectedCoach === slot.coachStaffId ? "bg-accent/10" : "bg-muted/10"
              }`}
            >
              <Avatar size="md" name={slot.coachName} />
              <View className="flex-1">
                <Text className="text-base font-semibold text-foreground">{slot.coachName}</Text>
                <Text className="text-sm text-muted">
                  {slot.startLocal} – {slot.endLocal}
                </Text>
              </View>
              {!slot.booked && selectedCoach === slot.coachStaffId && (
                <Chip size="sm" color="success">
                  Selected
                </Chip>
              )}
              {slot.booked && (
                <Chip size="sm" color="default">
                  Booked
                </Chip>
              )}
            </Pressable>
          ))}
        </Card>
      )}

      {/* Time picker */}
      {selectedCoach && (
        <Card className="p-6 bg-card">
          <Text className="text-lg font-heading-semibold text-foreground mb-3">Select Time</Text>
          <TimePicker value={selectedTime} onChange={setSelectedTime} minuteInterval={15} />
        </Card>
      )}

      {/* Make-up credit option */}
      {availableCredits && availableCredits.length > 0 && (
        <Card className="p-6 bg-card">
          <View className="flex-row items-center justify-between">
            <View className="flex-1">
              <Text className="text-base font-semibold text-foreground">Use Make-up Credit</Text>
              <Text className="text-sm text-muted">
                {availableCredits.length} credit{availableCredits.length > 1 ? "s" : ""} available
              </Text>
            </View>
            <Switch value={useMakeUpCredit} onValueChange={setUseMakeUpCredit} />
          </View>
          {useMakeUpCredit && (
            <>
              <Divider className="my-3" />
              <Text className="text-sm text-muted">
                This session will use a make-up credit instead of charging.
              </Text>
            </>
          )}
        </Card>
      )}

      {/* Book button */}
      <Button size="lg" color="primary" isDisabled={!canBook} onPress={handleBook}>
        Book Session
      </Button>

      {/* Confirmation modal */}
      <Modal isOpen={showConfirmModal} onClose={() => setShowConfirmModal(false)}>
        <Modal.Content>
          <Modal.Header>
            <Text className="text-xl font-heading-semibold">Confirm Booking</Text>
          </Modal.Header>
          <Modal.Body>
            <Text className="text-foreground">
              {selectedPricing && !useMakeUpCredit ? (
                <>
                  You'll be charged{" "}
                  {formatMoney(selectedPricing.priceMinorUnits, selectedPricing.currency)} for this
                  private session.
                </>
              ) : (
                <>This session will use a make-up credit. No charge will be applied.</>
              )}
            </Text>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="flat" onPress={() => setShowConfirmModal(false)}>
              Cancel
            </Button>
            <Button color="primary" onPress={confirmBooking}>
              Confirm
            </Button>
          </Modal.Footer>
        </Modal.Content>
      </Modal>
    </ScrollView>
  );
}
