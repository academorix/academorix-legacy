import type { ConcernReceipt } from "@academorix/api";
import { useAthlete, useRaiseConcern, useSessionSafety } from "@academorix/api/react";
import {
  CONCERN_CATEGORIES,
  validateConcern,
  type ConcernCategory,
  type ConcernSeverity,
  type Id,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, Label, TextArea, TextField } from "heroui-native";
import { Lock, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { CONCERN_SEVERITIES, CONCERN_SEVERITY, errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { DataNum, Eyebrow, Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";

const CATEGORIES = Object.keys(CONCERN_CATEGORIES) as ConcernCategory[];

/**
 * "I'm concerned": a safeguarding concern routed to the Designated Safeguarding Lead. The
 * person who raises it can't read the case back — they get a receipt. A native formSheet.
 */
export default function ConcernSheet() {
  const params = useLocalSearchParams<{ eventId?: Id<"event">; athleteId?: Id<"athlete"> }>();
  const eventId = params.eventId || null;
  const session = useSessionSafety(eventId);
  const raise = useRaiseConcern();
  const [athleteId, setAthleteId] = useState<Id<"athlete"> | null>(params.athleteId || null);
  const [category, setCategory] = useState<ConcernCategory | null>(null);
  const [severity, setSeverity] = useState<ConcernSeverity>("medium");
  const [summary, setSummary] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ConcernReceipt | null>(null);

  if (receipt) return <Receipt receipt={receipt} />;

  const problem = !athleteId
    ? "Choose the child this is about"
    : !category
      ? "Choose what the concern is about"
      : validateConcern({ summary, category, severity });
  const shown = submitted ? (problem ?? serverError) : null;

  const submit = async () => {
    setSubmitted(true);
    setServerError(null);
    if (problem || !athleteId || !category) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    try {
      const r = await raise.mutateAsync({ athleteId, category, severity, summary: summary.trim() });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setReceipt(r);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setServerError(errorText(e));
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1">
          <Title>I'm concerned</Title>
          <Text className="font-body text-sm text-muted">
            Goes straight to the Designated Safeguarding Lead. It's confidential — you won't be able
            to read the case back once it's sent.
          </Text>
        </View>

        <View className="gap-2">
          <Eyebrow className="px-1">About</Eyebrow>
          {eventId ? (
            <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
              {(session.data?.roster ?? []).map((r) => (
                <FilterChip
                  key={r.athleteId}
                  label={r.name}
                  selected={athleteId === r.athleteId}
                  onPress={() => setAthleteId(r.athleteId)}
                />
              ))}
            </View>
          ) : athleteId ? (
            <KnownAthlete athleteId={athleteId} />
          ) : null}
        </View>

        <View className="gap-2">
          <Eyebrow className="px-1">What is it about?</Eyebrow>
          <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
            {CATEGORIES.map((c) => (
              <FilterChip
                key={c}
                label={CONCERN_CATEGORIES[c]}
                selected={category === c}
                onPress={() => setCategory(c)}
              />
            ))}
          </View>
        </View>

        <View className="gap-2">
          <Eyebrow className="px-1">How urgent?</Eyebrow>
          <View
            className="overflow-hidden rounded-md border border-border bg-surface"
            accessibilityRole="radiogroup"
          >
            {CONCERN_SEVERITIES.map((s, i) => {
              const on = severity === s;
              return (
                <Pressable
                  key={s}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${CONCERN_SEVERITY[s].label}: ${CONCERN_SEVERITY[s].hint}`}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setSeverity(s);
                  }}
                  className={`flex-row items-center gap-3 px-4 py-3 ${i ? "border-t border-border" : ""} ${on ? "bg-surface-secondary" : ""}`}
                >
                  <View
                    className={`size-5 items-center justify-center rounded-full border-2 ${on ? "border-foreground" : "border-border"}`}
                  >
                    {on ? <View className="size-2.5 rounded-full bg-foreground" /> : null}
                  </View>
                  <View className="flex-1">
                    <Text
                      className={`font-body-semibold text-base ${s === "immediate_risk" ? "text-danger" : "text-foreground"}`}
                    >
                      {CONCERN_SEVERITY[s].label}
                    </Text>
                    <Text className="font-body text-xs text-muted">{CONCERN_SEVERITY[s].hint}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          {severity === "immediate_risk" ? (
            <Text className="px-1 font-body-semibold text-sm text-danger">
              If the child is in danger right now, call emergency services first.
            </Text>
          ) : null}
        </View>

        <TextField isRequired>
          <Label>What did you see or hear?</Label>
          <TextArea
            value={summary}
            onChangeText={setSummary}
            placeholder="Facts, in the child's own words where you can. Don't investigate or promise secrecy."
            numberOfLines={5}
            accessibilityLabel="What did you see or hear?"
            className="font-body"
          />
        </TextField>

        {shown ? (
          <TextField isInvalid>
            <FieldError>{shown}</FieldError>
          </TextField>
        ) : null}

        <Button
          size="lg"
          variant="danger"
          isDisabled={raise.isPending}
          onPress={() => void submit()}
          accessibilityLabel="Send concern to the safeguarding lead"
        >
          {raise.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {raise.isPending ? "Sending…" : "Send to the safeguarding lead"}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function KnownAthlete({ athleteId }: { athleteId: Id<"athlete"> }) {
  const q = useAthlete(athleteId);
  return (
    <Text className="px-1 font-body-semibold text-base text-foreground">
      {q.data ? `${q.data.athlete.firstName} ${q.data.athlete.lastName}` : "…"}
    </Text>
  );
}

function Receipt({ receipt: r }: { receipt: ConcernReceipt }) {
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="items-center gap-5 px-6 pb-10 pt-10"
    >
      <View
        accessible
        accessibilityRole="alert"
        accessibilityLabel={`Concern sent. Reference ${r.reference}. Routed to ${r.routedTo}.`}
        className="items-center gap-3"
      >
        <Icon as={ShieldCheck} size={52} color="success" />
        <Title className="text-center">Concern sent</Title>
      </View>
      <View className="w-full items-center gap-1 rounded-md border border-border bg-surface p-5">
        <Eyebrow>Case reference</Eyebrow>
        <DataNum selectable className="text-3xl">
          {r.reference}
        </DataNum>
        <Text className="font-body text-sm text-muted">Routed to {r.routedTo}</Text>
      </View>
      <View className="w-full flex-row gap-3 rounded-md border border-border bg-surface-secondary p-4">
        <Icon as={Lock} size={18} color="muted" />
        <Text className="flex-1 font-body text-sm text-foreground">
          To protect the child, you won't be able to read this case back. Keep the reference — the
          safeguarding lead may contact you.
        </Text>
      </View>
      <Button size="lg" className="w-full" onPress={() => router.back()}>
        <Button.Label className="font-body-semibold">Done</Button.Label>
      </Button>
    </ScrollView>
  );
}
