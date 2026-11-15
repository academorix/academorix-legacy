import { isApiError } from "@academorix/api";
import { useAdminStaff, useAdminTeams } from "@academorix/api/react";
import {
  newsBodyImageKeys,
  newsBold,
  newsHeading,
  newsLink,
  newsPicture,
  siteNewsProblems,
  sport,
  SITE_NEWS_LIMITS,
  SITE_NEWS_TOPIC_WORDS,
  type NewsEdit,
  type SiteImage,
  type SiteLocale,
  type SiteNewsPostInput,
  type SiteNewsPostWire,
  type SiteText,
} from "@academorix/domain";
import { Bold, Calendar, Heading, Link as LinkIcon, Picture, Xmark } from "@gravity-ui/icons";
import {
  Button,
  DateField,
  Description,
  Input,
  Label,
  Modal,
  Popover,
  TextArea,
  TextField,
} from "@heroui/react";
import { parseDateTime, toZoned, type CalendarDateTime } from "@internationalized/date";
import { useEffect, useMemo, useRef, useState } from "react";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { dirOf, LangText, NATIVE_LANGUAGE, type LangProps } from "./fields";
import { usePublishSiteNews, useSaveSiteNews } from "./news-api";
import { newsTime, useStatusWord } from "./news-words";
import { ImageField } from "./panel-pictures";
import { withText } from "./website-model";

/*
 * One post in the editor (canvas SiteNewsMore "Writing a post"): the header with the post's title,
 * "Post · Draft · saved 10:40" and Close; Title with its count, Topic, the post with its toolbar
 * (Bold, Heading, Link, Picture), the cover picture, the author; Schedule and Publish post.
 *
 * A draft saves itself after 800 ms of quiet under the version guard (nothing on the site changes);
 * a scheduled or published post is on the site, so its changes wait for "Save changes". The post's
 * words are the site's small markup (`site-news.ts`): the toolbar writes it, the site draws it.
 * Pictures go through the site picture path with who is in each declared; a picture taken out of
 * the words leaves the post at the next save. The author is a member of staff, shown on the site
 * only while their own "Show me on the academy website" answer is yes (the server decides).
 */

const AUTOSAVE_MS = 800;

/** What the editor holds of a post (only the input; ids and versions stay with the server's copy). */
export const inputOf = (p: SiteNewsPostInput): SiteNewsPostInput => ({
  title: p.title ?? {},
  topic: p.topic,
  body: p.body ?? {},
  cover: p.cover ?? null,
  images: p.images ?? [],
  author: p.author ?? null,
  links: p.links ?? [],
});

/** Pictures no language of the post names any more leave it. */
function pruned(p: SiteNewsPostInput): SiteNewsPostInput {
  const used = new Set(newsBodyImageKeys(p.body));
  return { ...p, images: p.images.filter((i) => used.has(i.key)) };
}

type SaveState = "saved" | "saving" | "failed";

export function NewsPostEditor({
  post,
  lang,
  defaultLocale,
  locales,
  timeZone,
  onClose,
}: LangProps & {
  post: SiteNewsPostWire;
  locales: readonly SiteLocale[];
  timeZone: string;
  onClose: () => void;
}) {
  const t = useT();
  const save = useSaveSiteNews();
  const publish = usePublishSiteNews();
  const statusWord = useStatusWord();
  const [draft, setDraft] = useState<SiteNewsPostInput>(() => inputOf(post));
  const [dirty, setDirty] = useState(false);
  const [state, setState] = useState<SaveState>("saved");
  const [scheduling, setScheduling] = useState(false);
  // The server's copy this editor last agreed with (its version is the save guard).
  const server = useRef(post);
  server.current = post.version >= server.current.version ? post : server.current;
  const live = post.status !== "draft";
  const lp: LangProps = { lang, defaultLocale };

  const edit = (next: SiteNewsPostInput) => {
    setDraft(next);
    setDirty(true);
  };

  /** Saves the editor's copy; resolves to the saved post (or the current one when nothing changed). */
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

  // A draft saves itself after a quiet moment; a live post waits for "Save changes".
  useEffect(() => {
    if (!dirty || live) return;
    const timer = window.setTimeout(() => void flush(), AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
    // flush reads the latest draft through state; re-arm on every change.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, dirty, live]);

  const missing = siteNewsProblems(pruned(draft), { complete: true, defaultLocale }).length > 0;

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
        : t("console.website.news.savedAt", {
            time: newsTime(server.current.updatedAt, timeZone, "clock"),
          });
  const heading = draft.title[lang]?.trim() || t("console.website.news.untitled");

  return (
    <section
      aria-label={t("console.website.news.editorLabel")}
      className="grid overflow-hidden rounded-lg border border-separator bg-surface"
    >
      <header className="flex items-start gap-2 border-b border-separator px-3 py-2.5">
        <span className="grid min-w-0 flex-1 gap-0.5">
          <b className="type-body truncate font-semibold">{heading}</b>
          <span className="type-caption text-muted">
            {t("console.website.news.editorCaption", {
              status: statusWord(post.shownStatus),
              saved: savedWord,
            })}
          </span>
        </span>
        <Button
          isIconOnly
          aria-label={t("console.website.news.close")}
          size="sm"
          variant="ghost"
          onPress={() => {
            void flush().then(() => onClose());
          }}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </header>

      <div className="grid gap-4 p-3">
        <LangText
          {...lp}
          isRequired
          label={t("console.website.news.field.title")}
          maxLength={SITE_NEWS_LIMITS.title}
          value={draft.title}
          onChange={(title) => edit({ ...draft, title })}
        />
        <TopicField value={draft.topic} onChange={(topic) => edit({ ...draft, topic })} />
        <PostField {...lp} draft={draft} locales={locales} onChange={edit} />
        <ImageField
          {...lp}
          crumb={t("console.website.news.panelTitle")}
          image={draft.cover}
          label={t("console.website.news.field.cover")}
          locales={locales}
          onChange={(cover) => edit({ ...draft, cover })}
        />
        <AuthorField
          locales={locales}
          value={draft.author?.ref ?? null}
          onChange={(author) => edit({ ...draft, author })}
        />
        {missing ? (
          <p className="type-small text-muted">
            {t("console.website.news.notReady", { language: NATIVE_LANGUAGE[defaultLocale] })}
          </p>
        ) : null}
      </div>

      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-separator px-3 py-2.5">
        {live && post.shownStatus === "published" ? (
          <Button
            isDisabled={!dirty || missing}
            isPending={save.isPending}
            size="sm"
            variant="primary"
            onPress={() => {
              void flush().then((s) => s && notify.success(t("console.website.news.savedDone")));
            }}
          >
            {t("console.website.news.saveChanges")}
          </Button>
        ) : (
          <>
            <Button
              isDisabled={missing}
              size="sm"
              variant="ghost"
              onPress={() => setScheduling(true)}
            >
              <Calendar aria-hidden className="size-4" />
              {post.status === "scheduled"
                ? t("console.website.news.changeTime")
                : t("console.website.news.schedule")}
            </Button>
            <Button
              isDisabled={missing}
              isPending={publish.isPending}
              size="sm"
              variant="primary"
              onPress={() => void goLive(null)}
            >
              {post.status === "scheduled"
                ? t("console.website.news.publishNow")
                : t("console.website.news.publishPost")}
            </Button>
          </>
        )}
      </footer>

      <ScheduleDialog
        initial={post.publishAt}
        isOpen={scheduling}
        timeZone={timeZone}
        onConfirm={async (at) => {
          if (await goLive(at)) setScheduling(false);
        }}
        onOpenChange={setScheduling}
      />
    </section>
  );
}

// --- fields --------------------------------------------------------------------------------------

/** The topic: the four words, then the academy's sports from the registry (by its teams). */
function TopicField({ value, onChange }: { value: string; onChange: (topic: string) => void }) {
  const t = useT();
  const teams = useAdminTeams();
  const options = useMemo(() => {
    const sports = [
      ...new Set([
        ...(teams.data ?? []).map((r) => r.team.sportKey),
        ...((SITE_NEWS_TOPIC_WORDS as readonly string[]).includes(value) ? [] : [value]),
      ]),
    ].filter(Boolean);
    return [
      ...SITE_NEWS_TOPIC_WORDS.map((id) => ({
        id,
        label: t.dynamic(`console.website.news.topic.${id}`, id),
      })),
      ...sports
        .map((id) => ({ id, label: sport(id).name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ];
  }, [teams.data, value, t]);
  return (
    <EnumCombobox
      label={t("console.website.news.field.topic")}
      options={options}
      value={value}
      onChange={(id) => id && onChange(id)}
    />
  );
}

/** The author: a member of staff (their name as the label in every language), or none. */
function AuthorField({
  value,
  onChange,
  locales,
}: {
  value: string | null;
  onChange: (author: SiteNewsPostInput["author"]) => void;
  locales: readonly SiteLocale[];
}) {
  const t = useT();
  const staff = useAdminStaff();
  const NONE = "none";
  const options = useMemo(
    () => [
      { id: NONE, label: t("console.website.news.noAuthor") },
      ...(staff.data ?? [])
        .map((r) => ({ id: r.staff.id as string, label: r.staff.displayName }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ],
    [staff.data, t],
  );
  return (
    <div className="grid gap-1">
      <EnumCombobox
        label={t("console.website.news.field.author")}
        options={options}
        value={value ?? NONE}
        onChange={(id) => {
          const row = (staff.data ?? []).find((r) => r.staff.id === id);
          if (!row || id === NONE) return onChange(null);
          const label: SiteText = Object.fromEntries(
            locales.map((l) => [l, row.staff.displayName]),
          );
          onChange({ ref: row.staff.id, label });
        }}
      />
      <p className="type-caption text-muted">{t("console.website.news.authorHelp")}</p>
    </div>
  );
}

/** The post with its toolbar: Bold, Heading, Link, Picture (canvas: one rich text editor). */
function PostField({
  draft,
  onChange,
  lang,
  defaultLocale,
  locales,
}: LangProps & {
  draft: SiteNewsPostInput;
  onChange: (next: SiteNewsPostInput) => void;
  locales: readonly SiteLocale[];
}) {
  const t = useT();
  const area = useRef<HTMLTextAreaElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");
  const [linkBad, setLinkBad] = useState(false);
  const [adding, setAdding] = useState(false);
  const text = draft.body[lang] ?? "";
  const hint = lang === defaultLocale ? undefined : draft.body[defaultLocale];

  const apply = (r: NewsEdit, extra: Partial<SiteNewsPostInput> = {}) => {
    onChange({ ...draft, ...extra, body: withText(draft.body, lang, r.text) });
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(r.start, r.end);
    });
  };
  const sel = (): [number, number] => [
    area.current?.selectionStart ?? text.length,
    area.current?.selectionEnd ?? text.length,
  ];

  const toolButton = "text-muted";
  return (
    <div className="grid gap-2">
      <TextField
        maxLength={SITE_NEWS_LIMITS.body}
        value={text}
        onChange={(v) => onChange({ ...draft, body: withText(draft.body, lang, v) })}
      >
        <Label>{t("console.website.news.field.post")}</Label>
        <div className="grid gap-2 rounded-lg border border-separator bg-field p-2">
          <div
            aria-label={t("console.website.news.toolbar")}
            className="flex items-center gap-1"
            role="toolbar"
          >
            <Button
              isIconOnly
              aria-label={t("console.website.news.bold")}
              className={toolButton}
              size="sm"
              variant="ghost"
              onPress={() => apply(newsBold(text, ...sel()))}
            >
              <Bold aria-hidden className="size-4" />
            </Button>
            <Button
              isIconOnly
              aria-label={t("console.website.news.heading")}
              className={toolButton}
              size="sm"
              variant="ghost"
              onPress={() => apply(newsHeading(text, ...sel()))}
            >
              <Heading aria-hidden className="size-4" />
            </Button>
            <Popover
              isOpen={linkOpen}
              onOpenChange={(open) => {
                setLinkOpen(open);
                if (open) {
                  setHref("");
                  setLinkBad(false);
                }
              }}
            >
              <Button
                isIconOnly
                aria-label={t("console.website.news.link")}
                className={toolButton}
                size="sm"
                variant="ghost"
              >
                <LinkIcon aria-hidden className="size-4" />
              </Button>
              <Popover.Content className="w-72 max-w-[calc(100vw-2rem)]" placement="bottom start">
                <Popover.Dialog aria-label={t("console.website.news.link")} className="grid gap-3">
                  <TextField
                    autoFocus
                    isInvalid={linkBad}
                    value={href}
                    onChange={(v) => {
                      setHref(v);
                      setLinkBad(false);
                    }}
                  >
                    <Label>{t("console.website.news.linkAddress")}</Label>
                    <Input dir="ltr" placeholder="/trial" />
                    {linkBad ? (
                      <Description className="text-danger">
                        {t("console.website.news.linkInvalid")}
                      </Description>
                    ) : null}
                  </TextField>
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="tertiary" onPress={() => setLinkOpen(false)}>
                      {t("console.drawer.cancel")}
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onPress={() => {
                        const r = newsLink(text, ...sel(), href);
                        if (!r) return setLinkBad(true);
                        setLinkOpen(false);
                        apply(r);
                      }}
                    >
                      {t("console.website.news.linkAdd")}
                    </Button>
                  </div>
                </Popover.Dialog>
              </Popover.Content>
            </Popover>
            <Button
              isIconOnly
              aria-expanded={adding}
              aria-label={t("console.website.news.picture")}
              className={toolButton}
              isDisabled={draft.images.length >= SITE_NEWS_LIMITS.images}
              size="sm"
              variant="ghost"
              onPress={() => setAdding((v) => !v)}
            >
              <Picture aria-hidden className="size-4" />
            </Button>
          </div>
          <TextArea
            ref={area}
            className="min-h-[140px] border-0 bg-transparent shadow-none"
            dir={dirOf(lang)}
            lang={lang}
            placeholder={hint}
            rows={6}
          />
        </div>
        <Description>{t("console.website.news.postHelp")}</Description>
      </TextField>
      {adding ? (
        <ImageField
          crumb={t("console.website.news.panelTitle")}
          defaultLocale={defaultLocale}
          image={null}
          label={t("console.website.news.pictureAdd")}
          lang={lang}
          locales={locales}
          onChange={(image: SiteImage | null) => {
            if (!image) return setAdding(false);
            setAdding(false);
            const at = area.current?.selectionEnd ?? text.length;
            apply(newsPicture(text, at, image.key, image.alt?.[lang] ?? ""), {
              images: [...draft.images.filter((i) => i.key !== image.key), image],
            });
          }}
        />
      ) : null}
    </div>
  );
}

// --- schedule ------------------------------------------------------------------------------------

/** "Schedule this post": a time in the academy's zone, in the future and within a year. */
function ScheduleDialog({
  isOpen,
  onOpenChange,
  onConfirm,
  timeZone,
  initial,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (at: string) => Promise<void>;
  timeZone: string;
  initial: string | null;
}) {
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container size="sm">
        {isOpen ? (
          <ScheduleBody
            initial={initial}
            timeZone={timeZone}
            onConfirm={onConfirm}
            onOpenChange={onOpenChange}
          />
        ) : null}
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** The dialog's body, mounted while it is open (the field starts from the post's own time). */
function ScheduleBody({
  onOpenChange,
  onConfirm,
  timeZone,
  initial,
}: {
  onOpenChange: (open: boolean) => void;
  onConfirm: (at: string) => Promise<void>;
  timeZone: string;
  initial: string | null;
}) {
  const t = useT();
  const [value, setValue] = useState<CalendarDateTime | null>(() =>
    initial ? wallOf(initial, timeZone) : null,
  );
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  const at = value ? toZoned(value, timeZone).toDate() : null;
  const bad =
    !!at &&
    (at.getTime() <= now + 60_000 ||
      at.getTime() > now + SITE_NEWS_LIMITS.scheduleDays * 24 * 3600_000);
  return (
    <Modal.Dialog aria-label={t("console.website.news.scheduleTitle")}>
      <Modal.Header>
        <h3 className="type-body-lg font-semibold">{t("console.website.news.scheduleTitle")}</h3>
      </Modal.Header>
      <Modal.Body className="grid gap-3">
        <p className="type-small text-muted">
          {t("console.website.news.scheduleBody", { zone: timeZone })}
        </p>
        <DateField
          granularity="minute"
          hourCycle={24}
          isInvalid={bad}
          value={value}
          onChange={(d) => setValue(d)}
        >
          <Label>{t("console.website.news.scheduleField")}</Label>
          <DateField.Group fullWidth>
            <DateField.Input>
              {(segment) => <DateField.Segment segment={segment} />}
            </DateField.Input>
          </DateField.Group>
          {bad ? (
            <Description className="text-danger">
              {t("console.website.news.scheduleInvalid")}
            </Description>
          ) : null}
        </DateField>
      </Modal.Body>
      <Modal.Footer>
        <Button size="sm" variant="tertiary" onPress={() => onOpenChange(false)}>
          {t("console.drawer.cancel")}
        </Button>
        <Button
          isDisabled={!at || bad}
          isPending={busy}
          size="sm"
          variant="primary"
          onPress={async () => {
            if (!at || bad) return;
            setBusy(true);
            try {
              await onConfirm(at.toISOString());
            } finally {
              setBusy(false);
            }
          }}
        >
          {t("console.website.news.scheduleConfirm")}
        </Button>
      </Modal.Footer>
    </Modal.Dialog>
  );
}

/** An instant as the academy's wall time (the field's value). */
function wallOf(iso: string, timeZone: string): CalendarDateTime | null {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(iso));
    const v = (k: string) => parts.find((p) => p.type === k)?.value ?? "00";
    return parseDateTime(`${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`);
  } catch {
    return null;
  }
}
