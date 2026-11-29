import { useReportCatalog, useSavedReports } from "@academorix/api/react";
import { ArrowRight, Bookmark, ChartColumn, Lock } from "@gravity-ui/icons";
import { Card, Skeleton } from "@heroui/react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/components/i18n/i18n";

import { ErrorNote } from "../ui";
import { useReportsCan, useReportText } from "./kit";
import {
  groupCatalogue,
  hasOpenEntry,
  type CatalogueEntry,
  type CatalogueGroup,
} from "./reports-catalogue-model";
import { savedHref } from "./reports-saved-model";

/*
 * The report catalogue (R1-76): every report as a card, in three groups (academy, finance,
 * per athlete). A card is one link; a closed one says why instead of linking: the finance words
 * when the server says the caller has no finance reports, else the server's own reason. Under the
 * grid, the caller's own saved reports are one tap away (starring a report waits on the service).
 */

type Translate = ReturnType<typeof useT>;
type Text = ReturnType<typeof useReportText>;

function wordsOf(
  e: CatalogueEntry,
  t: Translate,
  text: Text,
): { title: string; description: string } {
  switch (e.source) {
    case "definition":
    case "athlete":
      return {
        title: text.title(e.key, e.title),
        description: text.description(e.key, e.description),
      };
    case "attendance":
      return {
        title: t("console.ops.reports.chart.attendanceLink"),
        description: t("console.ops.reports.home.attendanceDescription"),
      };
    case "eventMaps":
      return {
        title: t("console.studio.kit.eventMaps"),
        description: t("console.ops.reports.home.eventMapsDescription"),
      };
    case "onboarding":
      return {
        title: t("console.onb.analytics.title"),
        description: t("console.onb.analytics.description"),
      };
    case "pnl":
      return {
        title: t("console.ops.reports.home.pnlTitle"),
        description: t("console.ops.reports.home.pnlDescription"),
      };
    case "financeTab":
      return {
        title: t(`console.reports.finance.tab.${e.tab}`),
        description: t(`console.reports.finance.index.${e.tab}`),
      };
  }
}

export function ReportsCatalogue() {
  const t = useT();
  const text = useReportText();
  const can = useReportsCan();
  const catalog = useReportCatalog(can.view);

  if (catalog.isError)
    return <ErrorNote error={catalog.error} onRetry={() => void catalog.refetch()} />;
  if (!catalog.data) return <CatalogueSkeleton />;

  const sections = groupCatalogue({
    reports: catalog.data.reports,
    athleteReports: catalog.data.athleteReports,
    can: catalog.data.can,
    onboarding: can.onboarding,
  });
  if (!hasOpenEntry(sections))
    return (
      <EmptyState
        title={t("console.ops.reports.catalogue.empty")}
        why={t("console.ops.reports.catalogue.emptyWhy")}
      />
    );

  const groupTitle: Record<CatalogueGroup, string> = {
    academy: t("console.ops.reports.group.academy"),
    finance: t("console.ops.reports.group.finance"),
    athlete: t("console.ops.reports.group.athlete"),
  };
  return (
    <div className="space-y-8">
      {sections.map((s) => (
        <section key={s.group} aria-labelledby={`reports-group-${s.group}`}>
          <h2 className="type-h4 mb-3" id={`reports-group-${s.group}`}>
            {groupTitle[s.group]}
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {s.entries.map((e) => {
              const words = wordsOf(e, t, text);
              const closed =
                e.lock === null
                  ? null
                  : e.lock.kind === "finance"
                    ? t("console.ops.reports.home.financeLocked")
                    : // The server's reason is English; the card says it in the UI language.
                      t("console.ops.reports.home.notOpenToRole");
              return (
                <li key={e.id}>
                  <ReportCard
                    description={words.description}
                    href={e.href}
                    locked={closed}
                    title={words.title}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <SavedViews />
    </div>
  );
}

function ReportCard({
  title,
  description,
  href,
  locked,
}: {
  title: string;
  description: string;
  href: string | null;
  locked: string | null;
}) {
  const body = (
    <Card className="h-full p-4 transition-colors hover:bg-surface-secondary">
      <div className="flex items-start gap-3">
        {locked ? (
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
        ) : (
          <ChartColumn aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
        )}
        <div className="min-w-0">
          <p className="font-semibold">{title}</p>
          <p className="type-small mt-1 text-muted">{locked ?? description}</p>
        </div>
      </div>
    </Card>
  );
  return href ? (
    <Link
      className="block h-full rounded-control focus-visible:ring-2 focus-visible:ring-focus"
      to={href}
    >
      {body}
    </Link>
  ) : (
    <div aria-disabled className="h-full opacity-70">
      {body}
    </div>
  );
}

/** The caller's own saved reports, one tap from the catalogue (the interim for starred reports). */
function SavedViews() {
  const t = useT();
  const q = useSavedReports();
  const mine = q.data?.filter((s) => s.mine) ?? [];
  if (mine.length === 0) return null;
  return (
    <section aria-labelledby="reports-saved-views">
      <h2 className="type-h4 mb-3" id="reports-saved-views">
        {t("console.ops.reports.saved.yourTitle")}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {mine.map((s) => (
          <li key={s.id} className="min-w-0">
            <Link
              className="type-small inline-flex min-h-11 max-w-full items-center gap-2 rounded-control border border-separator px-3 font-semibold hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-focus"
              to={savedHref(s)}
            >
              <Bookmark aria-hidden className="size-4 shrink-0 text-muted" />
              <span className="min-w-0 truncate">{s.name}</span>
              <ArrowRight aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CatalogueSkeleton() {
  const t = useT();
  return (
    <div
      aria-busy="true"
      aria-label={t("console.ops.reports.catalogue.loading")}
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
      role="status"
    >
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-surface" />
      ))}
    </div>
  );
}
