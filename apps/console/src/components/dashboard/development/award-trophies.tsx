import type { AwardView } from "@academorix/api";
import { useAwards } from "@academorix/api/react";
import { Medal } from "@gravity-ui/icons";
import { Button, Card, Chip } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { PageState } from "@/components/platform/page-states";
import { useT } from "@/lib/i18n";

import { formatDate } from "../format";

import { trophyGroups } from "./award-night-model";

/** Trophy case: live awards shown as trophies per athlete or per team. A trophy opens its award. */
export function TrophiesPanel({ query }: { query: string }) {
  const t = useT();
  const navigate = useNavigate();
  const awards = useAwards();
  const [by, setBy] = useState<"athlete" | "team">("athlete");
  const noTeam = t("console.development.awards.trophies.noTeam");
  const groups = useMemo(() => {
    const all = trophyGroups(awards.data ?? [], by, noTeam);
    const q = query.trim().toLowerCase();
    return q ? all.filter((g) => g.label.toLowerCase().includes(q)) : all;
  }, [awards.data, by, noTeam, query]);

  return (
    <div className="space-y-4">
      <div
        aria-label={t("console.development.awards.trophies.groupBy")}
        className="flex flex-wrap gap-2"
        role="group"
      >
        {(["athlete", "team"] as const).map((k) => (
          <Button
            key={k}
            aria-pressed={by === k}
            size="sm"
            variant={by === k ? "primary" : "secondary"}
            onPress={() => setBy(k)}
          >
            {t(
              k === "athlete"
                ? "console.development.awards.trophies.byAthlete"
                : "console.development.awards.trophies.byTeam",
            )}
          </Button>
        ))}
      </div>
      <PageState
        error={awards.error}
        isPending={awards.isPending}
        label={t("console.development.awards.loadingAwards")}
        onRetry={() => void awards.refetch()}
        rows={4}
      >
        {groups.length === 0 ? (
          <Card>
            <EmptyState
              title={t("console.development.awards.trophies.empty")}
              why={t("console.development.awards.trophies.emptyWhy")}
            />
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {groups.map((g) => (
              <Card key={g.key} className="space-y-3 p-4">
                <p className="flex items-center justify-between gap-2 font-semibold">
                  <span className="min-w-0 truncate">{g.label}</span>
                  <Chip size="sm" variant="soft">
                    <Chip.Label>
                      {t("console.development.awards.trophies.count", { count: g.awards.length })}
                    </Chip.Label>
                  </Chip>
                </p>
                <ul className="space-y-1">
                  {g.awards.map((a: AwardView) => (
                    <li key={a.id}>
                      <Button
                        className="h-auto w-full justify-start gap-2 py-1.5 text-start"
                        variant="ghost"
                        onPress={() => void navigate(a.id)}
                      >
                        <Medal aria-hidden className="size-4 shrink-0 text-muted" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate type-small font-medium">
                            {a.templateName}
                            {a.level ? ` · ${a.level}` : ""}
                          </span>
                          <span className="block truncate type-small text-muted">
                            {by === "team" ? `${a.athleteName} · ` : ""}
                            {a.period ?? formatDate(a.issuedAt.slice(0, 10))}
                          </span>
                        </span>
                      </Button>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        )}
      </PageState>
    </div>
  );
}
