import {
  isApiError,
  type TemplateLocale,
  type TemplateOverrideVersion,
  type NotificationTemplateRow,
} from "@academorix/api";
import {
  useTemplateOverrides,
  useSaveTemplateOverride,
  usePublishTemplateOverride,
  useRevertTemplateOverride,
  usePreviewTemplate,
} from "@academorix/api/react";
import { notify } from "@/components/platform/notify";
import { Envelope, Lock, Clock } from "@gravity-ui/icons";
import { Button, Chip, Input, Label, Tab, Tabs, TextArea, Tooltip } from "@heroui/react";
import { useState, useEffect, useMemo, useCallback, type ReactNode, useRef } from "react";

import { useI18n, useT } from "@/lib/i18n";
import { OverlaySheet, ResourceDrawer, DrawerSection } from "../drawer";
import { useNotificationLabels } from "./labels";
import { variablesIn } from "./template-variables";
import { ConfirmDialog } from "../crud/confirm-dialog";

const LOCALES: readonly TemplateLocale[] = ["en", "ar", "ru"];

/**
 * Drawer to edit override text for a notification template (EN / AR / RU),
 * preview per channel, version history, and actions Save draft, Publish, Revert.
 */
export function TemplateDrawer({
  template,
  isOpen,
  onOpenChange,
}: {
  template: NotificationTemplateRow | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { formatLocale } = useI18n();
  const labels = useNotificationLabels();
  const save = useSaveTemplateOverride();
  const publish = usePublishTemplateOverride();
  const revert = useRevertTemplateOverride();
  const preview = usePreviewTemplate();

  const [locale, setLocale] = useState<TemplateLocale>("en");
  const [title, setTitle] = useState<string>("");
  const [body, setBody] = useState<string>("");
  const [dirty, setDirty] = useState(false);
  const [revertConfirm, setRevertConfirm] = useState(false);

  // Load overrides when template or locale changes
  const overrides = useTemplateOverrides(template?.key ?? "");
  const versions: readonly TemplateOverrideVersion[] = overrides.data?.versions ?? [];
  const publishedVersion =
    template?.overrides.find((o) => o.locale === locale)?.publishedVersion ?? null;
  const latestVersion = template?.overrides.find((o) => o.locale === locale)?.latestVersion ?? null;

  // Reset form when locale changes to published version
  useEffect(() => {
    if (!template) return;
    const published = versions.find((v) => v.locale === locale && v.version === publishedVersion);
    if (published) {
      setTitle(published.title ?? "");
      setBody(published.body);
    } else {
      // No published version, use empty/default
      setTitle("");
      setBody("");
    }
    setDirty(false);
  }, [template, locale, publishedVersion, versions]);

  // Debounced preview (500ms)
  const previewTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!template) return;
    // Clear previous timeout
    if (previewTimeoutRef.current) {
      clearTimeout(previewTimeoutRef.current);
    }
    // Schedule preview
    previewTimeoutRef.current = setTimeout(() => {
      if (!body.trim()) return;
      preview.mutate({
        key: template.key,
        locale,
        title: title.trim() || null,
        body: body.trim(),
      });
    }, 500);

    return () => {
      if (previewTimeoutRef.current) {
        clearTimeout(previewTimeoutRef.current);
      }
    };
  }, [title, body, locale, template]);

  // Form state dirty check
  useEffect(() => {
    const published = versions.find((v) => v.locale === locale && v.version === publishedVersion);
    const isDirty = (published?.title ?? "") !== title || (published?.body ?? "") !== body;
    setDirty(isDirty);
  }, [title, body, locale, publishedVersion, versions]);

  const onSaveDraft = async () => {
    if (!template || !body.trim()) return;
    try {
      await save.mutateAsync({
        key: template.key,
        locale,
        title: title.trim() || null,
        body: body.trim(),
      });
      notify.success(t("console.ops.notifications.template.saved"));
    } catch (e) {
      notify.apiError(e);
    }
  };

  const onPublish = async () => {
    if (!template || !body.trim()) return;
    // Save first if dirty
    if (dirty) {
      try {
        await save.mutateAsync({
          key: template.key,
          locale,
          title: title.trim() || null,
          body: body.trim(),
        });
      } catch (e) {
        notify.apiError(e);
        return;
      }
    }
    // Find latest version to publish
    const latest = versions.find((v) => v.locale === locale && v.version === latestVersion);
    if (!latest) {
      notify.danger(t("console.ops.notifications.template.noDraft"));
      return;
    }
    try {
      await publish.mutateAsync({
        key: template.key,
        locale,
        version: latest.version,
      });
      notify.success(t("console.ops.notifications.template.publishedToast"));
    } catch (e) {
      notify.apiError(e);
    }
  };

  const onRevert = async () => {
    if (!template) return;
    setRevertConfirm(true);
  };

  const confirmRevert = async () => {
    if (!template) return;
    try {
      await revert.mutateAsync({
        key: template.key,
        locale,
      });
      notify.success(t("console.ops.notifications.template.reverted"));
      setRevertConfirm(false);
    } catch (e) {
      notify.apiError(e);
    }
  };

  const tabs = (
    <Tabs
      aria-label={t("console.ops.notifications.template.languages")}
      selectedKey={locale}
      onSelectionChange={(k) => setLocale(k as TemplateLocale)}
    >
      <Tabs.List>
        {LOCALES.map((loc) => (
          <Tabs.Tab key={loc} id={loc}>
            {localeLabel(loc)}
          </Tabs.Tab>
        ))}
      </Tabs.List>
    </Tabs>
  );

  const variableChips = (
    <div className="flex flex-wrap gap-1.5">
      {variablesIn(body).map((name) => (
        <Chip key={name} size="sm" variant="soft">
          {`{{${name}}}`}
        </Chip>
      ))}
      {variablesIn(body).length === 0 ? (
        <span className="type-small text-muted">
          {t("console.ops.notifications.template.noVariables")}
        </span>
      ) : null}
    </div>
  );

  const previewChannels = useMemo(() => {
    if (!preview.data) return null;
    return (
      <div className="space-y-4">
        {preview.data.channels.map((ch) => (
          <div key={ch.channel} className="rounded-md bg-surface-secondary p-3">
            <div className="type-label text-muted mb-1.5 flex items-center gap-1.5">
              {labels.channel(ch.channel)}
              {ch.channel === "email" ? <Envelope aria-hidden className="size-3" /> : null}
            </div>
            {ch.title ? <div className="font-medium">{ch.title}</div> : null}
            <div className="type-small mt-1 whitespace-pre-wrap">{ch.body}</div>
          </div>
        ))}
      </div>
    );
  }, [preview.data, labels]);

  const versionHistory = (
    <DrawerSection title={t("console.ops.notifications.template.history")}>
      {versions.length === 0 ? (
        <div className="type-small text-muted">
          {t("console.ops.notifications.template.noHistory")}
        </div>
      ) : (
        <ul className="space-y-2">
          {versions
            .filter((v) => v.locale === locale)
            .slice()
            .reverse()
            .map((v) => (
              <li key={v.version} className="rounded-md bg-surface-secondary p-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">
                    {t("console.ops.notifications.template.version", { version: v.version })}
                  </span>
                  {v.version === publishedVersion ? (
                    <Chip size="sm" color="success" variant="soft">
                      {t("console.ops.notifications.template.published")}
                    </Chip>
                  ) : null}
                </div>
                <div className="type-small mt-0.5 text-muted">
                  {t("console.ops.notifications.template.byWhen", {
                    who: v.createdBy,
                    when: new Intl.DateTimeFormat(formatLocale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(v.createdAt)),
                  })}
                </div>
              </li>
            ))}
        </ul>
      )}
    </DrawerSection>
  );

  const mandatoryNote = template?.mandatory ? (
    <div className="type-small flex items-start gap-1.5 rounded-md bg-accent-soft p-3">
      <Lock aria-hidden className="size-4 mt-0.5 shrink-0 text-accent" />
      <span>{t("console.ops.notifications.template.mandatoryNote")}</span>
    </div>
  ) : null;

  const isRTL = locale === "ar";
  const dir = isRTL ? "rtl" : "ltr";

  return (
    <OverlaySheet
      ariaLabel={template?.name ?? ""}
      isOpen={isOpen}
      size="lg"
      onOpenChange={onOpenChange}
    >
      <ResourceDrawer
        bodyClassName="space-y-6"
        cancelLabel={t("console.drawer.close")}
        footerStart={
          <div className="flex items-center gap-2 text-sm text-muted">
            {dirty ? (
              <span className="flex items-center gap-1.5">
                <Clock aria-hidden className="size-3.5" />
                {t("console.ops.notifications.template.unsaved")}
              </span>
            ) : null}
          </div>
        }
        headerActions={
          template?.mandatory ? (
            <Tooltip>
              <Tooltip.Trigger>
                <Lock aria-hidden className="size-4 text-muted" />
              </Tooltip.Trigger>
              <Tooltip.Content>
                {t("console.ops.notifications.settings.alwaysSent")}
              </Tooltip.Content>
            </Tooltip>
          ) : null
        }
        hideCancel
        primary={{
          label: t("console.ops.notifications.template.publishAction"),
          isDisabled: !body.trim() || !latestVersion || publish.isPending,
          isPending: publish.isPending,
          onPress: onPublish,
          access: { resource: "notifications", action: "edit" },
        }}
        secondary={[
          {
            label: t("console.ops.notifications.template.saveDraft"),
            variant: "secondary",
            isDisabled: !body.trim() || save.isPending,
            isPending: save.isPending,
            onPress: onSaveDraft,
          },
          ...(publishedVersion !== null
            ? [
                {
                  label: t("console.ops.notifications.template.revertAction"),
                  variant: "danger-soft" as const,
                  isDisabled: revert.isPending,
                  isPending: revert.isPending,
                  onPress: onRevert,
                },
              ]
            : []),
        ]}
        subtitle={template ? labels.category(template.category) : ""}
        title={template?.name ?? t("console.ops.notifications.template.title")}
        toolbar={tabs}
      >
        {mandatoryNote}
        <div className="space-y-4" dir={dir}>
          <div>
            <Label>{t("console.ops.notifications.template.titleField")}</Label>
            <Input
              className="mt-1"
              placeholder=""
              value={title}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
            />
          </div>
          <div>
            <Label>{t("console.ops.notifications.template.body")}</Label>
            <TextArea
              className="mt-1"
              placeholder=""
              rows={6}
              value={body}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setBody(e.target.value)}
            />
          </div>
          <DrawerSection title={t("console.ops.notifications.template.variablesTitle")}>
            {variableChips}
          </DrawerSection>
        </div>
        <DrawerSection title={t("console.ops.notifications.template.preview")}>
          {preview.isPending ? (
            <div className="type-small text-muted">{t("console.state.loading")}</div>
          ) : preview.isError ? (
            <div className="type-small text-danger">
              {t("console.ops.notifications.template.previewError")}
            </div>
          ) : (
            previewChannels
          )}
        </DrawerSection>
        {versionHistory}
      </ResourceDrawer>
      <ConfirmDialog
        isOpen={revertConfirm}
        spec={{
          title: t("console.ops.notifications.template.revertTitle"),
          body: t("console.ops.notifications.template.revertBody"),
          confirmLabel: t("console.ops.notifications.template.revertAction"),
          tone: "danger",
        }}
        onConfirm={() => void confirmRevert()}
        onOpenChange={(open) => !open && setRevertConfirm(false)}
      />
    </OverlaySheet>
  );
}

const LOCALE_LABELS: Record<TemplateLocale, string> = {
  en: "EN",
  ar: "AR",
  ru: "RU",
};

function localeLabel(locale: TemplateLocale): string {
  return LOCALE_LABELS[locale];
}
