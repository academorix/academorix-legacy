import type { CopyChannel, NotificationTemplate, TemplateCopy } from "@academorix/api";
import {
  useNotificationTemplateCopy,
  useSaveNotificationTemplateCopy,
  useTestNotificationChannel,
} from "@academorix/api/react";
import { dirOf } from "@academorix/i18n";
import { Button, Chip, Input, Label, Tabs, TextField } from "@heroui/react";
import { useState } from "react";

import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { notify } from "@/components/platform/notify";
import { RichTextEditor } from "@/components/platform/rich-text";
import { LifecycleChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog, errorMessage } from "../crud";
import { FormSkeleton } from "../ui";
import { DrawerSection, OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { useNotificationLabels } from "./labels";
import { templateAudience } from "./r183-model";
import { COPY_LOCALES, editableChannels, fillSample, type CopyLocale } from "./template-copy-model";

/*
 * Backlog 2.47: the academy's own wording for one catalogue notification, per language and
 * channel (push / SMS / WhatsApp text, the email headline and intro). Opened from a row of the
 * templates page. A save is a draft or a publish; "Use standard text" removes the wording. The
 * server checks the permission and refuses a `{{variable}}` the notification does not list;
 * "Send test" is the channel test from Settings → Notifications (13.8).
 */

const SUBJECT_MAX = 120;
const BODY_MAX = 1000;

export function TemplateCopySheet({
  template,
  onClose,
}: {
  /** null = closed. */
  template: NotificationTemplate | null;
  onClose: () => void;
}) {
  return (
    <OverlaySheet
      ariaLabel={template?.name ?? ""}
      isOpen={template !== null}
      size="lg"
      onOpenChange={(o) => !o && onClose()}
    >
      {template ? <Body template={template} /> : null}
    </OverlaySheet>
  );
}

function Body({ template }: { template: NotificationTemplate }) {
  const channels = editableChannels(template.channels);
  const [locale, setLocale] = useState<CopyLocale>("en");
  const [channel, setChannel] = useState<CopyChannel | null>(channels[0] ?? null);
  const q = useNotificationTemplateCopy(channel ? template.key : null, locale);
  const row = q.data?.channels.find((c) => c.channel === channel);
  // A new language / channel / saved version starts the form from what is stored.
  const formKey = `${locale}:${channel}:${q.data ? "ready" : "loading"}:${row?.draft?.version ?? 0}:${row?.published?.version ?? 0}`;
  return (
    <Editor
      key={formKey}
      channel={channel}
      channels={channels}
      copy={q.data}
      error={q.error}
      locale={locale}
      template={template}
      onChannel={setChannel}
      onLocale={setLocale}
      onRetry={() => void q.refetch()}
    />
  );
}

function Editor({
  template,
  channels,
  channel,
  locale,
  copy,
  error,
  onChannel,
  onLocale,
  onRetry,
}: {
  template: NotificationTemplate;
  channels: readonly CopyChannel[];
  channel: CopyChannel | null;
  locale: CopyLocale;
  copy: TemplateCopy | undefined;
  error: unknown;
  onChannel: (c: CopyChannel) => void;
  onLocale: (l: CopyLocale) => void;
  onRetry: () => void;
}) {
  const t = useT();
  const labels = useNotificationLabels();
  const save = useSaveNotificationTemplateCopy();
  const test = useTestNotificationChannel();
  const row = copy?.channels.find((c) => c.channel === channel);
  const stored = row?.draft ?? row?.published ?? null;
  const [subject, setSubject] = useState(stored?.subject ?? "");
  const [body, setBody] = useState(stored?.body ?? "");
  const [confirmReset, setConfirmReset] = useState(false);
  // Publishing reaches people (cost "people"): the dialog names who receives it.
  const [confirmPublish, setConfirmPublish] = useState(false);
  const canEdit = copy?.canEdit === true;
  const samples = Object.fromEntries((copy?.variables ?? []).map((v) => [v.name, v.sample]));
  const isDirty = subject !== (stored?.subject ?? "") || body !== (stored?.body ?? "");

  const run = async (status: "draft" | "published" | "removed") => {
    if (!channel) return;
    try {
      await save.mutateAsync({
        key: template.key,
        locale,
        channel,
        status,
        ...(status === "removed" ? {} : { subject: row?.hasSubject ? subject : null, body }),
      });
      notify.success(
        t(
          status === "published"
            ? "console.ops.notifications.copy.published"
            : status === "draft"
              ? "console.ops.notifications.copy.draftSaved"
              : "console.ops.notifications.copy.resetDone",
        ),
      );
    } catch (e) {
      notify.danger(t("console.ops.notifications.copy.saveFailed"), {
        description: errorMessage(e),
      });
    }
  };

  const sendTest = async () => {
    if (!channel) return;
    const name = labels.channel(channel);
    try {
      const r = await test.mutateAsync({ channel });
      if (r.status === "sent")
        notify.success(t("console.ops.notifications.settings.testSent", { channel: name }));
      else
        notify.warning(t("console.ops.notifications.settings.testNotSent", { channel: name }), {
          description: r.note ?? undefined,
        });
    } catch (e) {
      notify.danger(t("console.ops.notifications.settings.testNotSent", { channel: name }), {
        description: errorMessage(e),
      });
    }
  };

  const ready = Boolean(copy && row);
  const busy = save.isPending;
  const empty = !body.trim();

  return (
    <ResourceDrawer
      meta={
        row?.draft ? (
          <LifecycleChip label={t("console.ops.notifications.copy.statusDraft")} status="draft" />
        ) : row?.published ? (
          <LifecycleChip
            label={t("console.ops.notifications.copy.statusPublished", {
              version: row.published.version,
            })}
            status="published"
          />
        ) : ready ? (
          <LifecycleChip
            label={t("console.ops.notifications.copy.statusStandard")}
            status="inactive"
          />
        ) : null
      }
      primary={
        canEdit && ready
          ? {
              label: t("console.ops.notifications.copy.publish"),
              onPress: () => setConfirmPublish(true),
              isPending: busy,
              isDisabled: busy || empty,
            }
          : undefined
      }
      secondary={
        ready
          ? [
              ...(canEdit
                ? [
                    {
                      label: t("console.ops.notifications.copy.saveDraft"),
                      onPress: () => void run("draft"),
                      isDisabled: busy || empty,
                      variant: "secondary" as const,
                    },
                  ]
                : []),
              {
                label: t("console.ops.notifications.settings.sendTest"),
                onPress: () => void sendTest(),
                isPending: test.isPending,
                isDisabled: test.isPending || !canEdit,
                variant: "tertiary" as const,
              },
            ]
          : undefined
      }
      footerStart={
        canEdit && (row?.draft || row?.published) ? (
          <Button
            isDisabled={busy}
            size="sm"
            variant="danger-soft"
            onPress={() => setConfirmReset(true)}
          >
            {t("console.ops.notifications.copy.reset")}
          </Button>
        ) : undefined
      }
      subtitle={t("console.ops.notifications.copy.subtitle")}
      title={template.name}
      toolbar={
        channels.length ? (
          <div className="space-y-2 px-4 pt-3 sm:px-5">
            <Tabs selectedKey={locale} onSelectionChange={(k) => onLocale(k as CopyLocale)}>
              <Tabs.ListContainer>
                <Tabs.List aria-label={t("console.ops.notifications.copy.language")}>
                  {COPY_LOCALES.map((l) => (
                    <Tabs.Tab key={l} id={l}>
                      {t.dynamic(`console.settings.website.lang.${l}`, l)}
                      <Tabs.Indicator />
                    </Tabs.Tab>
                  ))}
                </Tabs.List>
              </Tabs.ListContainer>
            </Tabs>
            <Tabs
              selectedKey={channel ?? undefined}
              onSelectionChange={(k) => onChannel(k as CopyChannel)}
            >
              <Tabs.ListContainer>
                <Tabs.List aria-label={t("console.ops.notifications.log.channel")}>
                  {channels.map((c) => (
                    <Tabs.Tab key={c} id={c}>
                      {labels.channel(c)}
                      <Tabs.Indicator />
                    </Tabs.Tab>
                  ))}
                </Tabs.List>
              </Tabs.ListContainer>
            </Tabs>
          </div>
        ) : undefined
      }
    >
      {!channels.length ? (
        <EmptyState
          pictogram="message"
          title={t("console.ops.notifications.copy.noChannels")}
          why={t("console.ops.notifications.copy.noChannelsWhy")}
        />
      ) : error ? (
        <ErrorState compact error={error} onRetry={onRetry} />
      ) : !ready || !row ? (
        <FormSkeleton label={t("console.ops.notifications.copy.loading")} rows={2} />
      ) : (
        <OverlayForm
          className="space-y-5"
          id="notification-copy"
          isDirty={isDirty}
          onSubmit={(e) => e.preventDefault()}
        >
          {!canEdit ? (
            <p className="type-small text-muted">{t("console.ops.notifications.copy.readOnly")}</p>
          ) : null}
          {row.hasSubject ? (
            <TextField isReadOnly={!canEdit} value={subject} onChange={setSubject}>
              <Label>{t("console.ops.notifications.copy.subject")}</Label>
              <Input maxLength={SUBJECT_MAX} />
            </TextField>
          ) : null}
          <RichTextEditor
            capabilities="sms"
            dir={dirOf(locale)}
            isReadOnly={!canEdit}
            isRequired
            label={t("console.ops.notifications.copy.body")}
            lang={locale}
            limit={{ kind: "characters", max: BODY_MAX, hard: true }}
            tokens={copy!.variables.map((v) => ({ name: v.name, label: v.name, sample: v.sample }))}
            value={body}
            onChange={setBody}
          />

          {copy!.variables.length ? (
            <DrawerSection title={t("console.notify.r183.tpl.variables")}>
              <ul className="flex flex-wrap gap-1.5">
                {copy!.variables.map((v) => (
                  <li key={v.name}>
                    <Chip size="sm" variant="soft">
                      <Chip.Label>
                        <code dir="ltr">{`{{${v.name}}}`}</code> → {v.sample}
                      </Chip.Label>
                    </Chip>
                  </li>
                ))}
              </ul>
              <p className="type-small text-muted">{t("console.notify.r183.tpl.variablesHint")}</p>
            </DrawerSection>
          ) : null}

          <DrawerSection title={t("console.ops.notifications.copy.preview")}>
            <div
              className="space-y-1 rounded-surface border border-default bg-surface p-3"
              dir={dirOf(locale)}
              lang={locale}
            >
              {row.hasSubject && subject.trim() ? (
                <p className="font-medium">{fillSample(subject, samples)}</p>
              ) : null}
              <p className="whitespace-pre-wrap type-small">
                {body.trim()
                  ? fillSample(body, samples)
                  : t("console.ops.notifications.copy.previewStandard")}
              </p>
            </div>
            <p className="type-small text-muted">
              {t("console.ops.notifications.copy.previewHint")}
            </p>
          </DrawerSection>
        </OverlayForm>
      )}
      <ConfirmDialog
        isOpen={confirmPublish}
        spec={{
          title: t("console.notify.r183.tpl.publishTitle"),
          body: t("console.notify.r183.tpl.publishBody", {
            audience: t.dynamic(
              `console.notify.r183.tpl.audience.${templateAudience(template.category)}`,
              templateAudience(template.category),
            ),
            name: template.name,
            language: t.dynamic(`console.settings.website.lang.${locale}`, locale),
            channel: channel ? labels.channel(channel) : "",
          }),
          confirmLabel: t("console.notify.r183.tpl.publishConfirm"),
          tone: "default",
        }}
        onConfirm={() => run("published")}
        onOpenChange={setConfirmPublish}
      />
      <ConfirmDialog
        isOpen={confirmReset}
        spec={{
          title: t("console.ops.notifications.copy.resetTitle"),
          body: t("console.ops.notifications.copy.resetBody"),
          confirmLabel: t("console.ops.notifications.copy.reset"),
        }}
        onConfirm={() => run("removed")}
        onOpenChange={setConfirmReset}
      />
    </ResourceDrawer>
  );
}
