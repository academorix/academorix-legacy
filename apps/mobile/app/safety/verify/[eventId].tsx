import type { SafetyRosterRow, VerifyPickupResult } from "@academorix/api";
import { useSessionSafety, useVerifyPickup } from "@academorix/api/react";
import { PICKUP_CODE_LENGTH, type Id, type PickupPresentation } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button, Label, TextArea, TextField } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { Camera, QrCode, ShieldX } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";

import type { CodeStatus } from "@/components/ui/code-field-logic";

import { useToast } from "@/lib/toast";
import { PickupPhoto } from "@/components/safety/pickup-photo";
import { QrScanner } from "@/components/safety/qr-scanner";
import {
  AUTH_STATE,
  RELATIONSHIP_LABEL_KEYS,
  errorText,
  splitName,
} from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { CodeField } from "@/components/ui/code-field";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryPending } from "@/components/ui/screen";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Face } from "@/components/ui/staff-avatar";
import { SuccessTick } from "@/components/ui/success-tick";
import { DataNum, Eyebrow, Title } from "@/components/ui/typography";
import { time } from "@/lib/format";
import { verticalScrollProps } from "@/lib/scroll";
import { useI18n } from "@/lib/i18n";

type Mode = "code" | "list" | "unknown";

/**
 * Pickup at the gate: enter the one-time code, pick an authorised person from the list, or
 * record an unknown person (blocks and alerts). The server makes the release decision.
 */
export default function VerifyPickupScreen() {
  const { t } = useI18n();
  const { eventId } = useLocalSearchParams<{ eventId: Id<"event"> }>();
  const q = useSessionSafety(eventId);
  const verify = useVerifyPickup();
  const { toast } = useToast();
  const [mode, setMode] = useState<Mode>("code");
  const [code, setCode] = useState("");
  const [athleteId, setAthleteId] = useState<Id<"athlete"> | null>(null);
  const [personId, setPersonId] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [result, setResult] = useState<VerifyPickupResult | null>(null);
  const [scanning, setScanning] = useState(false);
  // The typed code's state: a wrong or refused code shows the field's own icon and words (calm: no shake).
  const [codeStatus, setCodeStatus] = useState<CodeStatus>("idle");
  const [codeError, setCodeError] = useState<string | undefined>(undefined);

  if (!q.data) return <QueryPending query={q} rows={3} />;
  const waiting = q.data.roster.filter((r) => !r.declined && !r.pickedUpBy && r.stage !== null);
  const athlete = q.data.roster.find((r) => r.athleteId === athleteId) ?? null;

  const reset = () => {
    setResult(null);
    setCode("");
    setPersonId(null);
    setDescription("");
    setAthleteId(null);
    setCodeStatus("idle");
    setCodeError(undefined);
  };

  const submit = (presented: PickupPresentation, forAthlete?: Id<"athlete">) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // A new attempt starts clean, so a second wrong code runs the field's error again.
    setCodeStatus("idle");
    setCodeError(undefined);
    verify.mutate(
      { eventId, presented, ...(forAthlete ? { athleteId: forAthlete } : {}) },
      {
        onSuccess: (r) => {
          void Haptics.notificationAsync(
            r.outcome === "released"
              ? Haptics.NotificationFeedbackType.Success
              : Haptics.NotificationFeedbackType.Error,
          );
          setResult(r);
        },
        onError: (e) => {
          if (presented.kind === "code") {
            // The code field says it and buzzes itself; the toast carries the server's reason.
            setCodeError(errorText(t, e));
            setCodeStatus("error");
          } else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.safety.verify.couldntVerify"),
            description: errorText(t, e),
          });
        },
      },
    );
  };

  if (result) return <ResultView eventId={eventId} result={result} onDone={reset} />;

  const codeReady = code.length === PICKUP_CODE_LENGTH;

  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.verifyPickup") }} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1 bg-background"
      >
        <ScrollView
          {...verticalScrollProps()}
          contentContainerClassName="gap-5 px-5 pb-10 pt-4"
          keyboardShouldPersistTaps="handled"
        >
          <Segment
            value={mode}
            onValueChange={(v: string) => {
              void Haptics.selectionAsync();
              setMode(v as Mode);
              setCodeStatus("idle");
              setCodeError(undefined);
            }}
          >
            <Segment.Group>
              <Segment.ScrollView>
                <Segment.Indicator />
                <Segment.Item value="code" testID="verifyPickup.mode.code">
                  <Segment.Label className="font-body-semibold">
                    {t("mobile.safety.verify.modeCode")}
                  </Segment.Label>
                </Segment.Item>
                <Segment.Item value="list" testID="verifyPickup.mode.list">
                  <Segment.Label className="font-body-semibold">
                    {t("mobile.safety.verify.modeList")}
                  </Segment.Label>
                </Segment.Item>
                <Segment.Item value="unknown" testID="verifyPickup.mode.unknown">
                  <Segment.Label className="font-body-semibold">
                    {t("mobile.safety.verify.modeUnknown")}
                  </Segment.Label>
                </Segment.Item>
              </Segment.ScrollView>
            </Segment.Group>
          </Segment>

          {mode === "code" ? (
            <View className="gap-4">
              <View className="gap-2">
                <Label>{t("mobile.safety.verify.codeLabel")}</Label>
                <CodeField
                  calm
                  autoFocus
                  testID="verifyPickup.codeInput"
                  length={PICKUP_CODE_LENGTH}
                  value={code}
                  status={codeStatus}
                  {...(codeError !== undefined ? { errorMessage: codeError } : {})}
                  label={t("mobile.safety.verify.codeA11y")}
                  onChange={(v) => {
                    setCode(v);
                    setCodeStatus("idle");
                  }}
                />
                <Text className="text-center font-body text-sm text-muted">
                  {t("mobile.safety.verify.codeHint")}
                </Text>
              </View>
              <Button
                testID="verifyPickup.verify"
                size="lg"
                isDisabled={!codeReady || verify.isPending}
                onPress={() => submit({ kind: "code", code })}
              >
                {verify.isPending ? <ButtonSpinner /> : null}
                <Button.Label className="font-body-semibold">
                  {t("mobile.safety.verify.verifyCode")}
                </Button.Label>
              </Button>
              <Button
                testID="verifyPickup.scan"
                variant="tertiary"
                onPress={() => setScanning(true)}
                accessibilityLabel={t("mobile.safety.verify.scanA11y")}
              >
                <Icon as={QrCode} size={16} />
                <Button.Label className="font-body-semibold">
                  {t("mobile.safety.verify.scan")}
                </Button.Label>
              </Button>
              <QrScanner
                visible={scanning}
                onClose={() => setScanning(false)}
                onCode={(scanned) => {
                  setScanning(false);
                  setCode(scanned);
                  submit({ kind: "code", code: scanned });
                }}
              />
            </View>
          ) : null}

          {mode === "list" ? (
            <View className="gap-4">
              <AthletePicker
                roster={waiting}
                value={athleteId}
                onChange={(id) => {
                  setAthleteId(id);
                  setPersonId(null);
                }}
              />
              {athlete ? (
                <View className="gap-2">
                  <Eyebrow className="px-1">
                    {t("mobile.safety.verify.whoCollecting", {
                      name: athlete.name.split(" ")[0] ?? "",
                    })}
                  </Eyebrow>
                  {athlete.pickupList.length ? (
                    <View className="overflow-hidden rounded-md border border-border bg-surface">
                      {athlete.pickupList.map((p, i) => {
                        const { firstName, lastName } = splitName(p.name);
                        const selected = personId === p.authorisationId;
                        const st = AUTH_STATE[p.state];
                        return (
                          <View
                            key={p.authorisationId}
                            className={i ? "border-t border-border" : ""}
                          >
                            <FilterRow
                              testID={`verifyPickup.person.${p.authorisationId}`}
                              selected={selected}
                              label={[
                                p.name,
                                p.isGuardian
                                  ? t("mobile.safety.verify.guardianLower")
                                  : t(RELATIONSHIP_LABEL_KEYS[p.relationship]),
                                t(st.labelKey),
                                p.photoRef ? t("mobile.safety.verify.photoOnFileLower") : null,
                              ]
                                .filter(Boolean)
                                .join(", ")}
                              onPress={() => {
                                void Haptics.selectionAsync();
                                setPersonId(p.authorisationId);
                              }}
                            >
                              <Face
                                kind={p.isGuardian ? "guardian" : "household"}
                                firstName={firstName}
                                lastName={lastName}
                                size="sm"
                                seed={p.authorisationId}
                              />
                              <View className="flex-1 gap-0.5">
                                <Text className="font-body-semibold text-base text-foreground">
                                  {p.name}
                                </Text>
                                <Text className="font-body text-xs text-muted">
                                  {[
                                    p.isGuardian
                                      ? t("mobile.safety.verify.guardian")
                                      : t(RELATIONSHIP_LABEL_KEYS[p.relationship]),
                                    p.photoRef ? t("mobile.safety.verify.photoOnFileLower") : null,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </Text>
                              </View>
                              <Pill label={t(st.labelKey)} tone={st.tone} />
                            </FilterRow>
                          </View>
                        );
                      })}
                    </View>
                  ) : (
                    <Empty
                      calm
                      compact
                      illustration="primer-children"
                      testID="verifyPickup.noOneOnList"
                      title={t("mobile.safety.verify.noOneOnList")}
                    />
                  )}
                  {(() => {
                    const chosen = athlete.pickupList.find((p) => p.authorisationId === personId);
                    return chosen?.photoRef ? (
                      <PickupPhoto
                        eventId={eventId}
                        authorisationId={chosen.authorisationId}
                        name={chosen.name}
                      />
                    ) : null;
                  })()}
                  <Text className="px-1 font-body text-xs text-muted">
                    {t("mobile.safety.verify.compareHint")}
                  </Text>
                </View>
              ) : null}
              <Button
                testID="verifyPickup.release"
                size="lg"
                isDisabled={!athleteId || !personId || verify.isPending}
                onPress={() =>
                  athleteId &&
                  personId &&
                  submit({ kind: "person", authorisationId: personId }, athleteId)
                }
              >
                {verify.isPending ? <ButtonSpinner /> : null}
                <Button.Label className="font-body-semibold">
                  {t("mobile.safety.verify.release")}
                </Button.Label>
              </Button>
            </View>
          ) : null}

          {mode === "unknown" ? (
            <View className="gap-4">
              <View className="rounded-md border border-danger bg-danger-soft p-3">
                <Text className="font-body-semibold text-sm text-danger-soft-foreground">
                  {t("mobile.safety.verify.unknownNotice")}
                </Text>
              </View>
              <AthletePicker roster={waiting} value={athleteId} onChange={setAthleteId} />
              <TextField isRequired>
                <Label>{t("mobile.safety.verify.describePerson")}</Label>
                <TextArea
                  value={description}
                  onChangeText={setDescription}
                  placeholder={t("mobile.safety.verify.describePlaceholder")}
                  numberOfLines={3}
                  accessibilityLabel={t("mobile.safety.verify.describePerson")}
                  className="font-body"
                />
              </TextField>
              <Button
                testID="verifyPickup.block"
                size="lg"
                variant="danger"
                isDisabled={!athleteId || description.trim().length < 3 || verify.isPending}
                onPress={() =>
                  athleteId &&
                  submit({ kind: "unknown", description: description.trim() }, athleteId)
                }
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.safety.verify.blockAlert")}
                </Button.Label>
              </Button>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </>
  );
}

function FilterRow({
  testID,
  selected,
  label,
  onPress,
  children,
}: {
  testID: string;
  selected: boolean;
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      className={`flex-row items-center gap-3 px-4 py-3 ${selected ? "bg-surface-secondary" : ""}`}
    >
      <View
        className={`size-5 items-center justify-center rounded-full border-2 ${selected ? "border-foreground" : "border-border"}`}
      >
        {selected ? <View className="size-2.5 rounded-full bg-foreground" /> : null}
      </View>
      {children}
    </Pressable>
  );
}

function AthletePicker({
  roster,
  value,
  onChange,
}: {
  roster: readonly SafetyRosterRow[];
  value: Id<"athlete"> | null;
  onChange: (id: Id<"athlete">) => void;
}) {
  const { t } = useI18n();
  if (!roster.length)
    return (
      <View className="gap-2">
        <Eyebrow className="px-1">{t("mobile.safety.athlete")}</Eyebrow>
        <Empty
          calm
          compact
          illustration="empty-schedule"
          testID="verifyPickup.nooneWaiting"
          title={t("mobile.safety.verify.nooneWaiting")}
        />
      </View>
    );
  // The whole waiting roster can be long: the searchable picker, not a wrap of chips (M4).
  return (
    <SearchableSelect
      isRequired
      label={t("mobile.safety.athlete")}
      options={roster.map((r) => ({ value: r.athleteId, label: r.name }))}
      value={value}
      onChange={(id) => {
        if (id) onChange(id as Id<"athlete">);
      }}
    />
  );
}

function ResultView({
  eventId,
  result: r,
  onDone,
}: {
  eventId: Id<"event">;
  result: VerifyPickupResult;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const released = r.outcome === "released";
  const who = r.collector;
  const state = t(released ? "mobile.safety.verify.released" : "mobile.safety.verify.blocked");
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="flex-grow items-center justify-center gap-6 px-6 py-10"
    >
      <Stack.Screen options={{ title: state }} />
      <View
        accessible
        accessibilityRole="alert"
        accessibilityLabel={`${t("mobile.safety.verify.resultA11y", {
          state,
          athlete: r.athleteName ?? "",
          reason: r.reason,
        })}${who ? `. ${t("mobile.safety.verify.collectorA11y", { name: who.name, relation: t(RELATIONSHIP_LABEL_KEYS[who.relationship]) })}` : ""}`}
        className={`w-full items-center gap-4 rounded-md border-2 p-6 ${released ? "border-success bg-success-soft" : "border-danger bg-danger-soft"}`}
      >
        {released ? (
          // The one moving piece: the success tick, drawn once.
          <SuccessTick size={72} label={state} testID="verifyPickup.releasedTick" />
        ) : (
          <Icon as={ShieldX} size={64} color="danger-soft-foreground" strokeWidth={2} />
        )}
        <Title
          className={`text-center text-4xl leading-[44px] ${released ? "text-success-soft-foreground" : "text-danger-soft-foreground"}`}
        >
          {state}
        </Title>
        {r.athleteName ? <DataNum className="text-center text-xl">{r.athleteName}</DataNum> : null}
        <Text className="text-center font-body text-base text-foreground">{r.reason}</Text>
      </View>

      {who ? (
        <View className="w-full flex-row items-center gap-3 rounded-md border border-border bg-surface p-4">
          <Face
            kind={who.relationship === "parent" ? "guardian" : "household"}
            {...splitName(who.name)}
            size="base"
          />
          <View className="flex-1 gap-0.5">
            <Text className="font-body-semibold text-lg text-foreground">{who.name}</Text>
            <Text className="font-body text-sm text-muted">
              {t(RELATIONSHIP_LABEL_KEYS[who.relationship])}
            </Text>
          </View>
          {who.photoRef ? (
            <Pill label={t("mobile.safety.verify.photoOnFile")} tone="neutral" icon={Camera} />
          ) : null}
        </View>
      ) : null}
      {who?.photoRef && r.pickupEvent?.authorisationId ? (
        <PickupPhoto
          eventId={eventId}
          authorisationId={r.pickupEvent.authorisationId}
          name={who.name}
        />
      ) : null}

      {!released ? (
        <Text className="text-center font-body-semibold text-base text-foreground">
          {t("mobile.safety.verify.keepChild")}
          {r.alerted ? ` ${t("mobile.safety.verify.alerted")}` : ""}
        </Text>
      ) : r.pickupEvent ? (
        <Text className="text-center font-body text-sm text-muted">
          {t("mobile.safety.verify.guardiansTold", { time: time(r.pickupEvent.at) })}
        </Text>
      ) : null}

      <Button testID="verifyPickup.next" size="lg" className="w-full" onPress={onDone}>
        <Button.Label className="font-body-semibold">{t("mobile.safety.verify.next")}</Button.Label>
      </Button>
    </ScrollView>
  );
}
