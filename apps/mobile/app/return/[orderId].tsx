import { useOrder, useRequestReturn } from "@academorix/api/react";
import {
  formatMoney,
  RETURN_REASONS,
  type OrderId,
  type OrderLineId,
  type ReturnReason,
  type ReturnResolution,
} from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
  useToast,
} from "heroui-native";
import { CalendarClock, Minus, Plus } from "lucide-react-native";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { Callout } from "@/components/safety/callout";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { ListSkeleton } from "@/components/ui/screen";
import { Title } from "@/components/ui/typography";
import { shortDate } from "@/lib/format";
import { verticalScrollProps } from "@/lib/scroll";

const SIZES = ["XS", "S", "M", "L", "XL"] as const;

/**
 * Return or exchange kit (payer only) — only lines the server says are returnable
 * (`returnBlocker === null`, inside the window). Exchanges name the size wanted instead.
 * A native formSheet route.
 */
export default function RequestReturn() {
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const q = useOrder((orderId ?? null) as OrderId | null);
  const request = useRequestReturn();
  const { toast } = useToast();
  const [lineId, setLineId] = useState<OrderLineId | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState<ReturnReason | null>(null);
  const [resolution, setResolution] = useState<ReturnResolution>("refund");
  const [variant, setVariant] = useState("");
  const [note, setNote] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const o = q.data;
  const kit = (o?.lines ?? []).filter((l) => l.kind === "kit");
  const returnable = kit.filter((l) => l.returnBlocker === null);
  useEffect(() => {
    if (!lineId && returnable[0]) setLineId(returnable[0].id);
  }, [lineId, returnable]);

  if (!o) return <ListSkeleton rows={3} />;
  const line = returnable.find((l) => l.id === lineId) ?? null;

  const problem = !line
    ? "Choose an item to return"
    : !reason
      ? "Choose a reason"
      : resolution === "exchange" && !variant.trim()
        ? "Choose the size you'd like instead"
        : null;

  const submit = async () => {
    setSubmitted(true);
    if (problem || !line || !reason) return;
    try {
      await request.mutateAsync({
        orderId: o.id,
        lineId: line.id,
        quantity,
        reason,
        resolution,
        exchangeVariant: resolution === "exchange" ? variant.trim() : null,
        note: note.trim(),
      });
      toastSuccess(
        toast,
        resolution === "exchange" ? "Exchange requested" : "Return requested",
        "The academy will confirm and tell you where to drop it off.",
      );
      router.back();
    } catch (e) {
      toastFailure(toast, "Couldn't request the return", e);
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
          <Title>Return or exchange</Title>
          <Text className="font-body text-sm text-muted">{o.number} · kit only</Text>
        </View>

        <View className="gap-2">
          <Text className="font-body-semibold text-sm text-foreground">Item</Text>
          {kit.length === 0 ? (
            <Text className="font-body text-sm text-muted">This order has no kit to return.</Text>
          ) : (
            <View
              className="gap-2"
              accessibilityRole="radiogroup"
              accessibilityLabel="Item to return"
            >
              {kit.map((l) => {
                const selected = l.id === lineId;
                const disabled = l.returnBlocker !== null;
                return (
                  <Pressable
                    key={l.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected, checked: selected, disabled }}
                    accessibilityLabel={`${l.description}${l.variant ? `, ${l.variant}` : ""}${disabled ? `. ${l.returnBlocker}` : ""}`}
                    disabled={disabled}
                    onPress={() => {
                      setLineId(l.id);
                      setQuantity(1);
                    }}
                    className={`gap-1 rounded-md border p-3 ${
                      selected
                        ? "border-foreground bg-surface-secondary"
                        : "border-border bg-surface"
                    } ${disabled ? "opacity-50" : ""}`}
                  >
                    <View className="flex-row items-center justify-between gap-2">
                      <Text className="flex-1 font-body-semibold text-sm text-foreground">
                        {selected ? "● " : ""}
                        {l.description}
                      </Text>
                      <Text className="font-body-medium text-sm text-foreground">
                        {formatMoney(l.total)}
                      </Text>
                    </View>
                    <Text className="font-body text-xs text-muted">
                      {[l.athleteName, l.variant, l.quantity > 1 ? `${l.quantity} bought` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                    <Text className="font-body text-xs text-muted">
                      {l.returnBlocker ??
                        (l.returnWindowEndsOn
                          ? `Return by ${shortDate(l.returnWindowEndsOn)}`
                          : "")}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {line && line.quantity > 1 ? (
          <View className="flex-row items-center justify-between">
            <Text className="font-body-semibold text-sm text-foreground">Quantity</Text>
            <View className="flex-row items-center gap-3">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="One fewer"
                disabled={quantity <= 1}
                onPress={() => setQuantity((n) => Math.max(1, n - 1))}
                className={`size-9 items-center justify-center rounded-full border border-border ${quantity <= 1 ? "opacity-40" : ""}`}
              >
                <Icon as={Minus} size={16} />
              </Pressable>
              <Text
                className="min-w-6 text-center font-heading-semibold text-lg text-foreground"
                accessibilityLabel={`Quantity ${quantity}`}
              >
                {quantity}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="One more"
                disabled={quantity >= line.quantity}
                onPress={() => setQuantity((n) => Math.min(line.quantity, n + 1))}
                className={`size-9 items-center justify-center rounded-full border border-border ${quantity >= line.quantity ? "opacity-40" : ""}`}
              >
                <Icon as={Plus} size={16} />
              </Pressable>
            </View>
          </View>
        ) : null}

        <ChoiceGroup label="Reason">
          {RETURN_REASONS.map((r) => (
            <ChoiceChip
              key={r.code}
              label={r.label}
              selected={reason === r.code}
              onPress={() => setReason(r.code)}
            />
          ))}
        </ChoiceGroup>

        <ChoiceGroup label="What would you like?">
          <ChoiceChip
            label="Refund"
            selected={resolution === "refund"}
            onPress={() => setResolution("refund")}
          />
          <ChoiceChip
            label="Exchange for another size"
            selected={resolution === "exchange"}
            onPress={() => setResolution("exchange")}
          />
        </ChoiceGroup>

        {resolution === "exchange" ? (
          <View className="gap-2">
            <View
              className="flex-row flex-wrap gap-2"
              accessibilityRole="radiogroup"
              accessibilityLabel="Size"
            >
              {SIZES.map((s) => (
                <ChoiceChip
                  key={s}
                  label={s}
                  selected={variant === s}
                  onPress={() => setVariant(s)}
                />
              ))}
            </View>
            <TextField isRequired isInvalid={submitted && !variant.trim()}>
              <Label>Size you'd like</Label>
              <Input
                value={variant}
                onChangeText={setVariant}
                placeholder={line?.variant ? `Currently ${line.variant}` : "e.g. M, Youth L, 34"}
                maxLength={30}
              />
              <Description>Pick a size above or type another.</Description>
            </TextField>
          </View>
        ) : null}

        <TextField>
          <Label>Note (optional)</Label>
          <TextArea
            value={note}
            onChangeText={setNote}
            placeholder="Anything the kit room should know"
            numberOfLines={3}
            maxLength={500}
          />
        </TextField>

        {line?.returnWindowEndsOn ? (
          <Callout
            tone="info"
            title={`Return by ${shortDate(line.returnWindowEndsOn)}`}
            icon={CalendarClock}
          >
            {`Bring the item unworn with its tags. Once the academy receives it, your ${
              resolution === "exchange" ? "new size is handed over" : "refund is processed"
            }.`}
          </Callout>
        ) : null}

        {submitted && problem ? (
          <TextField isInvalid>
            <FieldError>{problem}</FieldError>
          </TextField>
        ) : null}

        <Button
          size="lg"
          isDisabled={request.isPending || returnable.length === 0}
          onPress={() => void submit()}
          accessibilityLabel={resolution === "exchange" ? "Request exchange" : "Request return"}
        >
          {request.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {request.isPending
              ? "Sending…"
              : resolution === "exchange"
                ? "Request exchange"
                : "Request return"}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
