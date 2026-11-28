import type { SyncVisit, VisitPack } from "@academorix/oversight-api";
import * as Haptics from "expo-haptics";
import { Button, Separator, useToast } from "heroui-native";
import { Inbox } from "lucide-react-native";
import { Fragment, useEffect, useState } from "react";
import { Alert, Text, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { Screen, SectionLabel } from "@/components/screen";
import { CHANGE_WORD, EntryStateChip, WordChip, useItemLabel } from "@/components/work";
import { useDataLayer, useOutbox } from "@/lib/data/provider";
import { syncedRecords } from "@/lib/data/sync";
import { useI18n, type AppKey } from "@/lib/i18n";
import { changeSubjectOf } from "@/lib/inspect/actions";
import { useOutboxActions } from "@/lib/inspect/use-visit-work";
import { syncVisitOf, visitPackOf } from "@/lib/inspect/work";
import type { OutboxItem } from "@/lib/outbox/types";

/*
 * The outbox (M2, ACA-1329): every change made on this phone that the server does not have yet, in
 * the order it will be sent. A row names what it is and where (never the words typed); a refused
 * one says why in a word and can be sent again or discarded. Discarding deletes it from the phone
 * for good, with what the visit's screen showed for it.
 */

const REFUSAL_WORD: Readonly<Record<string, AppKey>> = {
  place_not_confirmed: "oversight.mobile.outbox.refusal.placeNotConfirmed",
  not_today: "oversight.mobile.outbox.refusal.notToday",
  visit_closed: "oversight.mobile.outbox.refusal.visitClosed",
  already_started: "oversight.mobile.outbox.refusal.alreadyStarted",
  pack_version_mismatch: "oversight.mobile.outbox.refusal.packChanged",
  evidence_missing: "oversight.mobile.outbox.refusal.evidenceMissing",
  integrity_missing: "oversight.mobile.outbox.refusal.integrityMissing",
};

interface Kept {
  visits: Map<string, SyncVisit>;
  packs: Map<string, VisitPack>;
  /** The outbox's items when they were read: a change (an item sent or discarded) reads them again. */
  readFor: unknown;
}

function useKept(): Kept {
  const { layer } = useDataLayer();
  const outbox = useOutbox();
  const [kept, setKept] = useState<Kept>({ visits: new Map(), packs: new Map(), readFor: null });
  useEffect(() => {
    if (!layer) return;
    let cancelled = false;
    const readFor = outbox.items;
    void Promise.all([
      syncedRecords(layer.store.db, "visit"),
      syncedRecords(layer.store.db, "visit_pack"),
    ])
      .then(([visits, packs]) => {
        if (cancelled) return;
        const v = new Map<string, SyncVisit>();
        for (const r of visits) {
          const visit = syncVisitOf(r.body);
          if (visit) v.set(r.id, visit);
        }
        const p = new Map<string, VisitPack>();
        for (const r of packs) {
          const pack = visitPackOf(r.body);
          if (pack) p.set(r.id, pack);
        }
        setKept({ visits: v, packs: p, readFor });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [layer, outbox.items]);
  return kept;
}

function Row({ item, kept }: { item: OutboxItem; kept: Kept }) {
  const { t, text } = useI18n();
  const { toast } = useToast();
  const label = useItemLabel();
  const actions = useOutboxActions();
  const subject = changeSubjectOf(item);
  const visit = subject.inspectionId ? kept.visits.get(subject.inspectionId) : undefined;
  const packItem =
    subject.inspectionId && subject.itemKey
      ? kept.packs.get(subject.inspectionId)?.items.find((i) => i.key === subject.itemKey)
      : undefined;
  const what = t(CHANGE_WORD[subject.kind], { item: packItem ? label(packItem) : "" });
  const where = visit ? text(visit.row.academy.name) : null;
  const failed = item.state === "failed";
  const refusal = item.lastError
    ? t(REFUSAL_WORD[item.lastError] ?? "oversight.mobile.outbox.refusal.other")
    : null;

  const retry = async () => {
    try {
      await actions.retry(item.id);
    } catch {
      toast.show({ variant: "danger", label: t("oversight.mobile.outbox.actionFailed") });
    }
  };
  const discard = () =>
    Alert.alert(
      t("oversight.mobile.outbox.discardTitle"),
      t("oversight.mobile.outbox.discardBody"),
      [
        { text: t("oversight.mobile.outbox.cancel"), style: "cancel" },
        {
          text: t("oversight.mobile.outbox.discard"),
          style: "destructive",
          onPress: () => {
            void actions
              .discard(item.id)
              .then(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning))
              .catch(() =>
                toast.show({ variant: "danger", label: t("oversight.mobile.outbox.actionFailed") }),
              );
          },
        },
      ],
    );

  return (
    <View className="gap-2 px-4 py-3">
      <View accessible className="gap-1">
        <Text className="font-body-medium text-base text-foreground">{what}</Text>
        {where ? <Text className="font-body text-sm text-muted">{where}</Text> : null}
        <View className="flex-row flex-wrap items-center gap-2">
          {item.state === "sending" ? (
            <WordChip label={t("oversight.mobile.outbox.sending")} tone="accent" />
          ) : (
            <EntryStateChip state={failed ? "failed" : "waiting"} />
          )}
          {item.attempts > 0 ? (
            <Text className="font-body text-xs text-muted">
              {t("oversight.mobile.outbox.attempts", { count: item.attempts })}
            </Text>
          ) : null}
        </View>
        {failed && refusal ? (
          <Text className="font-body text-sm text-danger">{refusal}</Text>
        ) : null}
      </View>
      {failed ? (
        <View className="flex-row gap-2">
          <Button size="sm" variant="secondary" onPress={() => void retry()}>
            <Button.Label>{t("oversight.mobile.outbox.retry")}</Button.Label>
          </Button>
          <Button size="sm" variant="danger-soft" onPress={discard}>
            <Button.Label>{t("oversight.mobile.outbox.discard")}</Button.Label>
          </Button>
        </View>
      ) : null}
    </View>
  );
}

export default function OutboxScreen() {
  const { t } = useI18n();
  const { toast } = useToast();
  const outbox = useOutbox();
  const actions = useOutboxActions();
  const kept = useKept();
  const [sending, setSending] = useState(false);

  const sendNow = async () => {
    setSending(true);
    try {
      await actions.sendNow();
    } catch {
      toast.show({ variant: "danger", label: t("oversight.mobile.outbox.actionFailed") });
    } finally {
      setSending(false);
    }
  };

  if (outbox.ready && outbox.items.length === 0)
    return (
      <EmptyState
        body={t("oversight.mobile.outbox.emptyBody")}
        icon={Inbox}
        title={t("oversight.mobile.outbox.emptyTitle")}
      />
    );

  const status = outbox.paused
    ? t("oversight.mobile.outbox.strip.paused")
    : outbox.offline
      ? t("oversight.mobile.outbox.strip.offline", { count: outbox.pending })
      : t("oversight.mobile.outbox.strip.waiting", { count: outbox.pending });

  return (
    <Screen>
      <Text accessibilityLiveRegion="polite" className="font-body text-sm text-foreground">
        {status}
      </Text>
      <Text className="font-body text-xs text-muted">{t("oversight.mobile.outbox.order")}</Text>
      <Button
        accessibilityState={{ busy: sending || outbox.sending }}
        isDisabled={sending || outbox.sending || !actions.ready || outbox.paused !== null}
        size="md"
        variant="secondary"
        onPress={() => void sendNow()}
      >
        <Button.Label>{t("oversight.mobile.outbox.sendNow")}</Button.Label>
      </Button>
      <SectionLabel>{t("oversight.mobile.outbox.waitingSection")}</SectionLabel>
      <View className="rounded-xl bg-surface">
        {outbox.items.map((item, i) => (
          <Fragment key={item.id}>
            {i > 0 ? <Separator /> : null}
            <Row item={item} kept={kept} />
          </Fragment>
        ))}
      </View>
    </Screen>
  );
}
