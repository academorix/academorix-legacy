import { useReadiness } from "@academorix/api/react";
import type { ReadinessStep } from "@academorix/api";
import { ArrowRight } from "@gravity-ui/icons";
import { Card } from "@heroui/react";
import { Link } from "react-router";

import { AttentionChip, LifecycleChip } from "@/components/platform";
import { useI18n } from "@/components/i18n/i18n";

import { ErrorNote, RowsSkeleton } from "../ui";
import { useStepCopy } from "../setup/step-copy";
import { groupByArea } from "./practice-model";

/*
 * Readiness by area (R1-46): the server's go-live steps (`GET /tenancy/readiness`) grouped into
 * Academy, Billing, People and Data. Each item shows its state in words and links to where it is
 * fixed. Nothing here is computed: the server decides the steps, states and links.
 */

function StateChip({ step, label }: { step: ReadinessStep; label: string }) {
  if (step.state === "done") return <LifecycleChip label={label} status="active" />;
  if (step.state === "in_progress") return <LifecycleChip label={label} status="processing" />;
  if (step.state === "blocked") return <AttentionChip label={label} status="blocked" />;
  return step.required ? (
    <AttentionChip label={label} status="action_required" />
  ) : (
    <LifecycleChip label={label} status="inactive" />
  );
}

export function ReadinessByArea() {
  const { t } = useI18n();
  const copy = useStepCopy();
  const readiness = useReadiness();

  if (readiness.isPending) return <RowsSkeleton label={t("console.setup.loading")} rows={5} />;
  if (readiness.isError)
    return <ErrorNote error={readiness.error} onRetry={() => void readiness.refetch()} />;

  const areas = groupByArea(readiness.data.steps);
  return (
    <div className="space-y-4" data-testid="readiness-by-area">
      {areas.map((a) => (
        <Card key={a.area} className="p-0">
          <section aria-labelledby={`readiness-area-${a.area}`}>
            <header className="flex flex-wrap items-center gap-2 border-b border-separator px-4 py-3">
              <h3 className="type-h4 min-w-0 flex-1" id={`readiness-area-${a.area}`}>
                {t(`console.practice.area.${a.area}`)}
              </h3>
              <span className="type-caption text-muted">
                {t("console.practice.area.progress", { done: a.done, total: a.steps.length })}
              </span>
            </header>
            <ul className="divide-y divide-separator">
              {a.steps.map((s) => {
                const c = copy(s);
                return (
                  <li key={s.id}>
                    <Link
                      className="flex items-center gap-3 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-focus"
                      to={s.link}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{c.title}</span>
                        {s.state === "done" ? null : (
                          <span className="type-small block text-muted">{c.hint}</span>
                        )}
                      </span>
                      <StateChip label={c.state} step={s} />
                      <span className="sr-only">
                        {s.state === "done" ? "" : t("console.practice.fix", { step: c.title })}
                      </span>
                      <ArrowRight
                        aria-hidden
                        className="size-4 shrink-0 text-muted rtl:-scale-x-100"
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </Card>
      ))}
    </div>
  );
}
