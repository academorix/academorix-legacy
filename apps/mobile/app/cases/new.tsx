import { useFamily, useMyOrders, useOpenCase } from "@academorix/api/react";
import { CASE_CATEGORY_LABELS, type CaseCategory, type Id, type OrderId } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, Input, Label, TextArea, TextField } from "heroui-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Title } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import { CASE_CATEGORY_KEY } from "@/lib/link-case-labels";
import { verticalScrollProps } from "@/lib/scroll";

const CATEGORIES = Object.keys(CASE_CATEGORY_LABELS) as CaseCategory[];
const RECENT_ORDERS = 6;
/** The picker value for "not about a child" / "no order" (ids are never empty-ish words). */
const NONE = "__none__";

/**
 * Raise a help request: category, optionally which child and which order, a subject and what
 * happened. Opens straight into the new thread. A native formSheet route.
 */
export default function NewCase() {
  const { t } = useI18n();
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
      ? t("mobile.cases.new.problemSubject")
      : description.trim().length < 10
        ? t("mobile.cases.new.problemDescription")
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
      toastSuccess(
        toast,
        t("mobile.cases.new.sent"),
        t("mobile.cases.new.sentBody", { number: c.number }),
      );
      router.replace({ pathname: "/cases/[id]", params: { id: c.id } });
    } catch (e) {
      toastFailure(toast, t("mobile.cases.new.sendFailed"), e);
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
          <Title>{t("mobile.header.getHelp")}</Title>
          <Text className="font-body text-sm text-muted">{t("mobile.cases.new.intro")}</Text>
        </View>

        <ChoiceGroup label={t("mobile.cases.new.about")}>
          {CATEGORIES.map((c) => (
            <ChoiceChip
              key={c}
              label={t(CASE_CATEGORY_KEY[c])}
              selected={category === c}
              onPress={() => setCategory(c)}
            />
          ))}
        </ChoiceGroup>

        {children.length > 0 ? (
          // A searchable picker, not a wrap of chips (M4). "Not about a child" stays a choice of
          // its own, so the closed field always says what was picked.
          <SearchableSelect
            clearable={false}
            label={t("mobile.cases.new.whichChild")}
            options={[
              { value: NONE, label: t("mobile.cases.new.notAboutChild") },
              ...children.map((c) => ({ value: c.athlete.id, label: c.athlete.firstName })),
            ]}
            value={athleteId ?? NONE}
            onChange={(id) => setAthleteId(id && id !== NONE ? (id as Id<"athlete">) : null)}
          />
        ) : null}

        {orderChoices.length > 0 ? (
          // Recent orders (and the one the sheet was opened from) in a searchable picker; "None"
          // stays an explicit first choice, as the chip was. It sits low on the sheet, so the list
          // opens upwards, clear of the keyboard.
          <SearchableSelect
            clearable={false}
            placement="top"
            label={t("mobile.cases.new.whichOrder")}
            options={[
              { value: NONE, label: t("mobile.cases.new.none") },
              ...orderChoices.map((o) => ({ value: o.id, label: `${o.number} · ${o.summary}` })),
            ]}
            value={orderId ?? NONE}
            onChange={(id) => setOrderId(id && id !== NONE ? (id as OrderId) : null)}
          />
        ) : null}

        <TextField isRequired isInvalid={submitted && subject.trim().length < 4}>
          <Label>{t("mobile.cases.new.subject")}</Label>
          <Input
            testID="caseNew.subject"
            value={subject}
            onChangeText={setSubject}
            placeholder={t("mobile.cases.new.subjectPlaceholder")}
            maxLength={80}
          />
        </TextField>

        <TextField isRequired isInvalid={submitted && description.trim().length < 10}>
          <Label>{t("mobile.cases.new.whatHappened")}</Label>
          <TextArea
            testID="caseNew.description"
            value={description}
            onChangeText={setDescription}
            placeholder={t("mobile.cases.new.whatHappenedPlaceholder")}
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
          testID="caseNew.send"
          size="lg"
          isDisabled={open.isPending}
          onPress={() => void submit()}
          accessibilityLabel={t("mobile.cases.new.send")}
        >
          {open.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {open.isPending ? t("mobile.cases.detail.sending") : t("mobile.cases.new.send")}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
