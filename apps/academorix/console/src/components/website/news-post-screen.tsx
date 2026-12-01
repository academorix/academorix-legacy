import { isApiError } from "@academorix/api";
import {
  useAdminStaff,
  usePublishSiteNews,
  useSaveSiteNews,
  useUnpublishSiteNews,
} from "@academorix/api/react";
import {
  SITE_NEWS_LIMITS,
  parseNewsBody,
  siteNewsProblems,
  sport,
  type SiteLocale,
  type SiteNewsInline,
  type SiteNewsPostInput,
  type SiteNewsPostWire,
} from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import { Calendar, CircleCheck, CircleXmark, Eye, Plus, Xmark } from "@gravity-ui/icons";
import { Button, Radio, RadioGroup } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";

import { OverlaySheet } from "@/components/dashboard/drawer";

import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { Notice, StatusChip, notify } from "@/components/platform";
import { Pressable } from "@/components/platform/pressable";
import { SelectedMark } from "@/components/platform/selected-mark";
import { useT } from "@/components/i18n/i18n";

import { LangText, NATIVE_LANGUAGE, type LangProps } from "./fields";
import { NewsStatusChip, newsTime, useStatusWord } from "./news-words";
import {
  AUTOSAVE_MS,
  AuthorField,
  PostField,
  ScheduleDialog,
  TopicField,
  inputOf,
  pruned,
} from "./news-post";
import { ImageField, StoredThumb, useSitePictures } from "./panel-pictures";
import { EditorSegment } from "./editor-bits";
import { LanguageSwitch } from "./language-switch";

/*
 * One post, as the EditorNewsPost board draws it: a screen over the editor with the posts on the
 * left (Posts, Topics), the writing canvas in the middle (Write or Preview, the language you are
 * writing in, the title, the cover with who allowed it, the post) and "Post settings" on the right
 * (topic, publish now or schedule, the cover's description, the pictures and whether each can be
 * used, the author). A draft saves itself after a quiet moment; a scheduled or published post is on
 * the site, so its changes wait for "Update post". Publish is off while a picture in the post
 * shows a child whose family has not said yes (the server checks again at save). The words are the
 * site's small markup (bold, a heading, a link, a picture); italic, lists and a quote are not in
 * it, so the toolbar does not offer them.
 */

type SaveState = "saved" | "saving" | "failed";

export function NewsPostScreen({
  posts,
  openId,
  onOpen,
  onClose,
  onNew,
  creating,
  lang,
  defaultLocale,
  locales,
  timeZone,
}: LangProps & {
  posts: readonly SiteNewsPostWire[];
  openId: string | null;
  onOpen: (id: string) => void;
  onClose: () => void;
  onNew: () => void;
  creating: boolean;
  locales: readonly SiteLocale[];
  timeZone: string;
}) {
  const t = useT();
  const post = posts.find((p) => p.id === openId) ?? null;
  return (
    <OverlaySheet
      ariaLabel={t("console.website.newsScreen.label")}
      isOpen={post !== null}
      size="full"
      onOpenChange={(o) => !o && onClose()}
    >
      {post ? (
        <Screen
          key={post.id}
          creating={creating}
          defaultLocale={defaultLocale}
          lang={lang}
          locales={locales}
          post={post}
          posts={posts}
          timeZone={timeZone}
          onClose={onClose}
          onNew={onNew}
          onOpen={onOpen}
        />
      ) : null}
    </OverlaySheet>
  );
}

function Screen({
  post,
  posts,
  onOpen,
  onClose,
  onNew,
  creating,
  lang: initialLang,
  defaultLocale,
  locales,
  timeZone,
}: LangProps & {
  post: SiteNewsPostWire;
  posts: readonly SiteNewsPostWire[];
  onOpen: (id: string) => void;
  onClose: () => void;
  onNew: () => void;
  creating: boolean;
  locales: readonly SiteLocale[];
  timeZone: string;
}) {
  const t = useT();
  const { tenant } = useTenant();
  const save = useSaveSiteNews();
  const publish = usePublishSiteNews();
  const unpublish = useUnpublishSiteNews();
  const pictures = useSitePictures();
  const [lang, setLang] = useState<SiteLocale>(initialLang);
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [tab, setTab] = useState<"posts" | "topics">("posts");
  // The Topics tab's choice: the posts list shows only that topic until it is cleared.
  const [topicFilter, setTopicFilter] = useState<string | null>(null);
  const [draft, setDraft] = useState<SiteNewsPostInput>(() => inputOf(post));
  const [dirty, setDirty] = useState(false);
  const [state, setState] = useState<SaveState>("saved");
  const [scheduling, setScheduling] = useState(false);
  const [when, setWhen] = useState<"now" | "schedule">(
    post.status === "scheduled" ? "schedule" : "now",
  );
  const server = useRef(post);
  server.current = post.version >= server.current.version ? post : server.current;
  const live = post.status !== "draft";
  const lp: LangProps = { lang, defaultLocale };
  const statusWord = useStatusWord();

  const edit = (next: SiteNewsPostInput) => {
    setDraft(next);
    setDirty(true);
  };

  const flush = async (): Promise<SiteNewsPostWire | null> => {
    if (!dirty) return server.current;
    setState("saving");
    try {
      const saved = await save.mutateAsync({
        id: post.id,
        version: server.current.version,
        post: pruned(draft),
      });
      server.current = saved;
      setDirty(false);
      setState("saved");
      return saved;
    } catch (e) {
      setState("failed");
      if (isApiError(e) && e.code === "aborted") notify.warning(t("console.website.news.changed"));
      else notify.apiError(e);
      return null;
    }
  };

  useEffect(() => {
    if (!dirty || live) return;
    const timer = window.setTimeout(() => void flush(), AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, dirty, live]);

  // Which pictures of the post can not be used: a child in them has no photo yes.
  const used = [...(draft.cover ? [draft.cover] : []), ...draft.images];
  const stored = (key: string) => pictures?.pictures.data?.find((p) => p.key === key);
  const blocked = used.filter((i) => {
    const s = stored(i.key);
    return !!s?.consent && s.consent.shown < s.consent.tagged;
  });
  const missing = siteNewsProblems(pruned(draft), { complete: true, defaultLocale }).length > 0;
  const cantPublish = missing || blocked.length > 0;

  const goLive = async (at: string | null) => {
    const saved = await flush();
    if (!saved) return false;
    try {
      const done = await publish.mutateAsync({ id: post.id, version: saved.version, at });
      server.current = done;
      notify.success(
        at
          ? t("console.website.news.scheduledFor", { time: newsTime(at, timeZone, "when") })
          : t("console.website.news.publishedDone"),
      );
      return true;
    } catch (e) {
      notify.apiError(e);
      return false;
    }
  };

  const savedWord =
    state === "saving"
      ? t("console.website.news.saving")
      : state === "failed"
        ? t("console.website.news.saveFailed")
        : t("console.website.newsScreen.saved");
  const heading = (p: SiteNewsPostWire) =>
    p.title[lang]?.trim() || p.title[defaultLocale]?.trim() || t("console.website.news.untitled");
  const topicLabel = (id: string) =>
    (["academy", "camps", "results", "events"] as const).includes(id as never)
      ? t.dynamic(`console.website.news.topic.${id}`, id)
      : sport(id).name;

  const shownPosts = topicFilter ? posts.filter((p) => p.topic === topicFilter) : posts;

  const primary =
    post.shownStatus === "published" ? (
      <Button
        isDisabled={!dirty || cantPublish}
        isPending={save.isPending}
        size="sm"
        variant="primary"
        onPress={() =>
          void flush().then((s) => s && notify.success(t("console.website.news.savedDone")))
        }
      >
        {t("console.website.newsScreen.update")}
      </Button>
    ) : post.status === "scheduled" ? (
      <Button
        size="sm"
        variant="primary"
        isDisabled={cantPublish}
        onPress={() => void goLive(null)}
      >
        {t("console.website.news.publishNow")}
      </Button>
    ) : when === "schedule" ? (
      <Button
        isDisabled={cantPublish}
        size="sm"
        variant="primary"
        onPress={() => setScheduling(true)}
      >
        <Calendar aria-hidden className="size-4" />
        {t("console.website.newsScreen.schedulePost")}
      </Button>
    ) : (
      <Button
        isDisabled={cantPublish}
        isPending={publish.isPending}
        size="sm"
        variant="primary"
        onPress={() => void goLive(null)}
      >
        {t("console.website.news.publishNow")}
      </Button>
    );

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <header className="flex flex-wrap items-center gap-3 border-b border-separator px-4 py-2.5">
        <Button
          isIconOnly
          aria-label={t("console.website.newsScreen.close")}
          size="sm"
          variant="ghost"
          onPress={() => void flush().then(() => onClose())}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
        <span className="grid min-w-0 gap-1">
          <b className="type-small truncate font-semibold!">
            {t("console.website.newsScreen.title")}
          </b>
          <span className="type-caption truncate text-muted">{tenant?.name ?? ""}</span>
        </span>
        <NewsStatusChip status={post.shownStatus} />
        <span className="type-caption flex items-center gap-1 text-muted" role="status">
          <CircleCheck aria-hidden className="size-3.5" />
          {savedWord}
        </span>
        <span className="grow" />
        <Button
          size="sm"
          variant="ghost"
          onPress={() => setMode(mode === "preview" ? "write" : "preview")}
        >
          <Eye aria-hidden className="size-4" />
          {mode === "preview"
            ? t("console.website.newsScreen.write")
            : t("console.website.newsScreen.preview")}
        </Button>
        {primary}
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[300px_minmax(0,1fr)_340px] lg:overflow-hidden">
        {/* Posts */}
        <aside
          aria-label={t("console.website.newsScreen.postsLabel")}
          className="hidden min-h-0 flex-col border-e border-separator lg:flex"
        >
          <div className="px-4 pt-3">
            <EditorSegment<"posts" | "topics">
              ariaLabel={t("console.website.newsScreen.news")}
              options={[
                { id: "posts", label: t("console.website.newsScreen.posts") },
                { id: "topics", label: t("console.website.newsScreen.topics") },
              ]}
              value={tab}
              onChange={setTab}
            />
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
            {tab === "posts" ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="type-small font-medium!">
                    {t("console.website.newsScreen.postsCount", { n: shownPosts.length })}
                  </span>
                  <Button
                    isIconOnly
                    aria-label={t("console.website.news.newPost")}
                    isPending={creating}
                    size="sm"
                    variant="ghost"
                    onPress={onNew}
                  >
                    <Plus aria-hidden className="size-4" />
                  </Button>
                </div>
                {topicFilter ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusChip
                      icon={Eye}
                      label={t("console.website.newsScreen.topicFilterOn", {
                        topic: topicLabel(topicFilter),
                      })}
                      tone="accent"
                    />
                    <Button size="sm" variant="ghost" onPress={() => setTopicFilter(null)}>
                      {t("console.website.newsScreen.topicFilterClear")}
                    </Button>
                  </div>
                ) : null}
                <ul
                  aria-label={t("console.website.newsScreen.postsLabel")}
                  className="grid gap-1 p-1.5"
                >
                  {shownPosts.map((p) => (
                    <li key={p.id}>
                      <Pressable
                        aria-current={p.id === post.id || undefined}
                        className={clsx(
                          "grid w-full gap-1.5 rounded-control p-2 text-start",
                          p.id === post.id
                            ? "bg-accent-soft inset-ring inset-ring-(--lit-edge)"
                            : "data-[hovered=true]:bg-surface-secondary",
                        )}
                        isSelected={p.id === post.id}
                        onPress={() => void flush().then((s) => s && onOpen(p.id))}
                      >
                        <span className="flex items-start gap-2">
                          <b className="min-w-0 flex-1 type-small font-semibold!">{heading(p)}</b>
                          <SelectedMark shown={p.id === post.id} />
                        </span>
                        <span className="flex">
                          {p.shownStatus === "scheduled" && p.publishAt ? (
                            <StatusChip
                              icon={Calendar}
                              label={newsTime(p.publishAt, timeZone, "when")}
                              tone="accent"
                            />
                          ) : (
                            <NewsStatusChip status={p.shownStatus} />
                          )}
                        </span>
                      </Pressable>
                    </li>
                  ))}
                </ul>
                <Button fullWidth isPending={creating} size="sm" variant="ghost" onPress={onNew}>
                  <Plus aria-hidden className="size-4" />
                  {t("console.website.news.newPost")}
                </Button>
              </>
            ) : (
              <TopicsList
                posts={posts}
                label={topicLabel}
                onChoose={(id) => {
                  setTopicFilter(id);
                  setTab("posts");
                }}
              />
            )}
          </div>
        </aside>

        {/* The canvas */}
        <section
          aria-label={t("console.website.newsScreen.postLabel")}
          className="flex min-h-0 flex-col"
        >
          <div className="flex flex-wrap items-center gap-3 border-b border-separator px-4 py-2">
            <EditorSegment<"write" | "preview">
              ariaLabel={t("console.website.newsScreen.writeOrPreview")}
              options={[
                { id: "write", label: t("console.website.newsScreen.write") },
                { id: "preview", label: t("console.website.newsScreen.preview") },
              ]}
              value={mode}
              onChange={setMode}
            />
            <span className="grow" />
            <LanguageSwitch
              ariaLabel={t("console.website.newsScreen.language")}
              hint={(l) =>
                l !== defaultLocale &&
                !(draft.title[l as SiteLocale]?.trim() && draft.body[l as SiteLocale]?.trim())
                  ? t("console.website.news.langMissing")
                  : null
              }
              locales={locales}
              value={lang}
              onChange={(l) => setLang(l as SiteLocale)}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-7">
            {mode === "preview" ? (
              <Preview
                draft={draft}
                lang={lang}
                defaultLocale={defaultLocale}
                label={topicLabel(draft.topic)}
                date={newsTime(
                  post.publishAt ?? post.publishedAt ?? post.updatedAt,
                  timeZone,
                  "day",
                )}
              />
            ) : (
              <div className="mx-auto grid max-w-3xl gap-5">
                <LangText
                  {...lp}
                  isRequired
                  label={t("console.website.news.field.title")}
                  maxLength={SITE_NEWS_LIMITS.title}
                  value={draft.title}
                  onChange={(title) => edit({ ...draft, title })}
                />
                <ImageField
                  {...lp}
                  crumb={t("console.website.newsScreen.title")}
                  image={draft.cover}
                  label={t("console.website.newsScreen.cover")}
                  locales={locales}
                  onChange={(cover) => edit({ ...draft, cover })}
                />
                {draft.cover && post.coverConsent && post.coverConsent.state !== "none" ? (
                  <div className="grid gap-1">
                    <span className="flex">
                      <StatusChip
                        icon={post.coverConsent.state === "blocked" ? CircleXmark : CircleCheck}
                        label={t(`console.website.newsScreen.consent.${post.coverConsent.state}`)}
                        tone={post.coverConsent.state === "blocked" ? "danger" : "success"}
                      />
                    </span>
                    {post.coverConsent.tagged > 0 ? (
                      <span className="type-caption text-muted">
                        {t("console.website.newsScreen.checkedAtSave", {
                          shown: post.coverConsent.shown,
                          tagged: post.coverConsent.tagged,
                        })}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <PostField {...lp} draft={draft} locales={locales} onChange={edit} />
              </div>
            )}
          </div>
        </section>

        {/* Post settings */}
        <aside
          aria-label={t("console.website.newsScreen.settings")}
          className="flex min-h-0 flex-col border-t border-separator lg:border-s lg:border-t-0"
        >
          <div className="border-b border-separator px-4 py-3.5">
            <b className="type-small font-semibold!">{t("console.website.newsScreen.settings")}</b>
          </div>
          <div className="grid gap-5 overflow-y-auto p-4">
            <div className="grid gap-1.5">
              <TopicField value={draft.topic} onChange={(topic) => edit({ ...draft, topic })} />
              <p className="type-caption text-muted">{t("console.website.newsScreen.topicHelp")}</p>
            </div>

            {post.shownStatus === "published" ? (
              <PublishedBlock
                post={post}
                timeZone={timeZone}
                onUnpublish={async () => {
                  try {
                    await unpublish.mutateAsync({ id: post.id, version: server.current.version });
                    notify.success(t("console.website.news.unpublishedDone"));
                  } catch (e) {
                    notify.apiError(e);
                  }
                }}
              />
            ) : post.status === "scheduled" ? (
              <div className="grid gap-2">
                <Notice kind="info">
                  {t("console.website.newsScreen.goesLive", {
                    time: newsTime(post.publishAt ?? post.updatedAt, timeZone, "when"),
                  })}
                </Notice>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={async () => {
                      try {
                        await unpublish.mutateAsync({
                          id: post.id,
                          version: server.current.version,
                        });
                      } catch (e) {
                        notify.apiError(e);
                      }
                    }}
                  >
                    {t("console.website.newsScreen.backToDraft")}
                  </Button>
                  <Button size="sm" variant="secondary" onPress={() => setScheduling(true)}>
                    {t("console.website.news.changeTime")}
                  </Button>
                </div>
              </div>
            ) : (
              <RadioGroup
                aria-label={t("console.website.newsScreen.publish")}
                className="grid gap-2"
                value={when}
                onChange={(v) => setWhen(v as "now" | "schedule")}
              >
                <span className="type-small font-medium!">
                  {t("console.website.newsScreen.publish")}
                </span>
                {(["now", "schedule"] as const).map((id) => (
                  <Radio key={id} className="mt-0! w-full" value={id}>
                    <Radio.Content className="flex w-full items-start gap-3 rounded-surface border border-separator p-3 transition-colors data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft">
                      <Radio.Control className="mt-0.5">
                        <Radio.Indicator />
                      </Radio.Control>
                      <span className="grid min-w-0 gap-1">
                        <span className="type-small font-semibold!">
                          {t(`console.website.newsScreen.when.${id}`)}
                        </span>
                        <span className="type-caption text-muted">
                          {t(`console.website.newsScreen.when.${id}Help`)}
                        </span>
                      </span>
                    </Radio.Content>
                  </Radio>
                ))}
              </RadioGroup>
            )}

            {draft.cover ? (
              <LangText
                {...lp}
                multiline
                help={t("console.website.newsScreen.coverHelp")}
                label={t("console.website.newsScreen.coverAlt")}
                value={draft.cover.alt}
                onChange={(alt) => edit({ ...draft, cover: { ...draft.cover!, alt } })}
              />
            ) : null}

            <div className="grid gap-2">
              <span className="type-small font-medium!">
                {t("console.website.newsScreen.pictures")}
              </span>
              {used.length === 0 ? (
                <span className="type-caption text-muted">
                  {t("console.website.newsScreen.noPictures")}
                </span>
              ) : blocked.length === 0 ? (
                <span className="flex">
                  <StatusChip
                    icon={CircleCheck}
                    label={t("console.website.newsScreen.allCleared", { n: used.length })}
                    tone="success"
                  />
                </span>
              ) : (
                <>
                  <span className="flex">
                    <StatusChip
                      icon={CircleXmark}
                      label={t("console.website.newsScreen.blocked", { n: blocked.length })}
                      tone="danger"
                    />
                  </span>
                  <ul className="grid gap-2">
                    {blocked.map((i) => {
                      const s = stored(i.key);
                      return (
                        <li
                          key={i.key}
                          className="grid gap-2 rounded-surface border border-danger/40 bg-danger-soft/30 p-3"
                        >
                          <span className="flex items-center gap-3">
                            <StoredThumb className="w-16" imageKey={i.key} />
                            <b className="type-small">{t("console.website.newsScreen.cantUse")}</b>
                          </span>
                          <span className="type-caption text-muted">
                            {t("console.website.newsScreen.noYes", {
                              n: (s?.consent?.tagged ?? 0) - (s?.consent?.shown ?? 0),
                              total: s?.consent?.tagged ?? 0,
                            })}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>

            <AuthorBlock
              draft={draft}
              locales={locales}
              onChange={(author) => edit({ ...draft, author })}
            />

            {blocked.length > 0 ? (
              <Notice kind="warning">
                {t("console.website.newsScreen.publishOff", { n: blocked.length })}
              </Notice>
            ) : missing ? (
              <p className="type-caption text-muted">
                {t("console.website.news.notReady", { language: NATIVE_LANGUAGE[defaultLocale] })}
              </p>
            ) : null}
            <span className="sr-only" aria-live="polite">
              {statusWord(post.shownStatus)}
            </span>
          </div>
        </aside>
      </div>

      <ScheduleDialog
        initial={post.publishAt}
        isOpen={scheduling}
        timeZone={timeZone}
        onConfirm={async (at) => {
          if (await goLive(at)) setScheduling(false);
        }}
        onOpenChange={setScheduling}
      />
    </div>
  );
}

function TopicsList({
  posts,
  label,
  onChoose,
}: {
  posts: readonly SiteNewsPostWire[];
  label: (id: string) => string;
  onChoose: (id: string) => void;
}) {
  const t = useT();
  // Each topic in use: how many posts it has and how many families can read now. Families are
  // offered a topic only while it has a published post.
  const rows = useMemo(() => {
    const m = new Map<string, { n: number; live: number }>();
    for (const p of posts) {
      const row = m.get(p.topic) ?? { n: 0, live: 0 };
      row.n += 1;
      if (p.shownStatus === "published") row.live += 1;
      m.set(p.topic, row);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [posts]);
  return (
    <div className="grid gap-3">
      <p className="type-caption text-muted">{t("console.website.newsScreen.topicHelp")}</p>
      <ul aria-label={t("console.website.newsScreen.topics")} className="grid gap-1 p-1.5">
        {rows.map(([id, r]) => (
          <li key={id}>
            <Pressable
              aria-label={t("console.website.newsScreen.topicShow", { topic: label(id) })}
              className="grid w-full gap-1.5 rounded-control p-2 text-start data-[hovered=true]:bg-surface-secondary"
              onPress={() => onChoose(id)}
            >
              <span className="flex items-center justify-between gap-2">
                <b className="type-small font-semibold!">{label(id)}</b>
                <span className="type-caption text-muted">
                  {t("console.website.newsScreen.topicCount", { n: r.n })}
                </span>
              </span>
              <span className="flex">
                {r.live > 0 ? (
                  <StatusChip
                    icon={CircleCheck}
                    label={t("console.website.newsScreen.topicOffered")}
                    tone="success"
                  />
                ) : (
                  <StatusChip
                    icon={CircleXmark}
                    label={t("console.website.newsScreen.topicNotOffered")}
                    tone="default"
                  />
                )}
              </span>
            </Pressable>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PublishedBlock({
  post,
  timeZone,
  onUnpublish,
}: {
  post: SiteNewsPostWire;
  timeZone: string;
  onUnpublish: () => void | Promise<void>;
}) {
  const t = useT();
  return (
    <div className="grid gap-2">
      <Notice kind="success">
        {t("console.website.newsScreen.liveSince", {
          time: newsTime(post.publishedAt ?? post.updatedAt, timeZone, "when"),
        })}
      </Notice>
      <p className="type-caption text-muted">{t("console.website.newsScreen.updateHelp")}</p>
      <Button
        className="justify-self-start"
        size="sm"
        variant="secondary"
        onPress={() => void onUnpublish()}
      >
        {t("console.website.newsScreen.unpublish")}
      </Button>
    </div>
  );
}

function AuthorBlock({
  draft,
  locales,
  onChange,
}: {
  draft: SiteNewsPostInput;
  locales: readonly SiteLocale[];
  onChange: (a: SiteNewsPostInput["author"]) => void;
}) {
  const t = useT();
  const staff = useAdminStaff();
  const row = (staff.data ?? []).find((r) => r.staff.id === draft.author?.ref);
  return (
    <div className="grid gap-2">
      <AuthorField locales={locales} value={draft.author?.ref ?? null} onChange={onChange} />
      {row ? (
        <span className="flex items-center gap-3">
          <StaffAvatar
            decorative
            avatar={row.avatar ?? null}
            className="size-9"
            name={row.staff.displayName}
            role="coach"
            seed={row.staff.userId}
            userId={row.staff.userId}
          />
          <span className="type-caption text-muted">
            {t("console.website.newsScreen.authorShown")}
          </span>
        </span>
      ) : null}
    </div>
  );
}

/** The post as families read it: topic and date, the title, the words and pictures. */
function Preview({
  draft,
  lang,
  defaultLocale,
  label,
  date,
}: {
  draft: SiteNewsPostInput;
  lang: SiteLocale;
  defaultLocale: SiteLocale;
  label: string;
  date: string;
}) {
  const t = useT();
  const body = parseNewsBody(draft.body[lang] || draft.body[defaultLocale] || "");
  const title =
    draft.title[lang] || draft.title[defaultLocale] || t("console.website.news.untitled");
  return (
    <article
      className="mx-auto grid max-w-3xl gap-4 rounded-surface border border-separator bg-surface p-6"
      lang={lang}
    >
      <p className="type-caption flex items-center gap-2 text-muted">
        <b className="rounded-control bg-accent-soft px-2 py-0.5 text-foreground">{label}</b>
        {date}
      </p>
      <h1 className="type-h2 font-heading font-bold!">{title}</h1>
      {draft.cover ? <StoredThumb className="w-full" imageKey={draft.cover.key} /> : null}
      {body.map((b, i) =>
        b.t === "h" ? (
          <h2 key={i} className="type-small font-semibold! font-heading font-semibold!">
            {b.text}
          </h2>
        ) : b.t === "img" ? (
          <figure key={i} className="grid gap-1">
            <StoredThumb className="w-full" imageKey={b.key} />
            {b.caption ? (
              <figcaption className="type-caption text-muted">{b.caption}</figcaption>
            ) : null}
          </figure>
        ) : b.t === "ul" || b.t === "ol" ? (
          b.t === "ul" ? (
            <ul key={i} className="type-body grid list-disc gap-1 ps-6">
              {b.items.map((item, n) => (
                <li key={n}>
                  <Inlines parts={item} />
                </li>
              ))}
            </ul>
          ) : (
            <ol key={i} className="type-body grid list-decimal gap-1 ps-6">
              {b.items.map((item, n) => (
                <li key={n}>
                  <Inlines parts={item} />
                </li>
              ))}
            </ol>
          )
        ) : b.t === "quote" ? (
          <blockquote key={i} className="type-body border-s-4 border-separator ps-4 text-muted">
            <Inlines parts={b.parts} />
          </blockquote>
        ) : (
          <p key={i} className="type-body">
            <Inlines parts={b.parts} />
          </p>
        ),
      )}
      <p className="type-caption text-muted">{t("console.website.newsScreen.previewNote")}</p>
    </article>
  );
}

/** A line's words with their marks, as the site draws them. */
function Inlines({ parts }: { parts: readonly SiteNewsInline[] }) {
  return parts.map((p, k) =>
    p.t === "bold" ? (
      <strong key={k}>{p.text}</strong>
    ) : p.t === "italic" ? (
      <em key={k}>{p.text}</em>
    ) : p.t === "link" ? (
      <span key={k} className="text-link underline">
        {p.text}
      </span>
    ) : (
      p.text
    ),
  );
}
