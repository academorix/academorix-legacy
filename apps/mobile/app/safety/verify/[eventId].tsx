import type { SafetyRosterRow, VerifyPickupResult } from "@academorix/api";
import { useSessionSafety, useVerifyPickup } from "@academorix/api/react";
import { PICKUP_CODE_LENGTH, type Id, type PickupPresentation } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button, Description, Input, Label, TextArea, TextField, useToast } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { Camera, CircleCheck, QrCode, ShieldX } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { QrScanner } from "@/components/safety/qr-scanner";
import { AUTH_STATE, RELATIONSHIP_LABELS, errorText, splitName } from "@/components/safety/labels";
import { Avatar } from "@/components/ui/avatar";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { ListSkeleton } from "@/components/ui/screen";
import { DataNum, Eyebrow, Title } from "@/components/ui/typography";
import { time } from "@/lib/format";
import { verticalScrollProps } from "@/lib/scroll";

type Mode = "code" | "list" | "unknown";

/**
 * Pickup at the gate: enter the one-time code, pick an authorised person from the list, or
 * record an unknown person (blocks and alerts). The server makes the release decision.
 */
export default function VerifyPickupScreen() {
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

  if (!q.data) return <ListSkeleton rows={3} />;
  const waiting = q.data.roster.filter((r) => !r.declined && !r.pickedUpBy && r.stage !== null);
  const athlete = q.data.roster.find((r) => r.athleteId === athleteId) ?? null;

  const reset = () => {
    setResult(null);
    setCode("");
    setPersonId(null);
    setDescription("");
    setAthleteId(null);
  };

  const submit = (presented: PickupPresentation, forAthlete?: Id<"athlete">) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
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
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({ variant: "danger", label: "Couldn't verify", description: errorText(e) });
        },
      },
    );
  };

  if (result) return <ResultView result={result} onDone={reset} />;

  const codeReady = code.length === PICKUP_CODE_LENGTH;

  return (
    <>
      <Stack.Screen options={{ title: "Verify pickup" }} />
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
            }}
          >
            <Segment.Group>
              <Segment.ScrollView>
                <Segment.Indicator />
                <Segment.Item value="code">
                  <Segment.Label className="font-body-semibold">Code</Segment.Label>
                </Segment.Item>
                <Segment.Item value="list">
                  <Segment.Label className="font-body-semibold">From the list</Segment.Label>
                </Segment.Item>
                <Segment.Item value="unknown">
                  <Segment.Label className="font-body-semibold">Unknown person</Segment.Label>
                </Segment.Item>
              </Segment.ScrollView>
            </Segment.Group>
          </Segment>

          {mode === "code" ? (
            <View className="gap-4">
              <TextField>
                <Label>Pickup code</Label>
                <Input
                  value={code}
                  onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, PICKUP_CODE_LENGTH))}
                  keyboardType="number-pad"
                  inputMode="numeric"
                  textContentType="oneTimeCode"
                  autoFocus
                  maxLength={PICKUP_CODE_LENGTH}
                  placeholder="000000"
                  accessibilityLabel="Six-digit pickup code"
                  className="text-center font-body-semibold text-4xl tracking-[10px]"
                  style={{ fontVariant: ["tabular-nums"], minHeight: 72 }}
                />
                <Description>
                  The collector shows the 6-digit code from the guardian's app or message.
                </Description>
              </TextField>
              <Button
                size="lg"
                isDisabled={!codeReady || verify.isPending}
                onPress={() => submit({ kind: "code", code })}
              >
                {verify.isPending ? <ButtonSpinner /> : null}
                <Button.Label className="font-body-semibold">Verify code</Button.Label>
              </Button>
              <Button
                variant="tertiary"
                onPress={() => setScanning(true)}
                accessibilityLabel="Scan the pickup QR code"
              >
                <Icon as={QrCode} size={16} />
                <Button.Label className="font-body-semibold">Scan QR code</Button.Label>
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
                    Who is collecting {athlete.name.split(" ")[0]}?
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
                              selected={selected}
                              label={`${p.name}, ${p.isGuardian ? "guardian" : RELATIONSHIP_LABELS[p.relationship]}, ${st.label}${p.photoRef ? ", photo on file" : ""}`}
                              onPress={() => {
                                void Haptics.selectionAsync();
                                setPersonId(p.authorisationId);
                              }}
                            >
                              <Avatar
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
                                  {p.isGuardian ? "Guardian" : RELATIONSHIP_LABELS[p.relationship]}
                                  {p.photoRef ? " · photo on file" : ""}
                                </Text>
                              </View>
                              <Pill label={st.label} tone={st.tone} />
                            </FilterRow>
                          </View>
                        );
                      })}
                    </View>
                  ) : (
                    <Text className="px-1 font-body text-muted">No one is on the list.</Text>
                  )}
                  <Text className="px-1 font-body text-xs text-muted">
                    Compare the person to the photo on file. Non-guardians may also need today's
                    code.
                  </Text>
                </View>
              ) : null}
              <Button
                size="lg"
                isDisabled={!athleteId || !personId || verify.isPending}
                onPress={() =>
                  athleteId &&
                  personId &&
                  submit({ kind: "person", authorisationId: personId }, athleteId)
                }
              >
                {verify.isPending ? <ButtonSpinner /> : null}
                <Button.Label className="font-body-semibold">Release</Button.Label>
              </Button>
            </View>
          ) : null}

          {mode === "unknown" ? (
            <View className="gap-4">
              <View className="rounded-md border border-danger bg-danger-soft p-3">
                <Text className="font-body-semibold text-sm text-danger-soft-foreground">
                  The child stays with you. The pickup lead and the guardians are alerted straight
                  away.
                </Text>
              </View>
              <AthletePicker roster={waiting} value={athleteId} onChange={setAthleteId} />
              <TextField isRequired>
                <Label>Describe the person</Label>
                <TextArea
                  value={description}
                  onChangeText={setDescription}
                  placeholder="e.g. Man, 40s, says he's an uncle, grey car"
                  numberOfLines={3}
                  accessibilityLabel="Describe the person"
                  className="font-body"
                />
              </TextField>
              <Button
                size="lg"
                variant="danger"
                isDisabled={!athleteId || description.trim().length < 3 || verify.isPending}
                onPress={() =>
                  athleteId &&
                  submit({ kind: "unknown", description: description.trim() }, athleteId)
                }
              >
                <Button.Label className="font-body-semibold">Block and alert</Button.Label>
              </Button>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </>
  );
}

function FilterRow({
  selected,
  label,
  onPress,
  children,
}: {
  selected: boolean;
  label: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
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
  return (
    <View className="gap-2">
      <Eyebrow className="px-1">Athlete</Eyebrow>
      {roster.length ? (
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {roster.map((r) => (
            <FilterChip
              key={r.athleteId}
              label={r.name}
              selected={value === r.athleteId}
              onPress={() => onChange(r.athleteId)}
            />
          ))}
        </View>
      ) : (
        <Text className="px-1 font-body text-muted">No one is waiting to be collected.</Text>
      )}
    </View>
  );
}

function ResultView({ result: r, onDone }: { result: VerifyPickupResult; onDone: () => void }) {
  const released = r.outcome === "released";
  const who = r.collector;
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="flex-grow items-center justify-center gap-6 px-6 py-10"
    >
      <Stack.Screen options={{ title: released ? "Released" : "Blocked" }} />
      <View
        accessible
        accessibilityRole="alert"
        accessibilityLabel={`${released ? "Released" : "Blocked"}. ${r.athleteName ?? ""}. ${r.reason}${who ? `. Collector ${who.name}, ${RELATIONSHIP_LABELS[who.relationship]}` : ""}`}
        className={`w-full items-center gap-4 rounded-md border-2 p-6 ${released ? "border-success bg-success-soft" : "border-danger bg-danger-soft"}`}
      >
        <Icon
          as={released ? CircleCheck : ShieldX}
          size={64}
          color={released ? "success-soft-foreground" : "danger-soft-foreground"}
          strokeWidth={2}
        />
        <Title
          className={`text-center text-4xl leading-[44px] ${released ? "text-success-soft-foreground" : "text-danger-soft-foreground"}`}
        >
          {released ? "Released" : "Blocked"}
        </Title>
        {r.athleteName ? <DataNum className="text-center text-xl">{r.athleteName}</DataNum> : null}
        <Text className="text-center font-body text-base text-foreground">{r.reason}</Text>
      </View>

      {who ? (
        <View className="w-full flex-row items-center gap-3 rounded-md border border-border bg-surface p-4">
          <Avatar {...splitName(who.name)} size="md" seed={who.name} />
          <View className="flex-1 gap-0.5">
            <Text className="font-body-semibold text-lg text-foreground">{who.name}</Text>
            <Text className="font-body text-sm text-muted">
              {RELATIONSHIP_LABELS[who.relationship]}
            </Text>
          </View>
          {who.photoRef ? <Pill label="Photo on file" tone="neutral" icon={Camera} /> : null}
        </View>
      ) : null}

      {!released ? (
        <Text className="text-center font-body-semibold text-base text-foreground">
          Keep the child with you.
          {r.alerted ? " The pickup lead and the guardians have been alerted." : ""}
        </Text>
      ) : r.pickupEvent ? (
        <Text className="text-center font-body text-sm text-muted">
          Guardians were told at {time(r.pickupEvent.at)}.
        </Text>
      ) : null}

      <Button size="lg" className="w-full" onPress={onDone}>
        <Button.Label className="font-body-semibold">Next pickup</Button.Label>
      </Button>
    </ScrollView>
  );
}
