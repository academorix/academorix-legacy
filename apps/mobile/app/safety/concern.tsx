import type { ConcernReceipt } from "@academorix/api";
import {
  useAthlete,
  useFileUpload,
  useRaiseConcern,
  useSessionSafety,
} from "@academorix/api/react";
import {
  CONCERN_CATEGORIES,
  type ConcernCategory,
  type ConcernSeverity,
  type Id,
} from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, Label, TextArea, TextField } from "heroui-native";
import { Lock, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { CONCERN_SEVERITIES, CONCERN_SEVERITY, errorText } from "@/components/safety/labels";
import { PhotoField } from "@/components/shared/photo-field";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { DataNum, Eyebrow, Title } from "@/components/ui/typography";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { discardLocal, isLocalUri } from "@/lib/media";
import { verticalScrollProps } from "@/lib/scroll";
import { uploadSourceFromUri } from "@/lib/upload-source";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

const CATEGORIES = Object.keys(CONCERN_CATEGORIES) as ConcernCategory[];

const CATEGORY_KEYS: Record<ConcernCategory, AcademorixMessageKey> = {
  welfare: "mobile.safety.concern.category.welfare",
  behaviour: "mobile.safety.concern.category.behaviour",
  injury_pattern: "mobile.safety.concern.category.injuryPattern",
  online: "mobile.safety.concern.category.online",
  disclosure: "mobile.safety.concern.category.disclosure",
  other: "mobile.safety.concern.category.other",
};

/**
 * "I'm concerned": a safeguarding concern routed to the Designated Safeguarding Lead. The
 * person who raises it can't read the case back — they get a receipt. A native formSheet.
 */
export default function ConcernSheet() {
  const { t } = useI18n();
  const params = useLocalSearchParams<{ eventId?: Id<"event">; athleteId?: Id<"athlete"> }>();
  const eventId = params.eventId || null;
  const session = useSessionSafety(eventId);
  const raise = useRaiseConcern();
  const upload = useFileUpload({ purpose: "safeguarding_evidence" });
  const [uploading, setUploading] = useState(false);
  // One optional photo as evidence: sealed to the DSL once sent (the sender can't open it again).
  const [photo, setPhoto] = useState<string | null>(null);
  const pending = raise.isPending || uploading;
  const [athleteId, setAthleteId] = useState<Id<"athlete"> | null>(params.athleteId || null);
  const [category, setCategory] = useState<ConcernCategory | null>(null);
  const [severity, setSeverity] = useState<ConcernSeverity>("medium");
  const [summary, setSummary] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ConcernReceipt | null>(null);

  if (receipt) return <Receipt receipt={receipt} />;

  const problem = !athleteId
    ? t("mobile.safety.concern.chooseChild")
    : !category
      ? t("mobile.safety.concern.chooseCategory")
      : summary.trim().length < 10
        ? t("mobile.safety.concern.describe")
        : null;
  const shown = submitted ? (problem ?? serverError) : null;

  const submit = async () => {
    setSubmitted(true);
    setServerError(null);
    if (problem || !athleteId || !category) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    try {
      let fileId = photo;
      if (isLocalUri(fileId)) {
        setUploading(true);
        try {
          fileId = (await upload.upload(await uploadSourceFromUri(fileId, "concern-photo"))).id;
          // A retry after a failed send reuses the upload.
          discardLocal(photo);
          setPhoto(fileId);
        } finally {
          setUploading(false);
        }
      }
      const r = await raise.mutateAsync({
        athleteId,
        category,
        severity,
        summary: summary.trim(),
        ...(fileId ? { evidenceFileIds: [fileId] } : {}),
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setReceipt(r);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setServerError(errorText(t, e));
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
          <Title>{t("mobile.safety.concern.title")}</Title>
          <Text className="font-body text-sm text-muted">{t("mobile.safety.concern.intro")}</Text>
        </View>

        {eventId ? (
          // The session roster can be long: the searchable picker, not a wrap of chips (M4).
          <SearchableSelect
            isRequired
            label={t("mobile.safety.concern.about")}
            options={(session.data?.roster ?? []).map((r) => ({
              value: r.athleteId,
              label: r.name,
            }))}
            value={athleteId}
            onChange={(id) => {
              if (id) setAthleteId(id as Id<"athlete">);
            }}
          />
        ) : (
          <View className="gap-2">
            <Eyebrow className="px-1">{t("mobile.safety.concern.about")}</Eyebrow>
            {athleteId ? <KnownAthlete athleteId={athleteId} /> : null}
          </View>
        )}

        <View className="gap-2">
          <Eyebrow className="px-1">{t("mobile.safety.concern.whatAbout")}</Eyebrow>
          <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
            {CATEGORIES.map((c) => (
              <FilterChip
                key={c}
                label={t(CATEGORY_KEYS[c])}
                selected={category === c}
                onPress={() => setCategory(c)}
              />
            ))}
          </View>
        </View>

        <View className="gap-2">
          <Eyebrow className="px-1">{t("mobile.safety.concern.howUrgent")}</Eyebrow>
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
                  accessibilityLabel={`${t(CONCERN_SEVERITY[s].labelKey)}: ${t(CONCERN_SEVERITY[s].hintKey)}`}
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
                      {t(CONCERN_SEVERITY[s].labelKey)}
                    </Text>
                    <Text className="font-body text-xs text-muted">
                      {t(CONCERN_SEVERITY[s].hintKey)}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          {severity === "immediate_risk" ? (
            <Text className="px-1 font-body-semibold text-sm text-danger">
              {t("mobile.safety.concern.immediateRisk")}
            </Text>
          ) : null}
        </View>

        <TextField isRequired>
          <Label>{t("mobile.safety.concern.whatSee")}</Label>
          <TextArea
            value={summary}
            onChangeText={setSummary}
            placeholder={t("mobile.safety.concern.placeholder")}
            numberOfLines={5}
            accessibilityLabel={t("mobile.safety.concern.whatSee")}
            className="font-body"
          />
        </TextField>

        <PhotoField
          purpose="document"
          label={t("mobile.safety.concern.photo")}
          value={photo}
          onChange={setPhoto}
          hint={t("mobile.safety.concern.photoHint")}
        />

        {shown ? (
          <TextField isInvalid>
            <FieldError>{shown}</FieldError>
          </TextField>
        ) : null}

        <Button
          size="lg"
          variant="danger"
          isDisabled={pending}
          onPress={() => void submit()}
          accessibilityLabel={t("mobile.safety.concern.sendA11y")}
        >
          {pending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {pending ? t("common.sending") : t("mobile.safety.concern.send")}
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
  const { t } = useI18n();
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="items-center gap-5 px-6 pb-10 pt-10"
    >
      <View
        accessible
        accessibilityRole="alert"
        accessibilityLabel={t("mobile.safety.concern.receiptA11y", {
          reference: r.reference,
          routedTo: r.routedTo,
        })}
        className="items-center gap-3"
      >
        <Icon as={ShieldCheck} size={52} color="success" />
        <Title className="text-center">{t("mobile.safety.concern.sent")}</Title>
      </View>
      <View className="w-full items-center gap-1 rounded-md border border-border bg-surface p-5">
        <Eyebrow>{t("mobile.safety.concern.caseReference")}</Eyebrow>
        <DataNum selectable className="text-3xl">
          {r.reference}
        </DataNum>
        <Text className="font-body text-sm text-muted">
          {t("mobile.safety.concern.routedTo", { routedTo: r.routedTo })}
        </Text>
      </View>
      <View className="w-full flex-row gap-3 rounded-md border border-border bg-surface-secondary p-4">
        <Icon as={Lock} size={18} color="muted" />
        <Text className="flex-1 font-body text-sm text-foreground">
          {t("mobile.safety.concern.protect")}
        </Text>
      </View>
      <Button size="lg" className="w-full" onPress={() => router.back()}>
        <Button.Label className="font-body-semibold">
          {t("mobile.safety.concern.done")}
        </Button.Label>
      </Button>
    </ScrollView>
  );
}
