import type { MatchLiveView } from "@academorix/api";
import { Chip } from "@heroui/react";

import { Figure } from "@/components/platform/figure";
import { useT } from "@/components/i18n/i18n";

/** The score header: teams, score, minute and phase. Families get no opponent name (server). */
export function MatchPanelScore({ m }: { m: MatchLiveView }) {
  const t = useT();
  return (
    <section
      aria-label={t("console.match.live.title")}
      className="flex flex-col items-center gap-2 rounded-control border border-separator bg-surface px-4 py-6"
    >
      <p className="type-small text-muted">
        {m.opponent
          ? t("console.match.live.versus", { team: m.teamName, opponent: m.opponent })
          : m.teamName}
      </p>
      <p
        aria-label={t("console.match.live.scoreA11y", {
          ours: m.state.ours,
          theirs: m.state.theirs,
        })}
      >
        <Figure className="type-display-xl">
          {m.state.ours} – {m.state.theirs}
        </Figure>
      </p>
      <div className="flex items-center gap-2">
        {m.state.phase === "live" ? <span className="tabular-nums">{m.state.minute}′</span> : null}
        <Chip size="sm" variant="soft" color={m.state.phase === "live" ? "success" : "default"}>
          {t(`console.match.phase.${m.state.phase}` as never)}
        </Chip>
      </div>
    </section>
  );
}
