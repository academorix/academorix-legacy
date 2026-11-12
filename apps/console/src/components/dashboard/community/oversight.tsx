import type { CommunityPostView } from "@academorix/api";
import { useCommunityOversight, useCommunityOversightPost } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";

import { EmptyState, ErrorState } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { formatDateTime } from "../format";
import { DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { RowsSkeleton } from "../ui";
import { Author, StateChip } from "./kit";
import { PostCard } from "./post-card";

/*
 * Oversight (the safeguarding lead only): every post in any state, with every comment and the
 * moderation trail. Each read is logged by the server, so nothing is kept after the screen closes
 * (gcTime 0) and the notice says so before the first list loads.
 */

type StateFilter = "all" | "published" | "held" | "removed";
const excerpt = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

export function OversightTab() {
  const t = useT();
  const [state, setState] = useState<StateFilter>("all");
  const q = useCommunityOversight(state === "all" ? {} : { state });
  const [openId, setOpenId] = useState<CommunityPostView["id"] | null>(null);
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.items), [q.data]);
  const resource = useResource<CommunityPostView>({
    noun: t("console.community.oversight.noun"),
    plural: t("console.community.oversight.plural"),
    list: {
      data: rows,
      isPending: q.isPending,
      isError: q.isError,
      error: q.error,
      isFetching: q.isFetching,
      refetch: q.refetch,
    },
  });
  const columns = useMemo<readonly ResourceColumn<CommunityPostView>[]>(
    () => [
      {
        id: "excerpt",
        header: t("console.community.moderation.col.content"),
        isPrimary: true,
        value: (p) => p.body,
        cell: (p) => <bdi>{excerpt(p.body) || t("console.community.moderation.noText")}</bdi>,
      },
      {
        id: "author",
        header: t("console.community.moderation.col.author"),
        card: "subtitle",
        value: (p) => p.author.name,
      },
      {
        id: "audience",
        header: t("console.community.moderation.col.audience"),
        card: "field",
        value: (p) => p.audience.label,
      },
      {
        id: "state",
        header: t("console.community.moderation.col.state"),
        card: "status",
        value: (p) => p.state,
        cell: (p) => <StateChip state={p.state} />,
      },
      {
        id: "comments",
        header: t("console.community.oversight.col.comments"),
        align: "end",
        card: "field",
        value: (p) => p.commentCount,
      },
      {
        id: "createdAt",
        header: t("console.community.moderation.col.when"),
        value: (p) => p.createdAt,
        cell: (p) => <span className="whitespace-nowrap">{formatDateTime(p.createdAt)}</span>,
      },
    ],
    [t],
  );
  return (
    <div className="space-y-3">
      <p
        className="type-small flex items-start gap-2 rounded-md bg-surface-secondary px-3 py-2"
        role="note"
      >
        {t("console.community.oversight.notice")}
      </p>
      <ResourceTable
        ariaLabel={t("console.community.tab.oversight")}
        columns={columns}
        csvFilename="community-oversight"
        empty={{
          title: t("console.community.oversight.emptyTitle"),
          description: t("console.community.oversight.emptyBody"),
          illustration: "empty-schedule",
        }}
        filters={[
          {
            id: "state",
            label: t("console.community.moderation.col.state"),
            allLabel: t("console.community.oversight.filterAll"),
            options: (["published", "held", "removed"] as const).map((s) => ({
              id: s,
              label: t.dynamic(`console.community.state.${s}`, s),
            })),
            value: state,
            onChange: (v) => setState(v as StateFilter),
          },
        ]}
        getRowId={(p) => p.id}
        resource={resource}
        selectable={false}
        onView={(p) => setOpenId(p.id)}
      />
      {q.hasNextPage ? (
        <div className="flex justify-center">
          <Button
            isPending={q.isFetchingNextPage}
            variant="secondary"
            onPress={() => void q.fetchNextPage()}
          >
            {t("console.community.loadMore")}
          </Button>
        </div>
      ) : null}
      <OverlaySheet
        ariaLabel={t("console.community.oversight.drawerTitle")}
        isOpen={openId !== null}
        size="lg"
        onOpenChange={(o) => !o && setOpenId(null)}
      >
        {openId ? <OversightBody id={openId} /> : null}
      </OverlaySheet>
    </div>
  );
}

function OversightBody({ id }: { id: CommunityPostView["id"] }) {
  const t = useT();
  const q = useCommunityOversightPost(id);
  return (
    <ResourceDrawer hideCancel title={t("console.community.oversight.drawerTitle")}>
      <div className="space-y-5">
        <p className="type-small rounded-md bg-surface-secondary px-3 py-2" role="note">
          {t("console.community.oversight.notice")}
        </p>
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
        {q.isPending ? <RowsSkeleton rows={5} /> : null}
        {q.data ? (
          <>
            <PostCard readOnly showState post={q.data.post} />
            <DrawerSection
              title={t("console.community.oversight.comments", { count: q.data.comments.length })}
            >
              {q.data.comments.length === 0 ? (
                <EmptyState
                  className="py-6"
                  pictogram="message"
                  title={t("console.community.comments.emptyTitle")}
                />
              ) : (
                <ul className="space-y-3">
                  {q.data.comments.flatMap((c) =>
                    [c, ...c.replies].map((x, i) => (
                      <li
                        key={x.id}
                        className={
                          i > 0 ? "ms-8 space-y-1 border-s border-separator ps-3" : "space-y-1"
                        }
                      >
                        <div className="flex items-center gap-2">
                          <Author
                            author={x.author}
                            className="flex min-w-0 flex-1 items-center gap-2"
                          />
                          <StateChip state={x.state} />
                        </div>
                        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">
                          {x.body}
                        </p>
                        <p className="type-small text-muted">{formatDateTime(x.createdAt)}</p>
                      </li>
                    )),
                  )}
                </ul>
              )}
            </DrawerSection>
            <DrawerSection title={t("console.community.oversight.trail")}>
              {q.data.actions.length === 0 ? (
                <p className="type-small text-muted">{t("console.community.oversight.noTrail")}</p>
              ) : (
                <ol className="space-y-2">
                  {q.data.actions.map((a, i) => (
                    <li key={i} className="rounded-md border border-separator p-3">
                      <p className="font-medium">
                        {t.dynamic(`console.community.moderation.action.${a.action}`, a.action)}
                        <span className="text-muted">
                          {" "}
                          · <bdi>{a.actorName}</bdi> · {formatDateTime(a.at)}
                        </span>
                      </p>
                      {a.reason ? (
                        <p className="type-small mt-1 [overflow-wrap:anywhere]">{a.reason}</p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </DrawerSection>
          </>
        ) : null}
      </div>
    </ResourceDrawer>
  );
}
