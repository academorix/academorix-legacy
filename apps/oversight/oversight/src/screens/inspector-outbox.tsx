import { ArrowUpFromLine, CircleCheck, Clock, Lock, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { useFieldWords } from "@/components/field-kit/field-kit";
import { Loading } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { EmptyState } from "@/components/kit-console/empty-state";
import { OverlayConfirm } from "@/components/overlay/overlay";
import { SharedDeviceNotice } from "@/components/shared-device-notice/shared-device-notice";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  useInspectorHomeView,
  useOutbox,
  useOutboxActions,
} from "@/components/inspector-outbox/inspector-outbox";
import { canRetry, childrenOf, type OutboxItem } from "@/functions/outbox.function";
import { useTick } from "@/hooks/use-tick";
import { listGroup, reasonWordOf, stateTone, type Group } from "@/functions/outbox-words.function";

/*
 * The Outbox of the inspector app: everything done on this phone and where it stands, in the order it was
 * done. An item is waiting (it goes by itself, in order, when there is a connection), on its way, sent, not
 * sent (the server refused it, or it ran out of tries) or on hold (something before it was not sent). An item
 * that was not sent is NEVER dropped: it stays here with its reason and, when trying again can help, Retry;
 * the person may discard it on purpose after a question. "Not sent: the visit was closed" is kept too.
 * A photo is a line under the item it belongs to; one the check refused is named there and the item goes
 * without it. The words are the catalogue's; the reasons are stable words (`lib/outbox-words.ts`).
 */

const GROUP_TITLES: Record<
  Group,
  | "oversight.outbox.group.attention"
  | "oversight.outbox.group.waiting"
  | "oversight.outbox.group.sent"
> = {
  attention: "oversight.outbox.group.attention",
  waiting: "oversight.outbox.group.waiting",
  sent: "oversight.outbox.group.sent",
};

function useItemLine() {
  const { t, text } = useI18n();
  const words = useFieldWords();
  // An item's words: the app's own (a sample-world item) or the pack's, as data.
  const itemName = (item: OutboxItem): string =>
    item.subject.label
      ? text(item.subject.label)
      : item.subject.textKey
        ? words.item(item.subject.textKey)
        : "";
  return (item: OutboxItem): string => {
    const p = item.payload;
    switch (p.kind) {
      case "stamp":
        return t(`oversight.inspector.outbox.kind.stamp.${p.stampKind}`);
      case "start":
        return t("oversight.inspector.outbox.kind.start");
      case "answer":
      case "typed":
        return t("oversight.inspector.outbox.kind.answer", { item: itemName(item) });
      case "evidence":
        return t("oversight.inspector.outbox.kind.evidence", { item: itemName(item) });
      case "finding":
        return t("oversight.inspector.outbox.kind.finding", { item: itemName(item) });
      case "addition":
        return t("oversight.inspector.outbox.kind.addition");
      case "event":
        return t(`oversight.inspector.outbox.kind.event.${p.event}`);
      case "pause":
        return t(`oversight.inspector.outbox.kind.pause.${p.reason}`);
      case "resume":
        return t("oversight.inspector.outbox.kind.resume");
      case "incident":
        return t(`oversight.inspector.outbox.kind.incident.${p.incident.kind}`);
      case "close":
        return t("oversight.inspector.outbox.kind.report");
      case "note":
        return t("oversight.inspector.outbox.kind.note");
      case "photo":
        return t("oversight.inspector.outbox.kind.photoOne", { name: p.name });
    }
  };
}

function StateChip({ item }: { item: OutboxItem }) {
  const { t } = useI18n();
  const tone = stateTone(item.state);
  const icon =
    item.state === "sent"
      ? CircleCheck
      : item.state === "failed"
        ? TriangleExclamation
        : item.state === "blocked"
          ? Lock
          : item.state === "sending"
            ? Clock
            : ArrowUpFromLine;
  return <StatusChip icon={icon} label={t(`oversight.outbox.state.${item.state}`)} tone={tone} />;
}

/** Why an item is not sent, in words, with the server's reference for support. */
function Reason({ item, now }: { item: OutboxItem; now: number }) {
  const { t } = useI18n();
  const { time } = useFmt();
  const word = reasonWordOf(item);
  if (!word) return null;
  const retryAt =
    word === "waiting" && item.nextAttemptAt > now
      ? ` ${t("oversight.outbox.retryAt", { time: time(new Date(item.nextAttemptAt).toISOString()) })}`
      : "";
  return (
    <p className="text-xs text-muted">
      {t(`oversight.outbox.reason.${word}`, { count: item.attempts })}
      {retryAt}
      {item.requestId ? ` · ${t("oversight.outbox.reference", { id: item.requestId })}` : ""}
    </p>
  );
}

function Row({
  item,
  all,
  now,
  onDiscard,
}: {
  item: OutboxItem;
  all: readonly OutboxItem[];
  now: number;
  onDiscard: (item: OutboxItem) => void;
}) {
  const { t, text } = useI18n();
  const line = useItemLine();
  const actions = useOutboxActions();
  const kids = childrenOf(all, item.id);
  const name = line(item);
  return (
    <li className="space-y-1.5 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium wrap-break-word">{name}</p>
          <p className="text-xs text-muted">{text(item.subject.academyName)}</p>
        </div>
        <StateChip item={item} />
      </div>
      <Reason item={item} now={now} />
      {kids.length ? (
        <ul aria-label={t("oversight.outbox.photos", { item: name })} className="space-y-1 ps-3">
          {kids.map((kid) => (
            <li key={kid.id} className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="min-w-0 wrap-break-word">{line(kid)}</span>
                <StateChip item={kid} />
              </div>
              <Reason item={kid} now={now} />
              {kid.state === "failed" ? (
                <div className="flex flex-wrap gap-2">
                  {canRetry(kid) ? (
                    <Button size="sm" variant="secondary" onPress={() => actions.retry(kid.id)}>
                      {t("oversight.outbox.retry")}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="ghost" onPress={() => onDiscard(kid)}>
                    {t("oversight.outbox.discard")}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {item.state === "failed" || item.state === "blocked" || item.state === "queued" ? (
        <div className="flex flex-wrap gap-2">
          {item.state === "failed" && canRetry(item) ? (
            <Button
              aria-label={t("oversight.outbox.retryNamed", { name })}
              size="sm"
              variant="secondary"
              onPress={() => actions.retry(item.id)}
            >
              {t("oversight.outbox.retry")}
            </Button>
          ) : null}
          <Button
            aria-label={t("oversight.outbox.discardNamed", { name })}
            size="sm"
            variant="ghost"
            onPress={() => onDiscard(item)}
          >
            {t("oversight.outbox.discard")}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

export function OutboxView() {
  const { t, text } = useI18n();
  const { n, time } = useFmt();
  const outbox = useOutbox();
  const actions = useOutboxActions();
  const home = useInspectorHomeView();
  // The wait of a try that did not get through counts down on the clock.
  const now = useTick(outbox.nextAttemptAt !== null, 5000);
  const [discarding, setDiscarding] = useState<OutboxItem | null>(null);
  const [pending, setPending] = useState(false);
  if (!outbox.ready) return <Loading rows={4} />;
  const { counts, items } = outbox;
  const retriable = items.some((i) => canRetry(i));
  const groups = (["attention", "waiting", "sent"] as const).map(
    (g) => [g, listGroup(items, g)] as const,
  );
  const empty = groups.every(([, list]) => list.length === 0);
  return (
    <div className="space-y-4">
      <header className="mb-4 space-y-0.5">
        <h1 className="type-section-title text-2xl">{t("oversight.inspector.outbox.title")}</h1>
        <p className="text-sm text-muted">
          {counts.unsent > 0
            ? t("oversight.outbox.summary", {
                waiting: n(counts.queued + counts.sending),
                attention: n(counts.attention),
              })
            : t("oversight.inspector.outbox.empty.body")}
        </p>
      </header>

      {counts.unsent > 0 ? (
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-2">
            <Button
              isDisabled={counts.queued === 0 && counts.sending === 0}
              size="sm"
              variant="secondary"
              onPress={actions.sendNow}
            >
              {t("oversight.inspector.outbox.sendNow")}
            </Button>
            {retriable ? (
              <Button size="sm" variant="secondary" onPress={actions.retryAll}>
                {t("oversight.outbox.retryAll")}
              </Button>
            ) : null}
          </div>
          {outbox.online ? null : (
            <p className="text-xs text-muted">{t("oversight.inspector.outbox.needs")}</p>
          )}
        </div>
      ) : null}

      <SharedDeviceNotice enabled />

      {empty ? (
        <EmptyState
          className="py-6"
          title={t("oversight.inspector.outbox.empty.title")}
          why={t("oversight.inspector.outbox.empty.body")}
        />
      ) : (
        groups.map(([group, list]) =>
          list.length ? (
            <section
              key={group}
              aria-labelledby={`outbox-${group}`}
              className="space-y-2 rounded-surface bg-surface p-3.5 shadow-surface"
            >
              <h2 className="type-section-title" id={`outbox-${group}`}>
                {t(GROUP_TITLES[group], { count: n(list.length) })}
              </h2>
              <ul className="divide-y divide-separator">
                {list.map((item) => (
                  <Row key={item.id} all={items} item={item} now={now} onDiscard={setDiscarding} />
                ))}
              </ul>
            </section>
          ) : null,
        )
      )}

      {home.data?.sent.length ? (
        <section className="space-y-2">
          <h2 className="type-section-title">{t("oversight.inspector.outbox.sentToday")}</h2>
          <ul className="space-y-2">
            {home.data.sent.map((s) => (
              <li
                key={s.inspectionId}
                className="space-y-0.5 rounded-surface bg-surface p-3.5 text-sm shadow-surface"
              >
                <p className="font-semibold">{text(s.academy.name)}</p>
                <p className="text-xs text-muted">
                  {t("oversight.inspector.outbox.sentLine", {
                    findings:
                      s.findings === 0
                        ? t("oversight.finding.none")
                        : t("oversight.inspector.findings.count", { count: s.findings }),
                  })}{" "}
                  · {t("oversight.inspector.outbox.sentAt", { time: s.at })}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {outbox.nextAttemptAt !== null ? (
        <p className="text-xs text-muted">
          {t("oversight.outbox.nextTry", {
            time: time(new Date(outbox.nextAttemptAt).toISOString()),
          })}
        </p>
      ) : null}

      <OverlayConfirm
        body={t("oversight.outbox.discard.body")}
        confirmLabel={t("oversight.outbox.discard")}
        isOpen={discarding !== null}
        isPending={pending}
        title={t("oversight.outbox.discard.title")}
        tone="danger"
        onCancel={() => setDiscarding(null)}
        onConfirm={() => {
          if (!discarding) return;
          setPending(true);
          void actions.discard(discarding.id).finally(() => {
            setPending(false);
            setDiscarding(null);
          });
        }}
      />
    </div>
  );
}
