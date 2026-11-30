import {
  isApiError,
  type OperatorCopyChannel,
  type OperatorCopyDetail,
  type OperatorCopyVersion,
} from "@academorix/api";
import {
  useDiscardOperatorNotificationCopyDraft,
  useOperatorNotificationCopy,
  useOperatorNotificationCopyOne,
  usePublishOperatorNotificationCopy,
  useSaveOperatorNotificationCopyDraft,
  useWithdrawOperatorNotificationCopy,
} from "@academorix/api/react";
import { Button, Chip, Description, Input, Label, TextArea, TextField, toast } from "@heroui/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useI18n } from "@/components/i18n/i18n";
import {
  BODY_MAX,
  COPY_LOCALES,
  SUBJECT_MAX,
  channelActions,
  draftProblem,
  groupTemplates,
  newestFirst,
  servingOf,
  startingText,
  versionTone,
  type CopyLocale,
  type CopyTemplate,
  type DraftProblem,
} from "@/constants/notification-copy.constant";
import {
  Choice,
  Empty,
  LoadError,
  Loading,
  PageHeader,
  ReasonDialog,
  RefreshAction,
  SearchBox,
  Section,
  StatusNote,
  Trail,
} from "@/components/ui";

/*
 * Notification wording (Ops > Platform): the platform's default wording for each notification, per
 * language and channel. It sits between an academy's own copy (which always wins) and the code's
 * text. Per channel there is at most one draft; publishing it makes it the wording academies
 * without their own copy get, withdrawing goes back to the code's text. Every operator reads;
 * writing needs the roster's `platform_config` (the buttons are hidden without it, the server
 * answers `canEdit` and refuses anyway), a fresh second factor (the http client opens "Confirm
 * it's you" itself) and a reason of 10 to 500 characters. A channel the privacy rules fix (the
 * safety emails, the safety texts) is shown read-only. The server checks the variables and fills
 * the samples: this screen shows its preview, never its own.
 */

type Action = "edit" | "publish" | "discard" | "withdraw";

type Dialog = {
  action: Action;
  channel: OperatorCopyChannel;
  subject: string;
  body: string;
};

const WRITTEN: Record<Action, AcademorixMessageKey> = {
  edit: "ops.notificationCopy.saved",
  publish: "ops.notificationCopy.published",
  discard: "ops.notificationCopy.discarded",
  withdraw: "ops.notificationCopy.withdrawn",
};

const DIALOG: Record<
  Action,
  { title: AcademorixMessageKey; body: AcademorixMessageKey; confirm: AcademorixMessageKey }
> = {
  edit: {
    title: "ops.notificationCopy.dialog.editTitle",
    body: "ops.notificationCopy.dialog.editBody",
    confirm: "ops.notificationCopy.dialog.editConfirm",
  },
  publish: {
    title: "ops.notificationCopy.dialog.publishTitle",
    body: "ops.notificationCopy.dialog.publishBody",
    confirm: "ops.notificationCopy.dialog.publishConfirm",
  },
  discard: {
    title: "ops.notificationCopy.dialog.discardTitle",
    body: "ops.notificationCopy.dialog.discardBody",
    confirm: "ops.notificationCopy.dialog.discardConfirm",
  },
  withdraw: {
    title: "ops.notificationCopy.dialog.withdrawTitle",
    body: "ops.notificationCopy.dialog.withdrawBody",
    confirm: "ops.notificationCopy.dialog.withdrawConfirm",
  },
};

const CHANNEL_LABEL: Record<OperatorCopyChannel["channel"], AcademorixMessageKey> = {
  push: "ops.notificationCopy.channel.push",
  sms: "ops.notificationCopy.channel.sms",
  whatsapp: "ops.notificationCopy.channel.whatsapp",
  email: "ops.notificationCopy.channel.email",
};

const LOCALE_LABEL: Record<CopyLocale, AcademorixMessageKey> = {
  en: "ops.notificationCopy.locale.en",
  ar: "ops.notificationCopy.locale.ar",
  ru: "ops.notificationCopy.locale.ru",
};

const STATUS_LABEL: Record<OperatorCopyVersion["status"], AcademorixMessageKey> = {
  draft: "ops.notificationCopy.status.draft",
  published: "ops.notificationCopy.status.published",
  withdrawn: "ops.notificationCopy.status.withdrawn",
};

export function NotificationCopyScreen() {
  const { t } = useI18n();
  const q = useOperatorNotificationCopy();
  const [query, setQuery] = useState("");
  const [locale, setLocale] = useState<CopyLocale>("en");
  const [open, setOpen] = useState<string | null>(null);

  const templates = useMemo(() => q.data?.templates ?? [], [q.data?.templates]);
  const groups = useMemo(() => groupTemplates(templates, query), [templates, query]);
  const shown = groups.reduce((n, g) => n + g.templates.length, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.desc.notificationCopy")}
        title={t("ops.nav.notificationCopy")}
      />
      {q.data && !q.data.canEdit ? (
        <StatusNote status="default" title={t("ops.notificationCopy.needsRole")} />
      ) : null}
      <p className="max-w-3xl type-small text-muted">{t("ops.notificationCopy.academyWins")}</p>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-4">
          <SearchBox label={t("ops.notificationCopy.search")} value={query} onChange={setQuery} />
          <Choice
            label={t("ops.notificationCopy.language")}
            options={COPY_LOCALES.map((id) => ({
              id,
              label: t(LOCALE_LABEL[id]),
            }))}
            value={locale}
            onChange={setLocale}
          />
        </div>
        {q.data ? (
          <p aria-live="polite" className="type-caption text-muted">
            {t("ops.notificationCopy.count", { shown, total: templates.length })}
          </p>
        ) : null}
      </div>
      {open ? (
        <CopyPanel key={open} locale={locale} templateKey={open} onClose={() => setOpen(null)} />
      ) : null}
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <LoadError onRetry={() => void q.refetch()} />
      ) : shown === 0 ? (
        <Empty>{t("ops.notificationCopy.none", { query: query.trim() })}</Empty>
      ) : (
        groups.map((g) => (
          <Section
            key={g.category}
            title={t.dynamic(`ops.notificationCopy.category.${g.category}`, g.category)}
          >
            <ul className="divide-y divide-separator">
              {g.templates.map((tpl) => (
                <TemplateRow
                  key={tpl.key}
                  isOpen={open === tpl.key}
                  template={tpl}
                  onEdit={() => setOpen(tpl.key)}
                />
              ))}
            </ul>
          </Section>
        ))
      )}
    </div>
  );
}

/** One notification in the catalogue: its name, key, what the platform serves and waits to serve. */
function TemplateRow({
  template,
  isOpen,
  onEdit,
}: {
  template: CopyTemplate;
  isOpen: boolean;
  onEdit: () => void;
}) {
  const { t } = useI18n();
  return (
    <li
      className="flex flex-wrap items-start justify-between gap-3 py-3"
      id={`copy-${template.key}`}
    >
      <div className="min-w-0 flex-1 basis-64 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">{template.name}</p>
          {template.served > 0 ? (
            <Chip color="accent" size="sm" variant="soft">
              <Chip.Label>{t("ops.notificationCopy.serving", { n: template.served })}</Chip.Label>
            </Chip>
          ) : null}
          {template.drafts > 0 ? (
            <Chip color="warning" size="sm" variant="soft">
              <Chip.Label>{t("ops.notificationCopy.drafts", { n: template.drafts })}</Chip.Label>
            </Chip>
          ) : null}
        </div>
        {template.description ? (
          <p className="max-w-prose type-small text-muted">
            <span dir="auto">{template.description}</span>
          </p>
        ) : null}
        <code className="block type-caption text-muted" dir="ltr">
          {template.key}
        </code>
      </div>
      <Button
        aria-expanded={isOpen}
        aria-label={t("ops.notificationCopy.editOf", { name: template.name })}
        size="sm"
        variant="secondary"
        onPress={onEdit}
      >
        {t("ops.notificationCopy.edit")}
      </Button>
    </li>
  );
}

/** The open notification: its variables and one block per channel, with the writes and their dialogs. */
function CopyPanel({
  templateKey,
  locale,
  onClose,
}: {
  templateKey: string;
  locale: CopyLocale;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const q = useOperatorNotificationCopyOne(templateKey, locale);
  const save = useSaveOperatorNotificationCopyDraft();
  const discard = useDiscardOperatorNotificationCopyDraft();
  const publish = usePublishOperatorNotificationCopy();
  const withdraw = useWithdrawOperatorNotificationCopy();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const ref = useRef<HTMLElement>(null);

  // The panel opens below the toolbar, above a long list: bring it into view and to the reader.
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  const detail = q.data;
  const mutation =
    dialog?.action === "publish"
      ? publish
      : dialog?.action === "discard"
        ? discard
        : dialog?.action === "withdraw"
          ? withdraw
          : save;
  const problem = dialog && dialog.action === "edit" && detail ? problemOf(dialog, detail) : null;
  const channelName = dialog ? t(CHANNEL_LABEL[dialog.channel.channel]) : "";

  const closeDialog = () => {
    save.reset();
    discard.reset();
    publish.reset();
    withdraw.reset();
    setDialog(null);
  };

  const confirm = (reason: string) => {
    if (!dialog || !detail) return;
    const { action, channel } = dialog;
    const base = { key: templateKey, locale, channel: channel.channel };
    const options = {
      onSuccess: () => {
        toast.success(t(WRITTEN[action]));
        setDialog(null);
      },
      // `aborted`: someone changed it first, so what is on screen is stale: read it again.
      onError: (e: unknown) => {
        if (isApiError(e) && e.code === "aborted") void q.refetch();
      },
    };
    if (action === "edit") {
      if (problem) return;
      save.mutate(
        {
          ...base,
          subject: channel.hasSubject ? dialog.subject.trim() || null : null,
          body: dialog.body.trim(),
          changeNote: reason,
        },
        options,
      );
    } else if (action === "publish") {
      if (!channel.draft) return;
      publish.mutate({ ...base, version: channel.draft.version, reason }, options);
    } else if (action === "discard") discard.mutate({ ...base, reason }, options);
    else withdraw.mutate({ ...base, reason }, options);
  };

  return (
    <section
      ref={ref}
      aria-label={detail?.name ?? templateKey}
      className="space-y-4 rounded-surface border border-accent bg-surface p-4 outline-none"
      tabIndex={-1}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h2 className="type-h2 font-heading! font-bold uppercase">
            {detail?.name ?? templateKey}
          </h2>
          <code className="block type-caption text-muted" dir="ltr">
            {templateKey}
          </code>
          {detail?.description ? (
            <p className="max-w-prose type-small text-muted">
              <span dir="auto">{detail.description}</span>
            </p>
          ) : null}
        </div>
        <Button size="sm" variant="tertiary" onPress={onClose}>
          {t("ops.notificationCopy.close")}
        </Button>
      </div>
      {q.isPending ? (
        <Loading rows={3} />
      ) : q.isError || !detail ? (
        <LoadError size="sm" onRetry={() => void q.refetch()} />
      ) : (
        <>
          <Variables variables={detail.variables} />
          {detail.channels.map((c) => (
            <ChannelBlock
              key={c.channel}
              actions={channelActions(c, detail.canEdit)}
              channel={c}
              locale={locale}
              onAction={(action) => {
                const start = startingText(c);
                setDialog({ action, channel: c, ...start });
              }}
            />
          ))}
        </>
      )}
      <ReasonDialog
        key={dialog ? `${dialog.channel.channel}:${dialog.action}` : "none"}
        body={dialog ? t(DIALOG[dialog.action].body) : undefined}
        canConfirm={dialog?.action !== "edit" || problem === null}
        confirmLabel={dialog ? t(DIALOG[dialog.action].confirm) : ""}
        danger={dialog?.action === "discard" || dialog?.action === "withdraw"}
        error={mutation.error}
        isOpen={dialog !== null}
        isPending={mutation.isPending}
        title={dialog ? t(DIALOG[dialog.action].title, { channel: channelName }) : ""}
        onClose={closeDialog}
        onConfirm={confirm}
      >
        {dialog && dialog.action === "edit" ? (
          <WordingFields dialog={dialog} locale={locale} problem={problem} onChange={setDialog} />
        ) : null}
        {dialog && dialog.action === "publish" && dialog.channel.draft ? (
          <Preview locale={locale} version={dialog.channel.draft} />
        ) : null}
      </ReasonDialog>
    </section>
  );
}

const problemOf = (dialog: Dialog, detail: OperatorCopyDetail): DraftProblem | null =>
  draftProblem({
    subject: dialog.subject,
    body: dialog.body,
    hasSubject: dialog.channel.hasSubject,
    variables: detail.variables,
  });

/** The variables the text may use, with the sample each one becomes in the preview. */
function Variables({ variables }: { variables: OperatorCopyDetail["variables"] }) {
  const { t } = useI18n();
  if (variables.length === 0) return null;
  return (
    <div className="space-y-1">
      <h3 className="type-small font-medium">{t("ops.notificationCopy.variables")}</h3>
      <p className="type-caption text-muted">{t("ops.notificationCopy.variablesHint")}</p>
      <ul className="flex flex-wrap gap-2">
        {variables.map((v) => (
          <li key={v.name}>
            <Chip size="sm" variant="soft">
              <Chip.Label>
                <code dir="ltr">{`{{${v.name}}}`}</code>
                {v.sample ? (
                  <span className="text-muted">
                    {" "}
                    · <span dir="auto">{v.sample}</span>
                  </span>
                ) : null}
              </Chip.Label>
            </Chip>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One channel in the open language: what is served, the draft, the buttons and the history. */
function ChannelBlock({
  channel,
  locale,
  actions,
  onAction,
}: {
  channel: OperatorCopyChannel;
  locale: CopyLocale;
  actions: ReturnType<typeof channelActions>;
  onAction: (action: Action) => void;
}) {
  const { t } = useI18n();
  const serving = servingOf(channel);
  const name = t(CHANNEL_LABEL[channel.channel]);
  const history = newestFirst(channel.history);
  const button = (
    action: Action,
    label: string,
    variant: "secondary" | "danger-soft" | "primary",
  ) => (
    <Button
      aria-label={`${label}: ${name}`}
      size="sm"
      variant={variant}
      onPress={() => onAction(action)}
    >
      {label}
    </Button>
  );
  return (
    <div className="space-y-3 border-t border-separator pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="type-body font-heading! font-bold">{name}</h3>
        <Chip color={serving === "published" ? "accent" : "default"} size="sm" variant="soft">
          <Chip.Label>
            {serving === "fixed"
              ? t("ops.notificationCopy.fixed")
              : serving === "published" && channel.published
                ? t("ops.notificationCopy.servingVersion", { n: channel.published.version })
                : t("ops.notificationCopy.servingCode")}
          </Chip.Label>
        </Chip>
        {channel.draft ? (
          <Chip color="warning" size="sm" variant="soft">
            <Chip.Label>
              {t("ops.notificationCopy.draftVersion", { n: channel.draft.version })}
            </Chip.Label>
          </Chip>
        ) : null}
      </div>
      {serving === "fixed" ? (
        <p className="type-small text-muted">{t("ops.notificationCopy.fixedBody")}</p>
      ) : (
        <>
          <Block title={t("ops.notificationCopy.served")}>
            {channel.published ? (
              <Preview locale={locale} version={channel.published} />
            ) : (
              <p className="type-small text-muted">{t("ops.notificationCopy.codeText")}</p>
            )}
          </Block>
          <Block title={t("ops.notificationCopy.draft")}>
            {channel.draft ? (
              <Preview locale={locale} version={channel.draft} />
            ) : (
              <p className="type-small text-muted">{t("ops.notificationCopy.noDraft")}</p>
            )}
          </Block>
          <div className="flex flex-wrap gap-2">
            {actions.edit
              ? button(
                  "edit",
                  channel.draft
                    ? t("ops.notificationCopy.editDraft")
                    : t("ops.notificationCopy.writeDraft"),
                  "secondary",
                )
              : null}
            {actions.publish
              ? button("publish", t("ops.notificationCopy.publish"), "primary")
              : null}
            {actions.discard
              ? button("discard", t("ops.notificationCopy.discard"), "danger-soft")
              : null}
            {actions.withdraw
              ? button("withdraw", t("ops.notificationCopy.withdraw"), "danger-soft")
              : null}
          </div>
          {history.length > 0 ? (
            <details className="type-small">
              <summary className="cursor-pointer font-medium">
                {t("ops.notificationCopy.history", { n: history.length })}
              </summary>
              <div className="pt-2">
                <Trail
                  getKey={(v) => `${channel.channel}:${v.version}`}
                  items={history}
                  label={`${t("ops.notificationCopy.historyLabel")}: ${name}`}
                  render={(v) => <HistoryLine version={v} />}
                  tone={versionTone}
                />
              </div>
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}

/** The direction text in this language is written in: a field that starts with a {{variable}} is not guessed from it. */
const dirOf = (locale: CopyLocale): "rtl" | "ltr" => (locale === "ar" ? "rtl" : "ltr");

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <h4 className="type-caption font-medium uppercase text-muted">{title}</h4>
      {children}
    </div>
  );
}

/** The server's preview of a version: the wording with the sample values filled in. */
function Preview({ version, locale }: { version: OperatorCopyVersion; locale: CopyLocale }) {
  const { t, format } = useI18n();
  return (
    <div className="space-y-1 rounded-control border border-separator p-3 type-small">
      {version.preview.subject ? (
        <p className="font-medium">
          <span dir={dirOf(locale)}>{version.preview.subject}</span>
        </p>
      ) : null}
      <p className="whitespace-pre-wrap">
        <span dir={dirOf(locale)}>{version.preview.body}</span>
      </p>
      <p className="type-caption text-muted">
        {t("ops.notificationCopy.version", { n: version.version })}
        {" · "}
        <span dir="auto">{version.editedByName || "—"}</span>
        {" · "}
        {format.dateTime(version.publishedAt ?? version.editedAt)}
      </p>
    </div>
  );
}

/** One line of a channel's history: version, status, who and when, and the note. */
function HistoryLine({ version }: { version: OperatorCopyVersion }) {
  const { t, format } = useI18n();
  const who = version.status === "published" ? version.publishedByName : version.editedByName;
  return (
    <>
      <p className="font-medium">
        {t("ops.notificationCopy.version", { n: version.version })}
        {" · "}
        {t(STATUS_LABEL[version.status])}
      </p>
      <p className="type-caption text-muted">
        <span dir="auto">{who || version.editedByName || "—"}</span>
        {" · "}
        {format.dateTime(version.publishedAt ?? version.editedAt)}
      </p>
      {version.changeNote ? (
        <p className="type-caption text-muted">
          <span dir="auto">{version.changeNote}</span>
        </p>
      ) : null}
    </>
  );
}

/** The draft's fields: a title where the channel has one, the message, and what stops it being saved. */
function WordingFields({
  dialog,
  locale,
  problem,
  onChange,
}: {
  dialog: Dialog;
  locale: CopyLocale;
  problem: DraftProblem | null;
  onChange: (d: Dialog) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      {dialog.channel.hasSubject ? (
        <TextField
          name="subject"
          value={dialog.subject}
          onChange={(subject) => onChange({ ...dialog, subject })}
        >
          <Label>{t("ops.notificationCopy.subject")}</Label>
          <Input dir={dirOf(locale)} maxLength={SUBJECT_MAX} />
        </TextField>
      ) : null}
      <TextField
        isRequired
        name="body"
        value={dialog.body}
        onChange={(body) => onChange({ ...dialog, body })}
      >
        <Label>{t("ops.notificationCopy.body")}</Label>
        <TextArea dir={dirOf(locale)} rows={6} />
        <Description>
          {t("ops.notificationCopy.chars", { n: dialog.body.trim().length, max: BODY_MAX })}
        </Description>
      </TextField>
      {problem && problem.kind !== "empty" ? (
        <StatusNote
          status="warning"
          title={
            problem.kind === "unknown"
              ? t("ops.notificationCopy.problem.unknown", { names: problem.names.join(", ") })
              : problem.kind === "bodyLong"
                ? t("ops.notificationCopy.problem.bodyLong", { max: BODY_MAX })
                : t("ops.notificationCopy.problem.subjectLong", { max: SUBJECT_MAX })
          }
        />
      ) : null}
    </div>
  );
}
