import {
  useCreateSiteNews,
  useDeleteSiteNews,
  usePublishSiteNews,
  useSiteNews,
  useUnpublishSiteNews,
} from "@academorix/api/react";
import {
  SITE_NEWS_SHOW,
  type SiteLocale,
  type SiteNewsPostWire,
  type SiteNewsSection,
  type SiteNewsShow,
} from "@academorix/domain";
import { Ellipsis, Plus } from "@gravity-ui/icons";
import { Button, Dropdown, Label, Separator, Skeleton } from "@heroui/react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { ErrorNote } from "@/components/dashboard/ui";
import { notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { Segmented, type LangProps } from "./fields";
import { NewsPostScreen } from "./news-post-screen";
import { NewsStatusChip, newsTime } from "./news-words";

/*
 * The news section's settings (canvas SiteNewsMore; SitesMap "News · Authored · /news"): what it
 * shows (the latest three, for Home; or every post with the topic filters, for /news) and the
 * academy's posts, "Posts in the editor": each row with its title, a line (who edited it and when,
 * when it goes live, or its date and author), its status (Draft, Scheduled, Published) and its
 * actions; "New post" at the foot. A post opens in the post editor in place of the list.
 *
 * The posts are not part of the website document: each publishes on its own button or at a set
 * time (marketing site-news.ts); the section only says where they show.
 */

type RowAction = "edit" | "publish" | "unpublish" | "delete";

export function NewsFields({
  section,
  onChange,
  lang,
  defaultLocale,
  locales,
}: LangProps & {
  section: SiteNewsSection;
  onChange: (next: SiteNewsSection) => void;
  locales: readonly SiteLocale[];
}) {
  const t = useT();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Segmented<SiteNewsShow>
        fallback="latest"
        label={t("console.website.news.showLabel")}
        options={SITE_NEWS_SHOW.map((id) => ({
          id,
          label: t.dynamic(`console.website.news.show.${id}`, id),
        }))}
        value={section.show}
        onChange={(show) => onChange({ ...section, show })}
      />
      <NewsPosts defaultLocale={defaultLocale} lang={lang} locales={locales} />
    </div>
  );
}

/** "Posts in the editor": the list, or the open post. */
export function NewsPosts({
  lang,
  defaultLocale,
  locales,
}: LangProps & { locales: readonly SiteLocale[] }) {
  const t = useT();
  const q = useSiteNews();
  const create = useCreateSiteNews();
  const publish = usePublishSiteNews();
  const unpublish = useUnpublishSiteNews();
  const remove = useDeleteSiteNews();
  const [openId, setOpenId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<SiteNewsPostWire | null>(null);
  const timeZone = q.data?.timeZone ?? "UTC";
  const open = q.data?.posts.find((p) => p.id === openId) ?? null;

  const titleOf = (p: SiteNewsPostWire) =>
    p.title[lang]?.trim() || p.title[defaultLocale]?.trim() || t("console.website.news.untitled");

  const lineOf = (p: SiteNewsPostWire): string => {
    if (p.shownStatus === "scheduled" && p.publishAt)
      return t("console.website.news.line.goesLive", {
        time: newsTime(p.publishAt, timeZone, "when"),
      });
    if (p.shownStatus === "published" && p.publishedAt) {
      const date = newsTime(p.publishedAt, timeZone, "day");
      const author = p.author?.label[lang] || p.author?.label[defaultLocale];
      return author ? t("console.website.news.line.published", { date, author }) : date;
    }
    const time = newsTime(p.updatedAt, timeZone, "clock");
    return p.editedBy
      ? t("console.website.news.line.edited", { name: p.editedBy, time })
      : t("console.website.news.line.editedAt", { time });
  };

  const act = async (p: SiteNewsPostWire, a: RowAction) => {
    if (a === "edit") return setOpenId(p.id);
    if (a === "delete") return setDeleting(p);
    try {
      if (a === "publish") {
        await publish.mutateAsync({ id: p.id, version: p.version, at: null });
        notify.success(t("console.website.news.publishedDone"));
      } else {
        await unpublish.mutateAsync({ id: p.id, version: p.version });
        notify.success(t("console.website.news.unpublishedDone"));
      }
    } catch (e) {
      notify.apiError(e);
    }
  };

  const newPost = async () => {
    try {
      const p = await create.mutateAsync({
        post: {
          title: {},
          topic: "academy",
          body: {},
          cover: null,
          images: [],
          author: null,
          links: [],
        },
      });
      setOpenId(p.id);
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <section
      aria-label={t("console.website.news.panelLabel")}
      className="grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-lg border border-separator bg-surface"
    >
      <header className="grid gap-0.5 border-b border-separator px-3 py-2.5">
        <b className="type-body font-semibold!">{t("console.website.news.panelTitle")}</b>
        <span className="type-caption text-muted">{t("console.website.news.panelWhere")}</span>
      </header>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2 p-1.5">
        {q.isPending ? (
          <ul aria-busy="true" aria-label={t("console.website.news.posts")} className="grid gap-1">
            {[0, 1, 2].map((i) => (
              <li key={i} className="grid gap-1.5 rounded-md px-3 py-2.5">
                <Skeleton className="h-4 w-3/4 rounded" />
                <Skeleton className="h-3 w-1/2 rounded" />
              </li>
            ))}
          </ul>
        ) : q.isError ? (
          <div className="p-2">
            <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
          </div>
        ) : q.data.posts.length === 0 ? (
          <div className="grid gap-1 px-3 py-4 text-center">
            <b className="type-small font-semibold!">{t("console.website.news.empty")}</b>
            <span className="type-small text-muted">{t("console.website.news.emptyHelp")}</span>
          </div>
        ) : (
          <ul
            aria-label={t("console.website.news.posts")}
            className="grid grid-cols-[minmax(0,1fr)] gap-1"
          >
            {q.data.posts.map((p) => (
              <PostRow
                key={p.id}
                line={lineOf(p)}
                post={p}
                title={titleOf(p)}
                onAction={(a) => void act(p, a)}
              />
            ))}
          </ul>
        )}
      </div>
      <footer className="flex justify-end border-t border-separator px-3 py-2.5">
        <Button
          isDisabled={q.isError}
          isPending={create.isPending}
          size="sm"
          variant="primary"
          onPress={() => void newPost()}
        >
          <Plus aria-hidden className="size-4" />
          {t("console.website.news.newPost")}
        </Button>
      </footer>
      <NewsPostScreen
        creating={create.isPending}
        defaultLocale={q.data?.defaultLocale ?? defaultLocale}
        lang={lang}
        locales={locales}
        openId={open ? open.id : null}
        posts={q.data?.posts ?? []}
        timeZone={timeZone}
        onClose={() => setOpenId(null)}
        onNew={() => void newPost()}
        onOpen={setOpenId}
      />
      <ConfirmDialog
        isOpen={deleting !== null}
        spec={
          deleting
            ? {
                title: t("console.website.news.deleteTitle"),
                body: t("console.website.news.deleteBody", { title: titleOf(deleting) }),
                confirmLabel: t("console.website.news.deleteConfirm"),
                tone: "danger",
              }
            : null
        }
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync(deleting.id);
            notify.success(t("console.website.news.deletedDone"));
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={(o) => !o && setDeleting(null)}
      />
    </section>
  );
}

function PostRow({
  post,
  title,
  line,
  onAction,
}: {
  post: SiteNewsPostWire;
  title: string;
  line: string;
  onAction: (a: RowAction) => void;
}) {
  const t = useT();
  const live = post.shownStatus !== "draft";
  const safe: { id: RowAction; label: string }[] = [
    { id: "edit", label: t("console.website.news.action.edit") },
    post.shownStatus === "published"
      ? { id: "unpublish", label: t("console.website.news.action.unpublish") }
      : { id: "publish", label: t("console.website.news.action.publish") },
  ];
  const canPublish = post.publishProblems.length === 0;
  const actions = safe.filter((a) => a.id !== "publish" || canPublish);
  return (
    <li className="flex items-center gap-2 rounded-md bg-surface hover:bg-surface-secondary">
      <button
        className="flex min-h-12 min-w-0 flex-1 flex-col items-start justify-center gap-0.5 rounded-md px-3 py-2.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-focus active:scale-[0.98]"
        type="button"
        onClick={() => onAction("edit")}
      >
        <b className="type-small w-full truncate font-semibold!">{title}</b>
        <span className="type-caption w-full truncate text-muted">{line}</span>
      </button>
      <NewsStatusChip status={post.shownStatus} />
      <Dropdown>
        <Button
          isIconOnly
          aria-label={t("console.website.news.actionsFor", { title })}
          className="me-1"
          size="sm"
          variant="ghost"
        >
          <Ellipsis aria-hidden className="size-4" />
        </Button>
        <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
          <Dropdown.Menu
            aria-label={t("console.website.news.actionsFor", { title })}
            onAction={(key) => onAction(String(key) as RowAction)}
          >
            <Dropdown.Section>
              {actions.map((a) => (
                <Dropdown.Item key={a.id} id={a.id} textValue={a.label}>
                  <Label>{a.label}</Label>
                </Dropdown.Item>
              ))}
            </Dropdown.Section>
            <Separator />
            <Dropdown.Section>
              <Dropdown.Item
                id="delete"
                textValue={t("console.website.news.action.delete")}
                variant="danger"
              >
                <Label>
                  {live
                    ? t("console.website.news.action.deleteLive")
                    : t("console.website.news.action.delete")}
                </Label>
              </Dropdown.Item>
            </Dropdown.Section>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </li>
  );
}
