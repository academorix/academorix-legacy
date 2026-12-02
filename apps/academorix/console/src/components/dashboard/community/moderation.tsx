import type { CommunityModerationItem } from "@academorix/api";
import { useCommunityPost, useDecideModeration, useModerationQueue } from "@academorix/api/react";
import type { CommunityHoldReason, CommunityModerationAction, Id } from "@academorix/domain";
import { Chip } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { Notice, errorSentence, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { formatDateTime } from "../format";
import { DrawerSection, OverlaySheet, ResourceDrawer, type DrawerAction } from "../drawer";
import { ReasonDialog } from "../reason-dialog";
import { RowsSkeleton } from "../ui";
import {
  AudienceLabel,
  ContactLine,
  EscalatedChip,
  StateChip,
  useCommunity,
  useCommunityOn,
  useHoldText,
  type ModerateTarget,
} from "./kit";
import { PostCard } from "./post-card";

/*
 * Moderation: held posts and comments, and anything with open reports, child-safety and escalated
 * first (the server's order). A moderator approves, removes (with a reason), restores or sends the
 * item to the safeguarding lead (with a reason). Reporters are never named: only reasons, counts
 * and the notes they wrote.
 */

const excerpt = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

export function ModerationTab() {
  const t = useT();
  const { home } = useCommunity();
  const q = useModerationQueue(home.canModerate);
  const [open, setOpen] = useState<ModerateTarget | null>(null);
  const resource = useResource<CommunityModerationItem>({
    noun: t("console.community.moderation.noun"),
    plural: t("console.community.moderation.plural"),
    list: {
      data: q.data?.items,
      isPending: q.isPending,
      isError: q.isError,
      error: q.error,
      isFetching: q.isFetching,
      refetch: q.refetch,
    },
  });
  const columns = useMemo<readonly ResourceColumn<CommunityModerationItem>[]>(
    () => [
      {
        id: "excerpt",
        header: t("console.community.moderation.col.content"),
        isPrimary: true,
        value: (i) => i.body,
        cell: (i) => (
          <span className="flex flex-wrap items-center gap-2">
            {i.escalated ? <EscalatedChip /> : null}
            <bdi>{excerpt(i.body) || t("console.community.moderation.noText")}</bdi>
          </span>
        ),
      },
      {
        id: "type",
        header: t("console.community.moderation.col.type"),
        card: "field",
        value: (i) => t.dynamic(`console.community.target.${i.targetType}`, i.targetType),
      },
      {
        id: "audience",
        header: t("console.community.moderation.col.audience"),
        card: "field",
        value: (i) => i.audience.label,
      },
      {
        id: "author",
        header: t("console.community.moderation.col.author"),
        card: "subtitle",
        value: (i) => i.author.name,
      },
      {
        id: "state",
        header: t("console.community.moderation.col.state"),
        card: "status",
        value: (i) => i.state,
        cell: (i) => <StateCell item={i} />,
      },
      {
        id: "reports",
        header: t("console.community.moderation.col.reports"),
        align: "end",
        card: "field",
        value: (i) => i.reportCount,
        cell: (i) => <ReportsCell item={i} />,
      },
      {
        id: "createdAt",
        header: t("console.community.moderation.col.when"),
        value: (i) => i.createdAt,
        cell: (i) => <span className="whitespace-nowrap">{formatDateTime(i.createdAt)}</span>,
      },
    ],
    [t],
  );
  return (
    <div className="space-y-3">
      <ContactLine contact={home.moderationContact}>
        {" "}
        <Link className="text-link underline" to="/settings/privacy">
          {t("console.community.moderation.settingsLink")}
        </Link>
      </ContactLine>
      <ResourceTable
        ariaLabel={t("console.community.tab.moderation")}
        columns={columns}
        csvFilename="community-moderation"
        empty={{
          title: t("console.community.moderation.emptyTitle"),
          description: t("console.community.moderation.emptyBody"),
          illustration: "pennant-win",
        }}
        getRowId={(i) => `${i.targetType}:${i.targetId}`}
        resource={resource}
        // No selection (ACA-1221): moderation is a safeguarding decision, made one report at a time.
        selectable={false}
        onView={(i) => setOpen({ targetType: i.targetType, targetId: i.targetId, item: i })}
      />
      <ModerationSheet target={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function StateCell({ item }: { item: CommunityModerationItem }) {
  const t = useT();
  return (
    <span className="flex flex-col items-start gap-1">
      <StateChip state={item.state} />
      {item.holdReason ? (
        <span className="type-small text-muted">
          {t.dynamic(`console.community.holdShort.${item.holdReason}`, item.holdReason)}
        </span>
      ) : null}
    </span>
  );
}

function ReportsCell({ item }: { item: CommunityModerationItem }) {
  const t = useT();
  if (item.reportCount === 0) return <span className="text-muted">—</span>;
  return (
    <span className="flex flex-col items-end gap-0.5">
      <Chip color="warning" size="sm" variant="soft">
        <Chip.Label>
          {t("console.community.moderation.reports", { count: item.reportCount })}
        </Chip.Label>
      </Chip>
      <span className="type-small text-muted">
        {item.reports
          .map((r) => t.dynamic(`console.community.reason.${r.reason}`, r.reason))
          .join(", ")}
      </span>
    </span>
  );
}

/** What can be done to an item in this state. */
export function moderationActions(state: string, reportCount: number): CommunityModerationAction[] {
  if (state === "removed") return reportCount > 0 ? ["close"] : ["restore"];
  if (state === "held") return ["approve", "remove", "escalate"];
  return reportCount > 0 ? ["approve", "remove", "escalate"] : ["remove", "escalate"];
}

export function ModerationSheet({
  target,
  onClose,
}: {
  target: ModerateTarget | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.community.moderation.title")}
      isOpen={target !== null}
      size="lg"
      onOpenChange={(o) => !o && onClose()}
    >
      {target ? <ModerationBody target={target} onClose={onClose} /> : null}
    </OverlaySheet>
  );
}

function ModerationBody({ target, onClose }: { target: ModerateTarget; onClose: () => void }) {
  const t = useT();
  const { home } = useCommunity();
  const holdText = useHoldText();
  const decide = useDecideModeration();
  const queue = useModerationQueue(home.canModerate && target.item === null);
  const item =
    target.item ??
    queue.data?.items.find(
      (i) => i.targetType === target.targetType && i.targetId === target.targetId,
    ) ??
    null;
  // A post opened from the feed has no queue row yet: read the post itself.
  const fetched = useCommunityPost(
    target.targetType === "post" && !item?.post ? (target.targetId as Id<"communityPost">) : null,
    useCommunityOn(),
  );
  const post = item?.post ?? fetched.data ?? null;
  const [asking, setAsking] = useState<"remove" | "escalate" | null>(null);

  const state = item?.state ?? post?.state ?? "published";
  // The queue row carries the server's answer; a post opened from the feed falls back to the
  // state-based list and the server still decides.
  const actions = item ? [...item.actions] : moderationActions(state, 0);
  const run = (action: CommunityModerationAction, reason?: string) =>
    decide
      .mutateAsync({
        targetType: target.targetType,
        targetId: target.targetId,
        action,
        ...(reason ? { reason } : {}),
      })
      .then(() => {
        notify.success(t.dynamic(`console.community.moderation.done.${action}`, action));
        onClose();
      });
  const direct = (action: CommunityModerationAction) =>
    void run(action).catch((e: unknown) => notify.danger(errorSentence(e)));

  const primaryAction = actions.includes("approve")
    ? "approve"
    : actions.includes("close")
      ? "close"
      : actions.includes("restore")
        ? "restore"
        : null;
  const primary: DrawerAction | undefined = primaryAction
    ? {
        label:
          primaryAction === "approve" && target.targetType === "live"
            ? t("console.community.moderation.resume")
            : t(`console.community.moderation.${primaryAction}`),
        isPending: decide.isPending,
        onPress: () => direct(primaryAction),
      }
    : undefined;
  const secondary: DrawerAction[] = [
    ...(actions.includes("escalate")
      ? [
          {
            label: t("console.community.moderation.escalate"),
            variant: "secondary" as const,
            onPress: () => setAsking("escalate"),
          },
        ]
      : []),
    ...(actions.includes("remove")
      ? [
          {
            label: t("console.community.moderation.remove"),
            variant: "danger" as const,
            onPress: () => setAsking("remove"),
          },
        ]
      : []),
  ];

  const author = item?.author ?? post?.author ?? null;
  const audience = item?.audience ?? post?.audience ?? null;
  return (
    <ResourceDrawer
      meta={
        <>
          <StateChip state={state} />
          {item?.escalated ? <EscalatedChip /> : null}
          {item && item.repeatReports > 0 ? (
            <Chip color="danger" size="sm" variant="soft">
              <Chip.Label>
                {t("console.community.moderation.repeatReports", { count: item.repeatReports })}
              </Chip.Label>
            </Chip>
          ) : null}
          {item && item.reportCount > 0 ? (
            <Chip color="warning" size="sm" variant="soft">
              <Chip.Label>
                {t("console.community.moderation.reports", { count: item.reportCount })}
              </Chip.Label>
            </Chip>
          ) : null}
        </>
      }
      primary={primary}
      secondary={secondary}
      subtitle={
        author && audience ? (
          <span>
            <bdi>{author.name}</bdi> ·{" "}
            <AudienceLabel label={audience.label} path={audience.scopePath} />
          </span>
        ) : undefined
      }
      title={t.dynamic(`console.community.target.${target.targetType}`, target.targetType)}
    >
      <div className="space-y-5">
        {item?.holdReason ? (
          <Notice kind="warning">{holdText(item.holdReason as CommunityHoldReason)}</Notice>
        ) : null}
        <DrawerSection title={t("console.community.moderation.content")}>
          {post ? (
            <PostCard readOnly post={post} />
          ) : item || target.fallback ? (
            <div className="space-y-2 rounded-surface border border-separator bg-surface p-4">
              {(author ?? target.fallback) ? (
                <p className="font-medium">
                  <bdi>{author?.name ?? target.fallback?.authorName}</bdi>
                </p>
              ) : null}
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">
                {item?.body ?? target.fallback?.body}
              </p>
            </div>
          ) : fetched.isPending ? (
            <RowsSkeleton rows={3} />
          ) : null}
        </DrawerSection>
        {item && item.reports.length > 0 ? (
          <DrawerSection title={t("console.community.moderation.reportsTitle")}>
            <ul className="space-y-2">
              {item.reports.map((r) => (
                <li key={r.reason} className="rounded-surface border border-separator p-3">
                  <p className="font-medium">
                    {t.dynamic(`console.community.reason.${r.reason}`, r.reason)}
                    <span className="text-muted tabular-nums"> · {r.count}</span>
                  </p>
                  {r.notes.length ? (
                    <ul className="type-small mt-1 list-disc space-y-1 ps-5 text-muted">
                      {r.notes.map((n, i) => (
                        <li key={i} className="[overflow-wrap:anywhere]">
                          {n}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
            <p className="type-small text-muted">
              {t("console.community.moderation.reportersHidden")}
            </p>
          </DrawerSection>
        ) : null}
        <ContactLine contact={home.moderationContact}>
          {" "}
          <Link className="text-link underline" to="/settings/privacy">
            {t("console.community.moderation.settingsLink")}
          </Link>
        </ContactLine>
      </div>
      <ReasonDialog
        body={
          asking === "escalate"
            ? t("console.community.moderation.escalateBody")
            : t("console.community.moderation.removeBody")
        }
        confirmLabel={
          asking === "escalate"
            ? t("console.community.moderation.escalate")
            : t("console.community.moderation.remove")
        }
        isOpen={asking !== null}
        reasonLabel={t("console.community.moderation.reasonLabel")}
        title={
          asking === "escalate"
            ? t("console.community.moderation.escalateTitle")
            : t("console.community.moderation.removeTitle")
        }
        tone={asking === "escalate" ? "default" : "danger"}
        onConfirm={(reason) => run(asking!, reason)}
        onOpenChange={(o) => !o && setAsking(null)}
      />
    </ResourceDrawer>
  );
}
