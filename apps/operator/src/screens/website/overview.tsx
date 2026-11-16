import type { CatalogueVersion } from "@academorix/api";
import {
  useWebsiteCatalogue,
  useWebsiteContentOverview,
  useWebsiteFallbacks,
  useWebsitePages,
  useWebsitePromotions,
  useWebsiteProviders,
  useWebsiteStatuses,
} from "@academorix/api/react";
import {
  ArrowRightArrowLeft,
  ArrowUpRightFromSquare,
  Box,
  ChevronRight,
  CircleCheck,
  ClockArrowRotateLeft,
  CircleExclamation,
  FileText,
  Flag,
  Layers,
  Lock,
  Megaphone,
  Tag,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Popover, Skeleton } from "@heroui/react";
import type { UseQueryResult } from "@tanstack/react-query";
import type { ComponentType, ReactNode, SVGProps } from "react";
import { Link } from "react-router";

import { ToneChip } from "@/components/tone-chip";
import { useI18n } from "@/lib/i18n";
import { useWebsiteT } from "@/lib/website/i18n";
import { useOperatorNames } from "@/lib/website/operator-names";
import {
  countText,
  pricesSummary,
  promotionsSummary,
  providersSummary,
  statusSummary,
  targetSummary,
} from "@/lib/website/overview";
import { resultOf } from "@/lib/website/activity";
import { overviewStrings } from "@/lib/website/overview-strings";
import { previewUrl } from "@/lib/website/page-detail";
import { missingSummary } from "@/lib/website/site-languages";
import { dubaiDateTime } from "@/lib/website/values";
import { PageHeader, RefreshAction, StatusNote } from "@/ui";

import { RESULT_KEY, TYPE_KEY, useActivityWords } from "./activity";
import {
  Address,
  BetaMark,
  ContentError,
  NoAccess,
  safeHref,
  useContentWords,
} from "./content-parts";
import { FrameEmpty, isNoPermission, NewTabNote, ReadOnlyNote } from "./ui";
import { SpotIllustration } from "@/components/spot-illustration";

/*
 * Website > overview (board OpsWebsiteHome): the section's first screen. One card each for
 * Pages, Promotions, Prices, Status, Providers, Structure and Redirects, the things the site
 * served from a fallback, and the last publishes. Every figure is read from an endpoint that
 * exists (content overview, promotions, catalogue, statuses, providers, fallbacks); a card whose
 * read fails says so on its own and keeps the rest of the screen. Reads are open to every
 * operator; the buttons that change something need the roster capability `website`.
 */

type W = ReturnType<typeof useWebsiteT<keyof (typeof overviewStrings)["en"]>>;
type Icon = ComponentType<SVGProps<SVGSVGElement>>;

export function WebsiteOverviewScreen() {
  const w = useWebsiteT(overviewStrings);
  const { when } = useContentWords();
  const overview = useWebsiteContentOverview();
  const fallbacks = useWebsiteFallbacks();
  const promotions = useWebsitePromotions();
  const pages = useWebsitePages({ limit: 1 });

  const refresh = () => {
    void overview.refetch();
    void fallbacks.refetch();
    void promotions.refetch();
  };

  const data = overview.data;
  const canEdit = data?.canEdit ?? false;
  const summary = promotions.data ? promotionsSummary(promotions.data.promotions) : null;
  const origin = pages.data?.previewOrigin ?? null;
  const siteUrl = origin ? safeHref(previewUrl(origin, "/")) : null;
  const fbCount = fallbacks.data?.items.length ?? data?.fallbacks.count ?? 0;
  // The engine answered and no page is on the site yet: say so (board OpsWebsiteHome), not eight empty cards.
  const nothingPublished = !!data && data.engine.state === "ok" && data.pages?.total === 0;

  if (overview.isError && !data) {
    return (
      <div className="space-y-4">
        <PageHeader title={w("title")} />
        {isNoPermission(overview.error) ? (
          <NoAccess title={w("noAccessTitle")} />
        ) : (
          <ContentError
            error={overview.error}
            what={w("what")}
            onRetry={() => void overview.refetch()}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        actions={
          <>
            <RefreshAction isPending={overview.isFetching} onRefresh={refresh} />
            {siteUrl ? (
              <a
                className="button button--secondary button--sm"
                href={siteUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                {w("viewSite")}
                <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
                <NewTabNote />
              </a>
            ) : null}
            {canEdit ? (
              <Link className="button button--primary button--sm" to="/website/promotions/new">
                {w("newPromotion")}
              </Link>
            ) : null}
          </>
        }
        description={w("description")}
        title={w("title")}
      />

      {data && !canEdit ? <ReadOnlyNote /> : null}
      {data?.source === "fake" ? (
        <p className="text-sm text-muted" role="status">
          {w("sampleData")}
        </p>
      ) : null}

      {/* The strips: the engine down, a change waiting for me, the fallback, or all clear. */}
      {data?.engine.state === "unreachable" ? (
        <StatusNote
          body={
            <span className="flex flex-wrap items-center justify-between gap-3">
              <span>
                {data.engine.asOf
                  ? w("engineDownBody", { asOf: when(data.engine.asOf) })
                  : w("engineDownNoCounts")}
              </span>
              <Button size="sm" variant="secondary" onPress={refresh}>
                {w("tryAgain")}
              </Button>
            </span>
          }
          icon={<CircleExclamation aria-hidden className="size-4" />}
          status="danger"
          title={w("engineDownTitle", { when: when(data.engine.checkedAt) })}
        />
      ) : null}
      {summary && summary.waitingForMe > 0 ? (
        <StatusNote
          body={
            <Link className="font-medium text-link" to="/website/approvals">
              {w("reviewChange")}
            </Link>
          }
          status="accent"
          title={w("stripWaiting", { count: summary.waitingForMe })}
        />
      ) : null}
      {fbCount > 0 ? (
        <StatusNote
          body={
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>{w("stripFallbackNote")}</span>
              <Link
                className="inline-flex items-center gap-1 font-medium text-link"
                to="/website/activity?tab=fallback"
              >
                {w("openReport")}
                <ChevronRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
              </Link>
            </span>
          }
          icon={<TriangleExclamation aria-hidden className="size-4" />}
          status="warning"
          title={w("stripFallback", { count: fbCount })}
        />
      ) : data && data.engine.state === "ok" ? (
        <StatusNote
          icon={<CircleCheck aria-hidden className="size-4" />}
          status="success"
          title={w("allLive", { when: when(data.engine.checkedAt) })}
        />
      ) : null}

      {nothingPublished ? (
        <FrameEmpty
          body={w("emptyBody")}
          icon={<SpotIllustration className="w-44" name="onboarding" />}
          title={w("emptyTitle")}
        />
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <PagesCard query={overview} />
            <PromotionsCard query={promotions} />
            <PricesCard />
            <StatusCard />
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <ProvidersCard />
            <StructureCard query={overview} />
            <RedirectsCard query={overview} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <FallbackCard query={fallbacks} />
            <PublishesCard query={overview} />
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Card pieces                                                                                */
/* ------------------------------------------------------------------------------------------ */

function Card({
  title,
  icon: Icon,
  to,
  linkLabel,
  state,
  skeletonRows = 4,
  children,
}: {
  title: string;
  icon: Icon;
  to: string;
  linkLabel: string;
  state: Pick<UseQueryResult<unknown, unknown>, "isPending" | "isError" | "error" | "refetch">;
  skeletonRows?: number;
  children: ReactNode;
}) {
  const w = useWebsiteT(overviewStrings);
  return (
    <section
      aria-label={title}
      className="flex min-h-48 flex-col gap-3 rounded-surface border border-separator bg-surface p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Icon aria-hidden className="size-4 text-muted" />
          {title}
        </h2>
        <Link className="inline-flex items-center gap-1 text-xs font-medium text-link" to={to}>
          {linkLabel}
          <ChevronRight aria-hidden className="size-3 rtl:-scale-x-100" />
        </Link>
      </div>
      {state.isPending ? (
        <div
          aria-busy="true"
          aria-label={w("cardLoading", { what: title })}
          className="space-y-2"
          role="status"
        >
          {Array.from({ length: skeletonRows }, (_, i) => (
            <Skeleton key={i} className="h-5 w-full rounded-control" />
          ))}
        </div>
      ) : state.isError ? (
        isNoPermission(state.error) ? (
          <p className="flex items-center gap-2 text-sm text-muted">
            <Lock aria-hidden className="size-4" />
            {w("cardNoAccess")}
          </p>
        ) : (
          <div className="space-y-2" role="alert">
            <p className="text-sm text-danger">{w("cardError", { what: title })}</p>
            <Button size="sm" variant="secondary" onPress={() => void state.refetch()}>
              {w("tryAgain")}
            </Button>
          </div>
        )
      ) : (
        children
      )}
    </section>
  );
}

function Big({ value, label }: { value: string; label: string }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2">
      <span className="font-heading text-4xl font-extrabold whitespace-nowrap tabular-nums">
        {value}
      </span>
      <span className="text-xs text-muted">{label}</span>
    </p>
  );
}

function Rows({ items }: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="space-y-1.5 text-sm">
      {items.map((i) => (
        <div key={i.label} className="flex items-baseline justify-between gap-3">
          <dt className="text-muted">{i.label}</dt>
          <dd className="font-medium tabular-nums">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Cards                                                                                      */
/* ------------------------------------------------------------------------------------------ */

type OverviewQuery = ReturnType<typeof useWebsiteContentOverview>;

function PagesCard({ query }: { query: OverviewQuery }) {
  const w = useWebsiteT(overviewStrings);
  const { formatLocale } = useI18n();
  const { when } = useContentWords();
  const o = query.data;
  const n = (v: number) => countText(v, formatLocale);
  return (
    <Card
      icon={FileText}
      linkLabel={w("linkAllPages")}
      state={query}
      title={w("cardPages")}
      to="/website/pages"
    >
      {o?.pages ? (
        <>
          <Big label={w("pagesOnSite")} value={n(o.pages.total)} />
          <Rows
            items={[
              { label: w("rowPublished"), value: n(o.pages.published) },
              { label: w("rowDrafts"), value: n(o.pages.drafts) },
              { label: w("rowScheduled"), value: n(o.pages.scheduled) },
              { label: w("rowChanges"), value: n(o.pages.changes) },
            ]}
          />
          {o.pages.missingLanguage > 0 ? (
            <div className="space-y-1">
              <ToneChip
                label={w("missingLanguage", { count: o.pages.missingLanguage })}
                tone="warning"
              />
              <MissingByLanguage missing={o.pages.missingByLocale} />
            </div>
          ) : null}
          {o.engine.state === "unreachable" && o.engine.asOf ? (
            <p className="text-xs text-muted">{w("asOf", { when: when(o.engine.asOf) })}</p>
          ) : null}
        </>
      ) : o ? (
        <div className="space-y-2">
          <ToneChip label={w("notLive")} tone="danger" />
          <p className="text-xs text-muted">{w("engineDownNoCounts")}</p>
        </div>
      ) : null}
    </Card>
  );
}

/** Pages missing each language: English, Arabic and Russian by count, the other twelve behind a button. */
function MissingByLanguage({
  missing,
}: {
  missing: NonNullable<NonNullable<OverviewQuery["data"]>["pages"]>["missingByLocale"];
}) {
  const w = useWebsiteT(overviewStrings);
  const { formatLocale } = useI18n();
  const { p, langName } = useContentWords();
  const n = (v: number) => countText(v, formatLocale);
  const s = missingSummary(missing);
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted">{w("missingByLocale")}</p>
      <ul className="space-y-0.5 text-xs">
        {s.primary.map((x) => (
          <li key={x.locale} className="flex items-center justify-between gap-2">
            <span>{langName(x.locale)}</span>
            <span className="tabular-nums">{n(x.count)}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">
        {s.moreWithGaps > 0
          ? w("missingMore", { withGaps: s.moreWithGaps, max: s.moreMax })
          : w("missingMoreNone")}
      </p>
      {s.moreWithGaps > 0 ? (
        <Popover>
          <Button className="h-6 min-h-0 px-1.5 text-xs" size="sm" variant="tertiary">
            {w("missingMoreOpen")}
          </Button>
          <Popover.Content className="w-64 max-w-[calc(100vw-2rem)]" placement="bottom start">
            <Popover.Dialog
              aria-label={w("missingMoreOpen")}
              className="space-y-1 p-3 outline-none"
            >
              <ul className="max-h-72 space-y-1 overflow-auto text-sm">
                {s.more.map((x) => (
                  <li key={x.locale} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      {langName(x.locale)}
                      <BetaMark />
                    </span>
                    <span className="tabular-nums">{n(x.count)}</span>
                  </li>
                ))}
              </ul>
              <p className="sr-only">{p("betaNote")}</p>
            </Popover.Dialog>
          </Popover.Content>
        </Popover>
      ) : null}
    </div>
  );
}

function PromotionsCard({ query }: { query: ReturnType<typeof useWebsitePromotions> }) {
  const w = useWebsiteT(overviewStrings);
  const { formatLocale } = useI18n();
  const summary = query.data ? promotionsSummary(query.data.promotions) : null;
  const where = (p: Parameters<typeof targetSummary>[0]): string => {
    const t = targetSummary(p);
    return t.mode === "all"
      ? w("whereAll")
      : t.more > 0
        ? w("whereMore", { first: t.first, count: t.more })
        : t.first;
  };
  const live = summary?.live[0] ?? null;
  const next = summary?.nextScheduled ?? null;
  return (
    <Card
      icon={Megaphone}
      linkLabel={w("linkAllPromotions")}
      state={query}
      title={w("cardPromotions")}
      to="/website/promotions"
    >
      {summary ? (
        <>
          <Big label={w("promoLiveNow")} value={countText(summary.live.length, formatLocale)} />
          {live ? (
            <div className="space-y-0.5 text-sm">
              <p className="font-medium" dir="auto">
                {live.name}
              </p>
              <p className="text-xs text-muted">
                {live.endsAt
                  ? w("promoWhere", {
                      where: where(live),
                      until: dubaiDateTime(live.endsAt, formatLocale),
                    })
                  : w("promoWhereOpen", { where: where(live) })}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted">{w("promoNone")}</p>
          )}
          <div className="space-y-0.5 border-t border-separator pt-2 text-sm">
            <p className="text-xs text-muted">{w("promoNext")}</p>
            {next ? (
              <>
                <p className="font-medium" dir="auto">
                  {next.name}
                </p>
                <p className="text-xs text-muted">
                  {w("promoFrom", {
                    where: where(next),
                    when: next.startsAt ? dubaiDateTime(next.startsAt, formatLocale) : "—",
                  })}
                </p>
              </>
            ) : (
              <p className="text-xs text-muted">{w("promoNoNext")}</p>
            )}
          </div>
          {summary.waiting > 0 ? (
            <ToneChip label={w("promoWaiting", { count: summary.waiting })} tone="warning" />
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

const PENDING_STATE: Record<
  string,
  "stateDraft" | "stateSubmitted" | "stateApproved" | "stateScheduled"
> = {
  draft: "stateDraft",
  submitted: "stateSubmitted",
  approved: "stateApproved",
  scheduled: "stateScheduled",
};

function PricesCard() {
  const w = useWebsiteT(overviewStrings);
  const query = useWebsiteCatalogue();
  const s = query.data ? pricesSummary(query.data) : null;
  const pending: CatalogueVersion | null = s?.pending ?? null;
  return (
    <Card
      icon={Tag}
      linkLabel={w("linkPriceBook")}
      state={query}
      title={w("cardPrices")}
      to="/website/prices"
    >
      {s ? (
        <>
          <Big
            label={s.source === "code" ? w("priceFromBook") : w("priceFromRecord")}
            value={w("priceVersion", { n: s.version })}
          />
          {s.readOnly ? <ToneChip icon={Lock} label={w("priceReadOnly")} tone="default" /> : null}
          <Rows
            items={[
              {
                label: w("pricePending"),
                value: pending
                  ? w("pricePendingValue", {
                      n: pending.version,
                      state: w(PENDING_STATE[pending.shownState] ?? "stateDraft"),
                    })
                  : w("priceNone"),
              },
            ]}
          />
        </>
      ) : null}
    </Card>
  );
}

function StatusCard() {
  const w = useWebsiteT(overviewStrings);
  const { formatLocale } = useI18n();
  const { when } = useContentWords();
  const names = useOperatorNames();
  const query = useWebsiteStatuses();
  const s = query.data ? statusSummary(query.data.statuses) : null;
  const statusWord = {
    live: w("chipLive"),
    beta_invite: w("chipBeta"),
    coming: w("chipComing"),
  } as const;
  return (
    <Card
      icon={Flag}
      linkLabel={w("linkAllChips")}
      state={query}
      title={w("cardStatus")}
      to="/website/status"
    >
      {s ? (
        <>
          <Big label={w("chipsOnSite")} value={countText(s.total, formatLocale)} />
          <Rows
            items={[
              { label: w("chipLive"), value: countText(s.counts.live, formatLocale) },
              { label: w("chipBeta"), value: countText(s.counts.beta_invite, formatLocale) },
              { label: w("chipComing"), value: countText(s.counts.coming, formatLocale) },
            ]}
          />
          <div className="border-t border-separator pt-2 text-xs">
            <p className="text-muted">{w("lastChange")}</p>
            {s.last ? (
              <p className="font-medium" dir="auto">
                {w("lastChangeLine", {
                  label: s.last.label,
                  status: statusWord[s.last.status],
                  who: s.last.changedBy ? (names[s.last.changedBy] ?? "—") : "—",
                  when: when(s.last.changedAt),
                })}
              </p>
            ) : (
              <p className="text-muted">{w("noChanges")}</p>
            )}
          </div>
        </>
      ) : null}
    </Card>
  );
}

function ProvidersCard() {
  const w = useWebsiteT(overviewStrings);
  const { formatLocale } = useI18n();
  const { when } = useContentWords();
  const query = useWebsiteProviders();
  const s = query.data ? providersSummary(query.data.providers) : null;
  return (
    <Card
      icon={Box}
      linkLabel={w("linkAllProviders")}
      state={query}
      title={w("cardProviders")}
      to="/website/providers"
    >
      {s ? (
        <>
          <Big label={w("providersListed")} value={countText(s.total, formatLocale)} />
          <Rows
            items={[
              { label: w("ourSubprocessors"), value: countText(s.subprocessors, formatLocale) },
              { label: w("wordingOverrides"), value: countText(s.wordingOverrides, formatLocale) },
            ]}
          />
          <div className="border-t border-separator pt-2 text-xs">
            <p className="text-muted">{w("lastChange")}</p>
            {s.last ? (
              <p className="font-medium" dir="auto">
                {w("lastProvider", { name: s.last.name, when: when(s.last.changedAt) })}
              </p>
            ) : (
              <p className="text-muted">{w("noChanges")}</p>
            )}
          </div>
        </>
      ) : null}
    </Card>
  );
}

function StructureCard({ query }: { query: OverviewQuery }) {
  const w = useWebsiteT(overviewStrings);
  const { formatLocale } = useI18n();
  const { when } = useContentWords();
  const s = query.data?.structure ?? null;
  return (
    <Card
      icon={Layers}
      linkLabel={w("linkSiteMap")}
      state={query}
      title={w("cardStructure")}
      to="/website/structure"
    >
      {s ? (
        <>
          <Big label={w("menuGroups")} value={countText(s.menuGroups, formatLocale)} />
          <Rows
            items={[
              { label: w("barTopics"), value: countText(s.barTopics, formatLocale) },
              {
                label: w("linksChecked"),
                value: s.checkedAt ? when(s.checkedAt) : w("notChecked"),
              },
            ]}
          />
          <div className="flex flex-wrap gap-1.5">
            {s.pagesWithoutBar.length > 0 ? (
              <ToneChip label={w("noBarOne", { count: s.pagesWithoutBar.length })} tone="warning" />
            ) : null}
            {s.unpublishedChanges > 0 ? (
              <ToneChip
                label={w("structureDraft", { count: s.unpublishedChanges })}
                tone="accent"
              />
            ) : null}
            {s.problems > 0 ? (
              <ToneChip label={w("structureProblems", { count: s.problems })} tone="danger" />
            ) : null}
          </div>
          {s.pagesWithoutBar.length > 0 ? (
            <p className="flex flex-wrap gap-2 text-xs">
              {s.pagesWithoutBar.slice(0, 3).map((h) => (
                <Address key={h}>{h}</Address>
              ))}
            </p>
          ) : null}
        </>
      ) : query.data ? (
        <p className="text-sm text-muted">{w("engineDownNoCounts")}</p>
      ) : null}
    </Card>
  );
}

function RedirectsCard({ query }: { query: OverviewQuery }) {
  const w = useWebsiteT(overviewStrings);
  const { formatLocale } = useI18n();
  const r = query.data?.redirects ?? null;
  return (
    <Card
      icon={ArrowRightArrowLeft}
      linkLabel={w("linkAllRedirects")}
      state={query}
      title={w("cardRedirects")}
      to="/website/redirects"
    >
      {r ? (
        <>
          <Big label={w("redirectRules")} value={countText(r.total, formatLocale)} />
          <Rows
            items={[
              { label: w("hits7d"), value: countText(r.hits7d, formatLocale) },
              { label: w("loops"), value: countText(r.loops, formatLocale) },
            ]}
          />
          {r.chains > 0 ? (
            <ToneChip label={w("chainsChip", { count: r.chains })} tone="warning" />
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

function FallbackCard({ query }: { query: ReturnType<typeof useWebsiteFallbacks> }) {
  const w = useWebsiteT(overviewStrings);
  const { when } = useContentWords();
  const items = query.data?.items.slice(0, 3) ?? [];
  const kind = {
    prices: w("kPrices"),
    places_left: w("kPlacesLeft"),
    words: w("kWords"),
    promotions: w("kPromotions"),
    navigation: w("kNavigation"),
    settings: w("kSettings"),
  } as const;
  const sees = {
    code_copy: w("seeCode"),
    last_known: w("seeLast"),
    english_only: w("seeEnglish"),
    none: w("seeNone"),
  } as const;
  return (
    <Card
      icon={TriangleExclamation}
      linkLabel={w("linkReport")}
      state={query}
      title={w("cardFallback")}
      to="/website/activity?tab=fallback"
    >
      {items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <CircleCheck aria-hidden className="size-4 text-success-text" />
          {w("fallbackNone")}
        </p>
      ) : (
        <ul className="divide-y divide-separator">
          {items.map((i) => (
            <li
              key={i.id}
              className="flex items-start justify-between gap-3 py-2 text-sm first:pt-0"
            >
              <span className="min-w-0">
                <span className="block font-medium">{kind[i.kind]}</span>
                <span className="block text-xs text-muted">
                  <Address>{i.where}</Address> {" · "}
                  {sees[i.visitorsSee]}
                </span>
              </span>
              <span className="shrink-0 text-end">
                <ToneChip label={w("badge")} tone="warning" />
                <span className="mt-1 block text-xs text-muted">
                  {w("since", { when: when(i.since) })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function PublishesCard({ query }: { query: OverviewQuery }) {
  const w = useWebsiteT(overviewStrings);
  const { w: a, when, who, text } = useActivityWords();
  const entries = query.data?.recent ?? [];
  return (
    <Card
      icon={ClockArrowRotateLeft}
      linkLabel={w("linkActivity")}
      state={query}
      title={w("cardPublishes")}
      to="/website/activity"
    >
      {entries.length === 0 ? (
        <p className="text-sm text-muted">{w("publishesEmpty")}</p>
      ) : (
        <ul className="divide-y divide-separator">
          {entries.slice(0, 5).map((e) => (
            <li
              key={e.id}
              className="flex items-start justify-between gap-3 py-2 text-sm first:pt-0"
            >
              <span className="min-w-0">
                <span className="block font-medium" dir="auto">
                  {e.subject}
                </span>
                <span className="block text-xs text-muted" dir="auto">
                  {a(TYPE_KEY[e.type])} {" · "} {text(e)} {" · "}{" "}
                  {a(RESULT_KEY[resultOf(e.action)])}
                </span>
              </span>
              <span className="shrink-0 text-end text-xs text-muted">
                <span className="block">{who(e)}</span>
                <span className="block">{when(e.at)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
