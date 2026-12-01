import { useAssistantThreads, useDeleteAssistantThread } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState } from "react";

import { InlineConfirm } from "@/components/platform/inline-confirm";
import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { formatDate } from "#components/dashboard/format";
import { summariseThreads, THREAD_PURGE_DAYS } from "./memory-model";

/*
 * Sidekick settings → Me → "What the assistant remembers" (board R1-105). The server keeps no
 * profile of a person beyond their preferences (the rows above) and their saved conversations
 * (`ai.threads`, the owner's own, purged 90 days after the last message). This card shows only the
 * conversations the server lists and offers to delete them; the delete runs through the same
 * mutation as the panel's, one conversation at a time.
 */
export function MemoryCard() {
  const t = useT();
  const q = useAssistantThreads({ limit: 50 });
  const del = useDeleteAssistantThread();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const threads = q.data?.threads ?? [];
  const s = summariseThreads(threads, q.data?.nextCursor ?? null);

  const deleteAll = async () => {
    setBusy(true);
    let done = 0;
    try {
      for (const th of threads) {
        await del.mutateAsync({ id: th.id });
        done += 1;
      }
      notify.success(t("console.assistant.memory.deleted", { count: done }));
    } catch (e) {
      notify.danger(errorSentence(e));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  return (
    <section
      aria-labelledby="sidekick-memory"
      className="relative space-y-2 rounded-surface border border-separator px-4 py-3"
      data-testid="sidekick-memory"
    >
      <h3 className="type-small m-0 font-semibold" id="sidekick-memory">
        {t("console.assistant.memory.heading")}
      </h3>
      <p className="type-small m-0 text-muted">
        {t("console.assistant.memory.hint", { days: THREAD_PURGE_DAYS })}
      </p>
      {q.isError ? (
        <p className="type-small m-0 text-danger" role="alert">
          {errorSentence(q.error)}
        </p>
      ) : q.isPending ? (
        <p className="type-small m-0 text-muted" role="status">
          {t("console.assistant.settings.loading")}
        </p>
      ) : s.count === 0 ? (
        <p className="type-small m-0">{t("console.assistant.memory.none")}</p>
      ) : (
        <>
          <p className="type-small m-0">
            {t(
              s.maybeMore
                ? "console.assistant.memory.summaryMore"
                : "console.assistant.memory.summary",
              {
                count: s.count,
                messages: s.messages,
                date: s.lastAt ? formatDate(s.lastAt) : "",
              },
            )}
          </p>
          <Button
            className="min-h-11 sm:min-h-8"
            isPending={busy}
            size="sm"
            variant="danger-soft"
            onPress={() => setAsking(true)}
          >
            {t("console.assistant.memory.delete")}
          </Button>
        </>
      )}
      <InlineConfirm
        body={t("console.assistant.memory.confirmBody")}
        cancelLabel={t("console.assistant.memory.cancel")}
        confirmLabel={t("console.assistant.memory.confirm", { count: s.count })}
        isOpen={asking}
        title={t("console.assistant.memory.confirmTitle")}
        onCancel={() => setAsking(false)}
        onConfirm={deleteAll}
      />
    </section>
  );
}
