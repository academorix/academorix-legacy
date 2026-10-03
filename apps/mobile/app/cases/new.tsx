import { useFamily, useMyOrders, useOpenCase } from "@academorix/api/react";
import { CASE_CATEGORY_LABELS, type CaseCategory, type Id, type OrderId } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, Input, Label, TextArea, TextField, useToast } from "heroui-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";

const CATEGORIES = Object.keys(CASE_CATEGORY_LABELS) as CaseCategory[];
const RECENT_ORDERS = 6;

/**
 * Raise a help request: category, optionally which child and which order, a subject and what
 * happened. Opens straight into the new thread. A native formSheet route.
 */
export default function NewCase() {
  const params = useLocalSearchParams<{ orderId?: string; athleteId?: string }>();
  const family = useFamily();
  const orders = useMyOrders();
  const open = useOpenCase();
  const { toast } = useToast();
  const [category, setCategory] = useState<CaseCategory>(params.orderId ? "billing" : "other");
  const [athleteId, setAthleteId] = useState<Id<"athlete"> | null>(
    (params.athleteId as Id<"athlete"> | undefined) ?? null,
  );
  const [orderId, setOrderId] = useState<OrderId | null>(
    (params.orderId as OrderId | undefined) ?? null,
  );
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const children = family.data?.children ?? [];
  const recent = (orders.data ?? []).slice(0, RECENT_ORDERS);
  const pinned =
    orderId && !recent.some((o) => o.id === orderId)
      ? (orders.data ?? []).find((o) => o.id === orderId)
      : undefined;
  const orderChoices = pinned ? [pinned, ...recent] : recent;

  const problem =
    subject.trim().length < 4
      ? "Add a short subject"
      : description.trim().length < 10
        ? "Describe what happened (at least 10 characters)"
        : null;

  const submit = async () => {
    setSubmitted(true);
    if (problem) return;
    try {
      const c = await open.mutateAsync({
        category,
        subject: subject.trim(),
        description: description.trim(),
        orderId,
        athleteId,
      });
      toastSuccess(toast, "Request sent", `${c.number} · we'll reply here`);
      router.replace({ pathname: "/cases/[id]", params: { id: c.id } });
    } catch (e) {
      toastFailure(toast, "Couldn't send your request", e);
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
          <Title>Get help</Title>
          <Text className="font-body text-sm text-muted">
            The academy team reads every request.
          </Text>
        </View>

        <ChoiceGroup label="What's it about?">
          {CATEGORIES.map((c) => (
            <ChoiceChip
              key={c}
              label={CASE_CATEGORY_LABELS[c]}
              selected={category === c}
              onPress={() => setCategory(c)}
            />
          ))}
        </ChoiceGroup>

        {children.length > 0 ? (
          <ChoiceGroup label="Which child? (optional)">
            <ChoiceChip
              label="Not about a child"
              selected={athleteId === null}
              onPress={() => setAthleteId(null)}
            />
            {children.map((c) => (
              <ChoiceChip
                key={c.athlete.id}
                label={c.athlete.firstName}
                selected={athleteId === c.athlete.id}
                onPress={() => setAthleteId(c.athlete.id)}
              />
            ))}
          </ChoiceGroup>
        ) : null}

        {orderChoices.length > 0 ? (
          <ChoiceGroup label="Which order? (optional)">
            <ChoiceChip label="None" selected={orderId === null} onPress={() => setOrderId(null)} />
            {orderChoices.map((o) => (
              <ChoiceChip
                key={o.id}
                label={`${o.number} · ${o.summary}`}
                selected={orderId === o.id}
                onPress={() => setOrderId(o.id)}
              />
            ))}
          </ChoiceGroup>
        ) : null}

        <TextField isRequired isInvalid={submitted && subject.trim().length < 4}>
          <Label>Subject</Label>
          <Input
            value={subject}
            onChangeText={setSubject}
            placeholder="e.g. Charged twice for camp"
            maxLength={80}
          />
        </TextField>

        <TextField isRequired isInvalid={submitted && description.trim().length < 10}>
          <Label>What happened?</Label>
          <TextArea
            value={description}
            onChangeText={setDescription}
            placeholder="Dates, sessions, amounts — anything that helps"
            numberOfLines={5}
            maxLength={2000}
          />
        </TextField>

        {submitted && problem ? (
          <TextField isInvalid>
            <FieldError>{problem}</FieldError>
          </TextField>
        ) : null}

        <Button
          size="lg"
          isDisabled={open.isPending}
          onPress={() => void submit()}
          accessibilityLabel="Send request"
        >
          {open.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {open.isPending ? "Sending…" : "Send request"}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
