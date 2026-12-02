import { isApiError, type CommunityAlbumPhoto, type CommunitySpaceDetail } from "@academorix/api";
import {
  useCommunityAlbum,
  useCommunityFeed,
  useCommunityHome,
  useCommunityPost,
  useCommunitySpace,
  useSetFollow,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { ChevronRight, Eye, Pencil, Pin, ShieldCheck } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";

import {
  EmptyState,
  ErrorState,
  SubPageHeader,
  errorSentence,
  notify,
} from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { PageShell, PageTabs, type PageTab } from "../layout";
import { RowsSkeleton } from "../ui";
import { CommunityShell } from "./community-shell";
import { FeedSkeleton, PostList } from "./feed";
import { ContactLine, useAudienceInfo, useCommunity, useCommunityOn } from "./kit";
import { spaceHref } from "./spaces-model";
import { PostCard } from "./post-card";
import { SpacesNav } from "./spaces-nav";

/*
 * /communication/community/spaces/:scopePath (ACA-881, CTO ruling 26 Nov): one space's page. A space
 * is a scope node the member can already see — the academy, a branch or a team — never a group with
 * its own members, so its posts and photos are the feed's own read filtered to that node, inside
 * the caller's grants. Posts (its pins first, as every member of the space sees them) and Photos
 * (its album). Beside them: how the space works, the spaces under it, and the member's other
 * spaces. A space outside the caller's reach answers `not_found`: the page says it isn't open.
 */

type TabId = "posts" | "photos";

export function SpaceView() {
  const t = useT();
  const { scopePath } = useParams();
  const home = useCommunityHome();
  const path = scopePath ?? "";
  if (home.isError)
    return (
      <PageShell title={t("console.community.title")} variant="list">
        <ErrorState error={home.error} onRetry={() => void home.refetch()} />
      </PageShell>
    );
  if (!home.data)
    return (
      <PageShell title={t("console.community.title")} variant="list">
        <RowsSkeleton label={t("console.community.space.loading")} rows={6} />
      </PageShell>
    );
  return (
    <CommunityShell home={home.data}>
      {/* A new space starts clean: tabs, album and open post belong to the space they were on. */}
      <SpacePage key={path} path={path} />
    </CommunityShell>
  );
}

function SpacePage({ path }: { path: string }) {
  const t = useT();
  const on = useCommunityOn();
  const q = useCommunitySpace(path, on);

  if (q.isError) {
    const closed = isApiError(q.error) && q.error.code === "not_found";
    return (
      <div className="space-y-6">
        <SubPageHeader fallback="/communication/community" title={t("console.community.title")} />
        {closed ? (
          <EmptyState
            action={
              <Link className="text-link" to="/communication/community">
                {t("console.community.space.backToCommunity")}
              </Link>
            }
            illustration="onboarding"
            title={t("console.community.space.closedTitle")}
            why={t("console.community.space.closedBody")}
          />
        ) : (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        )}
      </div>
    );
  }
  if (!q.data)
    return (
      <div className="space-y-6">
        <SubPageHeader fallback="/communication/community" title={t("console.community.title")} />
        <RowsSkeleton label={t("console.community.space.loading")} rows={6} />
      </div>
    );
  return <SpaceBody detail={q.data} />;
}

function SpaceBody({ detail }: { detail: CommunitySpaceDetail }) {
  const t = useT();
  const { compose, guard } = useCommunity();
  const follow = useSetFollow();
  const info = useAudienceInfo();
  const { space } = detail;
  const level = info(space.scopePath).level;

  const toggleFollow = () =>
    follow
      .mutateAsync({ scopePath: space.scopePath, on: !space.following })
      .then(() =>
        notify.success(
          space.following
            ? t("console.community.space.unfollowed", { space: space.label })
            : t("console.community.space.followed", { space: space.label }),
        ),
      )
      .catch((e: unknown) => notify.danger(errorSentence(e)));

  const tabs: PageTab<TabId>[] = [
    {
      id: "posts",
      label: t("console.community.space.tab.posts"),
      content: <SpacePosts detail={detail} />,
    },
    {
      id: "photos",
      label: t("console.community.space.tab.photos"),
      content: <SpaceAlbum label={space.label} path={space.scopePath} />,
    },
  ];

  return (
    <div className="space-y-4">
      <title>{`${space.label} · Academorix Console`}</title>
      <SubPageHeader
        actions={
          <>
            <Button
              aria-pressed={space.following}
              isPending={follow.isPending}
              size="sm"
              variant="secondary"
              onPress={() => void toggleFollow()}
            >
              {space.following
                ? t("console.community.space.following")
                : t("console.community.space.follow")}
            </Button>
            {space.canPost ? (
              <Button
                size="sm"
                variant="primary"
                onPress={() => guard(() => compose({ type: "create", scopePath: space.scopePath }))}
              >
                <Pencil aria-hidden className="size-4" />
                {t("console.community.space.post", { space: space.label })}
              </Button>
            ) : null}
          </>
        }
        fallback="/communication/community"
        title={space.label}
      />
      <div className="flex flex-wrap items-center gap-2">
        {detail.ancestors.length ? (
          <nav aria-label={t("console.community.space.above")}>
            <ol className="type-small flex flex-wrap items-center gap-1 text-muted">
              {detail.ancestors.map((a) => (
                <li key={a.scopePath} className="flex items-center gap-1">
                  <Link className="text-link" to={spaceHref(a.scopePath)}>
                    <bdi>{a.label}</bdi>
                  </Link>
                  <ChevronRight aria-hidden className="size-3 rtl:-scale-x-100" />
                </li>
              ))}
              <li aria-current="page">
                <bdi>{space.label}</bdi>
              </li>
            </ol>
          </nav>
        ) : null}
        {level ? (
          <Chip size="sm" variant="soft">
            <Chip.Label>{t("console.community.space.kindChip", { level })}</Chip.Label>
          </Chip>
        ) : null}
      </div>
      <div className="min-[1100px]:grid min-[1100px]:grid-cols-[minmax(0,1fr)_300px] min-[1100px]:gap-8">
        <div className="min-w-0">
          <PageTabs
            ariaLabel={t("console.community.space.tabs", { space: space.label })}
            tabs={tabs}
          />
        </div>
        <aside className="mt-6 space-y-4 min-[1100px]:mt-0">
          <HowSpaceWorks detail={detail} />
          {detail.children.length ? <SubSpaces detail={detail} /> : null}
          <div className="hidden min-[1100px]:block">
            <SpacesNav current={space.scopePath} variant="rail" />
          </div>
        </aside>
      </div>
    </div>
  );
}

/** The space's posts: its pins first (the server's answer, newest pin first), then its feed. */
function SpacePosts({ detail }: { detail: CommunitySpaceDetail }) {
  const t = useT();
  const { compose, guard } = useCommunity();
  const { space } = detail;
  const q = useCommunityFeed({ scopePath: space.scopePath, enabled: useCommunityOn() });
  const posts = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);
  const pinned = q.data?.pages[0]?.pinned ?? [];

  return (
    <div className="mx-auto w-full max-w-[640px] space-y-4">
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <FeedSkeleton /> : null}
      {q.data && posts.length === 0 && pinned.length === 0 ? (
        <EmptyState
          action={
            space.canPost ? (
              <Button
                variant="primary"
                onPress={() => guard(() => compose({ type: "create", scopePath: space.scopePath }))}
              >
                {t("console.community.space.post", { space: space.label })}
              </Button>
            ) : undefined
          }
          illustration="onboarding"
          title={t("console.community.space.emptyTitle")}
          why={
            space.canPost
              ? t("console.community.space.emptyPost", { space: space.label })
              : t("console.community.space.emptyRead", { space: space.label })
          }
        />
      ) : null}
      <PostList label={t("console.community.space.tab.posts")} pinned={pinned} posts={posts} />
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
    </div>
  );
}

/** One line of "How this space works": an icon and its words on one line, a title and a sentence. */
function HowLine({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-2">
      <span aria-hidden className="mt-0.5 flex size-4 shrink-0 items-center text-muted">
        {icon}
      </span>
      <span className="type-small">
        <span className="font-medium">{title}</span> {children}
      </span>
    </li>
  );
}

/** Who sees the space, who posts, what is checked first, who moderates — and the pins, for a moderator. */
function HowSpaceWorks({ detail }: { detail: CommunitySpaceDetail }) {
  const t = useT();
  const { home } = useCommunity();
  const { space } = detail;
  return (
    <section
      aria-labelledby="space-how"
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <h2 className="type-section-title" id="space-how">
        {t("console.community.space.how.title")}
      </h2>
      <ul className="space-y-3">
        <HowLine icon={<Eye className="size-4" />} title={t("console.community.space.how.sees")}>
          {space.kind === "academy"
            ? t("console.community.space.how.seesAcademy")
            : t("console.community.space.how.seesNode", { space: space.label })}
        </HowLine>
        <HowLine
          icon={<Pencil className="size-4" />}
          title={t("console.community.space.how.posts")}
        >
          {space.canPost
            ? t("console.community.space.how.postsYou")
            : t("console.community.space.how.postsStaff")}
        </HowLine>
        <HowLine
          icon={<ShieldCheck className="size-4" />}
          title={t("console.community.space.how.checked")}
        >
          {t("console.community.space.how.checkedBody")}
        </HowLine>
        {detail.canModerate && detail.pinnedCount !== null ? (
          <HowLine icon={<Pin className="size-4" />} title={t("console.community.space.how.pins")}>
            {t("console.community.space.how.pinsBody", {
              count: detail.pinnedCount,
              limit: detail.pinLimit,
            })}
          </HowLine>
        ) : null}
      </ul>
      <ContactLine contact={home.moderationContact} />
    </section>
  );
}

/** The spaces directly under this one that the member may open. */
function SubSpaces({ detail }: { detail: CommunitySpaceDetail }) {
  const t = useT();
  const info = useAudienceInfo();
  return (
    <nav
      aria-label={t("console.community.space.under", { space: detail.space.label })}
      className="space-y-2 rounded-surface border border-separator bg-surface p-4"
    >
      <h2 className="type-section-title">
        {t("console.community.space.under", { space: detail.space.label })}
      </h2>
      <ul className="space-y-1">
        {detail.children.map((c) => {
          const level = info(c.scopePath).level;
          return (
            <li key={c.scopePath}>
              <Link
                className="flex min-h-9 items-center gap-2 rounded-control px-2 py-1.5 transition-colors hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-focus focus-visible:outline-none"
                to={spaceHref(c.scopePath)}
              >
                <span className="min-w-0 flex-1 truncate">
                  <bdi>{c.label}</bdi>
                </span>
                {level ? <span className="type-caption shrink-0 text-muted">{level}</span> : null}
                <ChevronRight aria-hidden className="size-3 shrink-0 text-muted rtl:-scale-x-100" />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/**
 * The space's photo album (ACA-700): photos of its published posts, newest first, under the feed's
 * own rules. A photo carries no caption, author or tag; opening it opens its post.
 */
function SpaceAlbum({ path, label }: { path: string; label: string }) {
  const t = useT();
  const q = useCommunityAlbum(path, useCommunityOn());
  const [open, setOpen] = useState<Id<"communityPost"> | null>(null);
  const photos: readonly CommunityAlbumPhoto[] = useMemo(
    () => q.data?.pages.flatMap((p) => p.photos) ?? [],
    [q.data],
  );

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) return <RowsSkeleton label={t("console.community.album.loading")} rows={4} />;
  if (photos.length === 0)
    return (
      <EmptyState
        illustration="onboarding"
        title={t("console.community.album.emptyTitle")}
        why={t("console.community.album.emptyBody", { space: label })}
      />
    );
  return (
    <div className="space-y-4">
      <ul
        aria-label={t("console.community.album.title", { space: label })}
        className="grid grid-cols-3 gap-1 sm:grid-cols-4"
      >
        {photos.map((p, i) => {
          const name = t("console.community.album.photo", {
            n: i + 1,
            total: photos.length,
            space: label,
          });
          return (
            <li key={`${p.postId}:${p.index}`}>
              <button
                aria-label={name}
                className="block aspect-square w-full overflow-hidden rounded-surface bg-surface-secondary transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-focus focus-visible:outline-none"
                title={t("console.community.album.open")}
                type="button"
                onClick={() => setOpen(p.postId)}
              >
                <img alt="" className="size-full object-cover" loading="lazy" src={p.url} />
              </button>
            </li>
          );
        })}
      </ul>
      {q.hasNextPage ? (
        <div className="flex justify-center">
          <Button
            isPending={q.isFetchingNextPage}
            variant="secondary"
            onPress={() => void q.fetchNextPage()}
          >
            {t("console.community.album.loadMore")}
          </Button>
        </div>
      ) : null}
      <AlbumPostSheet postId={open} onClose={() => setOpen(null)} />
    </div>
  );
}

/** The post a photo belongs to, with its own rules (caption, tags, comments) as the server answers. */
function AlbumPostSheet({
  postId,
  onClose,
}: {
  postId: Id<"communityPost"> | null;
  onClose: () => void;
}) {
  const t = useT();
  const q = useCommunityPost(postId);
  return (
    <OverlaySheet
      ariaLabel={t("console.community.album.post")}
      isOpen={postId !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {postId ? (
        <ResourceDrawer hideCancel title={t("console.community.album.post")}>
          <DrawerSection title={t("console.community.album.post")}>
            {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
            {!q.data && !q.isError ? <RowsSkeleton rows={4} /> : null}
            {q.data ? (
              // The post as the member sees it: reactions and comments; its menu stays on the
              // space's posts, where every action is wired.
              <PostCard post={q.data} />
            ) : null}
          </DrawerSection>
        </ResourceDrawer>
      ) : null}
    </OverlaySheet>
  );
}
