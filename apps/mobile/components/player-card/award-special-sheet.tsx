import { useAwardSpecialCard } from "@academorix/api/react";
import {
  SPECIAL_CARD_KINDS,
  SPECIAL_CARD_LABEL,
  SPECIAL_CARD_TITLE,
  validateSpecialCard,
  type Id,
  type SpecialCardKind,
  type SportKey,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { Button, useToast } from "heroui-native";
import { X } from "lucide-react-native";
import { useState } from "react";
import { Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";

/**
 * A coach awards a special card (Player of the Match, Most Improved, Tournament, Academy
 * Graduate). Independent of the rating — a Bronze player can be Player of the Match. The
 * server checks the coach coaches this athlete and validates the title.
 */
export function AwardSpecialSheet({
  open,
  onClose,
  athleteId,
  firstName,
  sportKey,
}: {
  open: boolean;
  onClose: () => void;
  athleteId: Id<"athlete">;
  firstName: string;
  sportKey: SportKey;
}) {
  return (
    <Modal
      visible={open}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {open ? (
        <Form onClose={onClose} athleteId={athleteId} firstName={firstName} sportKey={sportKey} />
      ) : null}
    </Modal>
  );
}

function Form({
  onClose,
  athleteId,
  firstName,
  sportKey,
}: {
  onClose: () => void;
  athleteId: Id<"athlete">;
  firstName: string;
  sportKey: SportKey;
}) {
  const award = useAwardSpecialCard();
  const { toast } = useToast();
  const [kind, setKind] = useState<SpecialCardKind>("player_of_match");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rule = SPECIAL_CARD_TITLE[kind];

  const save = () => {
    const errors = validateSpecialCard({ kind, title });
    const first = Object.values(errors)[0];
    if (first) return setError(first);
    award.mutate(
      { athleteId, sportKey, kind, title: title.trim() || null },
      {
        onSuccess: (s) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
            () => undefined,
          );
          toast.show({ variant: "success", label: `${s.label} card awarded to ${firstName}` });
          onClose();
        },
        onError: (e) => setError(e instanceof Error ? e.message : "Couldn't award the card"),
      },
    );
  };

  return (
    <View className="flex-1 bg-background">
      <View className="flex-row items-center justify-between border-b border-border px-5 py-4">
        <Text className="font-heading-semibold text-lg text-foreground">Award a special card</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={8}
          onPress={onClose}
        >
          <Icon as={X} size={22} />
        </Pressable>
      </View>
      <ScrollView contentContainerClassName="gap-5 p-5" keyboardShouldPersistTaps="handled">
        <Text className="font-body text-sm text-muted">
          Special cards celebrate a moment for {firstName}. They don't change the tier.
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {SPECIAL_CARD_KINDS.map((k) => (
            <FilterChip
              key={k}
              label={SPECIAL_CARD_LABEL[k]}
              selected={kind === k}
              onPress={() => {
                setKind(k);
                setError(null);
              }}
            />
          ))}
        </View>
        <View className="gap-1.5">
          <Text className="font-body-semibold text-sm text-foreground">
            {rule.prompt}
            {rule.required ? "" : " — optional"}
          </Text>
          <TextInput
            accessibilityLabel={rule.prompt}
            value={title}
            onChangeText={(t) => {
              setTitle(t);
              setError(null);
            }}
            maxLength={40}
            placeholder={rule.required ? "Required" : "Optional"}
            className="rounded-lg border border-field-border bg-field-background px-3 py-2.5 font-body text-base text-field-foreground"
            placeholderTextColorClassName="accent-muted"
          />
          <Text className="font-body text-xs text-muted">
            Shown on the card. No school or place names.
          </Text>
        </View>
        {error ? (
          <Text accessibilityRole="alert" className="font-body text-sm text-danger">
            {error}
          </Text>
        ) : null}
        <Button onPress={save} isDisabled={award.isPending}>
          {award.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            Award {SPECIAL_CARD_LABEL[kind]}
          </Button.Label>
        </Button>
      </ScrollView>
    </View>
  );
}
