import type { CommunityPostView } from "@academorix/api";
import {
  useAcceptCommunityRules,
  useCommunityHome,
  useCommunityReadiness,
  useModerationQueue,
} from "@academorix/api/react";
import { Alert, Button } from "@heroui/react";
import { useCallback, useMemo, useRef, useState } from "react";

import { ErrorState, errorSentence, notify } from "@/components/platform";
import { useT, useTn } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";
import { DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { PageShell, PageTabs, type PageTab } from "../layout";
import { RowsSkeleton } from "../ui";
import { CommentsPanel } from "./comments";
import { ComposerSheet } from "./composer";
import { FeedTab } from "./feed";
import {
  AudienceLabel,
  CommunityActionsProvider,
  ContactLine,
  type CommunityActions,
  type ComposerMode,
} from "./kit";
import { LiveTab } from "./live";
import { ModerationTab } from "./moderation";
import { OversightTab } from "./oversight";
import { CommunityReadinessCard } from "./readiness";

/*
 * /communication/community (spec 055): the academy's members-only space. Feed, Moderation (only for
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
  const t = useT();
  const tn = useTn();
  const accept = useAcceptCommunityRules();
  const queue = useModerationQueue(home.canModerate);
  const [composer, setComposer] = useState<ComposerMode | null>(null);
  const [commenting, setCommenting] = useState<CommunityPostView | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const pending = useRef<(() => void) | null>(null);

  // The rules come before the first post or comment: ask, then carry on with what was asked.
  const guard = useCallback(
    (run: () => void) => {
      if (home.rulesAccepted) {
        run();
        return;
      }
      pending.current = run;
      setRulesOpen(true);
    },
    [home.rulesAccepted],
  );

  const actions = useMemo<CommunityActions>(
    () => ({ home, guard, compose: setComposer, comments: setCommenting }),
    [home, guard],
  );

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
    <CommunityActionsProvider value={actions}>
      <PageShell
        actions={
          home.postPaths.length > 0 ? (
            <Button size="sm" variant="primary" onPress={() => setComposer({ type: "create" })}>
              {t("console.community.compose.open")}
            </Button>
          ) : undefined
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
      <ComposerSheet mode={composer} onClose={() => setComposer(null)} />
      <OverlaySheet
        ariaLabel={t("console.community.comments.title")}
        isOpen={commenting !== null}
        size="md"
        onOpenChange={(o) => !o && setCommenting(null)}
      >
        {commenting ? (
          <ResourceDrawer
            hideCancel
            subtitle={
              <span>
                <bdi>{commenting.author.name}</bdi> ·{" "}
                <AudienceLabel
                  label={commenting.audience.label}
                  path={commenting.audience.scopePath}
                />
              </span>
            }
            title={t("console.community.comments.title")}
          >
            <DrawerSection title={t("console.community.comments.title")}>
              <CommentsPanel
                blockedText={commenting.commentBlocked}
                canComment={commenting.canComment}
                target={{ targetType: "post", targetId: commenting.id }}
              />
            </DrawerSection>
          </ResourceDrawer>
        ) : null}
      </OverlaySheet>
      <ConfirmDialog
        isOpen={rulesOpen}
        spec={{
          title: tn("console.community.rules.title"),
          body: (
            <div className="space-y-3">
              <p>{tn("console.community.rules.intro")}</p>
              <ul className="list-disc space-y-1 ps-5">
                <li>{tn("console.community.rules.kind")}</li>
                <li>{tn("console.community.rules.consent")}</li>
                <li>{tn("console.community.rules.noPrivate")}</li>
                <li>{tn("console.community.rules.report")}</li>
                <li>{tn("console.community.rules.moderators")}</li>
              </ul>
              <ContactLine contact={home.moderationContact} />
            </div>
          ),
          confirmLabel: tn("console.community.rules.accept"),
          tone: "default",
        }}
        onConfirm={async () => {
          try {
            await accept.mutateAsync({ version: home.rulesVersion });
          } catch (e) {
            pending.current = null;
            notify.danger(errorSentence(e));
            return;
          }
          const run = pending.current;
          pending.current = null;
          run?.();
        }}
        onOpenChange={(o) => {
          setRulesOpen(o);
          // Closing without accepting drops what was asked; an accepted one already ran.
          if (!o) pending.current = null;
        }}
      />
    </CommunityActionsProvider>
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
