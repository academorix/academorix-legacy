import { useCommunityHome, useCommunityReadiness, useModerationQueue } from "@academorix/api/react";
import { Alert, Button } from "@heroui/react";

import { ErrorState } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { PageShell, PageTabs, type PageTab } from "../layout";
import { RowsSkeleton } from "../ui";
import { CommunityShell } from "./community-shell";
import { FeedTab } from "./feed";
import { useCommunity } from "./kit";
import { LiveTab } from "./live";
import { ModerationTab } from "./moderation";
import { OversightTab } from "./oversight";
import { CommunityReadinessCard } from "./readiness";

/*
 * /communication/community (spec 055): the academy's members-only space. Feed (with the member's
 * spaces beside it: each opens /communication/community/spaces/:scopePath, ACA-881), Moderation (only for
 * a moderator), Oversight (only for the safeguarding lead) and Live. Hidden everywhere while the
 * `community` module is off. Who may see, post, comment, react, share, report or moderate is the
 * server's answer on every item and on `communityHome`; this page only shows it.
 */

type TabId = "feed" | "moderation" | "oversight" | "live";

export function CommunityView() {
  const t = useT();
  const home = useCommunityHome();
  if (home.isError)
    return (
      <PageShell title={t("console.community.title")} variant="list">
        <ErrorState error={home.error} onRetry={() => void home.refetch()} />
      </PageShell>
    );
  if (!home.data)
    return (
      <PageShell title={t("console.community.title")} variant="list">
        <RowsSkeleton label={t("console.community.loading")} rows={6} />
      </PageShell>
    );
  return <CommunityPage home={home.data} />;
}

function CommunityPage({
  home,
}: {
  home: NonNullable<ReturnType<typeof useCommunityHome>["data"]>;
}) {
  return (
    <CommunityShell home={home}>
      <CommunityTabs />
    </CommunityShell>
  );
}

function CommunityTabs() {
  const t = useT();
  const { home, compose, blocked } = useCommunity();
  const queue = useModerationQueue(home.canModerate);

  const tabs: PageTab<TabId>[] = [
    { id: "feed", label: t("console.community.tab.feed"), content: <FeedTab /> },
    ...(home.canModerate
      ? [
          {
            id: "moderation" as const,
            label: t("console.community.tab.moderation"),
            count: queue.data?.items.length ?? null,
            content: <ModerationTab />,
          },
        ]
      : []),
    ...(home.canOversee
      ? [
          {
            id: "oversight" as const,
            label: t("console.community.tab.oversight"),
            content: <OversightTab />,
          },
        ]
      : []),
    { id: "live", label: t("console.community.tab.live"), content: <LiveTab /> },
  ];

  return (
    <PageShell
      actions={
        <>
          <Button size="sm" variant="secondary" onPress={blocked}>
            {t("console.community.blocked.open")}
          </Button>
          {home.postPaths.length > 0 ? (
            <Button size="sm" variant="primary" onPress={() => compose({ type: "create" })}>
              {t("console.community.compose.open")}
            </Button>
          ) : null}
        </>
      }
      description={t("console.community.description")}
      help="community"
      pageId="community"
      title={t("console.community.title")}
      variant="list"
    >
      {home.paused.length > 0 ? <PausedNotice /> : null}
      <PageTabs ariaLabel={t("console.community.title")} tabs={tabs} />
    </PageShell>
  );
}

/*
 * The release gate is not met (`home.paused`, the server's answer): members read, but nobody posts,
 * comments, reacts or goes live. Whoever may see the readiness card (its endpoint answers only
 * owners, admins and moderators) gets the checklist of what is missing and where to fix it;
 * everyone else gets one quiet "not open yet" line, never a warning they can do nothing about.
 */
function PausedNotice() {
  const t = useT();
  const readiness = useCommunityReadiness();
  if (readiness.data)
    return (
      <div className="mb-4" data-testid="community-readiness">
        <CommunityReadinessCard />
      </div>
    );
  return (
    <Alert className="mb-4" data-testid="community-paused" status="default">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{t("console.community.paused.title")}</Alert.Title>
        <Alert.Description>{t("console.community.paused.body")}</Alert.Description>
      </Alert.Content>
    </Alert>
  );
}
