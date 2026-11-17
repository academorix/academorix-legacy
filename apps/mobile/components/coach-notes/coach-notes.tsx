import type { CoachNote, CoachNoteVisibility } from "@academorix/api";
import { useAddCoachNote, useAthleteNotes, useSetCoachNoteVisibility } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button, Label, PressableFeedback, Skeleton, TextArea, TextField } from "heroui-native";
import { ChevronRight, Eye, EyeOff } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { FormatBar, useKeyboardBar, useTextFormat } from "@/components/keyboard-format-bar";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Section } from "@/components/ui/section";
import { StripeRow } from "@/components/ui/stripe-row";
import { Face } from "@/components/ui/staff-avatar";
import { dayLabel } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { programmeOf } from "@/lib/programme";
import { useToast } from "@/lib/toast";

/*
 * Coach notes (row 2.57). The server decides who sees what: a family's list only ever holds
 * `family` notes, and `canAdd` / `canShare` say what the viewer may do — never recomputed here.
 */

const NOTE_MAX = 2000;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** First word and the rest of a full name (the notes feed sends one string). */
function splitName(full: string): { firstName: string; lastName: string } {
  const [first = "", ...rest] = full.trim().split(/\s+/);
  return { firstName: first, lastName: rest.join(" ") };
}

/**
 * One note on the kit's stripe row: the programme stripe when the screen knows the team's sport,
 * the athlete's face and name above the note on the feed (it opens their profile), the note's
 * words, who may see it (words and an icon, not only colour) and the share toggle when the
 * server says `canShare`. On an athlete's own profile the note shows its author instead.
 */
export function NoteCard({
  note,
  showAthlete = false,
  sportKey,
}: {
  note: CoachNote;
  showAthlete?: boolean;
  /** The team's sport, for the stripe and the face's programme ring; none = no stripe. */
  sportKey?: string | null;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const m = useSetCoachNoteVisibility();
  const shared = note.visibility === "family";
  const next: CoachNoteVisibility = shared ? "coach_only" : "family";
  const toggle = () =>
    m.mutate(
      { noteId: note.id, visibility: next },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: t(shared ? "mobile.coachNotes.unshared" : "mobile.coachNotes.shared"),
          });
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({ variant: "danger", label: errorText(e) });
        },
      },
    );
  const meta = [
    showAthlete ? note.authorName : null,
    note.teamName,
    note.period,
    dayLabel(note.createdAt),
  ]
    .filter(Boolean)
    .join(" · ");
  const name = splitName(note.athleteName);
  const content = (
    <>
      <Text className="font-body text-base text-foreground">{note.body}</Text>
      <View className="flex-row flex-wrap items-center gap-2">
        <Pill
          rowHeight
          icon={shared ? Eye : EyeOff}
          label={t(
            shared
              ? "mobile.coachNotes.visibility.family"
              : "mobile.coachNotes.visibility.coachOnly",
          )}
          tone={shared ? "info" : "neutral"}
        />
        {note.canShare ? (
          <Button
            variant="secondary"
            size="sm"
            testID={`note.share.${note.id}`}
            className="ms-auto min-h-11"
            isDisabled={m.isPending}
            onPress={toggle}
            accessibilityLabel={t(shared ? "mobile.coachNotes.unshare" : "mobile.coachNotes.share")}
          >
            {m.isPending ? <ButtonSpinner /> : <Icon as={shared ? EyeOff : Eye} size={14} />}
            <Button.Label className="font-body-semibold">
              {t(shared ? "mobile.coachNotes.unshare" : "mobile.coachNotes.share")}
            </Button.Label>
          </Button>
        ) : null}
      </View>
    </>
  );
  const stripe = sportKey ? { programme: programmeOf(sportKey) } : { stripe: false as const };
  if (!showAthlete)
    return (
      <StripeRow
        testID={`note.${note.id}`}
        {...stripe}
        title={note.authorName}
        subtitle={meta}
        subtitleLines={2}
      >
        {content}
      </StripeRow>
    );
  return (
    <StripeRow
      testID={`note.${note.id}`}
      {...stripe}
      title={note.athleteName}
      subtitle={meta}
      subtitleLines={2}
      accessibilityLabel={t("mobile.coachNotes.openAthlete", { name: note.athleteName })}
      onPress={() => router.push({ pathname: "/players/[id]", params: { id: note.athleteId } })}
      leading={
        <Face
          kind="athlete"
          size="base"
          firstName={name.firstName}
          lastName={name.lastName}
          seed={note.athleteId}
          {...(sportKey ? { sportKey } : {})}
        />
      }
      trailing={<Icon as={ChevronRight} mirror size={18} color="muted" />}
      footer={content}
    />
  );
}

function Choice({
  label,
  selected,
  onPress,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <PressableFeedback
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      className={`min-h-11 justify-center rounded-full border px-4 ${selected ? "border-link bg-surface-secondary" : "border-border bg-surface"}`}
    >
      <Text className={`font-body-semibold text-sm ${selected ? "text-foreground" : "text-muted"}`}>
        {label}
      </Text>
    </PressableFeedback>
  );
}

/** Write a note on one of the athlete's teams; coach-only unless the coach shares it. */
function NoteComposer({
  athleteId,
  teams,
}: {
  athleteId: Id<"athlete">;
  teams: readonly { id: Id<"team">; name: string }[];
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const m = useAddCoachNote();
  const [body, setBody] = useState("");
  const [teamId, setTeamId] = useState<Id<"team"> | null>(teams[0]?.id ?? null);
  const [visibility, setVisibility] = useState<CoachNoteVisibility>("coach_only");
  const [problem, setProblem] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const { ref: bodyRef, apply: applyFormat, inputProps: bodyInput } = useTextFormat(body, setBody);
  // Formatting bar above the keyboard while the note has focus (row 4.23).
  useKeyboardBar(focused ? <FormatBar onAction={applyFormat} /> : null);
  if (!teams.length) return null;
  const submit = () => {
    if (!body.trim()) return setProblem(t("mobile.coachNotes.empty"));
    if (!teamId) return;
    setProblem(null);
    m.mutate(
      { athleteId, teamId, body: body.trim(), visibility },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setBody("");
          setVisibility("coach_only");
          toast.show({ variant: "success", label: t("mobile.coachNotes.saved") });
        },
        onError: (e) => setProblem(errorText(e)),
      },
    );
  };
  return (
    <View className="gap-3 rounded-md border border-border bg-surface p-4">
      <TextField>
        <Label className="font-body-semibold">{t("mobile.coachNotes.newLabel")}</Label>
        <TextArea
          ref={bodyRef}
          value={body}
          onChangeText={setBody}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          {...bodyInput}
          placeholder={t("mobile.coachNotes.placeholder")}
          numberOfLines={4}
          maxLength={NOTE_MAX}
          className="font-body"
        />
      </TextField>
      {teams.length > 1 ? (
        <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
          {teams.map((tm) => (
            <Choice
              key={tm.id}
              testID={`note.team.${tm.id}`}
              label={tm.name}
              selected={tm.id === teamId}
              onPress={() => setTeamId(tm.id)}
            />
          ))}
        </View>
      ) : null}
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t("mobile.coachNotes.whoSees")}
        className="flex-row flex-wrap gap-2"
      >
        <Choice
          testID="note.visibility.coachOnly"
          label={t("mobile.coachNotes.visibility.coachOnly")}
          selected={visibility === "coach_only"}
          onPress={() => setVisibility("coach_only")}
        />
        <Choice
          testID="note.visibility.family"
          label={t("mobile.coachNotes.visibility.family")}
          selected={visibility === "family"}
          onPress={() => setVisibility("family")}
        />
      </View>
      {visibility === "family" ? (
        <Text className="font-body text-xs text-muted">{t("mobile.coachNotes.familyHint")}</Text>
      ) : null}
      {problem ? (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-danger">
          {problem}
        </Text>
      ) : null}
      <Button
        variant="primary"
        testID="note.add"
        isDisabled={m.isPending}
        onPress={submit}
        accessibilityLabel={t("mobile.coachNotes.add")}
        className="self-start"
      >
        {m.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">{t("mobile.coachNotes.add")}</Button.Label>
      </Button>
    </View>
  );
}

/**
 * The athlete profile's notes: staff see every note on their teams and may add one; the family
 * sees only what the coach shared. Hidden when there is nothing to show and nothing to add.
 */
export function AthleteNotesSection({
  athleteId,
  teams,
}: {
  athleteId: Id<"athlete">;
  teams: readonly { id: Id<"team">; name: string }[];
}) {
  const { t } = useI18n();
  const q = useAthleteNotes(athleteId);
  if (q.isError) return null;
  if (!q.data)
    return (
      <Section title={t("mobile.coachNotes.title")}>
        <Skeleton className="h-20 w-full rounded-md" />
      </Section>
    );
  const { items, canAdd } = q.data;
  if (!items.length && !canAdd) return null;
  return (
    <Section title={t("mobile.coachNotes.title")}>
      <View className="gap-3">
        {canAdd ? <NoteComposer athleteId={athleteId} teams={teams} /> : null}
        {items.map((n) => (
          <NoteCard key={n.id} note={n} />
        ))}
      </View>
    </Section>
  );
}
