import { isolate } from "@academorix/i18n";
import type { PickupCodeView, PickupEventView, PickupPersonView } from "@academorix/api";
import {
  useCancelPickupCode,
  useIssuePickupCode,
  usePickupOverview,
  useRevokePickupPerson,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Button, PressableFeedback, Spinner, useToast } from "heroui-native";
import { Camera, CircleCheck, KeyRound, Phone, ShieldX, UserPlus } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { useNow } from "@/components/coach/use-now";
import { Callout } from "@/components/safety/callout";
import {
  AUTH_STATE,
  CODE_STATE,
  RELATIONSHIP_LABELS,
  WEEKDAYS,
  countdown,
  errorText,
  splitName,
} from "@/components/safety/labels";
import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { dayLabel, shortDate, time } from "@/lib/format";
import { Empty } from "@/components/ui/empty";
import { useI18n } from "@/lib/i18n";

/** Who may collect a child, their one-time codes, and the pickup history. */
export default function PickupScreen() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = usePickupOverview(athleteId);
  const issue = useIssuePickupCode();
  const { toast } = useToast();

  const issueFor = (authorisationId: string | null, name: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    issue.mutate(
      { athleteId, authorisationId },
      {
        onSuccess: (code) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          router.push({ pathname: "/safety/code", params: { athleteId, code: code.code } });
        },
        onError: (e) =>
          toast.show({
            variant: "danger",
            label: `Couldn't issue a code for ${name}`,
            description: errorText(e),
          }),
      },
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: "Pickup" }} />
      <QueryState query={q}>
        {(d) => {
          const first = d.athleteName.split(" ")[0] ?? d.athleteName;
          const live = d.codes.filter((c) => c.state === "live");
          const people = [...d.people].sort(
            (a, b) => Number(b.isGuardian) - Number(a.isGuardian) || a.name.localeCompare(b.name),
          );
          return (
            <Screen onRefresh={() => q.refetch()}>
              {d.policy.requireCodeForNonGuardians ? (
                <Callout tone="info" title="Codes at the gate" icon={KeyRound}>
                  {`Anyone who isn't ${first}'s guardian needs a one-time code to collect. Codes last ${Math.round(d.policy.codeTtlMinutes / 60)} hours.`}
                </Callout>
              ) : null}

              <Section title="Live codes">
                {live.length ? (
                  <View className="gap-3">
                    {live.map((c) => (
                      <LiveCode key={c.code} athleteId={athleteId} code={c} />
                    ))}
                  </View>
                ) : (
                  <Text className="px-1 font-body text-muted">No live codes.</Text>
                )}
                <Button
                  variant="secondary"
                  isDisabled={issue.isPending}
                  onPress={() => issueFor(null, "you")}
                  accessibilityLabel={`Issue a pickup code for yourself to collect ${first}`}
                >
                  {issue.isPending ? <Spinner size="sm" /> : <Icon as={KeyRound} size={16} />}
                  <Button.Label className="font-body-semibold">Code for me</Button.Label>
                </Button>
              </Section>

              <Section
                title="Who can collect"
                action="Add"
                onAction={() =>
                  router.push({ pathname: "/safety/pickup-person", params: { athleteId } })
                }
              >
                <View className="gap-3">
                  {people.map((p) => (
                    <PersonCard
                      key={p.id}
                      person={p}
                      busy={issue.isPending}
                      onIssue={() => issueFor(p.id, p.name)}
                      athleteId={athleteId}
                    />
                  ))}
                </View>
                <Button
                  onPress={() =>
                    router.push({ pathname: "/safety/pickup-person", params: { athleteId } })
                  }
                  accessibilityLabel={`Add a person who may collect ${first}`}
                >
                  <Icon as={UserPlus} size={16} color="accent-foreground" />
                  <Button.Label className="font-body-semibold">Add a person</Button.Label>
                </Button>
              </Section>

              <Section title="History">
                {d.history.length ? (
                  <View className="gap-2">
                    {d.history.map((h) => (
                      <HistoryRow key={h.id} event={h} />
                    ))}
                  </View>
                ) : (
                  <Empty compact pictogram="attendance" title={t("mobile.empty.pickups")} />
                )}
              </Section>
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}

function LiveCode({ athleteId, code }: { athleteId: Id<"athlete">; code: PickupCodeView }) {
  const now = useNow(15_000);
  const cancel = useCancelPickupCode();
  const { toast } = useToast();
  const left = countdown(code.expiresAt, now);
  const who = code.forName ?? "You";
  const askCancel = () =>
    Alert.alert("Cancel this code?", `${code.code} will stop working at the gate straight away.`, [
      { text: "Keep", style: "cancel" },
      {
        text: "Cancel code",
        style: "destructive",
        onPress: () =>
          cancel.mutate(
            { code: code.code },
            {
              onSuccess: () => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                toast.show({ variant: "success", label: "Code cancelled" });
              },
              onError: (e) =>
                toast.show({
                  variant: "danger",
                  label: "Couldn't cancel",
                  description: errorText(e),
                }),
            },
          ),
      },
    ]);
  return (
    <Card className="gap-3">
      <PressableFeedback
        accessibilityRole="button"
        accessibilityLabel={`Pickup code for ${who}: ${code.code.split("").join(" ")}. ${left ? `Expires in ${left}` : "Expired"}. Opens the code to share`}
        onPress={() =>
          router.push({ pathname: "/safety/code", params: { athleteId, code: code.code } })
        }
        className="flex-row items-center gap-3"
      >
        <View className="flex-1 gap-1">
          <Text className="font-body-semibold text-sm text-muted">For {who}</Text>
          <DataNum className="text-3xl tracking-[6px]">{code.code}</DataNum>
        </View>
        <View className="items-end gap-1">
          <Pill label={CODE_STATE[code.state].label} tone={CODE_STATE[code.state].tone} />
          <Text className="font-body text-xs text-muted">
            {left ? `Expires in ${left}` : "Expired"}
          </Text>
        </View>
      </PressableFeedback>
      <Button
        size="sm"
        variant="danger-soft"
        isDisabled={cancel.isPending}
        onPress={askCancel}
        accessibilityLabel={`Cancel pickup code for ${who}`}
      >
        <Button.Label className="font-body-semibold">Cancel code</Button.Label>
      </Button>
    </Card>
  );
}

function daysText(p: PickupPersonView): string | null {
  if (!p.days) return null;
  return WEEKDAYS.filter((w) => p.days!.includes(w.day))
    .map((w) => w.short)
    .join(", ");
}

function PersonCard({
  person: p,
  athleteId,
  busy,
  onIssue,
}: {
  person: PickupPersonView;
  athleteId: Id<"athlete">;
  busy: boolean;
  onIssue: () => void;
}) {
  const revoke = useRevokePickupPerson();
  const { toast } = useToast();
  const { firstName, lastName } = splitName(p.name);
  const st = AUTH_STATE[p.state];
  const validity = `${p.validUntil ? `${shortDate(p.validFrom)} – ${shortDate(p.validUntil)}` : `From ${shortDate(p.validFrom)}`}${daysText(p) ? ` · ${daysText(p)}` : ""}`;
  const editable = !p.isGuardian && p.state !== "revoked";

  const askRevoke = () =>
    Alert.alert(
      `Remove ${p.name}?`,
      "They won't be able to collect from now on. Any live codes for them stop working.",
      [
        { text: "Keep", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () =>
            revoke.mutate(
              { id: p.id },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({
                    variant: "success",
                    label: `${p.name} removed from the pickup list`,
                  });
                },
                onError: (e) =>
                  toast.show({
                    variant: "danger",
                    label: "Couldn't remove",
                    description: errorText(e),
                  }),
              },
            ),
        },
      ],
    );

  return (
    <Card className="gap-3">
      <View className="flex-row items-start gap-3">
        <Avatar firstName={firstName} lastName={lastName} seed={p.id} />
        <View className="flex-1 gap-1">
          <Text className="font-body-semibold text-base text-foreground">{p.name}</Text>
          <Text className="font-body text-sm text-muted">
            {p.isGuardian ? "Guardian" : RELATIONSHIP_LABELS[p.relationship]}
            {p.phone ? ` · ${isolate(p.phone)}` : ""}
          </Text>
          <View className="flex-row flex-wrap gap-1.5 pt-1">
            <Pill label={st.label} tone={st.tone} />
            {p.photoRef ? (
              <Pill label="Photo on file" tone="neutral" icon={Camera} />
            ) : (
              <Pill label="No photo" tone="neutral" icon={null} />
            )}
          </View>
          {!p.isGuardian ? (
            <Text className="pt-1 font-body text-xs text-muted">{validity}</Text>
          ) : null}
        </View>
      </View>
      {editable ? (
        <View className="flex-row gap-2">
          {p.state === "active" ? (
            <Button
              size="sm"
              variant="secondary"
              className="flex-1"
              isDisabled={busy}
              onPress={onIssue}
              accessibilityLabel={`Issue a one-time pickup code for ${p.name}`}
            >
              <Icon as={KeyRound} size={14} />
              <Button.Label className="font-body-semibold">Issue code</Button.Label>
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="tertiary"
            className="flex-1"
            onPress={() =>
              router.push({ pathname: "/safety/pickup-person", params: { athleteId, id: p.id } })
            }
            accessibilityLabel={`Edit ${p.name}`}
          >
            <Button.Label className="font-body-semibold">Edit</Button.Label>
          </Button>
          <Button
            size="sm"
            variant="danger-soft"
            isDisabled={revoke.isPending}
            onPress={askRevoke}
            accessibilityLabel={`Remove ${p.name} from the pickup list`}
          >
            <Button.Label className="font-body-semibold">Remove</Button.Label>
          </Button>
        </View>
      ) : null}
      {p.phone && p.state === "active" && !p.isGuardian ? (
        <View className="flex-row items-center gap-1.5">
          <Icon as={Phone} size={12} color="muted" />
          <Text className="font-body text-xs text-muted">
            The coach can call this number at the gate.
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

function HistoryRow({ event: h }: { event: PickupEventView }) {
  const blocked = h.outcome === "blocked";
  const line = blocked
    ? `Blocked: ${h.collectorName} at ${time(h.at)}`
    : `Picked up by ${h.collectorName} at ${time(h.at)}`;
  return (
    <View
      accessible
      accessibilityLabel={`${line}, ${dayLabel(h.at)}. ${h.reason}. Checked by ${h.verifiedByName}`}
      className={`flex-row gap-3 rounded-md border p-3 ${blocked ? "border-danger bg-danger-soft" : "border-border bg-surface"}`}
    >
      <Icon
        as={blocked ? ShieldX : CircleCheck}
        size={18}
        color={blocked ? "danger-soft-foreground" : "success-soft-foreground"}
      />
      <View className="flex-1 gap-0.5">
        <Text
          className={`font-body-semibold text-sm ${blocked ? "text-danger-soft-foreground" : "text-foreground"}`}
        >
          {line}
        </Text>
        <Text className="font-body text-xs text-muted">
          {dayLabel(h.at)}
          {h.eventTitle ? ` · ${h.eventTitle}` : ""} · checked by {h.verifiedByName}
        </Text>
        {blocked ? <Text className="font-body text-xs text-foreground">{h.reason}</Text> : null}
      </View>
    </View>
  );
}
