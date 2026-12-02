import type { CoachNote, CoachNoteVisibility } from "@academorix/api";
import { useAddCoachNote, useAthleteNotes, useSetCoachNoteVisibility } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { router } from "expo-router";
import { Button, Skeleton } from "heroui-native";
import { ChevronRight, Eye, EyeOff } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import {
  FormatBar,
  useKeyboardBar,
  useTextFormat,
} from "@/src/components/keyboard-format-bar/keyboard-format-bar";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { ChoiceChip } from "@/src/components/ui/choice-chip";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { Pill } from "@/src/components/ui/pill";
import { queryView } from "@/src/components/ui/query-view";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { Face } from "@/src/components/ui/staff-avatar";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { dayLabel } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";
import { useToast } from "@/src/functions/toast.function";
import { FormField } from "@/src/components/ui/form-field";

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
  const online = useIsOnline();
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
        onError: (e) => toastFailure(toast, t("mobile.feedback.wentWrong"), e),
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
      <Text className="font-body text-base text-foreground">{memberText(note.body)}</Text>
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
            isDisabled={m.isPending || !online}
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
    <ChoiceChip testID={testID} label={label} selected={selected} onPress={onPress} size="touch" />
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
  const online = useIsOnline();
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
      <FormField
        label={t("mobile.coachNotes.newLabel")}
        labelClassName="font-body-semibold"
        multiline
        rows={4}
        inputRef={bodyRef}
        value={body}
        onChangeText={setBody}
        placeholder={t("mobile.coachNotes.placeholder")}
        inputClassName="font-body"
        inputProps={{
          onFocus: () => setFocused(true),
          onBlur: () => setFocused(false),
          ...bodyInput,
          maxLength: NOTE_MAX,
        }}
      />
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
      {!online ? (
        <Text
          testID="note.add.offline"
          accessibilityLiveRegion="polite"
          className="font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
      <Button
        variant="primary"
        testID="note.add"
        isDisabled={m.isPending || !online}
        onPress={submit}
        accessibilityLabel={t("mobile.coachNotes.add")}
        className="min-h-11 self-start"
      >
        {m.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">{t("mobile.coachNotes.add")}</Button.Label>
      </Button>
    </View>
  );
}

/**
 * The one line that says why the share buttons are off: the share is never queued, so offline it
 * waits for a connection. Shown once above a list of notes, only when a note can be shared.
 */
export function NotesOfflineLine({ notes }: { notes: readonly CoachNote[] }) {
  const { t } = useI18n();
  const online = useIsOnline();
  if (online || !notes.some((n) => n.canShare)) return null;
  return (
    <Text
      testID="notes.share.offline"
      accessibilityLiveRegion="polite"
      className="font-body text-xs text-muted"
    >
      {t("mobile.offline.needsConnection")}
    </Text>
  );
}

/**
 * A notes load that did not finish: the title says what did not load, the shared description says
 * why (no connection, or the server), and Try again is there when trying again can help.
 */
function NotesFailed({
  error,
  online,
  onRetry,
}: {
  error: unknown;
  online: boolean;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const copy = ERROR_COPY[errorKind(error, online)];
  return (
    <Notice
      tone="warning"
      title={t("mobile.queryState.title.notes")}
      testID="notes.error"
      action={
        copy.action === "retry" ? (
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11 self-start"
            testID="notes.retry"
            accessibilityLabel={t("mobile.queryState.retry")}
            onPress={onRetry}
          >
            <Button.Label>{t("mobile.queryState.retry")}</Button.Label>
          </Button>
        ) : undefined
      }
    >
      {t(copy.descriptionKey)}
    </Notice>
  );
}

/**
 * The athlete profile's notes: staff see every note on their teams and may add one; the family
 * sees only what the coach shared. Hidden when there is nothing to show and nothing to add. A load
 * that failed or is paused offline says so (with Try again); it never reads as "no notes".
 */
export function AthleteNotesSection({
  athleteId,
  teams,
}: {
  athleteId: Id<"athlete">;
  teams: readonly { id: Id<"team">; name: string }[];
}) {
  const { t } = useI18n();
  const online = useIsOnline();
  const q = useAthleteNotes(athleteId);
  if (!q.data) {
    const view = queryView(q, online);
    // Switched off, not allowed or gone: a fact about this viewer, not a fault.
    if (view === "notAvailable" || view === "notFound") return null;
    if (view === "error" && errorKind(q.error, online) === "forbidden") return null;
    return (
      <Section title={t("mobile.coachNotes.title")}>
        {view === "loading" ? (
          <Skeleton testID="state.loading" className="h-20 w-full rounded-md" />
        ) : (
          <NotesFailed error={q.error} online={online} onRetry={() => void q.refetch()} />
        )}
      </Section>
    );
  }
  const { items, canAdd } = q.data;
  if (!items.length && !canAdd) return null;
  return (
    <Section title={t("mobile.coachNotes.title")}>
      <View className="gap-3">
        {canAdd ? <NoteComposer athleteId={athleteId} teams={teams} /> : null}
        <NotesOfflineLine notes={items} />
        {items.map((n) => (
          <NoteCard key={n.id} note={n} />
        ))}
      </View>
    </Section>
  );
}
