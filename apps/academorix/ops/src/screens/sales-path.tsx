import { useOperatorLeads, useSupportSession } from "@academorix/api/react";
import { ChevronRight, Clock, Lock } from "@gravity-ui/icons";
import { Link } from "@heroui/react";

import { ToneChip } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import {
  stepFigure,
  stepPlace,
  stepsOf,
  type SalesPhase,
  type SalesStep,
  type StepPlace,
} from "@/functions/sales-path.function";
import { PageHeader, RefreshAction, Section, Trail } from "@/components/ui";

/** The example timeline, newest first, as one lead's record holds it at the end. */
const EXAMPLE = [
  { id: "live", tone: "success" },
  { id: "created", tone: "default" },
  { id: "won", tone: "success" },
  { id: "demo", tone: "default" },
  { id: "proposal", tone: "default" },
  { id: "price", tone: "default" },
  { id: "lead", tone: "default" },
] as const;

const RULES = ["oneRecord", "typedOnce", "everyStep", "noPrice"] as const;

/*
 * The sales path (R1-32a, board OpsSalesMap): how one lead record runs from first contact to a
 * live academy. Nine steps in two rows (selling, starting), each with where it lives in Ops and
 * what happens by itself, then an example timeline, what stays outside Ops and the rules. A step
 * links to its page when the operator can open it, names it with a lock when a roster capability
 * is missing, and says "not in Ops yet" while its page has not shipped (`lib/sales-path.ts`). The
 * two live figures are counts from the leads Ops already reads; the page shows without them.
 */
export function SalesPathScreen() {
  const { t } = useI18n();
  const leads = useOperatorLeads();
  const caps = useSupportSession().data?.capabilities;

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <RefreshAction isPending={leads.isFetching} onRefresh={() => void leads.refetch()} />
        }
        description={t("ops.salesPath.note")}
        title={t("ops.salesPath.title")}
      />
      <Phase caps={caps} leads={leads.data} phase="selling" />
      <Phase caps={caps} leads={leads.data} phase="starting" />
      <div className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_20rem]">
        <Section title={t("ops.salesPath.example.title")}>
          <p className="text-xs text-muted">{t("ops.salesPath.example.note")}</p>
          <Trail
            getKey={(e) => e.id}
            items={EXAMPLE}
            label={t("ops.salesPath.example.title")}
            render={(e) => (
              <span>
                <b>{t(`ops.salesPath.example.${e.id}.lead`)}</b>{" "}
                {t(`ops.salesPath.example.${e.id}.rest`)}
              </span>
            )}
            tone={(e) => e.tone}
          />
        </Section>
        <Section title={t("ops.salesPath.outside.title")}>
          <ul className="space-y-2">
            {(["crm", "inbox"] as const).map((k) => (
              <li key={k} className="space-y-0.5 rounded-control bg-surface-secondary p-3">
                <p className="text-sm font-semibold">{t(`ops.salesPath.outside.${k}.name`)}</p>
                <p className="text-xs text-muted">{t(`ops.salesPath.outside.${k}.note`)}</p>
              </li>
            ))}
          </ul>
          <p className="text-sm">
            <b>{t("ops.salesPath.outside.keeps.lead")}</b> {t("ops.salesPath.outside.keeps.rest")}
          </p>
          <p className="text-sm">
            <b>{t("ops.salesPath.outside.handover.lead")}</b>{" "}
            {t("ops.salesPath.outside.handover.rest")}
          </p>
        </Section>
        <Section title={t("ops.salesPath.rules.title")}>
          <ul className="space-y-2 text-sm">
            {RULES.map((r) => (
              <li key={r}>
                <b>{t(`ops.salesPath.rules.${r}.lead`)}</b> {t(`ops.salesPath.rules.${r}.rest`)}
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}

function Phase({
  phase,
  caps,
  leads,
}: {
  phase: SalesPhase;
  caps: readonly string[] | undefined;
  leads: Parameters<typeof stepFigure>[1];
}) {
  const { t } = useI18n();
  const headingId = `sales-path-${phase}`;
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 className="text-xs font-semibold tracking-wide text-muted uppercase" id={headingId}>
        {t(`ops.salesPath.phase.${phase}`)}
      </h2>
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {stepsOf(phase).map((s) => (
          <StepCard key={s.id} figure={stepFigure(s, leads)} place={stepPlace(s, caps)} step={s} />
        ))}
        {phase === "starting" ? (
          <li className="flex flex-col gap-2 rounded-surface border border-dashed border-separator p-4">
            <p className="text-sm font-semibold">{t("ops.salesPath.lost.title")}</p>
            <p className="text-sm text-muted">{t("ops.salesPath.lost.note")}</p>
          </li>
        ) : null}
      </ol>
    </section>
  );
}

function StepCard({
  step,
  place,
  figure,
}: {
  step: SalesStep;
  place: StepPlace;
  figure: number | null;
}) {
  const { t, format } = useI18n();
  const titleId = `sales-step-${step.id}`;
  return (
    <li className="flex flex-col gap-3 rounded-surface border border-separator bg-surface p-4">
      <div className="space-y-1">
        <h3 className="flex items-center gap-2 text-sm font-semibold" id={titleId}>
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-accent-foreground tabular-nums">
            {format.number(step.n)}
          </span>
          {t(`ops.salesPath.step.${step.id}.title`)}
        </h3>
        <p className="text-sm text-muted">{t(`ops.salesPath.step.${step.id}.summary`)}</p>
      </div>
      <dl className="space-y-2 text-sm">
        <div className="space-y-0.5">
          <dt className="text-xs text-muted">{t("ops.salesPath.livesIn")}</dt>
          <dd>
            <Place place={place} where={t(`ops.salesPath.step.${step.id}.where`)} />
          </dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-xs text-muted">{t("ops.salesPath.automatic")}</dt>
          <dd>{t(`ops.salesPath.step.${step.id}.auto`)}</dd>
        </div>
      </dl>
      {figure === null ? null : (
        <p className="mt-auto flex flex-wrap items-baseline gap-x-2 border-t border-separator pt-3">
          <span className="font-heading text-2xl font-extrabold tabular-nums">
            {format.number(figure)}
          </span>
          <span className="text-xs text-muted">
            {step.id === "onboarding"
              ? t("ops.salesPath.figure.onboarding")
              : t("ops.salesPath.figure.leadForm")}
          </span>
        </p>
      )}
    </li>
  );
}

function Place({ place, where }: { place: StepPlace; where: string }) {
  const { t } = useI18n();
  if (place.state === "open")
    return (
      <Link className="inline-flex items-center gap-1 font-semibold text-link" href={place.to}>
        {where}
        <ChevronRight aria-hidden className="size-3 rtl:-scale-x-100" />
      </Link>
    );
  return (
    <span className="flex flex-wrap items-center gap-2">
      <b>{where}</b>
      {place.state === "locked" ? (
        <ToneChip icon={Lock} label={t("ops.salesPath.locked")} tone="default" />
      ) : (
        <ToneChip icon={Clock} label={t("ops.salesPath.notYet")} tone="default" />
      )}
    </span>
  );
}
