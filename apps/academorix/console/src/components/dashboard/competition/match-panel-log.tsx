import type { MatchLiveView } from "@academorix/api";
import { useConfirmFullTime, useVoidMatchEvent } from "@academorix/api/react";
import { Button } from "@heroui/react";

import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { quickActions, visibleEvents, type QuickAction } from "./match-panel-model";

/**
 * The end panel: quick-add taps (only with the server's `canRecord`) and the live log, newest
 * first. The log is the `matchLive` read, refreshed by the live feed's `match` notices and by
 * every write here. Injury flags and notes appear only in a staff view.
 */
export function MatchPanelLog({
  m,
  canRecord,
  canConfirm,
  version,
  busy,
  onQuick,
}: {
  m: MatchLiveView;
  canRecord: boolean;
  canConfirm: boolean;
  version: number | undefined;
  busy: boolean;
  onQuick: (a: QuickAction) => void;
}) {
  const t = useT();
  const voidEvent = useVoidMatchEvent();
  const confirm = useConfirmFullTime();
  const events = visibleEvents(m.events, m.role);
  const actions = canRecord ? quickActions(m.state.phase) : [];

  const remove = async (eventId: string) => {
    try {
      await voidEvent.mutateAsync({
        fixtureId: m.fixtureId,
        eventId,
        idempotencyKey: crypto.randomUUID(),
      });
      notify.success(t("console.match.panel.voided"));
    } catch (e) {
      notify.apiError(e);
    }
  };
  const fullTime = async () => {
    if (version === undefined) return;
    try {
      await confirm.mutateAsync({
        fixtureId: m.fixtureId,
        version,
        idempotencyKey: crypto.randomUUID(),
      });
      notify.success(t("console.match.panel.recorded"));
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {actions.length || (canConfirm && m.state.phase !== "full_time") ? (
        <section
          aria-label={t("console.match.panel.quick")}
          className="flex flex-wrap gap-2 border-b border-separator p-4"
        >
          {actions.map((a) => (
            <Button
              key={a}
              isDisabled={busy}
              size="sm"
              className="min-h-11 sm:min-h-8"
              variant={a === "goal_ours" ? "primary" : "secondary"}
              onPress={() => onQuick(a)}
            >
              {t(`console.match.panel.action.${a}` as never)}
            </Button>
          ))}
          {canConfirm && m.state.phase !== "full_time" ? (
            <Button
              isDisabled={confirm.isPending}
              size="sm"
              className="min-h-11 sm:min-h-8"
              variant="outline"
              onPress={() => void fullTime()}
            >
              {t("console.match.panel.fullTime")}
            </Button>
          ) : null}
        </section>
      ) : null}
      <h2 className="type-h3 px-4 pt-3">{t("console.match.live.log")}</h2>
      {events.length === 0 ? (
        <div className="p-4">
          <EmptyState title={t("console.match.panel.logEmpty")} />
        </div>
      ) : (
        <ol
          aria-live="polite"
          className="min-h-0 flex-1 divide-y divide-separator overflow-y-auto px-4 py-2"
        >
          {events.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-2">
              <span className="w-10 shrink-0 tabular-nums text-muted">{e.minute}′</span>
              <span className="min-w-0 flex-1">
                {t(
                  `console.match.event.${e.kind === "goal" && e.side === "theirs" ? "conceded" : e.kind}` as never,
                  { name: e.athleteName ?? e.inName ?? "—", out: e.outName ?? "—" },
                )}
              </span>
              {canRecord && e.kind !== "full_time" ? (
                <Button
                  aria-label={t("console.match.panel.remove")}
                  isDisabled={voidEvent.isPending}
                  size="sm"
                  className="min-h-11 sm:min-h-8"
                  variant="ghost"
                  onPress={() => void remove(e.id)}
                >
                  {t("console.match.panel.undo")}
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
