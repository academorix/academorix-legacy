import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Button, Separator, useThemeColor, useToast } from "heroui-native";
import { ClipboardList, Flag, ImageOff } from "lucide-react-native";
import { Fragment } from "react";
import { Pressable, Text, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ForwardChevron } from "@/components/icons";
import { Loading, Screen, SectionLabel } from "@/components/screen";
import { VisitStatusChip } from "@/components/status-chips";
import {
  EntryStateChip,
  OUTCOME_WORD,
  OutboxStrip,
  OutcomeChip,
  PROBLEM_WORD,
  SECTION_WORD,
  WordChip,
  useItemLabel,
  useStateWord,
} from "@/components/work";
import { isolate, useI18n } from "@/lib/i18n";
import { planStart } from "@/lib/inspect/actions";
import { useVisitWork } from "@/lib/inspect/use-visit-work";
import type { ItemWork } from "@/lib/inspect/work";

/*
 * A visit's checklist on the phone (M2, ACA-1329): the pack downloaded for working with no signal,
 * the arrival, every item with its answer and finding, the quick notes and the close. Everything the
 * inspector does is kept on the phone first (the encrypted store) and sent in order when there is a
 * connection; each row says whether the server has it yet.
 */

function ItemRow({ work, id, disabled }: { work: ItemWork; id: string; disabled: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const label = useItemLabel();
  const stateWord = useStateWord();
  const muted = useThemeColor("muted");
  const name = label(work.item);
  const answer = work.answer;
  const answerWord = answer
    ? answer.outcome
      ? t(OUTCOME_WORD[answer.outcome])
      : t("oversight.mobile.work.answered")
    : t("oversight.mobile.work.notAnswered");
  const parts = [name, answerWord];
  if (answer && answer.state !== "sent") parts.push(stateWord(answer.state));
  if (work.findingMissing) parts.push(t("oversight.mobile.work.findingNeeded"));
  if (work.evidenceMissing) parts.push(t("oversight.mobile.work.evidenceNeeded"));
  if (work.finding) parts.push(t("oversight.mobile.work.findingMarker"));
  return (
    <Pressable
      accessibilityHint={t("oversight.mobile.work.rowHint")}
      accessibilityLabel={parts.join(", ")}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:bg-default"
      disabled={disabled}
      onPress={() => router.push({ pathname: "/work/item", params: { id, key: work.item.key } })}
    >
      <View className="flex-1 gap-1.5">
        <Text className="font-body-medium text-base text-foreground">{name}</Text>
        <View className="flex-row flex-wrap gap-1.5">
          {answer ? (
            <OutcomeChip outcome={answer.outcome} />
          ) : (
            <WordChip label={t("oversight.mobile.work.notAnswered")} tone="default" />
          )}
          {answer ? <EntryStateChip state={answer.state} /> : null}
          {work.finding ? (
            <WordChip icon={Flag} label={t("oversight.mobile.work.findingMarker")} tone="danger" />
          ) : null}
          {work.findingMissing ? (
            <WordChip label={t("oversight.mobile.work.findingNeeded")} tone="warning" />
          ) : null}
          {work.evidenceMissing ? (
            <WordChip
              icon={ImageOff}
              label={t("oversight.mobile.work.evidenceNeeded")}
              tone="warning"
            />
          ) : null}
        </View>
      </View>
      <ForwardChevron color={muted} />
    </Pressable>
  );
}

export default function VisitWorkScreen() {
  const { t, td, text, format } = useI18n();
  const router = useRouter();
  const { toast } = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { status, work, outbox, syncing, act, download } = useVisitWork(id);

  if (status === "unavailable")
    return (
      <EmptyState
        body={t("oversight.mobile.work.storeUnavailableBody")}
        icon={ClipboardList}
        title={t("oversight.mobile.work.storeUnavailableTitle")}
      />
    );
  if (!work) return <Loading label={t("oversight.mobile.loading")} />;

  const getPack = async () => {
    const ok = await download();
    if (!ok)
      toast.show({ variant: "danger", label: t("oversight.mobile.work.pack.downloadFailed") });
  };

  if (!work.visit && !work.pack)
    return (
      <EmptyState
        action={{ label: t("oversight.mobile.work.pack.download"), onPress: () => void getPack() }}
        body={t("oversight.mobile.work.goneBody")}
        icon={ClipboardList}
        title={t("oversight.mobile.work.goneTitle")}
      />
    );

  const arrive = async () => {
    const check = planStart(work);
    if (!check.ok) {
      toast.show({ variant: "warning", label: t(PROBLEM_WORD[check.problem]) });
      return;
    }
    if (await act(check)) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else toast.show({ variant: "danger", label: t("oversight.mobile.work.keepFailed") });
  };

  const row = work.visit?.row ?? null;
  const pack = work.pack;
  const answerable = work.started && !work.closed && pack !== null;

  return (
    <>
      <Stack.Screen
        options={{ title: row ? text(row.academy.name) : t("oversight.mobile.work.title") }}
      />
      <Screen onRefresh={() => void getPack()} refreshing={syncing}>
        {row ? (
          <View accessible className="gap-2">
            <Text className="font-body text-sm text-muted">
              {[
                isolate(row.time),
                td(`oversight.visit.kind.${row.kind}`, row.kind),
                text(row.branch.name),
              ].join(" · ")}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              <VisitStatusChip status={row.status} />
            </View>
          </View>
        ) : null}

        <OutboxStrip outbox={outbox} />

        {pack ? (
          <Text className="font-body text-sm text-muted">
            {t("oversight.mobile.work.pack.onPhone", { count: pack.items.length })}
            {pack.packRef.version !== undefined
              ? ` · ${t("oversight.mobile.work.pack.version", { version: format.number(pack.packRef.version) })}`
              : ""}
          </Text>
        ) : (
          <View className="gap-3 rounded-xl bg-surface p-4">
            <Text accessibilityRole="header" className="font-heading text-base text-foreground">
              {t("oversight.mobile.work.pack.missingTitle")}
            </Text>
            <Text className="font-body text-sm text-muted">
              {t("oversight.mobile.work.pack.missingBody")}
            </Text>
            <Button
              accessibilityState={{ busy: syncing }}
              isDisabled={syncing}
              size="md"
              variant="secondary"
              onPress={() => void getPack()}
            >
              <Button.Label>{t("oversight.mobile.work.pack.download")}</Button.Label>
            </Button>
          </View>
        )}

        {pack && !work.started && !work.closed ? (
          <View className="gap-2">
            <Button
              accessibilityHint={t("oversight.mobile.work.arriveHint")}
              size="lg"
              variant="primary"
              onPress={() => void arrive()}
            >
              <Button.Label>{t("oversight.mobile.work.arrive")}</Button.Label>
            </Button>
            {work.startState === "failed" ? (
              <Text className="font-body text-sm text-danger">
                {t("oversight.mobile.work.arriveRefused")}
              </Text>
            ) : (
              <Text className="font-body text-sm text-muted">
                {t("oversight.mobile.work.arriveFirst")}
              </Text>
            )}
          </View>
        ) : null}

        {work.started && work.startState ? (
          <View className="flex-row flex-wrap items-center gap-2">
            <WordChip label={t("oversight.mobile.work.arrived")} tone="accent" />
            <EntryStateChip state={work.startState} />
          </View>
        ) : null}

        {work.closed ? (
          <View className="gap-1 rounded-xl bg-surface p-4">
            <Text className="font-body-medium text-sm text-foreground">
              {work.closeState === "waiting"
                ? t("oversight.mobile.work.closedWaiting")
                : t("oversight.mobile.work.closed")}
            </Text>
          </View>
        ) : null}

        {pack ? (
          <Text
            accessibilityLiveRegion="polite"
            className="font-body-medium text-sm text-foreground"
          >
            {t("oversight.mobile.work.progress", {
              answered: work.totals.answered,
              total: work.totals.items,
            })}
          </Text>
        ) : null}

        {work.sections.map((section) => (
          <View key={section.key} className="gap-1">
            <SectionLabel>{t(SECTION_WORD[section.key])}</SectionLabel>
            <View className="rounded-xl bg-surface">
              {section.items.map((w, i) => (
                <Fragment key={w.item.key}>
                  {i > 0 ? <Separator /> : null}
                  <ItemRow disabled={!pack} id={id} work={w} />
                </Fragment>
              ))}
            </View>
          </View>
        ))}

        <SectionLabel>{t("oversight.mobile.work.notesSection")}</SectionLabel>
        {work.notes.length > 0 ? (
          <View className="rounded-xl bg-surface">
            {work.notes.map((note, i) => (
              <Fragment key={note.seq}>
                {i > 0 ? <Separator /> : null}
                <View accessible className="gap-1.5 px-4 py-3">
                  <Text className="font-body text-sm text-foreground">{note.text}</Text>
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text className="font-body text-xs text-muted">
                      {format.time(new Date(note.at))}
                    </Text>
                    <EntryStateChip state={note.state} />
                  </View>
                </View>
              </Fragment>
            ))}
          </View>
        ) : null}
        <Button
          isDisabled={work.closed}
          size="md"
          variant="secondary"
          onPress={() => router.push({ pathname: "/work/note", params: { id } })}
        >
          <Button.Label>{t("oversight.mobile.work.addNote")}</Button.Label>
        </Button>

        {pack && !work.closed ? (
          <>
            <SectionLabel>{t("oversight.mobile.work.closeSection")}</SectionLabel>
            <Button
              accessibilityHint={t("oversight.mobile.work.closeHint")}
              isDisabled={!answerable}
              size="md"
              variant={work.canClose ? "primary" : "tertiary"}
              onPress={() => router.push({ pathname: "/work/close", params: { id } })}
            >
              <Button.Label>{t("oversight.mobile.work.close")}</Button.Label>
            </Button>
            {!work.canClose && work.started ? (
              <Text className="font-body text-sm text-muted">
                {t("oversight.mobile.work.closeMissing", { count: work.missing.length })}
              </Text>
            ) : null}
          </>
        ) : null}
      </Screen>
    </>
  );
}
