import type { MatchLiveView } from "@academorix/api";
import { Button } from "@heroui/react";

import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/components/i18n/i18n";

import { teamSheet } from "./match-panel-model";

/**
 * The team sheet (start panel): players, who is on the pitch, minutes and goals. With the
 * server's `canRecord`, each player gets a goal and a "may be hurt" tap. Families get no sheet
 * from the server (no fair-minutes rows), so the panel is empty for them.
 */
export function MatchPanelSheet({
  m,
  canRecord,
  busy,
  onGoal,
  onHurt,
}: {
  m: MatchLiveView;
  canRecord: boolean;
  busy: boolean;
  onGoal: (athleteId: string) => void;
  onHurt: (athleteId: string) => void;
}) {
  const t = useT();
  const rows = teamSheet(m);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <h2 className="type-h3 border-b border-separator px-4 py-3">
        {t("console.match.panel.sheet")}
      </h2>
      {rows.length === 0 ? (
        <div className="p-4">
          <EmptyState title={t("console.match.panel.sheetEmpty")} />
        </div>
      ) : (
        <ul className="min-h-0 flex-1 divide-y divide-separator overflow-y-auto">
          {rows.map((r) => {
            const name = r.name ?? "—";
            return (
              <li key={r.athleteId} className="flex items-center gap-2 px-4 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{name}</p>
                  <p className="type-small tabular-nums text-muted">
                    {t("console.match.panel.minutes", { minutes: r.minutes })}
                    {r.onPitch ? ` · ${t("console.match.fair.onPitch")}` : ""}
                    {r.goals > 0
                      ? ` · ${t("console.match.panel.goalsCount", { count: r.goals })}`
                      : ""}
                  </p>
                </div>
                {canRecord && m.state.phase === "live" ? (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      aria-label={t("console.match.panel.goalFor", { name })}
                      isDisabled={busy}
                      size="sm"
                      className="min-h-11 sm:min-h-8"
                      variant="secondary"
                      onPress={() => onGoal(r.athleteId)}
                    >
                      {t("console.match.panel.goal")}
                    </Button>
                    <Button
                      aria-label={t("console.match.panel.hurtFor", { name })}
                      isDisabled={busy}
                      size="sm"
                      className="min-h-11 sm:min-h-8"
                      variant="ghost"
                      onPress={() => onHurt(r.athleteId)}
                    >
                      {t("console.match.panel.hurt")}
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
