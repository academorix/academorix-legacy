import type { SafetyRosterRow, VerifyPickupResult } from "@academorix/api";
import { useSessionSafety, useVerifyPickup } from "@academorix/api/react";
import { PICKUP_CODE_LENGTH, type Id, type PickupPresentation } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button, Label, Radio, RadioGroup, useThemeColor } from "heroui-native";
import { Camera, QrCode, ShieldX } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";

import type { CodeStatus } from "@/src/components/ui/code-field-logic";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { PickupPhoto } from "@/src/components/safety/pickup-photo";
import { QrScanner } from "@/src/components/safety/qr-scanner";
import { AUTH_STATE, RELATIONSHIP_LABEL_KEYS, splitName } from "@/src/components/safety/labels";
import { errorText } from "@/src/functions/error-text.function";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { CodeField } from "@/src/components/ui/code-field";
import { Empty } from "@/src/components/ui/empty";
import { FormScreen } from "@/src/components/ui/form-screen";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { QueryPending } from "@/src/components/ui/screen";
import { SearchableSelect } from "@/src/components/ui/searchable-select";
import { Face } from "@/src/components/ui/staff-avatar";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { ViewSegment } from "@/src/components/ui/view-segment";
import { DataNum, Eyebrow, Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { time } from "@/src/functions/format.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { FormField } from "@/src/components/ui/form-field";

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
  const online = useIsOnline();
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

  if (!q.data)
    return <QueryPending query={q} rows={3} title={t("mobile.queryState.title.session")} />;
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
          }
          toastFailure(toast, t("mobile.safety.verify.couldntVerify"), e, {
            haptic: presented.kind !== "code",
          });
        },
      },
    );
  };

  if (result) return <ResultView eventId={eventId} result={result} onDone={reset} />;

  const codeReady = code.length === PICKUP_CODE_LENGTH;

  return (
    <FormScreen
      headerTitle={t("mobile.header.verifyPickup")}
      background
      contentClassName="gap-5 px-5 pb-10 pt-4"
    >
      <ViewSegment<Mode>
        value={mode}
        onChange={(v) => {
          setMode(v);
          setCodeStatus("idle");
          setCodeError(undefined);
        }}
        options={[
          {
            value: "code",
            label: t("mobile.safety.verify.modeCode"),
            testID: "verifyPickup.mode.code",
          },
          {
            value: "list",
            label: t("mobile.safety.verify.modeList"),
            testID: "verifyPickup.mode.list",
          },
          {
            value: "unknown",
            label: t("mobile.safety.verify.modeUnknown"),
            testID: "verifyPickup.mode.unknown",
          },
        ]}
      />

      {!online ? (
        // Releasing a child is never queued and never refused on an offline guess: it is always tried.
        <Text testID="verifyPickup.offline" className="px-1 font-body text-sm text-muted">
          {t("mobile.offline.protectiveTry")}
        </Text>
      ) : null}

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
            variant="secondary"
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
                <RadioGroup
                  className="gap-0 overflow-hidden rounded-md border border-border bg-surface"
                  value={personId ?? undefined}
                  onValueChange={(v) => {
                    const chosenPerson = athlete.pickupList.find((x) => x.authorisationId === v);
                    if (!chosenPerson) return;
                    void Haptics.selectionAsync();
                    setPersonId(chosenPerson.authorisationId);
                  }}
                >
                  {athlete.pickupList.map((p, i) => {
                    const { firstName, lastName } = splitName(p.name);
                    const st = AUTH_STATE[p.state];
                    return (
                      <FilterRow
                        key={p.authorisationId}
                        testID={`verifyPickup.person.${p.authorisationId}`}
                        value={p.authorisationId}
                        first={i === 0}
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
                    );
                  })}
                </RadioGroup>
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
          <FormField
            label={t("mobile.safety.verify.describePerson")}
            required
            multiline
            rows={3}
            value={description}
            onChangeText={setDescription}
            placeholder={t("mobile.safety.verify.describePlaceholder")}
            accessibilityLabel={t("mobile.safety.verify.describePerson")}
            inputClassName="font-body"
          />
          <Button
            testID="verifyPickup.block"
            size="lg"
            variant="danger"
            isDisabled={!athleteId || description.trim().length < 3 || verify.isPending}
            onPress={() =>
              athleteId && submit({ kind: "unknown", description: description.trim() }, athleteId)
            }
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.verify.blockAlert")}
            </Button.Label>
          </Button>
        </View>
      ) : null}
    </FormScreen>
  );
}

function FilterRow({
  testID,
  value,
  first,
  label,
  children,
}: {
  testID: string;
  value: string;
  first: boolean;
  label: string;
  children: ReactNode;
}) {
  return (
    <RadioGroup.Item
      testID={testID}
      value={value}
      hitSlop={0}
      accessibilityLabel={label}
      className={`justify-start px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <Radio />
      {children}
    </RadioGroup.Item>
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
  // ACA-2769: a catalogued answer ("code no longer valid") reads in the user's language.
  const reason = (r.reasonCode && t.dynamic(`error.code.${r.reasonCode}`, "").trim()) || r.reason;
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
          reason,
        })}${who ? `. ${t("mobile.safety.verify.collectorA11y", { name: who.name, relation: t(RELATIONSHIP_LABEL_KEYS[who.relationship]) })}` : ""}`}
        className={`w-full items-center gap-4 rounded-md border-2 p-6 ${released ? "border-success bg-success-soft" : "border-danger bg-danger-soft"}`}
      >
        {released ? (
          // The one moving piece: the success tick, drawn once.
          <ReleasedTick label={state} />
        ) : (
          <Icon as={ShieldX} size={64} color="danger-soft-foreground" strokeWidth={2} />
        )}
        <Title
          className={`text-center text-4xl leading-[44px] ${released ? "text-success-soft-foreground" : "text-danger-soft-foreground"}`}
        >
          {state}
        </Title>
        {r.athleteName ? <DataNum className="text-center text-xl">{r.athleteName}</DataNum> : null}
        <Text className="text-center font-body text-base text-foreground">{reason}</Text>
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

/**
 * The released tick in the soft pair's own ink (`success-soft-foreground`): the default accent is
 * nearly invisible on success-soft and plain `success` is under 3:1 on it; the pair's ink is the
 * colour the title beside it already uses, so the tick is at least as readable as the word.
 */
function ReleasedTick({ label }: { label: string }) {
  const ink = useThemeColor("success-soft-foreground");
  return <SuccessTick size={72} color={ink} label={label} testID="verifyPickup.releasedTick" />;
}
