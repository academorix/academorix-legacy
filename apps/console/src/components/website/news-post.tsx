import { useAdminStaff, useAdminTeams } from "@academorix/api/react";
import {
  newsBodyImageKeys,
  sport,
  SITE_NEWS_LIMITS,
  SITE_NEWS_TOPIC_WORDS,
  type SiteLocale,
  type SiteNewsPostInput,
  type SiteText,
} from "@academorix/domain";
import { Button, DateField, Description, Label, Modal } from "@heroui/react";
import { parseDateTime, toZoned, type CalendarDateTime } from "@internationalized/date";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { useT } from "@/lib/i18n";

import { type LangProps } from "./fields";
import { NewsRichText } from "./news-rich-text";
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

export const AUTOSAVE_MS = 800;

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
export function pruned(p: SiteNewsPostInput): SiteNewsPostInput {
  const used = new Set(newsBodyImageKeys(p.body));
  return { ...p, images: p.images.filter((i) => used.has(i.key)) };
}

// --- fields --------------------------------------------------------------------------------------

/** The topic: the four words, then the academy's sports from the registry (by its teams). */
export function TopicField({
  value,
  onChange,
}: {
  value: string;
  onChange: (topic: string) => void;
}) {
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
export function AuthorField({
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

/** The post in the rich text editor: Bold, Heading, Link, Picture (canvas: one rich text editor). */
export function PostField({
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
  // The latest draft, so a picture added while the words change keeps both.
  const latest = useRef(draft);
  useLayoutEffect(() => {
    latest.current = draft;
  });
  return (
    <NewsRichText
      crumb={t("console.website.news.panelTitle")}
      defaultLocale={defaultLocale}
      hint={lang === defaultLocale ? undefined : draft.body[defaultLocale]}
      images={draft.images.length}
      lang={lang}
      locales={locales}
      text={draft.body[lang] ?? ""}
      onChange={(markup) =>
        onChange({ ...latest.current, body: withText(latest.current.body, lang, markup) })
      }
      onImage={(image) => {
        const d = latest.current;
        const next = { ...d, images: [...d.images.filter((i) => i.key !== image.key), image] };
        latest.current = next;
        onChange(next);
      }}
    />
  );
}

// --- schedule ------------------------------------------------------------------------------------

/** "Schedule this post": a time in the academy's zone, in the future and within a year. */
export function ScheduleDialog({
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
    <Modal.Dialog aria-label={t("console.website.news.scheduleTitle")} data-editor-modal="">
      <Modal.Header>
        <h3 className="type-body-lg font-semibold!">{t("console.website.news.scheduleTitle")}</h3>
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
