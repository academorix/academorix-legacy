import { Hourglass, Key, Plus } from "@gravity-ui/icons";
import { Button, Skeleton, Tooltip } from "@heroui/react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { PageTabs, useUrlView } from "@/components/dashboard/layout";
import { PageHeader } from "@/components/dashboard/ui";
import { EmptyState, ErrorState, Notice, StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { WebsiteStrings } from "../website-strings";
import { hostOf } from "./widgets-model";
import { useWidgetT } from "./strings";
import { useWidgetsSite, type WidgetsSite } from "./use-widgets-site";

/*
 * Route: /website/widgets — "Widgets" (canvas EmbedKeys, EmbedUsage; study 03-embed-widgets §12),
 * behind `sites.widgets` and `site.content.edit` (the route gate; the server's `canEdit` too).
 * Three tabs: Widgets, Keys, Usage. "Add a widget" opens the set-up drawer at
 * /website/widgets/new (a child route, so a refresh rebuilds page and drawer).
 *
 * What the backend does not have yet is shown as its designed "not set up yet" state, never as
 * made-up rows: saved widgets, publishable keys (and so allowed sites and "seen on" warnings) and
 * usage counts all come with the next release. The code itself works today.
 */

const TABS = ["widgets", "keys", "usage"] as const;
type Tab = (typeof TABS)[number];

export function WidgetsRoute() {
  return (
    <WebsiteStrings>
      <WidgetsBody />
    </WebsiteStrings>
  );
}

function WidgetsBody() {
  const site = useWidgetsSite();
  return <WidgetsGate site={site}>{(ready) => <WidgetsPage site={ready} />}</WidgetsGate>;
}

/** The states before the page can draw (switched off, loading, refused, failed). */
export function WidgetsGate({
  site,
  children,
}: {
  site: WidgetsSite;
  children: (site: Extract<WidgetsSite, { state: "ready" }>) => ReactNode;
}) {
  const w = useWidgetT();
  switch (site.state) {
    case "off":
      return (
        <EmptyState
          pictogram="venue"
          title={w("console.website.widgets.off.title")}
          why={w("console.website.widgets.off.why")}
        />
      );
    case "no-builder":
      return (
        <EmptyState
          action={
            <Link className="type-small font-semibold text-link underline" to="/settings/website">
              {w("console.website.widgets.noBuilder.action")}
            </Link>
          }
          pictogram="venue"
          title={w("console.website.widgets.noBuilder.title")}
          why={w("console.website.widgets.noBuilder.why")}
        />
      );
    case "loading":
      return <PageSkeleton />;
    case "error":
      return <ErrorState error={site.error} onRetry={site.retry} />;
    case "denied":
      return <EmptyState pictogram="venue" title={w("console.website.widgets.denied")} />;
    case "ready":
      return children(site);
  }
}

function PageSkeleton() {
  const w = useWidgetT();
  return (
    <div aria-busy aria-label={w("console.website.widgets.loading")} className="space-y-6">
      <Skeleton className="h-8 w-48 rounded-md" />
      <Skeleton className="h-4 w-96 max-w-full rounded-md" />
      <Skeleton className="h-9 w-72 rounded-md" />
      <Skeleton className="h-48 w-full rounded-xl" />
    </div>
  );
}

function WidgetsPage({ site }: { site: Extract<WidgetsSite, { state: "ready" }> }) {
  const t = useT();
  const w = useWidgetT();
  const navigate = useNavigate();
  const [tab] = useUrlView<Tab>("tab", TABS, "widgets");
  const title = w("console.website.widgets.title");
  const published = site.view.published !== null;

  const actions =
    tab === "widgets" ? (
      <Button onPress={() => void navigate("new")}>
        <Plus aria-hidden className="size-4" />
        {w("console.website.widgets.add")}
      </Button>
    ) : tab === "keys" ? (
      <DisabledWithReason
        icon={<Key aria-hidden className="size-4" />}
        label={w("console.website.widgets.keys.new")}
        reason={w("console.website.widgets.nextRelease.keys")}
      />
    ) : null;

  return (
    <div className="space-y-6">
      <title>
        {site.academyName
          ? t("console.routeTitle.withAcademy", { page: title, academy: site.academyName })
          : t("console.routeTitle.withApp", { page: title })}
      </title>
      <PageHeader
        actions={actions}
        description={
          site.origin ? (
            <>
              {w("console.website.widgets.subtitle")}
              {" · "}
              {w("console.website.widgets.from")}{" "}
              <bdi className="font-mono" dir="ltr" translate="no">
                {hostOf(site.origin)}
              </bdi>
            </>
          ) : (
            w("console.website.widgets.subtitle")
          )
        }
        title={title}
      />
      {!published ? (
        <Notice
          actions={
            <Link className="type-small font-semibold text-link underline" to="/website">
              {w("console.website.widgets.notLive.action")}
            </Link>
          }
          kind="warning"
        >
          {w("console.website.widgets.notLive.body")}
        </Notice>
      ) : null}
      <PageTabs<Tab>
        ariaLabel={title}
        tabs={[
          {
            id: "widgets",
            label: w("console.website.widgets.tab.widgets"),
            content: <WidgetsTab />,
          },
          { id: "keys", label: w("console.website.widgets.tab.keys"), content: <KeysTab /> },
          { id: "usage", label: w("console.website.widgets.tab.usage"), content: <UsageTab /> },
        ]}
      />
    </div>
  );
}

/** A button that can't be used yet, with the reason in its tooltip and for screen readers. */
function DisabledWithReason({
  label,
  reason,
  icon,
}: {
  label: string;
  reason: string;
  icon?: ReactNode;
}) {
  return (
    <Tooltip delay={200}>
      <Tooltip.Trigger
        aria-label={`${label}. ${reason}`}
        className="inline-flex rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <Button isDisabled aria-hidden excludeFromTabOrder>
          {icon}
          {label}
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">{reason}</Tooltip.Content>
    </Tooltip>
  );
}

/** Saved widgets: the list comes with the next release; set-up and the code work now. */
function WidgetsTab() {
  const w = useWidgetT();
  const navigate = useNavigate();
  return (
    <section
      aria-label={w("console.website.widgets.tab.widgets")}
      className="rounded-xl border border-separator bg-surface"
    >
      <EmptyState
        action={
          <Button variant="secondary" onPress={() => void navigate("new")}>
            <Plus aria-hidden className="size-4" />
            {w("console.website.widgets.add")}
          </Button>
        }
        illustration="academy"
        title={w("console.website.widgets.list.empty.title")}
        why={w("console.website.widgets.list.empty.why")}
      />
    </section>
  );
}

/** Publishable keys: the designed "not set up yet" state (EmbedKeys), no rows. */
function KeysTab() {
  const w = useWidgetT();
  return (
    <section
      aria-label={w("console.website.widgets.tab.keys")}
      className="rounded-xl border border-separator bg-surface"
    >
      <EmptyState
        icon={<Key aria-hidden className="size-6" />}
        title={w("console.website.widgets.keys.empty.title")}
        why={
          <span className="grid gap-2">
            <span>{w("console.website.widgets.keys.empty.why")}</span>
            <span>{w("console.website.widgets.keys.empty.until")}</span>
          </span>
        }
      />
    </section>
  );
}

/** Usage: the designed "not set up yet" state (EmbedUsage), then the two plugins, both Later. */
function UsageTab() {
  const w = useWidgetT();
  return (
    <div className="space-y-4">
      <section
        aria-label={w("console.website.widgets.tab.usage")}
        className="rounded-xl border border-separator bg-surface"
      >
        <EmptyState
          pictogram="report"
          title={w("console.website.widgets.usage.empty.title")}
          why={w("console.website.widgets.usage.empty.why")}
        />
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <LaterCard
          body={w("console.website.widgets.wordpress.body")}
          title={w("console.website.widgets.wordpress.title")}
        />
        <LaterCard
          body={w("console.website.widgets.shopify.body")}
          title={w("console.website.widgets.shopify.title")}
        />
      </div>
    </div>
  );
}

function LaterCard({ title, body }: { title: string; body: string }) {
  const w = useWidgetT();
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-2 rounded-xl border border-separator bg-surface p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="type-h3">{title}</h2>
        <StatusChip icon={Hourglass} label={w("console.website.widgets.later")} tone="default" />
      </div>
      <p className="type-small text-muted">{body}</p>
    </section>
  );
}
