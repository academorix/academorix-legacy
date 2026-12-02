import type { IntentKey } from "@academorix/oversight-api";
import { ArrowRotateRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useCallback, useState, type ReactNode } from "react";

import { Notice } from "@/components/notice/notice";
import {
  changedUnder,
  isStaleRevision,
  startGuard,
  stepGuard,
  type EditGuard,
  withRevision,
} from "@/functions/conflict.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * "This changed while you were editing": the one answer of every edit-like write sheet to a stale
 * revision (`aborted`, reason `stale_revision`, nothing written) and to a record that changed under
 * an open form. The rules are `lib/conflict.ts`; this is the hook that runs them and the notice that
 * says it. What the person typed stays in the sheet's own state: loading the current version only
 * asks the server for the record again, takes its revision as the one the form now works on, and
 * gives the form a new idempotency key (it is another decision on another version).
 *
 *     const guard = useEditGuard({ revision: view.revision, reload: async () => (await q.refetch()).data?.revision, intent });
 *     ... write.mutate({ ...input, ...guard.field }, { intentKey: intent, onError: (e) => { if (guard.failed(e)) return; ... } });
 *     {guard.notice}   // first child of the sheet's body
 */

export function useEditGuard({
  revision,
  reload,
  intent,
}: {
  /** The revision of the record the sheet was given (`view.revision`). */
  revision: string | undefined;
  /** Asks the server for the record again and answers its revision. */
  reload: () => Promise<string | undefined>;
  /** The form's idempotency key: renewed when the current version is loaded. */
  intent?: IntentKey;
}) {
  const { t } = useI18n();
  const [guard, setGuard] = useState<EditGuard>(() => startGuard(revision));
  const [reloading, setReloading] = useState(false);

  // A sheet that opens while the record is still being read takes the first revision it is given.
  if (guard.baseline === undefined && revision !== undefined && !guard.stale)
    setGuard(startGuard(revision));

  /** A failed write: true when it was a stale revision (the notice says it, nothing else should). */
  const failed = useCallback(
    (error: unknown): boolean => {
      const step = stepGuard(guard, { type: "write_failed", error });
      if (step.state !== guard) setGuard(step.state);
      return isStaleRevision(error);
    },
    [guard],
  );

  /** The write went through: the form now works on the version the answer carries. */
  const saved = useCallback(
    (answerRevision: string | undefined) =>
      setGuard((g) => stepGuard(g, { type: "saved", revision: answerRevision }).state),
    [],
  );

  const load = useCallback(async () => {
    setReloading(true);
    try {
      const fresh = await reload();
      const step = stepGuard(guard, { type: "reloaded", revision: fresh });
      setGuard(step.state);
      if (step.renewIntent) intent?.renew();
      notify.info(t("oversight.conflict.loaded"));
    } catch {
      // The record could not be asked for: the notice stays and the person tries again.
      notify.error(t("oversight.state.error.title"));
    } finally {
      setReloading(false);
    }
  }, [guard, reload, intent, t]);

  const changed = changedUnder(guard, revision);
  const notice: ReactNode = changed ? (
    <ChangedWhileEditing isPending={reloading} onReload={() => void load()} />
  ) : null;

  return {
    /** The record moved on under the form (or the server said so): save is not safe until it is loaded. */
    changed,
    notice,
    reloading,
    /** The revision the form works on: the one the person saw. */
    revision: guard.baseline,
    /** Spread into the write's input: `{ revision }`, or nothing for a record without one. */
    field: withRevision(guard),
    failed,
    saved,
    load,
  };
}

/** The notice itself: under the sheet's header, above the body (apps/academorix/docs/src/internal/standards/ui.md "Where a notice may appear"). */
export function ChangedWhileEditing({
  onReload,
  isPending = false,
}: {
  onReload: () => void;
  isPending?: boolean;
}) {
  const { t } = useI18n();
  return (
    <Notice kind="warning" role="alert" title={t("oversight.conflict.title")}>
      <span className="flex flex-wrap items-center justify-between gap-3">
        <span>{t("oversight.conflict.body")}</span>
        <Button isPending={isPending} size="sm" variant="secondary" onPress={onReload}>
          <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("oversight.conflict.reload")}
        </Button>
      </span>
    </Notice>
  );
}
